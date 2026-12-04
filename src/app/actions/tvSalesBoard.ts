'use server';

import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { getUser } from '@/app/lib/dal';
import {
  isSalesOrMarketingManager,
  isSalesRepOrSalesManagerRole,
  matchBranch,
} from '@/app/lib/roleHelper';
import { getRecursiveSubordinateEmpIds } from '@/app/lib/subordinates';
import { calculateQuotationExpiration } from '@/utils/quotation-expiration';
import {
  DEFAULT_COMPANY_MONTHLY_SALES_TARGET,
  ensureDefaultCompanyMonthlyTargets,
} from '@/app/lib/companyTargets';
import {
  canAccessAllBranchesOnSalesTv,
  canAccessSalesTvBoard,
  formatBranchLabelTh,
  isExecutiveExcludedFromEmployeeSales,
  type SalesTvBoardData,
  type TvPipelineStageItem,
  type TvQuotationFeedItem,
  type TvSalesLeaderboardEntry,
  type TvSurveyQueueItem,
  type TvTelesalesLeaderboardEntry,
  type TvTickerEvent,
} from '@/app/lib/tvSalesTypes';

const THAI_MONTH_NAMES = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

function getBangkokTimeContext(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value || now.getFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || now.getMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value || now.getDate());

  const pad = (n: number) => String(n).padStart(2, '0');
  const todayStr = `${year}-${pad(month)}-${pad(day)}`;
  const monthStartStr = `${year}-${pad(month)}-01`;
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthEndStr = `${year}-${pad(month)}-${pad(daysInMonth)}`;

  const todayStart = new Date(`${todayStr}T00:00:00+07:00`);
  const todayEnd = new Date(`${todayStr}T23:59:59.999+07:00`);
  const monthStart = new Date(`${monthStartStr}T00:00:00+07:00`);
  const monthEnd = new Date(`${monthEndStr}T23:59:59.999+07:00`);

  const beYear = year + 543;
  const monthLabelTh = `${THAI_MONTH_NAMES[month - 1] || ''} ${beYear}`;

  return {
    year,
    month,
    day,
    daysInMonth,
    todayStr,
    todayStart,
    todayEnd,
    monthStart,
    monthEnd,
    monthLabelTh,
  };
}

function mapQuotationStatusToTvStage(
  status?: string | null
): 'ความสนใจ' | 'นัดหมาย' | 'เสนอราคา' | 'รอ PO' | 'เปิดบิลแล้ว' | 'LOST' {
  const s = (status || '').trim();
  if (!s || s === 'Pending') return 'ความสนใจ';
  if (
    s === 'หมดอายุ' ||
    s.includes('ไม่สำเร็จ') ||
    s.startsWith('ปฏิเสธ') ||
    (s.startsWith('ยกเลิก') && s !== 'ยกเลิก-Revise')
  ) {
    return 'LOST';
  }
  if (['รอติดตั้ง', 'ปิดการขาย', 'รอส่งมอบ', 'เปิดบิลแล้ว'].includes(s)) {
    return 'เปิดบิลแล้ว';
  }
  if (
    s.includes('รอจัดทำ PO') ||
    s.includes('รอปิดการขาย') ||
    s.includes('PO แล้วรอมัดจำ') ||
    s.includes('PO แล้วรอสินค้า') ||
    s.includes('PO แล้วรอเงินโอน') ||
    s.startsWith('PO')
  ) {
    return 'รอ PO';
  }
  if (
    ['เสนอราคา', 'ต่อรองราคา', 'ยกเลิก-Revise', 'อยู่ระหว่างพิจารณา / รอการตัดสินใจ'].includes(
      s
    ) ||
    s.includes('พิจารณา') ||
    s.includes('ตัดสินใจ')
  ) {
    return 'เสนอราคา';
  }
  if (s === 'นัดหมาย' || s === 'รอใบประเมินราคา') {
    return 'นัดหมาย';
  }
  return 'ความสนใจ';
}

function isDateWithin(d: Date | null | undefined, start: Date, end: Date): boolean {
  if (!d) return false;
  const t = d.getTime();
  return t >= start.getTime() && t <= end.getTime();
}

function isDealClosedInMonth(
  q: {
    status: string;
    billingDate: Date | null;
    poDate: Date | null;
    quotationDate: Date | null;
    updatedAt: Date;
  },
  monthStart: Date,
  monthEnd: Date
): boolean {
  const stage = mapQuotationStatusToTvStage(q.status);
  if (stage !== 'เปิดบิลแล้ว') return false;
  const effectiveDate = q.billingDate || q.poDate || q.quotationDate || q.updatedAt;
  return isDateWithin(effectiveDate, monthStart, monthEnd);
}

export async function getSalesTvBoardData(options?: {
  branch?: string;
}): Promise<{
  success: boolean;
  unauthorized?: boolean;
  error?: string;
  data?: SalesTvBoardData;
}> {
  try {
    const sessionUser = await getUser();
    if (!sessionUser) {
      return { success: false, unauthorized: true, error: 'กรุณาเข้าสู่ระบบก่อนเปิดบอร์ดทีวี' };
    }

    const currentUser = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      include: { employeeSale: true },
    });

    if (!currentUser || !currentUser.isActive) {
      return { success: false, unauthorized: true, error: 'ไม่พบบัญชีผู้ใช้งานที่เปิดใช้งานอยู่' };
    }

    if (!canAccessSalesTvBoard(currentUser.role, currentUser.employeeSale?.department)) {
      return {
        success: false,
        unauthorized: true,
        error:
          'บอร์ดทีวีนี้สงวนสิทธิ์เฉพาะ ฝ่ายขาย, Telesales, ผู้จัดการฝ่ายขาย, ผู้จัดการฝ่ายขายและการตลาด และผู้บริหารเท่านั้น',
      };
    }

    const now = new Date();
    const bkk = getBangkokTimeContext(now);
    await ensureDefaultCompanyMonthlyTargets(bkk.year);

    // Fetch all CRM users + HR employee metadata so we can strictly exclude all Executives (including MD / นายธีรวัฒน์ ปอกเพชร)
    const [rawAllUsers, hrEmployeesRaw] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true,
          employeeId: true,
          fullName: true,
          role: true,
          isActive: true,
          employeeSale: {
            select: {
              nickname: true,
              department: true,
              branch: true,
              teamLeader: true,
              position: true,
            },
          },
        },
        orderBy: { fullName: 'asc' },
      }),
      teraDb.employees
        .findMany({
          select: {
            emp_id: true,
            name: true,
            nickname: true,
            branch_id: true,
            departments: { select: { name: true } },
            job_positions: { select: { title: true, node_type: true } },
          },
        })
        .catch(() => []),
    ]);

    const normalizeHrKey = (raw?: string | null) =>
      (raw || '')
        .replace(/\([^)]*\)/g, '')
        .replace(/^(?:ว่าที่\s*ร\.ต\.|ว่าที่ร้อยตรี|นางสาว|น\.ส\.|นาง|นาย|คุณ|ดร\.)\s*/i, '')
        .replace(/\s+/g, '')
        .trim()
        .toLowerCase();

    const hrByEmpId = new Map<string, (typeof hrEmployeesRaw)[number]>();
    const hrByNormName = new Map<string, (typeof hrEmployeesRaw)[number]>();
    for (const emp of hrEmployeesRaw) {
      if (emp.emp_id) {
        hrByEmpId.set(emp.emp_id.trim().toUpperCase(), emp);
      }
      const nk = normalizeHrKey(emp.name);
      if (nk && !hrByNormName.has(nk)) {
        hrByNormName.set(nk, emp);
      }
    }

    const resolveHrForUser = (u: { employeeId?: string | null; fullName?: string | null }) => {
      const empKey = (u.employeeId || '').trim().toUpperCase();
      const nameKey = normalizeHrKey(u.fullName);
      return (
        (empKey ? hrByEmpId.get(empKey) : undefined) ||
        (nameKey ? hrByNormName.get(nameKey) : undefined)
      );
    };

    const isUserExecutive = (u: {
      fullName?: string | null;
      role?: string | null;
      employeeId?: string | null;
      employeeSale?: {
        position?: string | null;
        department?: string | null;
      } | null;
    }) => {
      const hr = resolveHrForUser(u);
      return isExecutiveExcludedFromEmployeeSales({
        fullName: u.fullName,
        role: u.role,
        crmPosition: u.employeeSale?.position,
        crmDepartment: u.employeeSale?.department,
        hrTitle: hr?.job_positions?.title,
        hrDepartment: hr?.departments?.name,
        hrNodeType: hr?.job_positions?.node_type,
      });
    };

    const isCurrentUserExecutive = isUserExecutive(currentUser);
    const canSelectBranch =
      canAccessAllBranchesOnSalesTv(currentUser.role) || isCurrentUserExecutive;
    const isManagerView =
      canSelectBranch || isSalesOrMarketingManager(currentUser.role);

    const isSalesOrTeleEmployee = (u: (typeof rawAllUsers)[number]) => {
      // Strictly exclude all Executives (ผู้บริหาร / กรรมการผู้จัดการ / นายธีรวัฒน์ ปอกเพชร / SUPER_ADMIN)
      if (isUserExecutive(u)) return false;

      if (isSalesRepOrSalesManagerRole(u.role)) return true;
      const r = (u.role || '').toLowerCase();
      const pos = (u.employeeSale?.position || '').toLowerCase();
      const dept = (u.employeeSale?.department || '').toLowerCase();
      if (
        ['telesale', 'เทเลเซล'].some(
          (kw) => r.includes(kw) || pos.includes(kw) || dept.includes(kw)
        )
      ) {
        return true;
      }
      return false;
    };

    const allSalesAndTeleEmployeesIncludingInactive = rawAllUsers.filter(isSalesOrTeleEmployee);
    const allSalesAndTeleUsers = allSalesAndTeleEmployeesIncludingInactive.filter(
      (u) => u.isActive !== false
    );

    // Collect distinct branches from non-executive Sales & Telesales employees
    const branchCodeMap = new Map<string, string>();
    for (const u of allSalesAndTeleUsers) {
      const hr = resolveHrForUser(u);
      const bRaw = (u.employeeSale?.branch || hr?.branch_id || '').trim();
      if (!bRaw) continue;
      const label = formatBranchLabelTh(bRaw);
      if (!Array.from(branchCodeMap.values()).includes(label)) {
        branchCodeMap.set(bRaw, label);
      }
    }
    const availableBranches = Array.from(branchCodeMap.entries())
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'th'));

    // Resolve active Sales & Telesales employees in scope (never including Executives)
    const requestedBranch = canSelectBranch ? (options?.branch || 'ALL').trim() : 'ALL';
    let scopedUsers = allSalesAndTeleUsers;
    let scopedQueryUsers = allSalesAndTeleEmployeesIncludingInactive;
    let scopeLabel = 'ทุกสาขาทั่วประเทศ (เฉพาะพนักงานขาย & เทเลเซลส์)';

    const getUserBranchRaw = (u: (typeof rawAllUsers)[number]) =>
      u.employeeSale?.branch || resolveHrForUser(u)?.branch_id || null;

    if (canSelectBranch) {
      if (requestedBranch && requestedBranch !== 'ALL') {
        scopedUsers = allSalesAndTeleUsers.filter((u) =>
          matchBranch(getUserBranchRaw(u), requestedBranch)
        );
        scopedQueryUsers = allSalesAndTeleEmployeesIncludingInactive.filter((u) =>
          matchBranch(getUserBranchRaw(u), requestedBranch)
        );
        scopeLabel = formatBranchLabelTh(requestedBranch);
      }
    } else if (isSalesOrMarketingManager(currentUser.role)) {
      const subEmpIds = currentUser.employeeId
        ? await getRecursiveSubordinateEmpIds(currentUser.employeeId, {
            includeInactive: true,
          })
        : [];
      const subSet = new Set(subEmpIds.map((e) => e.trim().toUpperCase()));
      const matchesMgrTeam = (u: (typeof rawAllUsers)[number]) =>
        u.id === currentUser.id ||
        (u.employeeId && subSet.has(u.employeeId.trim().toUpperCase())) ||
        (u.employeeSale?.teamLeader &&
          u.employeeSale.teamLeader.trim() === currentUser.fullName.trim());

      const managerTeamActive = allSalesAndTeleUsers.filter(matchesMgrTeam);
      const managerTeamAll = allSalesAndTeleEmployeesIncludingInactive.filter(matchesMgrTeam);

      scopedUsers =
        managerTeamActive.length > 0
          ? managerTeamActive
          : !isCurrentUserExecutive
          ? allSalesAndTeleUsers.filter((u) => u.id === currentUser.id)
          : [];
      scopedQueryUsers =
        managerTeamAll.length > 0 ? managerTeamAll : scopedUsers;
      scopeLabel = currentUser.employeeSale?.branch
        ? `ทีมขาย ${formatBranchLabelTh(currentUser.employeeSale.branch)}`
        : `ทีมของ ${currentUser.fullName}`;
    } else {
      // Sales Rep or Telesales opening the TV board for their branch/team room
      const myBranch = (getUserBranchRaw(currentUser) || '').trim();
      if (myBranch) {
        const peersInBranch = allSalesAndTeleUsers.filter((u) =>
          matchBranch(getUserBranchRaw(u), myBranch)
        );
        const peersInBranchAll = allSalesAndTeleEmployeesIncludingInactive.filter((u) =>
          matchBranch(getUserBranchRaw(u), myBranch)
        );
        scopedUsers = peersInBranch;
        scopedQueryUsers = peersInBranchAll;
        scopeLabel = `ทีมประจำ${formatBranchLabelTh(myBranch)}`;
      } else {
        scopedUsers = allSalesAndTeleUsers;
        scopedQueryUsers = allSalesAndTeleEmployeesIncludingInactive;
        scopeLabel = 'ทีมพนักงานฝ่ายขาย & เทเลเซลส์';
      }
    }

    const extractCleanNickname = (u: (typeof rawAllUsers)[number]): string | null => {
      const hr = resolveHrForUser(u);
      const rawNick =
        hr?.nickname?.trim() ||
        u.employeeSale?.nickname?.trim() ||
        (() => {
          const m = (u.fullName || '').match(/\(([^()]{1,24})\)\s*$/);
          if (!m) return null;
          const inner = m[1].trim();
          if (!inner || /mgr|manager|engineer|admin|พ้นสภาพ|ลาออก/i.test(inner)) return null;
          return inner;
        })();
      return rawNick && rawNick !== '-' ? rawNick : null;
    };

    const userMetaById = new Map(
      scopedUsers.map((u) => [
        u.id,
        {
          id: u.id,
          fullName: (u.fullName || '').replace(/u?undefined/gi, '').trim(),
          nickname: extractCleanNickname(u),
          branch: getUserBranchRaw(u),
          role: u.role || 'ฝ่ายขาย',
        },
      ])
    );

    const scopedUserIds = Array.from(userMetaById.keys());
    const scopedQueryUserIds = Array.from(
      new Set([...scopedUserIds, ...scopedQueryUsers.map((u) => u.id)])
    );
    const includeUnassignedGlobal = canSelectBranch && requestedBranch === 'ALL';

    // Strictly restrict all sales, quotations, telesales, and surveys to non-executive employees ONLY!
    const quotationScopeWhere = { salespersonId: { in: scopedQueryUserIds } };
    const telesalesScopeWhere = { userId: { in: scopedQueryUserIds } };
    const surveyScopeWhere = { salespersonId: { in: scopedQueryUserIds } };

    const [
      quotationsRaw,
      monthlyTargetsRaw,
      telesalesMonthRaw,
      callbacksTodayCount,
      telesalesKpisRaw,
      surveysRaw,
    ] = await Promise.all([
      prisma.quotation.findMany({
        where: quotationScopeWhere,
        select: {
          id: true,
          quotationNumber: true,
          status: true,
          subject: true,
          productType: true,
          totalAmountBeforeVat: true,
          actualClosingAmount: true,
          createdAt: true,
          updatedAt: true,
          quotationDate: true,
          poDate: true,
          billingDate: true,
          salesBranch: true,
          salespersonId: true,
          followUp1: true,
          followUp2: true,
          followUp3: true,
          followUp4: true,
          company: {
            select: {
              companyName: true,
              province: true,
            },
          },
          salesperson: {
            select: {
              id: true,
              fullName: true,
              employeeSale: {
                select: {
                  nickname: true,
                  branch: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),

      prisma.monthlyTarget.findMany({
        where: {
          month: bkk.month,
          year: bkk.year,
          OR: [{ userId: { in: scopedUserIds } }, { userId: null }],
        },
      }),

      prisma.telesale.findMany({
        where: {
          ...telesalesScopeWhere,
          OR: [
            { callDate: { gte: bkk.monthStart, lte: bkk.monthEnd } },
            { callDate: null, createdAt: { gte: bkk.monthStart, lte: bkk.monthEnd } },
          ],
        },
        select: {
          id: true,
          userId: true,
          callDate: true,
          createdAt: true,
          callOutcome: true,
          callStatus: true,
          company: {
            select: { companyName: true, province: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),

      prisma.telesale.count({
        where: {
          ...telesalesScopeWhere,
          callbackAt: { gte: bkk.todayStart, lte: bkk.todayEnd },
        },
      }),

      prisma.telesalesKPI.findMany({
        where: {
          month: bkk.month,
          year: bkk.year,
          OR: [{ userId: { in: scopedUserIds } }, { userId: null }],
        },
      }),

      prisma.siteSurvey.findMany({
        where: surveyScopeWhere,
        select: {
          id: true,
          surveyNumber: true,
          surveyDate: true,
          customerName: true,
          projectName: true,
          projectLocation: true,
          surveyorName: true,
          status: true,
          estimationStatus: true,
          createdAt: true,
          updatedAt: true,
          salespersonId: true,
          salesperson: {
            select: { id: true, fullName: true },
          },
          electricalProfile: {
            select: { gridProvider: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 80,
      }),
    ]);

    // ── 1 & 2. Process Quotations -> Pipeline Stages, Monthly Target Achievement & Today's Feed ──
    const stageTotals: Record<
      'ความสนใจ' | 'นัดหมาย' | 'เสนอราคา' | 'รอ PO' | 'เปิดบิลแล้ว',
      { count: number; amount: number }
    > = {
      ความสนใจ: { count: 0, amount: 0 },
      นัดหมาย: { count: 0, amount: 0 },
      เสนอราคา: { count: 0, amount: 0 },
      'รอ PO': { count: 0, amount: 0 },
      เปิดบิลแล้ว: { count: 0, amount: 0 },
    };

    const repStatsMap = new Map<
      string,
      {
        closedWonAmount: number;
        waitingPoAmount: number;
        wonDealsCount: number;
        waitingPoCount: number;
        quotesMonthCount: number;
        quotesTodayCount: number;
      }
    >();

    for (const uid of scopedUserIds) {
      repStatsMap.set(uid, {
        closedWonAmount: 0,
        waitingPoAmount: 0,
        wonDealsCount: 0,
        waitingPoCount: 0,
        quotesMonthCount: 0,
        quotesTodayCount: 0,
      });
    }

    const todayQuoteItems: TvQuotationFeedItem[] = [];
    const recentMonthQuoteItems: TvQuotationFeedItem[] = [];
    const recentWonDealsForTicker: {
      id: string;
      customerName: string;
      amount: number;
      repName: string;
      ts: string;
    }[] = [];

    let monthNewQuotesCount = 0;
    let todayTotalQuoteAmount = 0;

    for (const q of quotationsRaw) {
      // Skip dynamically expired open quotations
      if (q.status === 'เสนอราคา' && calculateQuotationExpiration(q, now).isExpired) {
        continue;
      }

      const stage = mapQuotationStatusToTvStage(q.status);
      const dealValue = Number(q.actualClosingAmount ?? q.totalAmountBeforeVat ?? 0) || 0;
      const openValue = Number(q.totalAmountBeforeVat ?? q.actualClosingAmount ?? 0) || 0;

      const repMeta = q.salespersonId ? userMetaById.get(q.salespersonId) : undefined;
      const repFullName =
        repMeta?.fullName ||
        (q.salesperson?.fullName || '').replace(/u?undefined/gi, '').trim() ||
        'ไม่ระบุผู้ขาย';

      if (isExecutiveExcludedFromEmployeeSales({ fullName: repFullName })) {
        continue;
      }
      const repNick = repMeta?.nickname || q.salesperson?.employeeSale?.nickname || null;
      const repBranch = repMeta?.branch || q.salesperson?.employeeSale?.branch || q.salesBranch || null;

      const createdOrQuotedDate = q.quotationDate || q.createdAt;
      const isCreatedToday =
        isDateWithin(q.createdAt, bkk.todayStart, bkk.todayEnd) ||
        isDateWithin(q.quotationDate, bkk.todayStart, bkk.todayEnd);
      const isCreatedThisMonth =
        isDateWithin(createdOrQuotedDate, bkk.monthStart, bkk.monthEnd) ||
        isDateWithin(q.createdAt, bkk.monthStart, bkk.monthEnd);

      // Count newly issued real quotations (has quotationNumber or moved beyond raw Interest)
      const isRealQuotation = Boolean(q.quotationNumber) || stage === 'เสนอราคา' || stage === 'รอ PO' || stage === 'เปิดบิลแล้ว';

      if (isRealQuotation && isCreatedThisMonth) {
        monthNewQuotesCount += 1;
        if (q.salespersonId && repStatsMap.has(q.salespersonId)) {
          repStatsMap.get(q.salespersonId)!.quotesMonthCount += 1;
        }
      }

      if (isRealQuotation && isCreatedToday) {
        todayTotalQuoteAmount += openValue;
        if (q.salespersonId && repStatsMap.has(q.salespersonId)) {
          repStatsMap.get(q.salespersonId)!.quotesTodayCount += 1;
        }
        todayQuoteItems.push({
          id: q.id,
          quotationNumber: q.quotationNumber || 'ร่างใบเสนอราคา',
          customerName: q.company?.companyName || '-',
          province: q.company?.province || '-',
          subject: q.subject || q.productType || 'ใบเสนอราคา',
          amount: openValue,
          status: q.status,
          salespersonName: repFullName,
          salespersonNickname: repNick,
          branch: repBranch ? formatBranchLabelTh(repBranch) : null,
          createdAtIso: q.createdAt.toISOString(),
          isToday: true,
        });
      } else if (isRealQuotation && isCreatedThisMonth && recentMonthQuoteItems.length < 8) {
        recentMonthQuoteItems.push({
          id: q.id,
          quotationNumber: q.quotationNumber || 'QT',
          customerName: q.company?.companyName || '-',
          province: q.company?.province || '-',
          subject: q.subject || q.productType || 'ใบเสนอราคา',
          amount: openValue,
          status: q.status,
          salespersonName: repFullName,
          salespersonNickname: repNick,
          branch: repBranch ? formatBranchLabelTh(repBranch) : null,
          createdAtIso: q.createdAt.toISOString(),
          isToday: false,
        });
      }

      if (stage === 'LOST') continue;

      if (stage === 'เปิดบิลแล้ว') {
        if (isDealClosedInMonth(q, bkk.monthStart, bkk.monthEnd)) {
          stageTotals['เปิดบิลแล้ว'].count += 1;
          stageTotals['เปิดบิลแล้ว'].amount += dealValue;

          if (q.salespersonId && repStatsMap.has(q.salespersonId)) {
            const st = repStatsMap.get(q.salespersonId)!;
            st.closedWonAmount += dealValue;
            st.wonDealsCount += 1;
          }

          if (recentWonDealsForTicker.length < 5) {
            const closeTs = (
              q.billingDate ||
              q.poDate ||
              q.updatedAt ||
              q.createdAt
            ).toISOString();
            recentWonDealsForTicker.push({
              id: q.id,
              customerName: q.company?.companyName || '-',
              amount: dealValue,
              repName: repNick ? `${repFullName} (${repNick})` : repFullName,
              ts: closeTs,
            });
          }
        }
      } else {
        // Active open pipeline stages 1..4
        stageTotals[stage].count += 1;
        stageTotals[stage].amount += openValue;

        if (stage === 'รอ PO' && q.salespersonId && repStatsMap.has(q.salespersonId)) {
          const st = repStatsMap.get(q.salespersonId)!;
          st.waitingPoAmount += openValue;
          st.waitingPoCount += 1;
        }
      }
    }

    const totalAllStagesAmount =
      stageTotals['ความสนใจ'].amount +
      stageTotals['นัดหมาย'].amount +
      stageTotals['เสนอราคา'].amount +
      stageTotals['รอ PO'].amount +
      stageTotals['เปิดบิลแล้ว'].amount;

    const totalAllStagesCount =
      stageTotals['ความสนใจ'].count +
      stageTotals['นัดหมาย'].count +
      stageTotals['เสนอราคา'].count +
      stageTotals['รอ PO'].count +
      stageTotals['เปิดบิลแล้ว'].count;

    const makeStageItem = (
      id: TvPipelineStageItem['id'],
      label: string,
      subLabel: string,
      colorHex: string
    ): TvPipelineStageItem => {
      const bucket = stageTotals[id];
      const sharePercent =
        totalAllStagesAmount > 0
          ? Math.round((bucket.amount / totalAllStagesAmount) * 100)
          : totalAllStagesCount > 0
          ? Math.round((bucket.count / totalAllStagesCount) * 100)
          : 0;
      return {
        id,
        label,
        subLabel,
        count: bucket.count,
        amount: bucket.amount,
        sharePercent,
        colorHex,
      };
    };

    const pipelineStages: TvPipelineStageItem[] = [
      makeStageItem('ความสนใจ', '1. ความสนใจ', 'Interest / Lead', '#0ea5e9'),
      makeStageItem('นัดหมาย', '2. นัดหมาย', 'Appointment / Survey', '#f59e0b'),
      makeStageItem('เสนอราคา', '3. เสนอราคา', 'Negotiation', '#ef4444'),
      makeStageItem('รอ PO', '4. รอ PO', 'Waiting for PO', '#8b5cf6'),
      makeStageItem('เปิดบิลแล้ว', '5. ปิดการขาย (เดือนนี้)', 'Closed Won MTD', '#10b981'),
    ];

    // ── Monthly Target Calculation (Company Monthly Target = 120,000,000 THB / month) ──
    const targetByUserId = new Map<string, number>();
    let globalFallbackTarget = 0;
    for (const t of monthlyTargetsRaw) {
      if (t.userId) {
        targetByUserId.set(t.userId, (targetByUserId.get(t.userId) || 0) + (t.amount || 0));
      } else {
        globalFallbackTarget += t.amount || 0;
      }
    }

    const companyMonthlyTarget =
      globalFallbackTarget > 0 ? globalFallbackTarget : DEFAULT_COMPANY_MONTHLY_SALES_TARGET;

    const scopedUsersTargetSum = scopedUserIds.reduce(
      (sum, uid) => sum + (targetByUserId.get(uid) || 0),
      0
    );

    const isCompanyWideTeamScope =
      includeUnassignedGlobal || scopedUsers.length === allSalesAndTeleUsers.length;

    const targetAmount = isCompanyWideTeamScope
      ? Math.max(companyMonthlyTarget, scopedUsersTargetSum)
      : scopedUsersTargetSum > 0
      ? scopedUsersTargetSum
      : companyMonthlyTarget;

    const closedWonAmount = stageTotals['เปิดบิลแล้ว'].amount;
    const closedWonCount = stageTotals['เปิดบิลแล้ว'].count;
    const waitingPoAmount = stageTotals['รอ PO'].amount;
    const waitingPoCount = stageTotals['รอ PO'].count;
    const activePipelineAmount =
      stageTotals['ความสนใจ'].amount +
      stageTotals['นัดหมาย'].amount +
      stageTotals['เสนอราคา'].amount +
      stageTotals['รอ PO'].amount;
    const activePipelineCount =
      stageTotals['ความสนใจ'].count +
      stageTotals['นัดหมาย'].count +
      stageTotals['เสนอราคา'].count +
      stageTotals['รอ PO'].count;

    const achievementPercent =
      targetAmount > 0 ? Number(((closedWonAmount / targetAmount) * 100).toFixed(1)) : 0;
    const projectedPercent =
      targetAmount > 0
        ? Number((((closedWonAmount + waitingPoAmount) / targetAmount) * 100).toFixed(1))
        : 0;
    const remainingToTarget = Math.max(0, targetAmount - closedWonAmount);
    const timeProgressPercent = Math.round((bkk.day / bkk.daysInMonth) * 100);

    // ── 3. Process Telesales Pulse & Leaderboard ──
    const defaultTeamKpi = telesalesKpisRaw.find((k) => k.userId === null);
    const kpiByUserId = new Map(
      telesalesKpisRaw.filter((k) => Boolean(k.userId)).map((k) => [k.userId!, k])
    );

    const teleStatsMap = new Map<
      string,
      {
        callsToday: number;
        callsMonth: number;
        interestedToday: number;
        interestedMonth: number;
      }
    >();

    let callsTodayTotal = 0;
    let interestedTodayTotal = 0;
    let interestedMonthTotal = 0;
    const recentTeleWins: { id: string; companyName: string; repName: string; ts: string }[] = [];

    for (const c of telesalesMonthRaw) {
      const effDate = c.callDate || c.createdAt;
      const isToday = isDateWithin(effDate, bkk.todayStart, bkk.todayEnd);
      const isInterested =
        c.callOutcome === 'สนใจ' || c.callOutcome === 'นัดหมายสำเร็จ';

      if (isToday) {
        callsTodayTotal += 1;
        if (isInterested) interestedTodayTotal += 1;
      }
      if (isInterested) interestedMonthTotal += 1;

      if (c.userId) {
        const cur = teleStatsMap.get(c.userId) || {
          callsToday: 0,
          callsMonth: 0,
          interestedToday: 0,
          interestedMonth: 0,
        };
        cur.callsMonth += 1;
        if (isToday) cur.callsToday += 1;
        if (isInterested) {
          cur.interestedMonth += 1;
          if (isToday) cur.interestedToday += 1;
        }
        teleStatsMap.set(c.userId, cur);

        if (isInterested && recentTeleWins.length < 4) {
          const uMeta = userMetaById.get(c.userId);
          recentTeleWins.push({
            id: c.id,
            companyName: c.company?.companyName || 'ลูกค้าใหม่',
            repName: uMeta?.nickname
              ? `${uMeta.fullName} (${uMeta.nickname})`
              : uMeta?.fullName || 'Telesales',
            ts: effDate.toISOString(),
          });
        }
      }
    }

    // Compute total monthly call goal across active telesales callers
    const activeTeleUserIds = scopedUserIds.filter((uid) => {
      const meta = userMetaById.get(uid);
      const r = (meta?.role || '').toLowerCase();
      const hasCalls = (teleStatsMap.get(uid)?.callsMonth || 0) > 0;
      return hasCalls || r.includes('telesale') || r.includes('เทเลเซล');
    });

    const totalMonthlyCallGoal =
      activeTeleUserIds.reduce((sum, uid) => {
        const uk = kpiByUserId.get(uid);
        return sum + (uk?.monthlyCallGoal ?? defaultTeamKpi?.monthlyCallGoal ?? 1200);
      }, 0) || (defaultTeamKpi?.monthlyCallGoal ?? 1200);

    const callGoalPercent =
      totalMonthlyCallGoal > 0
        ? Math.round((telesalesMonthRaw.length / totalMonthlyCallGoal) * 100)
        : 0;

    // ── 4. Process Site Survey Queue ──
    let todayScheduledSurveys = 0;
    let pendingActiveSurveys = 0;
    let waitingEstimationCount = 0;
    let completedMonthSurveys = 0;

    const surveyItemsMapped: TvSurveyQueueItem[] = surveysRaw.map((sv) => {
      const isSvToday = sv.surveyDate
        ? isDateWithin(sv.surveyDate, bkk.todayStart, bkk.todayEnd)
        : false;
      const st = (sv.status || 'Draft').trim();
      const est = (sv.estimationStatus || '').trim();
      const isCompleted = st === 'Completed' || st === 'เสร็จสิ้น';
      const isCancelled = st === 'Cancelled' || st === 'ยกเลิก';

      if (isSvToday && !isCancelled) todayScheduledSurveys += 1;
      if (!isCompleted && !isCancelled) pendingActiveSurveys += 1;
      if (est === 'Pending' || est === 'Requested' || st === 'Submitted') {
        waitingEstimationCount += 1;
      }
      if (isCompleted && isDateWithin(sv.updatedAt, bkk.monthStart, bkk.monthEnd)) {
        completedMonthSurveys += 1;
      }

      const spMeta = sv.salespersonId ? userMetaById.get(sv.salespersonId) : undefined;
      const spName = spMeta
        ? spMeta.nickname
          ? `${spMeta.fullName} (${spMeta.nickname})`
          : spMeta.fullName
        : sv.salesperson?.fullName || '-';

      return {
        id: sv.id,
        surveyNumber: sv.surveyNumber || 'SV',
        customerName: sv.customerName || '-',
        projectName: sv.projectName || '-',
        location: sv.projectLocation || '-',
        gridProvider: sv.electricalProfile?.gridProvider || null,
        surveyDateIso: sv.surveyDate ? sv.surveyDate.toISOString() : null,
        status: st,
        estimationStatus: est || null,
        salespersonName: spName,
        surveyorName: sv.surveyorName || null,
        isToday: isSvToday,
      };
    });

    // Prioritize: Today's scheduled surveys -> Pending/In-Progress surveys -> Most recent
    const sortedSurveyQueue = surveyItemsMapped
      .filter((s) => s.status !== 'Cancelled' && s.status !== 'ยกเลิก')
      .sort((a, b) => {
        if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
        const aDone = a.status === 'Completed' ? 1 : 0;
        const bDone = b.status === 'Completed' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const aTime = a.surveyDateIso ? new Date(a.surveyDateIso).getTime() : 0;
        const bTime = b.surveyDateIso ? new Date(b.surveyDateIso).getTime() : 0;
        return bTime - aTime;
      })
      .slice(0, 10);

    // ── 5. Build Sales Leaderboard & Telesales Leaderboard ──
    const salesLeaderboard: TvSalesLeaderboardEntry[] = scopedUserIds
      .map((uid) => {
        const meta = userMetaById.get(uid)!;
        const st = repStatsMap.get(uid)!;
        const target = targetByUserId.get(uid) || 0;
        const pct = target > 0 ? Number(((st.closedWonAmount / target) * 100).toFixed(1)) : 0;
        return {
          userId: uid,
          fullName: meta.fullName,
          nickname: meta.nickname,
          branch: meta.branch ? formatBranchLabelTh(meta.branch) : null,
          roleLabel: meta.role,
          targetAmount: target,
          closedWonAmount: st.closedWonAmount,
          waitingPoAmount: st.waitingPoAmount,
          targetPercent: pct,
          wonDealsCount: st.wonDealsCount,
          waitingPoCount: st.waitingPoCount,
          quotesMonthCount: st.quotesMonthCount,
          quotesTodayCount: st.quotesTodayCount,
        };
      })
      .filter(
        (row) =>
          row.closedWonAmount > 0 ||
          row.waitingPoAmount > 0 ||
          row.quotesMonthCount > 0 ||
          row.targetAmount > 0
      )
      .sort((a, b) => {
        if (b.closedWonAmount !== a.closedWonAmount) {
          return b.closedWonAmount - a.closedWonAmount;
        }
        if (b.waitingPoAmount !== a.waitingPoAmount) {
          return b.waitingPoAmount - a.waitingPoAmount;
        }
        return b.quotesMonthCount - a.quotesMonthCount;
      })
      .slice(0, 10);

    const telesalesLeaderboard: TvTelesalesLeaderboardEntry[] = activeTeleUserIds
      .map((uid) => {
        const meta = userMetaById.get(uid)!;
        const ts = teleStatsMap.get(uid) || {
          callsToday: 0,
          callsMonth: 0,
          interestedToday: 0,
          interestedMonth: 0,
        };
        const uk = kpiByUserId.get(uid);
        const monthlyGoal = uk?.monthlyCallGoal ?? defaultTeamKpi?.monthlyCallGoal ?? 1200;
        const apptGoal = uk?.appointmentGoal ?? defaultTeamKpi?.appointmentGoal ?? 20;
        const pct = monthlyGoal > 0 ? Math.round((ts.callsMonth / monthlyGoal) * 100) : 0;
        return {
          userId: uid,
          fullName: meta.fullName,
          nickname: meta.nickname,
          branch: meta.branch ? formatBranchLabelTh(meta.branch) : null,
          callsToday: ts.callsToday,
          callsMonth: ts.callsMonth,
          monthlyCallGoal: monthlyGoal,
          callGoalPercent: pct,
          interestedToday: ts.interestedToday,
          interestedMonth: ts.interestedMonth,
          appointmentGoal: apptGoal,
        };
      })
      .sort((a, b) => {
        if (b.interestedMonth !== a.interestedMonth) {
          return b.interestedMonth - a.interestedMonth;
        }
        if (b.callsToday !== a.callsToday) {
          return b.callsToday - a.callsToday;
        }
        return b.callsMonth - a.callsMonth;
      })
      .slice(0, 10);

    // ── 6. Build Live Bottom Ticker Events ──
    const tickerEvents: TvTickerEvent[] = [];

    for (const w of recentWonDealsForTicker.slice(0, 4)) {
      tickerEvents.push({
        id: `won-${w.id}`,
        category: 'WON',
        badge: 'ปิดการขายสำเร็จ',
        text: `${w.customerName} • ดูแลโดย ${w.repName}`,
        timestampIso: w.ts,
      });
    }

    for (const q of todayQuoteItems.slice(0, 4)) {
      const who = q.salespersonNickname
        ? `${q.salespersonName} (${q.salespersonNickname})`
        : q.salespersonName;
      tickerEvents.push({
        id: `qt-${q.id}`,
        category: 'QUOTE',
        badge: 'ใบเสนอราคาใหม่วันนี้',
        text: `${q.quotationNumber} • ${q.customerName} (${q.subject}) โดย ${who}`,
        timestampIso: q.createdAtIso,
      });
    }

    for (const sv of sortedSurveyQueue.slice(0, 3)) {
      tickerEvents.push({
        id: `sv-${sv.id}`,
        category: 'SURVEY',
        badge: sv.isToday ? 'สำรวจหน้างานวันนี้' : 'คิวสำรวจหน้างาน',
        text: `${sv.surveyNumber} • ${sv.customerName} (${sv.projectName}) • ${sv.salespersonName}`,
        timestampIso: sv.surveyDateIso || now.toISOString(),
      });
    }

    for (const tw of recentTeleWins.slice(0, 3)) {
      tickerEvents.push({
        id: `tele-${tw.id}`,
        category: 'TELESALES',
        badge: 'เทเลเซลส์นัดหมาย/สนใจ',
        text: `${tw.companyName} • ติดตามโดย ${tw.repName}`,
        timestampIso: tw.ts,
      });
    }

    const displayQuoteItems =
      todayQuoteItems.length > 0
        ? todayQuoteItems.slice(0, 12)
        : recentMonthQuoteItems.slice(0, 8);

    return {
      success: true,
      data: {
        generatedAtIso: now.toISOString(),
        monthLabelTh: bkk.monthLabelTh,
        scopeLabel,
        selectedBranch: requestedBranch,
        availableBranches,
        canSelectBranch,
        isManagerView,
        targetSummary: {
          targetAmount,
          closedWonAmount,
          closedWonCount,
          waitingPoAmount,
          waitingPoCount,
          activePipelineAmount,
          activePipelineCount,
          achievementPercent,
          projectedPercent,
          remainingToTarget,
          daysElapsedInMonth: bkk.day,
          daysTotalInMonth: bkk.daysInMonth,
          timeProgressPercent,
        },
        telesalesPulse: {
          callsToday: callsTodayTotal,
          interestedToday: interestedTodayTotal,
          callbacksToday: callbacksTodayCount,
          callsMonth: telesalesMonthRaw.length,
          interestedMonth: interestedMonthTotal,
          monthlyCallGoal: totalMonthlyCallGoal,
          callGoalPercent,
        },
        pipelineStages,
        quotationsToday: {
          todayCount: todayQuoteItems.length,
          todayTotalAmount: todayTotalQuoteAmount,
          monthNewCount: monthNewQuotesCount,
          items: displayQuoteItems,
        },
        surveyQueue: {
          todayScheduledCount: todayScheduledSurveys,
          pendingActiveCount: pendingActiveSurveys,
          waitingEstimationCount,
          completedMonthCount: completedMonthSurveys,
          items: sortedSurveyQueue,
        },
        salesLeaderboard,
        telesalesLeaderboard,
        tickerEvents,
      },
    };
  } catch (err: unknown) {
    console.error('[getSalesTvBoardData] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลบอร์ดทีวีฝ่ายขายได้',
    };
  }
}
