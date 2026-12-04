import {
  isHeadOfSalesAndMarketing,
  isMarketingManager,
  isReadOnlyExecutive,
  isSalesOrMarketingManager,
  isSalesRepOrSalesManagerRole,
  isSuperUser,
} from '@/app/lib/roleHelper';

export interface TvPipelineStageItem {
  id: 'ความสนใจ' | 'นัดหมาย' | 'เสนอราคา' | 'รอ PO' | 'เปิดบิลแล้ว';
  label: string;
  subLabel: string;
  count: number;
  amount: number;
  sharePercent: number;
  colorHex: string;
}

export interface TvQuotationFeedItem {
  id: string;
  quotationNumber: string;
  customerName: string;
  province: string;
  subject: string;
  amount: number;
  status: string;
  salespersonName: string;
  salespersonNickname: string | null;
  branch: string | null;
  createdAtIso: string;
  isToday: boolean;
}

export interface TvSurveyQueueItem {
  id: string;
  surveyNumber: string;
  customerName: string;
  projectName: string;
  location: string;
  gridProvider: string | null;
  surveyDateIso: string | null;
  status: string;
  estimationStatus: string | null;
  salespersonName: string;
  surveyorName: string | null;
  isToday: boolean;
}

export interface TvSalesLeaderboardEntry {
  userId: string;
  fullName: string;
  nickname: string | null;
  branch: string | null;
  roleLabel: string;
  targetAmount: number;
  closedWonAmount: number;
  waitingPoAmount: number;
  targetPercent: number;
  wonDealsCount: number;
  waitingPoCount: number;
  quotesMonthCount: number;
  quotesTodayCount: number;
}

export interface TvTelesalesLeaderboardEntry {
  userId: string;
  fullName: string;
  nickname: string | null;
  branch: string | null;
  callsToday: number;
  callsMonth: number;
  monthlyCallGoal: number;
  callGoalPercent: number;
  interestedToday: number;
  interestedMonth: number;
  appointmentGoal: number;
}

export interface TvTickerEvent {
  id: string;
  category: 'WON' | 'QUOTE' | 'SURVEY' | 'TELESALES';
  badge: string;
  text: string;
  timestampIso: string;
}

export interface SalesTvBoardData {
  generatedAtIso: string;
  monthLabelTh: string;
  scopeLabel: string;
  selectedBranch: string;
  availableBranches: { code: string; label: string }[];
  canSelectBranch: boolean;
  isManagerView: boolean;

  // 1. เปอร์เซ็นต์เทียบเป้าเดือนนี้ + Telesales Pulse
  targetSummary: {
    targetAmount: number;
    closedWonAmount: number;
    closedWonCount: number;
    waitingPoAmount: number;
    waitingPoCount: number;
    activePipelineAmount: number;
    activePipelineCount: number;
    achievementPercent: number;
    projectedPercent: number;
    remainingToTarget: number;
    daysElapsedInMonth: number;
    daysTotalInMonth: number;
    timeProgressPercent: number;
  };

  telesalesPulse: {
    callsToday: number;
    interestedToday: number;
    callbacksToday: number;
    callsMonth: number;
    interestedMonth: number;
    monthlyCallGoal: number;
    callGoalPercent: number;
  };

  // 2. Pipeline แยกตาม Stage
  pipelineStages: TvPipelineStageItem[];

  // 3. ใบเสนอราคาออกใหม่วันนี้
  quotationsToday: {
    todayCount: number;
    todayTotalAmount: number;
    monthNewCount: number;
    items: TvQuotationFeedItem[];
  };

  // 4. คิวสำรวจหน้างาน (Survey)
  surveyQueue: {
    todayScheduledCount: number;
    pendingActiveCount: number;
    waitingEstimationCount: number;
    completedMonthCount: number;
    items: TvSurveyQueueItem[];
  };

  // 5. อันดับผลงานทีม
  salesLeaderboard: TvSalesLeaderboardEntry[];
  telesalesLeaderboard: TvTelesalesLeaderboardEntry[];

  // Bottom Live Ticker
  tickerEvents: TvTickerEvent[];
}

export const BRANCH_LABELS_TH: Record<string, string> = {
  'bkk-hq': 'สำนักงานใหญ่ (กทม.)',
  'สำนักงานใหญ่': 'สำนักงานใหญ่ (กทม.)',
  'bkk-wh': 'คลังสินค้า 62',
  'cmi01': 'สาขาเชียงใหม่',
  'kk01': 'สาขาขอนแก่น',
  'kri01': 'สาขากาญจนบุรี',
  'nma01': 'สาขานครราชสีมา',
  'korat01': 'สาขานครราชสีมา',
  'nrt': 'สาขานครศรีธรรมราช',
  'nrt01': 'สาขานครศรีธรรมราช',
  'psnl01': 'สาขาพิษณุโลก',
  'roi01': 'สาขาร้อยเอ็ด',
  'smk': 'สาขาสมุทรสาคร',
  'sn01': 'สาขาสกลนคร',
  'srn01': 'สาขาสุรินทร์',
  'srt01': 'สาขาสุราษฎร์ธานี',
  'ub01': 'สาขาอุบลราชธานี',
  'udn01': 'สาขาอุดรธานี',
};

export function formatBranchLabelTh(raw?: string | null): string {
  if (!raw) return 'สำนักงานใหญ่';
  const clean = raw.trim();
  if (!clean) return 'สำนักงานใหญ่';
  const lower = clean.toLowerCase();
  if (BRANCH_LABELS_TH[lower]) return BRANCH_LABELS_TH[lower];
  if (BRANCH_LABELS_TH[clean]) return BRANCH_LABELS_TH[clean];
  return clean;
}

/**
 * Strictly checks whether a user role is permitted to view `/tv-views/sales`:
 * Allowed: ฝ่ายขาย, Telesales, ผู้จัดการฝ่ายขาย, ผจก.ขายและการตลาด, Executive, Super Admin.
 */
export function canAccessSalesTvBoard(
  role?: string | null,
  department?: string | null
): boolean {
  if (!role && !department) return false;
  if (
    isSuperUser(role) ||
    isReadOnlyExecutive(role) ||
    isHeadOfSalesAndMarketing(role) ||
    isSalesOrMarketingManager(role) ||
    isSalesRepOrSalesManagerRole(role)
  ) {
    return true;
  }

  const r = (role || '').toLowerCase().trim();
  const d = (department || '').toLowerCase().trim();

  if (['telesale', 'เทเลเซล'].some((kw) => r.includes(kw) || d.includes(kw))) {
    return true;
  }

  return false;
}

export function canAccessAllBranchesOnSalesTv(role?: string | null): boolean {
  return (
    isSuperUser(role) ||
    isReadOnlyExecutive(role) ||
    isHeadOfSalesAndMarketing(role) ||
    isMarketingManager(role)
  );
}

export interface ExecutiveCheckInput {
  fullName?: string | null;
  role?: string | null;
  crmPosition?: string | null;
  crmDepartment?: string | null;
  hrTitle?: string | null;
  hrDepartment?: string | null;
  hrNodeType?: string | null;
}

const EXPLICIT_EXECUTIVE_NORMALIZED_NAMES = new Set<string>([
  'ธีรวัฒน์ปอกเพชร',
]);

function normalizeThaiNameForExecCheck(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\([^)]*\)/g, '')
    .replace(/^(?:ว่าที่\s*ร\.ต\.|ว่าที่ร้อยตรี|นางสาว|น\.ส\.|นาง|นาย|คุณ|ดร\.)\s*/i, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Identifies company executives (MD / GM / Executive / Super Admin / HR "บริหาร" / นายธีรวัฒน์ ปอกเพชร)
 * whose names and sales figures must be excluded from the employee-only Sales & Telesales TV board.
 */
export function isExecutiveExcludedFromEmployeeSales(
  input: ExecutiveCheckInput
): boolean {
  if (isSuperUser(input.role) || isReadOnlyExecutive(input.role)) {
    return true;
  }

  const normName = normalizeThaiNameForExecCheck(input.fullName);
  if (
    normName &&
    (EXPLICIT_EXECUTIVE_NORMALIZED_NAMES.has(normName) ||
      (normName.includes('ธีรวัฒน์') && normName.includes('ปอกเพชร')))
  ) {
    return true;
  }

  const hrDept = (input.hrDepartment || '').trim().toLowerCase();
  const crmDept = (input.crmDepartment || '').trim().toLowerCase();
  if (
    hrDept === 'บริหาร' ||
    hrDept === 'ผู้บริหาร' ||
    hrDept === 'executive' ||
    crmDept === 'บริหาร' ||
    crmDept === 'ผู้บริหาร'
  ) {
    return true;
  }

  const nodeType = (input.hrNodeType || '').trim().toLowerCase();
  if (['executive', 'board', 'c_level', 'c-level'].includes(nodeType)) {
    return true;
  }

  const combinedTitle = [input.role, input.crmPosition, input.hrTitle]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  const executiveTitleKeywords = [
    'กรรมการผู้จัดการ',
    'รองกรรมการผู้จัดการ',
    'ประธานกรรมการ',
    'ประธานเจ้าหน้าที่บริหาร',
    'ประธานบริษัท',
    'ผู้จัดการทั่วไป',
    'ผู้บริหาร',
    'managing director',
    'general manager',
    'chief executive',
  ];

  if (executiveTitleKeywords.some((kw) => combinedTitle.includes(kw))) {
    return true;
  }

  return false;
}

