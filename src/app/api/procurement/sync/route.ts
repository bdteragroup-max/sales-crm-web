import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '@/app/lib/db';
import { sendPushToUser } from '@/app/lib/pushNotification';
import { isRetroactivePO, getRetroactiveReceivedBy } from '@/app/lib/poHelper';
import { syncSupplierPaymentsForPO } from '@/app/actions/supplierPayment';
import { normalizePOPaymentAmounts } from '@/app/lib/supplierPaymentUtils';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ALLOW_ROW_NO_REMATCH = false;

const MAX_ROWS_PER_REQUEST = 500;

/* ========== AUTH ========== */
function secretMatches(provided: string | null): boolean {
  const expected = process.env.SYNC_SECRET;
  if (!expected || !provided) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/* ========== ตัวช่วยอ่าน payload ========== */
function normKey(k: string): string {
  return String(k).toLowerCase().replace(/[\s\-_]/g, '');
}

function isBlank(v: any): boolean {
  // null = "ชีตเว้นว่าง" = ไม่แก้ฟิลด์นี้ (ของเดิมเช็คแต่ undefined กับ ''
  // ทำให้ null ถูกคืนออกไปเลย แล้ว alias ตัวถัดไปไม่ได้ถูกลอง)
  return v === undefined || v === null || v === '' ||
    (typeof v === 'string' && v.trim() === '');
}

type Reader = {
  read: (keys: string[], fuzzy?: string[]) => any;
  rowNumber: number | undefined;
};

function makeReader(payload: any): Reader {
  const map = new Map<string, any>();
  for (const [k, v] of Object.entries(payload)) {
    if (!k || k === 'type' || k === '__row') continue;
    map.set(normKey(k), v);
  }

  return {
    rowNumber: typeof payload.__row === 'number' ? payload.__row : undefined,

    read(keys: string[], fuzzy: string[] = []) {
      for (const key of keys) {
        const v = map.get(normKey(key));
        if (!isBlank(v)) return typeof v === 'string' ? v.trim() : v;
      }
      // fallback แบบ substring — ฝั่ง Apps Script จับคอลัมน์ด้วย substring
      // (เช่น indexOf("จัดส่ง")) ถ้า server จับแบบ exact เท่านั้น header จริง
      // อย่าง "วันที่จัดส่ง" จะหาไม่เจอทั้งที่ค่าถูกส่งมาแล้ว
      for (const frag of fuzzy) {
        const nf = normKey(frag);
        for (const [k, v] of map) {
          if (k.includes(nf) && !isBlank(v)) {
            return typeof v === 'string' ? v.trim() : v;
          }
        }
      }
      return undefined;
    },
  };
}

function cleanDocNo(raw: any): string {
  return String(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toUpperCase();
}

/* ========== ตัวเลข ========== */
function parseNumber(val: any, totalAmountContext?: number): number | undefined {
  if (isBlank(val)) return undefined;
  if (typeof val === 'number') return isNaN(val) ? undefined : val;

  let s = String(val).trim();

  // เลขบัญชี "xxx-x-xxxxx-x" หรือเบอร์โทร "xxx-xxx-xxxx" ไม่ใช่ยอดเงิน
  if (/^\d{3}[-\s]\d{1}[-\s]\d{5}[-\s]\d{1}$/.test(s) ||
    /^\d{3}[-\s]\d{3}[-\s]\d{4}$/.test(s)) {
    return undefined;
  }

  // 1. ตรวจจับรูปแบบข้อความที่มีเครื่องหมาย = หรือวงเล็บยอดเงิน เช่น "30% = 7,957.91" หรือ "70% = 18,568.46"
  const eqMatch = s.match(/=\s*([0-9,]+(?:\.[0-9]+)?)/);
  if (eqMatch) {
    const n = parseFloat(eqMatch[1].replace(/,/g, ''));
    if (!isNaN(n)) return n;
  }

  // 2. ตรวจจับรูปแบบมีวงเล็บยอดเงิน เช่น "30% (7,957.91)"
  const parenMatch = s.match(/\((?:฿|\s)*([0-9,]+(?:\.[0-9]+)?)\)/);
  if (parenMatch) {
    const n = parseFloat(parenMatch[1].replace(/,/g, ''));
    if (!isNaN(n)) return n;
  }

  // 3. ตรวจจับรูปแบบเปอร์เซ็นต์ตามด้วยยอดเงิน เช่น "30% 7,957.91" หรือ "30% : 7,957.91"
  const pctWithAmtMatch = s.match(/(\d+(?:\.\d+)?)\s*%\s*(?:[=:–-]\s*)?(?:฿\s*)?([0-9,]+(?:\.[0-9]+)?)/);
  if (pctWithAmtMatch) {
    const n = parseFloat(pctWithAmtMatch[2].replace(/,/g, ''));
    if (!isNaN(n)) return n;
  }

  s = s.replace(/^(?:🧾?\s*(?:ยอด|มัดจำ|ส่วนที่เหลือ|คงเหลือ)(?:\s*รวม)?\s*[:：]?\s*)/i, '');
  s = s.replace(/\s*(?:หัก\s*\d+%?|[-–]\s*\d+%(?:\s*=\s*[\d,.]+)?).*$/i, '').trim();

  // 4. กรณีระบุเฉพาะเปอร์เซ็นต์โดดๆ เช่น "30%" หรือ "30" ถ้ามี context ของยอดรวม PO
  const onlyPctMatch = s.match(/^(\d+(?:\.\d+)?)\s*%?$/);
  if (onlyPctMatch && totalAmountContext && totalAmountContext > 1000) {
    const pct = parseFloat(onlyPctMatch[1]);
    if (pct > 0 && pct <= 100) {
      return Math.round(totalAmountContext * (pct / 100) * 100) / 100;
    }
  }

  // จัดการกรณีพิมพ์จุดแทนจุลภาค เช่น "34.935.50" -> "34935.50"
  let cleaned = s.replace(/,/g, '').replace(/^[^\d.]*/, '');
  const dotCount = (cleaned.match(/\./g) || []).length;
  if (dotCount > 1) {
    const lastDotIdx = cleaned.lastIndexOf('.');
    const integerPart = cleaned.substring(0, lastDotIdx).replace(/\./g, '');
    const decimalPart = cleaned.substring(lastDotIdx + 1);
    cleaned = integerPart + '.' + decimalPart;
  }

  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? undefined : parsed;
}

/* ========== วันที่ ==========
   คำนวณด้วย UTC method ทั้งหมด ผลลัพธ์จะเหมือนกันไม่ว่า server จะตั้ง TZ อะไร */

/** ตรึงเที่ยงคืนตามเวลาไทย (UTC+7) */
function createThaiDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d, -7, 0, 0, 0));
}

function fixDate(d: Date): Date {
  const y = d.getUTCFullYear();
  if (y >= 1950 && y <= 1999) {
    // Sheets ตีความ '69' เป็น 1969 แต่ผู้ใช้หมายถึง พ.ศ. 2569 → 2026
    const out = new Date(d.getTime());
    out.setUTCFullYear(y + 57);
    return out;
  }
  if (y > 2500) {
    const out = new Date(d.getTime());
    out.setUTCFullYear(y - 543);
    return out;
  }
  return d;
}

function twoDigitYearToGregorian(yy: number): number {
  return yy >= 50 ? 2500 + yy - 543 : 2000 + yy;
}

const THAI_MONTHS: [string[], number][] = [
  [['ม.ค.', 'มกราคม'], 0],
  [['ก.พ.', 'กุมภาพันธ์'], 1],
  [['มี.ค.', 'มีนาคม'], 2],
  [['เม.ย.', 'เมษายน'], 3],
  [['พ.ค.', 'พฤษภาคม'], 4],
  [['มิ.ย.', 'มิถุนายน'], 5],
  [['ก.ค.', 'กรกฎาคม'], 6],
  [['ส.ค.', 'สิงหาคม'], 7],
  [['ก.ย.', 'กันยายน'], 8],
  [['ต.ค.', 'ตุลาคม'], 9],
  [['พ.ย.', 'พฤศจิกายน'], 10],
  [['ธ.ค.', 'ธันวาคม'], 11],
];

function isSensibleYear(d: Date | undefined): boolean {
  if (!d || isNaN(d.getTime())) return false;
  const y = d.getUTCFullYear();
  return y >= 2024 && y <= 2035;
}

function parseDateStr(str: any, baseDate?: Date): Date | undefined {
  const d = rawParseDateStr(str, baseDate);
  if (!d) return undefined;
  const fixed = fixDate(d);
  return isSensibleYear(fixed) ? fixed : undefined;
}

function rawParseDateStr(str: any, baseDate?: Date): Date | undefined {
  if (isBlank(str)) return undefined;
  if (str instanceof Date) return new Date(str.getTime());

  const s = String(str).trim();

  // ปฏิเสธข้อความที่เป็นขนาด สเปก หรือมิติสินค้า เช่น "ขนาด 1/4"", "1/2 นิ้ว", "1/4 mm"
  if (/(?:ขนาด|size|[\"”'’]\s*$|\d+[\/\-]\d+[\"”'’]|\b(?:นิ้ว|มม|cm|mm)\b)/i.test(s)) {
    return undefined;
  }

  // 1. ISO ที่ Apps Script ส่งมาเมื่อเซลล์มีเวลาติดมาด้วย
  if (s.includes('T') && s.endsWith('Z')) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d;
  }

  // 2. yyyy-MM-dd (รูปแบบหลักที่ Apps Script ส่งมา อาจมีเวลาตามหลัง)
  const isoMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    if (m >= 0 && m <= 11 && d >= 1 && d <= 31) return createThaiDate(y, m, d);
  }

  // 3. dd/MM/yyyy หรือ dd-MM-yy (ไทยใช้วัน/เดือน/ปีเสมอ ไม่ว่าจะติดเวลามาหรือไม่ เช่น "02/08/2026 00:00:00" หรือ "2/8/2026 13:45:29")
  // ต้องตรวจจับก่อน new Date() ป้องกัน V8 ตีความเป็น US format (MM/DD/YYYY)
  const dmRegex = /(\d{1,2})\s*([\/\-])\s*(\d{1,2})\s*\2\s*(\d{2,4})/g;
  let match: RegExpExecArray | null;
  while ((match = dmRegex.exec(s)) !== null) {
    const d = parseInt(match[1], 10);
    const m = parseInt(match[3], 10) - 1;
    const yStr = match[4];

    if (d >= 1 && d <= 31 && m >= 0 && m <= 11 && yStr) {
      const raw = parseInt(yStr, 10);
      const y = raw < 100 ? twoDigitYearToGregorian(raw) : raw;
      return createThaiDate(y, m, d);
    }
  }

  // 4. Lead time ในรูปแบบ "...วัน" หรือ "...สัปดาห์" (ต้องเช็คก่อนไทยย่อ)
  const leadTimeMatch = s.match(/(?:ผลิต|ล่วงหน้า|จัดส่ง|ภายใน)?\s*(\d+)(?:\s*[-–\/]\s*(\d+))?\s*(?:วัน|สัปดาห์|สัปดาห|week|weeks|day|days)/i);
  if (leadTimeMatch) {
    const d1 = parseInt(leadTimeMatch[1], 10);
    const d2 = leadTimeMatch[2] ? parseInt(leadTimeMatch[2], 10) : d1;
    let days = Math.max(d1, d2);
    if (/สัปดาห์|week/i.test(leadTimeMatch[0])) {
      days *= 7;
    }
    if (days > 0 && days <= 180) {
      const base = baseDate ? new Date(baseDate.getTime()) : new Date();
      base.setDate(base.getDate() + days);
      base.setHours(23, 59, 59, 999);
      return base;
    }
  }

  // 7. เดือนภาษาไทย เช่น "1-3 ก.ค. 69" หรือ "8 ก.ย."
  const monthAlt = THAI_MONTHS.flatMap(([names]) => names)
    .join('|')
    .replace(/\./g, '\\.');
  const thaiRegex = new RegExp(`(\\d{1,2})\\s*(${monthAlt})\\s*(\\d{2,4})?`, 'g');
  while ((match = thaiRegex.exec(s)) !== null) {
    const d = parseInt(match[1], 10);
    const monthStr = match[2];
    const yStr = match[3];

    const found = THAI_MONTHS.find(([names]) => names.some(n => monthStr.includes(n)));
    if (found && d >= 1 && d <= 31) {
      let y = baseDate ? baseDate.getUTCFullYear() : new Date().getUTCFullYear();
      if (yStr) {
        const raw = parseInt(yStr, 10);
        y = raw < 100 ? twoDigitYearToGregorian(raw) : raw;
      }
      return createThaiDate(y, found[1], d);
    }
  }

  const fallback = new Date(s);
  if (!isNaN(fallback.getTime())) return fallback;

  return undefined;
}

/** ดึงวันที่จริงจากรูปแบบเลขเอกสาร PR69-E0104 / PO69-E0104 */
function dateFromDocNumber(docNo: string, prefix: 'PR' | 'PO'): Date | undefined {
  const m = docNo.match(new RegExp(`^${prefix}(\\d{2})-[EPG](\\d{2})(\\d{2})`));
  if (!m) return undefined;
  const yy = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const dd = parseInt(m[3], 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return undefined;
  const d = createThaiDate(twoDigitYearToGregorian(yy), mm - 1, dd);
  const fixed = fixDate(d);
  return isSensibleYear(fixed) ? fixed : undefined;
}

/* ========== เขียนเฉพาะที่เปลี่ยน ==========
   full sync ทุก 15 นาทีของเดิม update ทุกแถวเสมอ ทำให้ updatedAt ขยับ
   และ hook/รายงานของแผนกอื่นเห็นเป็นการแก้ไขใหม่ตลอด */

function toComparable(v: any): any {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && typeof (v as any).toNumber === 'function') {
    return (v as any).toNumber();   // Prisma Decimal
  }
  if (typeof v === 'string') return v.trim();
  return v;
}

/** คืนเฉพาะฟิลด์ที่ค่าต่างจากใน DB — ข้าม undefined (= ชีตว่าง = ไม่แก้) */
function pickChanged<T extends Record<string, any>>(existing: any, data: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (toComparable(existing?.[k]) !== toComparable(v)) {
      (out as any)[k] = v;
    }
  }
  return out;
}

/* ========== แจ้งเตือน (รวมเป็นครั้งเดียวต่อ request) ========== */
type NewDoc = { type: 'PR' | 'PO'; number: string };

async function notifyNewDocs(docs: NewDoc[]) {
  if (docs.length === 0) return;
  try {
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          { role: { contains: 'จัดซื้อ', mode: 'insensitive' } },
          { role: { contains: 'procurement', mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });
    if (users.length === 0) return;

    const title = docs.length === 1
      ? `มี ${docs[0].type} ใหม่เข้าสู่ระบบ`
      : `มีเอกสารจัดซื้อใหม่ ${docs.length} รายการ`;

    const shown = docs.slice(0, 5).map(d => d.number).join(', ');
    const body = docs.length <= 5
      ? shown
      : `${shown} และอีก ${docs.length - 5} รายการ`;

    // ยิงรวมครั้งเดียว ไม่ใช่แถวละ push — กันมือถือทีมจัดซื้อเด้งรัวตอน backfill
    await Promise.allSettled(
      users.map(u =>
        sendPushToUser(u.id, {
          title,
          body,
          url: '/admin/procurement/dashboard',
          category: 'PROCUREMENT_NEW_ENTRY',
        })
      )
    );
  } catch (e) {
    console.error('Failed to notify procurement:', e);
  }
}

/* ========== ผลลัพธ์ต่อแถว ========== */
type RowResult = {
  ok: boolean;
  row?: number;
  key?: string;
  action?: 'created' | 'updated' | 'unchanged';
  error?: string;
};

type SyncContext = {
  syncedPrs: Set<string>;
  poMap: Map<string, any>;
  prMap: Map<string, any>;
  apSyncPoNumbers: Set<string>;
};

/* ========== PR ========== */
async function syncPR(payload: any, newDocs: NewDoc[], ctx?: SyncContext): Promise<RowResult> {
  const r = makeReader(payload);

  const rawPr = r.read(['PR Number', 'PR', 'PRNumber', 'pr_number', 'เลขที่ PR', 'เลข PR'], ['เลขที่pr']);
  if (!rawPr) return { ok: false, row: r.rowNumber, error: 'Missing PR Number' };
  const prNumber = cleanDocNo(rawPr);

  const rowNo = parseNumber(r.read(['No', 'Number', 'ลำดับ']));
  const data = {
    no: rowNo,
    recordedAt:
      dateFromDocNumber(prNumber, 'PR') ??
      parseDateStr(r.read(['Date Recorded', 'Date', 'วันที่', 'วันที่บันทึก'], ['วันที่'])),
    projectName: r.read(['Project Name', 'Project', 'ชื่อโครงการ', 'โครงการ']),
    itemList: r.read(['Purchase Item', 'Item List', 'Items', 'รายการ', 'รายการสินค้า', 'สินค้า', 'รายการจัดซื้อ']),
    requestedBy: r.read(['Purchasing Requestor', 'Requestor', 'ผู้ขอซื้อ', 'ผู้เบิก', 'ผู้ขอจัดซื้อ']),
    note: r.read(['Note', 'Remarks', 'หมายเหตุ']),
    reportedBy: r.read(['Notifier', 'Reported By', 'ผู้แจ้ง', 'ผู้แจ้ง สถานะ / เลขที่ PO']),
  };

  let existing = ctx?.prMap?.get(prNumber);
  if (!existing) {
    existing = await prisma.purchaseRequest.findUnique({ where: { prNumber } });
    if (existing && ctx?.prMap) ctx.prMap.set(prNumber, existing);
  }

  if (!existing && ALLOW_ROW_NO_REMATCH && rowNo) {
    const candidate = await prisma.purchaseRequest.findFirst({ where: { no: rowNo } });
    if (candidate) {
      existing = candidate;
      await prisma.purchaseOrder.updateMany({
        where: { prNumber: candidate.prNumber },
        data: { prNumber },
      });
    }
  }

  if (!existing) {
    try {
      const created = await prisma.purchaseRequest.create({ data: { prNumber, ...data } });
      if (ctx?.prMap) ctx.prMap.set(prNumber, created);
      newDocs.push({ type: 'PR', number: prNumber });
      return { ok: true, row: r.rowNumber, key: prNumber, action: 'created' };
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e;
      existing = await prisma.purchaseRequest.findUnique({ where: { prNumber } });
      if (!existing) throw e;
      if (ctx?.prMap) ctx.prMap.set(prNumber, existing);
    }
  }

  const changed = pickChanged(existing, { prNumber, ...data });
  if (Object.keys(changed).length === 0) {
    return { ok: true, row: r.rowNumber, key: prNumber, action: 'unchanged' };
  }

  const updated = await prisma.purchaseRequest.update({ where: { id: existing.id }, data: changed });
  if (ctx?.prMap) ctx.prMap.set(prNumber, updated);
  return { ok: true, row: r.rowNumber, key: prNumber, action: 'updated' };
}

/* ========== PO ========== */
async function syncPO(payload: any, newDocs: NewDoc[], ctx?: SyncContext): Promise<RowResult> {
  const r = makeReader(payload);

  const rawPo = r.read(['PO Number', 'PO', 'PONumber', 'po_number', 'เลขที่ PO', 'เลข PO'], ['เลขที่po']);
  if (!rawPo) return { ok: false, row: r.rowNumber, error: 'Missing PO Number' };
  const poNumber = cleanDocNo(rawPo);

  const rawPr = r.read([
    'PR Number', 'PR', 'PRNumber', 'pr_number',
    'อ้างอิง PR', 'เลขที่ PR', 'เลข PR', 'เลขที่ PR (ref)',
  ]);
  const prNumber = rawPr ? cleanDocNo(rawPr) : undefined;

  const rowNo = parseNumber(r.read(['No', 'Number', 'ลำดับ']));
  const note = r.read(['Note', 'Remarks', 'หมายเหตุ']);
  const jobName = r.read(['Job Name', 'Job', 'ชื่องาน', 'รหัสงาน']);
  const itemList = r.read(['Purchase Item', 'Item List', 'Items', 'รายการ', 'รายการสินค้า', 'สินค้า', 'รายการจัดซื้อ']);
  const reportedBy = r.read(['Notifier', 'Reported By', 'ผู้แจ้ง']);

  const recordedAt =
    dateFromDocNumber(poNumber, 'PO') ??
    parseDateStr(r.read(['Date Recorded', 'Date', 'วันที่', 'วันที่บันทึก'], ['วันที่บันทึก']));

  // fuzzy ตรงนี้สำคัญ: Apps Script normalize คอลัมน์ที่ "มีคำว่าจัดส่ง" ทุกคอลัมน์
  // header จริงอย่าง "วันที่จัดส่ง" / "กำหนดจัดส่ง" จะ exact-match ไม่ติด
  let deliveryDate = parseDateStr(
    r.read(
      ['Delivery Date', 'Delivery', 'วันส่งมอบ', 'กำหนดส่ง', 'วันที่ส่ง', 'วันจัดส่ง'],
      ['จัดส่ง', 'ส่งมอบ', 'นัดส่ง']
    ),
    recordedAt
  );

  // ตรวจสอบความถูกต้อง: วันส่งมอบสินค้าที่วางแผนไว้ ต้องไม่เกิดก่อนวันที่เปิดเอกสาร PO
  if (deliveryDate && recordedAt && deliveryDate.getTime() < recordedAt.getTime() - 24 * 3600 * 1000) {
    deliveryDate = undefined;
  }

  const rawAccount = r.read(['Account Number', 'Account', 'เลขที่บัญชี', 'บัญชี']);
  const accountNumber = (rawAccount && (rawAccount.includes('🧾') || rawAccount.includes('ยอด:'))) ? null : rawAccount;

  // ดึงยอดจัดซื้อของ PO: รองรับทุกชื่อหัวคอลัมน์ + Fuzzy Search + Fallback ครอบคลุมทุกกรณี
  let rawTotal = parseNumber(
    r.read(
      [
        'Total Amount', 'Total', 'ยอดรวม', 'ยอดจัดซื้อ', 'จำนวนเงิน', 'ยอดเงิน', 'ยอด',
        'มูลค่า', 'ราคารวม', 'ยอดสั่งซื้อ', 'ยอด po', 'ยอดpo', 'ยอดสุทธิ', 'รวมเงิน', 'จำนวนเงินรวม', 'ยอดเงินรวม'
      ],
      ['ยอดรวม', 'ยอดจัดซื้อ', 'จำนวนเงิน', 'ยอดเงิน', 'ราคารวม', 'ยอดสั่งซื้อ', 'ยอดเงินรวม', 'มูลค่า']
    )
  );

  const rawDeposit = parseNumber(r.read(['Deposit Amount', 'Deposit', 'มัดจำ', 'ยอดมัดจำ']), rawTotal);
  const rawRemaining = parseNumber(r.read(['Remaining Amount', 'Remaining', 'คงเหลือ', 'ยอดคงเหลือ', 'ส่วนที่เหลือ']), rawTotal);
  const rawPayment1 = parseNumber(r.read(['Payment 1', 'Payment1', 'จ่ายครั้งที่ 1', 'งวดที่ 1', 'จ่ายงวดที่1']), rawTotal);

  // Fallback 1: ถ้าช่องยอดรวมไม่ได้กรอก แต่ในช่องเลขที่บัญชีมี '🧾ยอด: ...' หรือ 'ยอด: ...' ให้ดึงยอดมาใช้
  if ((rawTotal === undefined || rawTotal === null || rawTotal === 0) && rawAccount && rawAccount.includes('ยอด:')) {
    rawTotal = parseNumber(rawAccount);
  }

  // Fallback 2: ถ้าช่องยอดรวมยังว่าง แต่ในหมายเหตุ (note) มีระบุ "ยอด: ..." หรือ "🧾ยอด:"
  if ((rawTotal === undefined || rawTotal === null || rawTotal === 0) && note) {
    const noteMatch = note.match(/(?:🧾?\s*ยอด(?:\s*รวม)?\s*[:：]?\s*)([0-9.,]+)/i);
    if (noteMatch) {
      rawTotal = parseNumber(noteMatch[1]);
    }
  }

  // Fallback 3: ถ้าช่องยอดรวมยังว่าง แต่มีกรอกยอดมัดจำไว้เดี่ยวๆ
  if ((rawTotal === undefined || rawTotal === null || rawTotal === 0) && rawDeposit && rawDeposit > 0) {
    rawTotal = Math.abs(rawDeposit);
  }

  const hasAnyAmountInput =
    rawTotal !== undefined ||
    rawDeposit !== undefined ||
    rawRemaining !== undefined ||
    rawPayment1 !== undefined;

  const normalizedAmounts = normalizePOPaymentAmounts(
    rawTotal || 0,
    rawDeposit !== undefined ? rawDeposit : rawPayment1,
    rawRemaining
  );

  const rawCreditTerm = r.read(['Credit Term', 'Credit', 'เครดิตเทอม', 'เครดิต']);
  let resolvedJobName = jobName;
  let creditTerm = rawCreditTerm;
  if (rawCreditTerm && (rawCreditTerm.includes('ชื่องาน') || rawCreditTerm.includes('📌'))) {
    const extractedJob = rawCreditTerm.replace(/^[📌\s]*ชื่องาน\s*[:：]?\s*/i, '').trim();
    if (!resolvedJobName && extractedJob) {
      resolvedJobName = extractedJob;
    }
    creditTerm = null;
  }

  const data = {
    no: rowNo,
    recordedAt,
    prNumber,
    vendorName: r.read(['Vendor Name', 'Vendor', 'Supplier', 'ผู้ขาย', 'ชื่อผู้ขาย', 'ร้านค้า', 'ซัพพลายเออร์', 'บริษัทผู้ขาย']),
    accountNumber,
    totalAmount: rawTotal,
    depositAmount: hasAnyAmountInput
      ? (normalizedAmounts.depositAmount > 0 ? normalizedAmounts.depositAmount : null)
      : undefined,
    remainingAmount: hasAnyAmountInput
      ? (normalizedAmounts.remainingAmount > 0 ? normalizedAmounts.remainingAmount : null)
      : undefined,
    payment1: rawPayment1,
    creditTerm,
    jobName: resolvedJobName,
    itemList,
    deliveryDate,
    note,
    reportedBy,
  };

  // สร้าง PR ตั้งต้นก่อน กัน FK พัง — ใช้ upsert เพราะหลายแถวอาจอ้าง PR ใบเดียวกัน
  if (prNumber) {
    if (!ctx?.syncedPrs?.has(prNumber)) {
      const pr = await prisma.purchaseRequest.upsert({
        where: { prNumber },
        update: {},
        create: {
          prNumber,
          projectName: jobName ?? null,
          itemList: itemList ?? null,
          recordedAt: recordedAt ?? null,
          requestedBy: reportedBy && reportedBy !== 'ไม่ทราบชื่อ' ? reportedBy : null,
          note: note
            ? `[สร้างอัตโนมัติจาก PO ${poNumber}] ${note}`
            : `[สร้างอัตโนมัติจาก PO ${poNumber}]`,
        },
      });

      // เติมข้อมูลให้ PR ที่ยังว่าง — เฉพาะฟิลด์ที่ว่างจริง ไม่ทับของที่คนกรอกไว้
      const fill: Record<string, any> = {};
      if (!pr.projectName && jobName) fill.projectName = jobName;
      if (!pr.itemList && itemList) fill.itemList = itemList;
      if (!pr.recordedAt && recordedAt) fill.recordedAt = recordedAt;
      if (!pr.requestedBy && reportedBy && reportedBy !== 'ไม่ทราบชื่อ') fill.requestedBy = reportedBy;
      if (Object.keys(fill).length > 0) {
        await prisma.purchaseRequest.update({ where: { id: pr.id }, data: fill });
      }

      ctx?.syncedPrs?.add(prNumber);
    }
  }

  let existing = ctx?.poMap?.get(poNumber);
  if (!existing) {
    existing = await prisma.purchaseOrder.findUnique({ where: { poNumber } });
    if (existing && ctx?.poMap) ctx.poMap.set(poNumber, existing);
  }

  if (!existing && ALLOW_ROW_NO_REMATCH && rowNo) {
    const candidate = await prisma.purchaseOrder.findFirst({ where: { no: rowNo } });
    if (candidate) {
      existing = candidate;
      await prisma.goodsReceipt.updateMany({
        where: { poNumber: candidate.poNumber },
        data: { poNumber },
      });
    }
  }

  const isRetroactive = isRetroactivePO(note);

  if (!existing) {
    const receiveFields = isRetroactive
      ? {
        receiveStatus: 'Received',
        receivedBy: getRetroactiveReceivedBy(reportedBy),
        receivedAt: deliveryDate || recordedAt || new Date(),
      }
      : {};
    try {
      const created = await prisma.purchaseOrder.create({ data: { poNumber, ...data, ...receiveFields } });
      if (ctx?.poMap) ctx.poMap.set(poNumber, created);
      newDocs.push({ type: 'PO', number: poNumber });
      if (ctx) {
        ctx.apSyncPoNumbers.add(poNumber);
      } else {
        await syncSupplierPaymentsForPO(poNumber).catch(e => console.error('Error syncing AP on PO create:', e));
      }
      return { ok: true, row: r.rowNumber, key: poNumber, action: 'created' };
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e;
      existing = await prisma.purchaseOrder.findUnique({ where: { poNumber } });
      if (!existing) throw e;
      if (ctx?.poMap) ctx.poMap.set(poNumber, existing);
    }
  }

  // เคารพงานคลัง/รับของ: ตั้ง receive อัตโนมัติเฉพาะตอนที่ยังไม่มีใครกรอกไว้
  const autoReceive =
    isRetroactive && !existing.receivedBy && existing.receiveStatus !== 'Received'
      ? {
        receiveStatus: 'Received',
        receivedBy: getRetroactiveReceivedBy(reportedBy),
        receivedAt: deliveryDate || recordedAt || new Date(),
      }
      : {};

  const changed = pickChanged(existing, { poNumber, ...data, ...autoReceive });
  if (Object.keys(changed).length === 0) {
    return { ok: true, row: r.rowNumber, key: poNumber, action: 'unchanged' };
  }

  const updated = await prisma.purchaseOrder.update({ where: { id: existing.id }, data: changed });
  if (ctx?.poMap) ctx.poMap.set(poNumber, updated);
  if (ctx) {
    ctx.apSyncPoNumbers.add(poNumber);
  } else {
    await syncSupplierPaymentsForPO(poNumber).catch(e => console.error('Error syncing AP on PO update:', e));
  }
  return { ok: true, row: r.rowNumber, key: poNumber, action: 'updated' };
}

/* ========== GR ========== */
async function syncGR(payload: any, ctx?: SyncContext): Promise<RowResult> {
  const r = makeReader(payload);

  const rawPo = r.read([
    'PO Number', 'PO', 'PONumber', 'po_number',
    'เลขที่ใบสั่งซื้อ', 'เลขที่สั่งซื้อ', 'เลข PO',
  ]);
  if (!rawPo) return { ok: false, row: r.rowNumber, error: 'Missing PO Number for GR' };
  const poNumber = cleanDocNo(rawPo);

  const seqVal = parseNumber(r.read(['No', 'Number', 'ลำดับ', 'ลำดับที่'])) || 0;

  let existingPo = ctx?.poMap?.get(poNumber);
  if (!existingPo) {
    existingPo = await prisma.purchaseOrder.findUnique({
      where: { poNumber },
      select: { id: true, poNumber: true },
    });
    if (!existingPo) {
      existingPo = await prisma.purchaseOrder.upsert({
        where: { poNumber },
        update: {},
        create: { poNumber },
      });
    }
    if (ctx?.poMap) ctx.poMap.set(poNumber, existingPo);
  }

  const isCompleteStr = String(r.read(['Complete Delivery', 'ส่งครบ']) ?? '');
  const isIncompleteStr = String(r.read(['Incomplete Delivery', 'ส่งไม่ครบ']) ?? '');

  const fields = {
    recordedAt: parseDateStr(r.read(['Date Recorded', 'Date', 'วัน/เดือน/ปี', 'วันที่', 'วันที่บันทึก'])),
    company: r.read(['Company', 'บริษัท']),
    item: r.read(['Purchase Item', 'Item', 'รายการ', 'สินค้า']),
    quantity: parseNumber(r.read(['Quantity', 'จำนวนสั่ง', 'จำนวน'])),
    totalAmount: parseNumber(r.read(['Total Amount', 'Total', 'ยอดรวม', 'ยอด'])),
    creditTerm: r.read(['Credit Term', 'Credit', 'เครดิตเทอม', 'เครดิต']),
    status: r.read(['Status', 'สถานะ']),
    targetDeliveryDate: parseDateStr(r.read(['Target Delivery Date', 'วันที่นัดส่ง', 'กำหนดส่ง'], ['นัดส่ง'])),
    deliveredQuantity: parseNumber(r.read(['Quantity Delivered', 'จำนวนส่ง', 'จำนวนส่งมอบ'])),
    receivedAt: parseDateStr(r.read(['Date Received', 'วันที่รับของ', 'วันที่ส่งมอบ'])),
    deliveryNoteNumber: r.read(['Delivery Note Number', 'Delivery Note', 'เลขที่ใบส่งของ', 'ใบส่งของ']),
    recipient: r.read(['Recipient', 'ผู้รับ', 'ผู้รับของ', 'ผุ้รับของ']),
    isCompleteDelivery:
      isCompleteStr.toLowerCase() === 'true' || isCompleteStr === '1' || isCompleteStr.includes('ครบ'),
    isIncompleteDelivery:
      isIncompleteStr.toLowerCase() === 'true' || isIncompleteStr === '1' || isIncompleteStr.includes('ไม่ครบ'),
  };

  const existing = await prisma.goodsReceipt.findUnique({
    where: { poNumber_sequenceNo: { poNumber, sequenceNo: seqVal } },
  });

  if (!existing) {
    await prisma.goodsReceipt.create({
      data: { poNumber, sequenceNo: seqVal, ...fields },
    });
    if (ctx) {
      ctx.apSyncPoNumbers.add(poNumber);
    } else {
      await syncSupplierPaymentsForPO(poNumber).catch(e => console.error('Error syncing AP on GR create:', e));
    }
    return { ok: true, row: r.rowNumber, key: `${poNumber}#${seqVal}`, action: 'created' };
  }

  const changed = pickChanged(existing, fields);
  if (Object.keys(changed).length === 0) {
    return { ok: true, row: r.rowNumber, key: `${poNumber}#${seqVal}`, action: 'unchanged' };
  }

  await prisma.goodsReceipt.update({ where: { id: existing.id }, data: changed });
  if (ctx) {
    ctx.apSyncPoNumbers.add(poNumber);
  } else {
    await syncSupplierPaymentsForPO(poNumber).catch(e => console.error('Error syncing AP on GR update:', e));
  }
  return { ok: true, row: r.rowNumber, key: `${poNumber}#${seqVal}`, action: 'updated' };
}

/* ========== router ต่อแถว ========== */
async function syncRow(payload: any, newDocs: NewDoc[], ctx?: SyncContext): Promise<RowResult> {
  try {
    switch (payload?.type) {
      case 'PR': return await syncPR(payload, newDocs, ctx);
      case 'PO': return await syncPO(payload, newDocs, ctx);
      case 'GR': return await syncGR(payload, ctx);
      default:
        return { ok: false, row: payload?.__row, error: `Invalid type: ${payload?.type}` };
    }
  } catch (e: any) {
    console.error(`sync row ${payload?.__row} (${payload?.type}) failed:`, e?.message || e);
    return { ok: false, row: payload?.__row, error: e?.message || 'Internal error' };
  }
}

/* ========== POST ========== */
export async function POST(req: NextRequest) {
  if (!process.env.SYNC_SECRET) {
    console.error('SYNC_SECRET is not configured');
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  }
  if (!secretMatches(req.headers.get('x-sync-secret'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const isBulk = Array.isArray(body?.rows);
  const rows: any[] = isBulk ? body.rows : [body];

  if (rows.length === 0) {
    return NextResponse.json({ success: true, results: [], summary: { created: 0, updated: 0, unchanged: 0, failed: 0 } });
  }
  if (rows.length > MAX_ROWS_PER_REQUEST) {
    return NextResponse.json(
      { error: `Too many rows (${rows.length}), max ${MAX_ROWS_PER_REQUEST}` },
      { status: 413 }
    );
  }

  const newDocs: NewDoc[] = [];
  const results: RowResult[] = [];

  // Pre-fetch existing POs and PRs for this batch to drastically reduce DB round-trips
  const poKeys: string[] = [];
  const prKeys: string[] = [];
  for (const row of rows) {
    const r = makeReader(row);
    if (row?.type === 'PO') {
      const rawPo = r.read(['PO Number', 'PO', 'PONumber', 'po_number', 'เลขที่ใบสั่งซื้อ', 'เลขที่สั่งซื้อ', 'เลขที่ PO', 'เลข PO'], ['เลขที่po']);
      if (rawPo) poKeys.push(cleanDocNo(rawPo));
      const rawPr = r.read(['PR Number', 'PR', 'PRNumber', 'pr_number', 'อ้างอิง PR', 'เลขที่ PR', 'เลข PR', 'เลขที่ PR (ref)']);
      if (rawPr) prKeys.push(cleanDocNo(rawPr));
    } else if (row?.type === 'PR') {
      const rawPr = r.read(['PR Number', 'PR', 'PRNumber', 'pr_number', 'เลขที่ PR', 'เลข PR'], ['เลขที่pr']);
      if (rawPr) prKeys.push(cleanDocNo(rawPr));
    } else if (row?.type === 'GR') {
      const rawPo = r.read([
        'PO Number', 'PO', 'PONumber', 'po_number',
        'เลขที่ใบสั่งซื้อ', 'เลขที่สั่งซื้อ', 'เลข PO',
      ]);
      if (rawPo) poKeys.push(cleanDocNo(rawPo));
    }
  }

  const [existingPOs, existingPRs] = await Promise.all([
    poKeys.length > 0 ? prisma.purchaseOrder.findMany({ where: { poNumber: { in: Array.from(new Set(poKeys)) } } }) : Promise.resolve([]),
    prKeys.length > 0 ? prisma.purchaseRequest.findMany({ where: { prNumber: { in: Array.from(new Set(prKeys)) } } }) : Promise.resolve([])
  ]);

  const ctx: SyncContext = {
    syncedPrs: new Set<string>(existingPRs.map(p => p.prNumber)),
    poMap: new Map<string, any>(existingPOs.map(p => [p.poNumber, p])),
    prMap: new Map<string, any>(existingPRs.map(p => [p.prNumber, p])),
    apSyncPoNumbers: new Set<string>(),
  };

  // เรียงลำดับทีละแถวโดยตั้งใจ — การยิงขนานคือต้นเหตุที่ create ชน unique
  // constraint ตอนหลายแถวอ้าง PR ใบเดียวกัน
  for (const row of rows) {
    results.push(await syncRow(row, newDocs, ctx));
  }

  // ซิงค์รายการเจ้าหนี้ (AP) แบบรวมชุดต่อ PO และจำกัด Concurrency ไม่ให้เกินขนาด Connection Pool
  // พร้อมรอให้เสร็จก่อนปิด Serverless Request เพื่อป้องกัน Connection ถูกตัดกลางคันบน Vercel
  if (ctx.apSyncPoNumbers.size > 0) {
    const poList = Array.from(ctx.apSyncPoNumbers);
    const AP_SYNC_CONCURRENCY = 3;
    for (let i = 0; i < poList.length; i += AP_SYNC_CONCURRENCY) {
      const chunk = poList.slice(i, i + AP_SYNC_CONCURRENCY);
      await Promise.allSettled(
        chunk.map(async (poNum) => {
          try {
            await syncSupplierPaymentsForPO(poNum);
          } catch (e) {
            console.error(`Error syncing AP for PO ${poNum}:`, e);
          }
        })
      );
    }
  }

  await notifyNewDocs(newDocs);

  const summary = {
    created: results.filter(r => r.action === 'created').length,
    updated: results.filter(r => r.action === 'updated').length,
    unchanged: results.filter(r => r.action === 'unchanged').length,
    failed: results.filter(r => !r.ok).length,
  };

  console.log(
    `sync: ${rows.length} rows → created ${summary.created}, ` +
    `updated ${summary.updated}, unchanged ${summary.unchanged}, failed ${summary.failed}`
  );

  // แบบส่งแถวเดียว: คงรูปแบบ response เดิมไว้ให้ client เก่ายังใช้ได้
  if (!isBulk) {
    const r = results[0];
    if (!r.ok) {
      const status = r.error?.startsWith('Missing') || r.error?.startsWith('Invalid type') ? 400 : 500;
      return NextResponse.json({ error: r.error }, { status });
    }
    return NextResponse.json({
      success: true,
      message: `${body.type} ${r.key} synced (${r.action})`,
      action: r.action,
    });
  }

  return NextResponse.json({ success: true, results, summary });
}