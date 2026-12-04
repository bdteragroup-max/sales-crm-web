export type CreditControlStage = 'QUOTATION' | 'JOB_OPEN';

export type CustomerCreditStatusCode =
  | 'ACTIVE'
  | 'WATCHLIST'
  | 'SUSPENDED'
  | 'BLOCKED'
  | 'PENDING_SETUP';

export interface CustomerCreditCheckSnapshot {
  foundCustomerName: string;
  taxId: string;
  isConfigured: boolean;
  creditStatus: CustomerCreditStatusCode;
  creditLimit: number;
  creditTermsDays: number;
  currentExposure: number;
  remainingLimit: number;
  utilizationPercent: number;
  maxOverdueDays: number;
  activeJobCount: number;
  billingCycleRule: string | null;
  notes: string | null;
}

export type CreditAlertLevel =
  | 'blocked'
  | 'danger_warning'
  | 'caution_warning'
  | 'cash_bypass'
  | 'unconfigured'
  | 'healthy';

export interface CreditEnforcementEvaluation {
  allowed: boolean;
  blocked: boolean;
  isCash: boolean;
  level: CreditAlertLevel;
  statusBadgeLabel: string;
  headline: string;
  message: string;
  dealAmount: number;
  projectedExposure: number;
  projectedRemaining: number;
  projectedUtilizationPercent: number;
  exceededBy: number;
}

function fmtMoney(n: number): string {
  return `฿${Math.round(n).toLocaleString('th-TH')}`;
}

/**
 * Returns true when the selected payment method is cash / prepaid (no credit extended).
 */
export function isCashPaymentMethod(paymentMethod?: string | null): boolean {
  const m = (paymentMethod || '').trim().toLowerCase();
  if (!m) return false;
  return (
    m === 'เงินสด' ||
    m === 'จ่ายแล้ว' ||
    m === 'โอนสด' ||
    m === 'cash' ||
    m.startsWith('เงินสด') ||
    m.includes('ชำระเต็มก่อน')
  );
}

/**
 * Pure policy evaluator shared between Client UI (live banner) and Server Actions:
 * - Cash ("เงินสด"): always allowed (no additional credit exposure).
 * - Unconfigured customer: allowed with informational notice.
 * - Quotation stage:
 *   - BLOCKED -> hard block (unless Cash).
 *   - SUSPENDED / Exceeded Limit -> red danger warning (allowed to issue quotation).
 *   - WATCHLIST / >=80% utilization -> amber caution warning.
 * - Job Open / PO / Billed stage:
 *   - BLOCKED / SUSPENDED / Exceeded Limit -> hard block (unless Cash).
 *   - WATCHLIST / >=80% utilization -> amber caution warning.
 */
export function evaluateCreditEnforcement(params: {
  snapshot: CustomerCreditCheckSnapshot | null | undefined;
  stage: CreditControlStage;
  dealAmount?: number | null;
  paymentMethod?: string | null;
}): CreditEnforcementEvaluation | null {
  const { snapshot, stage } = params;
  if (!snapshot) return null;

  const dealAmount = Math.max(0, Number(params.dealAmount) || 0);
  const isCash = isCashPaymentMethod(params.paymentMethod);
  const custName = snapshot.foundCustomerName || 'ลูกค้ารายนี้';

  const addedCreditExposure = isCash ? 0 : dealAmount;
  const projectedExposure = snapshot.currentExposure + addedCreditExposure;
  const projectedRemaining = snapshot.creditLimit - projectedExposure;
  const projectedUtilizationPercent =
    snapshot.creditLimit > 0
      ? Number(((projectedExposure / snapshot.creditLimit) * 100).toFixed(1))
      : projectedExposure > 0
      ? 100
      : 0;
  const isExceedingLimit =
    snapshot.isConfigured &&
    projectedExposure > snapshot.creditLimit &&
    (dealAmount > 0 || snapshot.currentExposure > snapshot.creditLimit);
  const exceededBy = Math.max(0, projectedExposure - snapshot.creditLimit);

  // 1. Unconfigured customer -> Allowed with info badge (Rule A3)
  if (!snapshot.isConfigured) {
    return {
      allowed: true,
      blocked: false,
      isCash,
      level: 'unconfigured',
      statusBadgeLabel: 'ยังไม่ตั้งค่าวงเงิน',
      headline: 'ลูกค้ารายนี้ยังไม่ได้กำหนดวงเงินเครดิตในระบบบัญชี',
      message:
        snapshot.currentExposure > 0
          ? `สามารถดำเนินการต่อได้ตามปกติ (ปัจจุบันมียอดหนี้คงค้างในระบบ ${fmtMoney(
              snapshot.currentExposure
            )} จาก ${snapshot.activeJobCount} งาน${
              snapshot.maxOverdueDays > 0
                ? ` • เกินกำหนดสูงสุด ${snapshot.maxOverdueDays} วัน`
                : ''
            })`
          : 'สามารถออกใบเสนอราคาและเปิดงานได้ตามปกติ (ฝ่ายบัญชีสามารถกำหนดวงเงินภายหลังได้ที่หน้าตั้งค่าเครดิตลูกค้า)',
      dealAmount,
      projectedExposure,
      projectedRemaining: 0,
      projectedUtilizationPercent: 0,
      exceededBy: 0,
    };
  }

  const rawStatus = String(snapshot.creditStatus || 'ACTIVE').toUpperCase();

  // 2. Cash payment -> Always allowed even if BLOCKED / SUSPENDED / Over limit (Rule A2)
  if (isCash) {
    const wouldHaveIssue =
      rawStatus === 'BLOCKED' ||
      rawStatus === 'SUSPENDED' ||
      snapshot.currentExposure + dealAmount > snapshot.creditLimit;

    const statusReason =
      rawStatus === 'BLOCKED'
        ? 'ติดสถานะบล็อกเครดิต (BLOCKED)'
        : rawStatus === 'SUSPENDED'
        ? 'ถูกระงับเครดิตชั่วคราว (SUSPENDED)'
        : snapshot.currentExposure + dealAmount > snapshot.creditLimit
        ? 'ยอดรวมเกินวงเงินเครดิต'
        : 'อยู่ในระบบควบคุมเครดิต';

    return {
      allowed: true,
      blocked: false,
      isCash: true,
      level: wouldHaveIssue ? 'cash_bypass' : 'healthy',
      statusBadgeLabel: 'ชำระเงินสด (ไม่ใช้เครดิต)',
      headline: wouldHaveIssue
        ? `อนุญาตให้ดำเนินการได้เนื่องจากชำระเป็น "เงินสด" (${statusReason})`
        : 'ชำระเป็นเงินสด — ไม่กระทบวงเงินเครดิตลูกค้า',
      message: `วงเงินอนุมัติ ${fmtMoney(snapshot.creditLimit)} • หนี้คงค้างปัจจุบัน ${fmtMoney(
        snapshot.currentExposure
      )} • ยอดรายการนี้ชำระสดจึงไม่นำไปหักวงเงินเครดิต`,
      dealAmount,
      projectedExposure: snapshot.currentExposure,
      projectedRemaining: snapshot.creditLimit - snapshot.currentExposure,
      projectedUtilizationPercent: snapshot.utilizationPercent,
      exceededBy: 0,
    };
  }

  // 3. Configured customer using Credit / Installments (Rule A1)
  if (rawStatus === 'BLOCKED') {
    return {
      allowed: false,
      blocked: true,
      isCash: false,
      level: 'blocked',
      statusBadgeLabel: 'บล็อกเครดิต (BLOCKED)',
      headline: `ไม่อนุญาตให้ดำเนินการแบบเครดิต — ลูกค้า "${custName}" ถูกบล็อกเครดิต`,
      message: `ลูกค้าถูกฝ่ายบัญชีตั้งสถานะ "บล็อกเครดิต (BLOCKED)"${
        snapshot.notes ? ` (${snapshot.notes})` : ''
      } หากต้องการขายหรือเปิดงานให้ลูกค้ารายนี้ กรุณาเปลี่ยนวิธีชำระเงินเป็น "เงินสด" หรือติดต่อฝ่ายบัญชีเพื่อปลดล็อกที่หน้า /accounting/credit-settings`,
      dealAmount,
      projectedExposure,
      projectedRemaining,
      projectedUtilizationPercent,
      exceededBy,
    };
  }

  if (rawStatus === 'SUSPENDED') {
    if (stage === 'JOB_OPEN') {
      return {
        allowed: false,
        blocked: true,
        isCash: false,
        level: 'blocked',
        statusBadgeLabel: 'ระงับเครดิตชั่วคราว',
        headline: `บล็อกการเปิด Job / ปิด PO แบบเครดิต — ลูกค้า "${custName}" ถูกระงับเครดิตชั่วคราว`,
        message: `ลูกค้าอยู่ในสถานะ "ระงับชั่วคราว (SUSPENDED)" (หนี้คงค้าง ${fmtMoney(
          snapshot.currentExposure
        )}${
          snapshot.maxOverdueDays > 0 ? ` • เกินกำหนด ${snapshot.maxOverdueDays} วัน` : ''
        }) กรุณาเปลี่ยนวิธีชำระเงินเป็น "เงินสด" หรือติดต่อฝ่ายบัญชีเพื่ออนุมัติปลดระงับก่อนเปิดงาน`,
        dealAmount,
        projectedExposure,
        projectedRemaining,
        projectedUtilizationPercent,
        exceededBy,
      };
    }

    return {
      allowed: true,
      blocked: false,
      isCash: false,
      level: 'danger_warning',
      statusBadgeLabel: 'ระงับเครดิตชั่วคราว',
      headline: `แจ้งเตือนเครดิต: ลูกค้า "${custName}" ถูกระงับเครดิตชั่วคราว (SUSPENDED)`,
      message: `ยังสามารถบันทึกใบเสนอราคาได้ แต่ตอนปิด PO / เปิด Job ระบบจะไม่อนุญาตให้เปิดงานแบบเครดิต (ต้องชำระเป็น "เงินสด" หรือให้ฝ่ายบัญชีปลดระงับก่อน)`,
      dealAmount,
      projectedExposure,
      projectedRemaining,
      projectedUtilizationPercent,
      exceededBy,
    };
  }

  if (isExceedingLimit) {
    if (stage === 'JOB_OPEN') {
      return {
        allowed: false,
        blocked: true,
        isCash: false,
        level: 'blocked',
        statusBadgeLabel: 'เกินวงเงินเครดิต',
        headline: `บล็อกการเปิด Job / ปิด PO — ยอดรวมเกินวงเงินเครดิตอยู่ ${fmtMoney(exceededBy)}`,
        message: `หนี้คงค้างปัจจุบัน (${fmtMoney(snapshot.currentExposure)}) + ยอดงานนี้ (${fmtMoney(
          dealAmount
        )}) รวมเป็น ${fmtMoney(projectedExposure)} ซึ่งเกินวงเงินที่อนุมัติ (${fmtMoney(
          snapshot.creditLimit
        )}) อยู่ ${fmtMoney(
          exceededBy
        )} — กรุณาเปลี่ยนวิธีชำระเงินเป็น "เงินสด" หรือแจ้งฝ่ายบัญชีปรับเพิ่มวงเงินที่หน้าตั้งค่าเครดิตลูกค้า`,
        dealAmount,
        projectedExposure,
        projectedRemaining,
        projectedUtilizationPercent,
        exceededBy,
      };
    }

    return {
      allowed: true,
      blocked: false,
      isCash: false,
      level: 'danger_warning',
      statusBadgeLabel: 'เกินวงเงินเครดิต',
      headline: `แจ้งเตือน: ยอดรวมใบเสนอราคานี้จะเกินวงเงินเครดิตอยู่ ${fmtMoney(exceededBy)}`,
      message: `หนี้คงค้าง (${fmtMoney(snapshot.currentExposure)}) + ใบเสนอราคานี้ (${fmtMoney(
        dealAmount
      )}) = ${fmtMoney(projectedExposure)} จากวงเงินอนุมัติ ${fmtMoney(
        snapshot.creditLimit
      )} — สามารถออกใบเสนอราคาได้ แต่ก่อนปิด PO / เปิด Job ต้องชำระเป็นเงินสดหรือขออนุมัติขยายวงเงินกับฝ่ายบัญชี`,
      dealAmount,
      projectedExposure,
      projectedRemaining,
      projectedUtilizationPercent,
      exceededBy,
    };
  }

  if (
    rawStatus === 'WATCHLIST' ||
    projectedUtilizationPercent >= 80 ||
    snapshot.maxOverdueDays > 0
  ) {
    return {
      allowed: true,
      blocked: false,
      isCash: false,
      level: 'caution_warning',
      statusBadgeLabel:
        rawStatus === 'WATCHLIST' ? 'เฝ้าระวัง (Watchlist)' : 'ใช้วงเงินใกล้เต็ม',
      headline:
        rawStatus === 'WATCHLIST'
          ? `ลูกค้าอยู่ในกลุ่มเฝ้าระวังเครดิต (คงเหลือหลังหักรายการนี้ ${fmtMoney(
              projectedRemaining
            )})`
          : snapshot.maxOverdueDays > 0
          ? `ลูกค้ามีบิลเกินกำหนดชำระ ${snapshot.maxOverdueDays} วัน (วงเงินคงเหลือ ${fmtMoney(
              projectedRemaining
            )})`
          : `ใช้วงเงินเครดิตไปแล้ว ${projectedUtilizationPercent}% (คงเหลือ ${fmtMoney(
              projectedRemaining
            )})`,
      message: `วงเงินอนุมัติ ${fmtMoney(snapshot.creditLimit)} • หนี้คงค้าง ${fmtMoney(
        snapshot.currentExposure
      )}${dealAmount > 0 ? ` • รายการนี้ ${fmtMoney(dealAmount)}` : ''} • เครดิตเทอม ${
        snapshot.creditTermsDays
      } วัน`,
      dealAmount,
      projectedExposure,
      projectedRemaining,
      projectedUtilizationPercent,
      exceededBy: 0,
    };
  }

  return {
    allowed: true,
    blocked: false,
    isCash: false,
    level: 'healthy',
    statusBadgeLabel: `วงเงินปกติ (เครดิต ${snapshot.creditTermsDays} วัน)`,
    headline: `วงเงินเครดิตพร้อมใช้งาน — คงเหลือสุทธิ ${fmtMoney(projectedRemaining)}`,
    message: `วงเงินอนุมัติ ${fmtMoney(snapshot.creditLimit)} • หนี้คงค้างปัจจุบัน ${fmtMoney(
      snapshot.currentExposure
    )}${dealAmount > 0 ? ` • รายการนี้ ${fmtMoney(dealAmount)}` : ''}`,
    dealAmount,
    projectedExposure,
    projectedRemaining,
    projectedUtilizationPercent,
    exceededBy: 0,
  };
}
