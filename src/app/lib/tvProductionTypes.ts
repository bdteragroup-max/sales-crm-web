import {
  isHeadOfSalesAndMarketing,
  isReadOnlyExecutive,
  isSuperUser,
} from '@/app/lib/roleHelper';
import { isProjectAdminUserRole } from '@/app/lib/peaPermitConfig';
import { isPurchasingRole, isStoreRole } from '@/app/lib/requisitionUtils';

export interface TvProductionStageItem {
  id: 'WAITING_PARTS' | 'ASSEMBLING' | 'QC_FAT' | 'SERVICE_REPAIR' | 'COMPLETED_MTD';
  label: string;
  subLabel: string;
  count: number;
  subMetricLabel: string;
  sharePercent: number;
  colorHex: string;
}

export interface TvProductionOrderQueueItem {
  id: string;
  orderNumber: string;
  customerOrStockLabel: string;
  jobOrItemSummary: string;
  cabinetCount: number;
  technicianLabel: string;
  amount: number;
  deadlineIso: string | null;
  daysRemaining: number | null; // negative = overdue
  statusLabel: string;
  statusTone: 'rose' | 'amber' | 'sky' | 'violet' | 'emerald';
}

export interface TvServiceRepairQueueItem {
  id: string;
  docType: 'RO' | 'CLAIM' | 'CASE';
  docNumber: string;
  customerName: string;
  modelOrSymptom: string;
  assigneeLabel: string;
  statusLabel: string;
  statusTone: 'rose' | 'amber' | 'sky' | 'violet' | 'emerald';
  updatedAtIso: string;
}

export interface TvTechnicianScheduleItem {
  id: string;
  taskCode: string;
  title: string;
  locationLabel: string;
  teamLabel: string;
  timeLabel: string;
  statusLabel: string;
  statusTone: 'emerald' | 'sky' | 'amber' | 'violet';
  scheduledDateIso: string;
  isToday: boolean;
}

export interface TvWorkshopTeamEntry {
  key: string;
  fullName: string;
  nickname: string | null;
  roleBadge: 'ช่างตู้/ผลิต' | 'ช่างเทคนิค' | 'งานซ่อม/บริการ';
  primaryMetricLabel: string;
  secondaryMetricLabel: string;
  totalPoints: number;
  scoreBarPercent: number;
}

export interface TvProductionTickerEvent {
  id: string;
  category: 'PRODUCTION' | 'REPAIR' | 'SCHEDULE';
  badge: string;
  text: string;
}

export type TvWorkshopFocusScope = 'ALL' | 'PRODUCTION_ONLY' | 'SERVICE_ONLY';

export interface ProductionTechTvBoardData {
  generatedAtIso: string;
  monthLabelTh: string;
  scopeLabel: string;
  selectedScope: TvWorkshopFocusScope;

  // Row 0 + Row 1 Summary
  productionSummary: {
    activeOrdersCount: number;
    waitingConfirmOrPartsCount: number;
    inProductionCount: number;
    overdueOrdersCount: number;
    activeCabinetsCount: number;
    completedOrdersMonthCount: number;
    activeOrdersValue: number;
  };

  qcFatSummary: {
    waitingQcCount: number;
    waitingFatCount: number;
    failedQcCount: number;
    passedQcCount: number;
    qcPassRatePct: number;
  };

  serviceSummary: {
    activeRepairOrdersCount: number;
    urgentClaimsCount: number;
    openServiceCasesCount: number;
    completedRepairsMonthCount: number;
  };

  scheduleSummary: {
    tasksTodayCount: number;
    tasksInProgressTodayCount: number;
    upcomingTasksCount: number;
    completedTasksMonthCount: number;
  };

  workshopHealth: {
    qualityAndOnTimePct: number;
    completedTotalMonthCount: number;
    urgentAttentionCount: number;
  };

  // Row 1 Right: 5 Workshop & Field Stages
  flowStages: TvProductionStageItem[];

  // Row 2 Left: Production Orders & QC/FAT Queue
  productionItems: TvProductionOrderQueueItem[];

  // Row 2 Center: Repair Orders (RO), Claims & Service Desk Queue
  serviceRepairItems: TvServiceRepairQueueItem[];

  // Row 2 Right: Technician Schedule + Workshop Team Leaderboard
  technicianScheduleItems: TvTechnicianScheduleItem[];
  teamLeaderboard: TvWorkshopTeamEntry[];

  // Bottom Live Ticker
  tickerEvents: TvProductionTickerEvent[];
}

/**
 * Checks whether a user role/department/position can access `/tv-views/production`:
 * Allowed:
 * - Production (`ฝ่ายผลิต`, `ผลิต`, `Production`, `หัวหน้าฝ่ายผลิต`)
 * - Technicians (`ช่างเทคนิค`, `ช่าง`, `ช่างประกอบ`, `ช่างตู้`, `Technician`)
 * - Service / Repair (`ฝ่ายบริการ`, `บริการ`, `ซ่อม`, `เซอร์วิส`, `Service`, `ผู้จัดการฝ่ายบริการ`, `อื่นๆ`)
 * - Head of Sales & Marketing, Executive, Super Admin
 */
export function canAccessProductionTechTvBoard(
  role?: string | null,
  department?: string | null,
  position?: string | null
): boolean {
  if (
    isSuperUser(role) ||
    isReadOnlyExecutive(role) ||
    isHeadOfSalesAndMarketing(role)
  ) {
    return true;
  }

  // Exclude Project Admin, Store, and Purchasing unless their title explicitly includes production/tech/service
  const rTrim = (role || '').trim().toLowerCase();
  if (rTrim === 'อื่นๆ') {
    return true;
  }

  if (isProjectAdminUserRole(role)) {
    return false;
  }

  const combined = [role, department, position]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const prodTechKeywords = [
    'production',
    'ผลิต',
    'technician',
    'ช่าง',
    'service',
    'บริการ',
    'เซอร์วิส',
    'ซ่อม',
    'cabinet',
    'qc',
    'fat',
  ];

  if (prodTechKeywords.some((kw) => combined.includes(kw))) {
    return true;
  }

  if (isStoreRole(role) || isPurchasingRole(role)) {
    return false;
  }

  return false;
}
