import {
  isHeadOfSalesAndMarketing,
  isReadOnlyExecutive,
  isSuperUser,
  isTransportStaff,
} from '@/app/lib/roleHelper';

export type PresenceDepartmentKey =
  | 'EXEC_ADMIN'
  | 'SALES'
  | 'MARKETING'
  | 'PROJECT'
  | 'SERVICE_TECH'
  | 'PRODUCTION'
  | 'SUPPLY_LOGISTICS'
  | 'ACCOUNTING'
  | 'BD'
  | 'HR'
  | 'OTHER';

export interface PresenceUserProfile {
  userId: string;
  employeeId: string;
  fullName: string;
  nickname: string | null;
  role: string;
  positionLabel: string;
  branch: string | null;
  deptKey: PresenceDepartmentKey;
  deptLabel: string;
}

export const DEPARTMENT_DISPLAY_ORDER: PresenceDepartmentKey[] = [
  'EXEC_ADMIN',
  'SALES',
  'MARKETING',
  'PROJECT',
  'SERVICE_TECH',
  'PRODUCTION',
  'SUPPLY_LOGISTICS',
  'ACCOUNTING',
  'BD',
  'HR',
  'OTHER',
];

export interface ResolvePresenceDeptInput {
  role?: string | null;
  crmPos?: string | null;
  salePos?: string | null;
  hrTitle?: string | null;
  hrDept?: string | null;
  crmDept?: string | null;
}

/**
 * Classifies an employee into a clean display department for Online Presence.
 *
 * Crucial detail: In HR (`teraDb.departments`), Sales & Marketing share a single
 * department record named `"ขายและการตลาด"`, and Engineering & Service share
 * `"วิศวกรรมและบริการ"`. Therefore we MUST inspect the person's individual
 * `role` and job `position/title` BEFORE falling back to compound HR department names.
 */
export function resolvePresenceDepartment(
  input: ResolvePresenceDeptInput
): { deptKey: PresenceDepartmentKey; deptLabel: string } {
  const roleRaw = (input.role || '').trim();
  const r = roleRaw.toLowerCase();
  const pos = [input.crmPos, input.salePos, input.hrTitle]
    .filter(Boolean)
    .join(' ')
    .trim()
    .toLowerCase();
  const individual = `${r} ${pos}`.trim();

  const hrDeptRaw = (input.hrDept || '').trim();
  const crmDeptRaw = (input.crmDept || '').trim();
  const dept = `${hrDeptRaw} ${crmDeptRaw}`.trim().toLowerCase();

  const isCompoundSalesMktDept =
    (dept.includes('ขาย') && dept.includes('การตลาด')) ||
    (dept.includes('sale') && dept.includes('marketing'));

  // 1. Executives, Super Admins & Head of Sales+Marketing
  if (
    isSuperUser(roleRaw) ||
    isReadOnlyExecutive(roleRaw) ||
    isHeadOfSalesAndMarketing(roleRaw) ||
    hrDeptRaw === 'บริหาร' ||
    ['กรรมการผู้จัดการ', 'managing director', 'ผู้จัดการทั่วไป'].some((k) =>
      individual.replace(/\s+/g, ' ').includes(k)
    )
  ) {
    return { deptKey: 'EXEC_ADMIN', deptLabel: 'ผู้บริหาร & แอดมิน' };
  }

  // 2. Explicit Telesales job title (protects against accidental CRM role typos)
  if (['telesale', 'เทเลเซล'].some((k) => pos.includes(k) || r.includes(k))) {
    return { deptKey: 'SALES', deptLabel: 'ฝ่ายขาย (Sales)' };
  }

  // 3. Explicit Marketing role/position, OR pure Marketing HR dept (NOT "ขายและการตลาด")
  const hasIndividualMarketing = [
    'marketing',
    'marketting',
    'การตลาด',
  ].some((k) => individual.includes(k));
  const hasPureMarketingDept =
    !isCompoundSalesMktDept &&
    ['marketing', 'การตลาด'].some((k) => dept.includes(k));

  // Check BD before Marketing only when role/dept is explicitly Business Development
  // (e.g. "R&D marketting Product" inside Business Development)
  if (
    ['business development', 'พัฒนาธุรกิจ', 'bd intern'].some(
      (k) => r.includes(k) || dept.includes(k) || pos.includes(k)
    ) ||
    /\bbd\b/i.test(individual) ||
    /\bbd\b/i.test(dept)
  ) {
    if (!['marketing', 'การตลาด'].some((k) => r.includes(k))) {
      return { deptKey: 'BD', deptLabel: 'พัฒนาธุรกิจ (BD)' };
    }
  }

  if (hasIndividualMarketing || hasPureMarketingDept) {
    return { deptKey: 'MARKETING', deptLabel: 'การตลาด (Marketing)' };
  }

  // 4. Accounting, Finance & Legal
  if (
    ['accounting', 'accountant', 'บัญชี', 'finance', 'การเงิน', 'กฎหมาย'].some(
      (k) => individual.includes(k) || dept.includes(k)
    )
  ) {
    return { deptKey: 'ACCOUNTING', deptLabel: 'บัญชี & การเงิน' };
  }

  // 5. Warehouse, Store, Purchasing & Logistics
  if (
    isTransportStaff(roleRaw) ||
    [
      'warehouse',
      'คลังสินค้า',
      'คลัง',
      'store',
      'สโตร์',
      'purchasing',
      'purchase',
      'procurement',
      'จัดซื้อ',
      'logistics',
      'ขนส่ง',
      'จัดส่ง',
      'driver',
      'ขับรถ',
    ].some((k) => individual.includes(k) || dept.includes(k))
  ) {
    return {
      deptKey: 'SUPPLY_LOGISTICS',
      deptLabel: 'สโตร์ / จัดซื้อ / ขนส่ง',
    };
  }

  // 6. Human Resources (HR / บุคคล)
  if (
    ['human resources', 'ฝ่ายบุคคล', 'ธุรการบุคคล'].some(
      (k) => individual.includes(k) || dept.includes(k)
    ) ||
    hrDeptRaw === 'บุคคล' ||
    /\bhr\b/i.test(individual) ||
    /\bhr\b/i.test(dept)
  ) {
    return { deptKey: 'HR', deptLabel: 'ทรัพยากรบุคคล (HR)' };
  }

  // 7. Production (ฝ่ายผลิต)
  if (
    [
      'production',
      'ฝ่ายผลิต',
      'ช่างประกอบ',
      'ช่างตู้',
      'เขียนแบบ',
      'process engineer',
    ].some((k) => individual.includes(k)) ||
    dept.includes('production') ||
    dept.includes('ผลิต')
  ) {
    return { deptKey: 'PRODUCTION', deptLabel: 'ฝ่ายผลิต (Production)' };
  }

  // 8. Branch Technicians stationed under Sales CRM role (e.g. "ช่างไฟฟ้า สาขาพิษณุโลก")
  const hasExplicitTechTitle = ['ช่าง', 'technician', 'repair', 'ซ่อม'].some(
    (k) => pos.includes(k)
  );
  const hasExplicitSaleTitle = ['sale', 'ขาย', 'เซลล์', 'เซลส์'].some((k) =>
    pos.includes(k)
  );
  if (hasExplicitTechTitle && !hasExplicitSaleTitle) {
    return { deptKey: 'SERVICE_TECH', deptLabel: 'บริการ & ช่างเทคนิค' };
  }

  // 9. Sales, Branch Managers, Area Managers, Project Sales, Sales & Service, and Branch Sales Admins
  const isSalesIndividual =
    r === 'ตัวแทนฝ่ายขาย' ||
    r === 'ผู้จัดการ' ||
    r === 'manager' ||
    [
      'sales',
      'sale',
      'ขาย',
      'เซลส์',
      'เซลล์',
      'telesales',
      'เทเลเซล',
      'branch mgr',
      'branch manager',
      'ผู้จัดการสาขา',
      'ผู้จัดการ สาขา',
      'area manager',
      'แอดมิน สาขา',
      'เจ้าหน้าที่ธุรการ สาขา',
      'solar',
      'automation',
    ].some((k) => individual.includes(k));

  if (
    isSalesIndividual ||
    isCompoundSalesMktDept ||
    ['sales', 'sale', 'ขาย'].some((k) => dept.includes(k))
  ) {
    return { deptKey: 'SALES', deptLabel: 'ฝ่ายขาย (Sales)' };
  }

  // 10. Service & Technicians (checked on individual role/title before compound "วิศวกรรมและบริการ")
  if (
    ['service', 'บริการ', 'ซ่อม', 'เซอร์วิส', 'technician', 'ช่าง', 'repair'].some(
      (k) => individual.includes(k)
    ) ||
    hrDeptRaw === 'ช่าง'
  ) {
    return { deptKey: 'SERVICE_TECH', deptLabel: 'บริการ & ช่างเทคนิค' };
  }

  // 11. Project & Engineering
  if (
    [
      'project',
      'โครงการ',
      'โปรเจค',
      'โปรเจกต์',
      'engineering',
      'วิศวกร',
      'วิศวกรรม',
    ].some((k) => individual.includes(k) || dept.includes(k))
  ) {
    return { deptKey: 'PROJECT', deptLabel: 'โครงการ & วิศวกรรม' };
  }

  // 12. General System Admin fallback
  if (r === 'admin' || r === 'แอดมิน') {
    return { deptKey: 'EXEC_ADMIN', deptLabel: 'ผู้บริหาร & แอดมิน' };
  }

  return {
    deptKey: 'OTHER',
    deptLabel: hrDeptRaw || crmDeptRaw || 'แผนกอื่นๆ',
  };
}

const THAI_HONORIFIC_PREFIXES = [
  'ว่าที่ ร.ต.',
  'ว่าที่ร.ต.',
  'นางสาว',
  'น.ส.',
  'นาย',
  'นาง',
  'คุณ',
  'ดร.',
];

/**
 * Extracts a meaningful avatar initial from a Thai/English person name,
 * stripping prefixes like "นางสาว", "นาย", "นาง" and leading Thai front vowels (เ แ โ ไ ใ)
 * so every user doesn't render as "น".
 */
export function getPersonInitial(
  fullName: string | null | undefined,
  nickname?: string | null
): string {
  const cleanNick = (nickname || '').trim();
  if (cleanNick && cleanNick !== '-') {
    const nickConsonant = cleanNick.replace(/^[เแโไใ]+/, '').trim();
    if (nickConsonant.length > 0) {
      return nickConsonant.charAt(0).toUpperCase();
    }
    return cleanNick.charAt(0).toUpperCase();
  }

  let s = (fullName || '').trim();
  if (!s) return '?';

  // Strip repeated honorifics (e.g. "นาย นายพีรดนย์ ...")
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of THAI_HONORIFIC_PREFIXES) {
      if (s.startsWith(prefix)) {
        s = s.slice(prefix.length).trim();
        changed = true;
        break;
      }
    }
  }

  if (!s) return (fullName || '?').trim().charAt(0).toUpperCase();

  const withoutLeadingVowel = s.replace(/^[เแโไใ]+/, '').trim();
  return (withoutLeadingVowel || s).charAt(0).toUpperCase();
}
