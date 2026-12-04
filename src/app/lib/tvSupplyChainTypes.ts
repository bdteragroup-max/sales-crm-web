import {
  isHeadOfSalesAndMarketing,
  isReadOnlyExecutive,
  isSuperUser,
  isTransportStaff,
} from '@/app/lib/roleHelper';
import { isProjectAdminUserRole } from '@/app/lib/peaPermitConfig';
import { isPurchasingRole, isStoreRole } from '@/app/lib/requisitionUtils';

export interface TvSupplyChainStageItem {
  id: 'PR_OPEN' | 'PO_INBOUND' | 'STORE_PICK' | 'IN_TRANSIT' | 'COMPLETED_MTD';
  label: string;
  subLabel: string;
  count: number;
  subMetricLabel: string;
  sharePercent: number;
  colorHex: string;
}

export interface TvProcurementQueueItem {
  id: string;
  docType: 'PR' | 'PO';
  docNumber: string;
  vendorOrRequester: string;
  projectOrJobName: string;
  itemSummary: string;
  amount: number | null;
  dueDateIso: string | null;
  daysRemaining: number | null; // negative = overdue
  statusLabel: string;
  statusTone: 'rose' | 'amber' | 'sky' | 'emerald' | 'violet';
}

export interface TvWarehouseReqItem {
  id: string;
  requisitionNumber: string;
  requisitionType: string;
  branch: string;
  projectOrSite: string;
  itemSummary: string;
  itemCount: number;
  requesterName: string;
  requesterNickname: string | null;
  statusLabel: string;
  statusTone: 'amber' | 'sky' | 'violet' | 'emerald' | 'rose';
  updatedAtIso: string;
}

export interface TvLogisticsTripItem {
  id: string;
  tripNumber: string;
  tripDateIso: string;
  departureTime: string | null;
  status: string;
  statusLabel: string;
  statusTone: 'emerald' | 'sky' | 'amber' | 'violet';
  vehicleLabel: string;
  driverName: string;
  driverNickname: string | null;
  routeZone: string;
  originBranch: string;
  totalStops: number;
  deliveredStops: number;
  isToday: boolean;
}

export interface TvSupplyTeamMemberEntry {
  key: string;
  fullName: string;
  nickname: string | null;
  departmentBadge: 'ขนส่ง' | 'คลังสินค้า' | 'จัดซื้อ';
  primaryMetricLabel: string;
  secondaryMetricLabel: string;
  totalActionsCount: number;
  scoreBarPercent: number;
}

export interface TvSupplyTickerEvent {
  id: string;
  category: 'PROCUREMENT' | 'WAREHOUSE' | 'LOGISTICS';
  badge: string;
  text: string;
}

export interface SupplyChainTvBoardData {
  generatedAtIso: string;
  monthLabelTh: string;
  scopeLabel: string;
  selectedBranch: string;
  availableBranches: Array<{ code: string; label: string }>;

  // Row 0 + Row 1 Summary
  procurementSummary: {
    openPrCount: number;
    prMonthCount: number;
    pendingPoCount: number;
    pendingPoAmount: number;
    overduePoCount: number;
    receivedPoMonthCount: number;
    receivedPoMonthAmount: number;
  };

  warehouseSummary: {
    waitingPickCount: number; // APPROVED & not yet dispensed
    pendingApprovalCount: number; // PENDING_APPROVAL
    waitingTransportSignCount: number;
    returnPendingCount: number;
    dispensedMonthCount: number;
    goodsReturnsMonthCount: number;
  };

  logisticsSummary: {
    tripsTodayCount: number;
    activeInTransitCount: number; // LOADING or IN_TRANSIT
    plannedUpcomingCount: number;
    stopsTodayTotal: number;
    stopsTodayDelivered: number;
    stopsMonthDelivered: number;
    stopsMonthTotal: number;
    failedOrRescheduledStopsCount: number;
  };

  fulfillmentHealth: {
    fulfillmentRatePct: number;
    completedOpsMonthCount: number;
    urgentAttentionCount: number;
    poInboundCompletionPct: number;
  };

  // Row 1 Right: 5 End-to-End Supply Chain Stages
  flowStages: TvSupplyChainStageItem[];

  // Row 2 Left: Procurement PR & Inbound PO Queue
  procurementItems: TvProcurementQueueItem[];

  // Row 2 Center: Warehouse Requisition & Return Queue
  warehouseItems: TvWarehouseReqItem[];

  // Row 2 Right: Logistics Active/Today Trips + Team Leaderboard
  logisticsTrips: TvLogisticsTripItem[];
  teamLeaderboard: TvSupplyTeamMemberEntry[];

  // Bottom Live Ticker
  tickerEvents: TvSupplyTickerEvent[];
}

/**
 * Checks whether a user role/department/position can access `/tv-views/supply-chain`:
 * Allowed:
 * - Store / Warehouse (`สโตร์`, `คลังสินค้า`, `Store`, `Warehouse`, `Admin`)
 * - Purchasing (`จัดซื้อ`, `Purchasing`, `Procurement`)
 * - Logistics / Transport (`ขนส่ง`, `จัดส่ง`, `Logistics`, `Shipping`, `Driver`)
 * - Combined managers (`ผู้จัดการคลังสินค้าและจัดซื้อ`, `ผู้จัดการคลังสินค้าและจัดซื้อและขนส่ง`, `ผู้จัดการขนส่ง`)
 * - Head of Sales & Marketing, Executive, Super Admin
 */
export function canAccessSupplyChainTvBoard(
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

  // Project Admin (`Project Admin` / `แอดมินโปรเจค`) belongs to the Projects board, not Store
  if (isProjectAdminUserRole(role)) {
    return false;
  }

  if (isStoreRole(role) || isPurchasingRole(role) || isTransportStaff(role)) {
    return true;
  }

  const combined = [role, department, position]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Exclude Project Admin (`แอดมินโปรเจค` / `แอดมินโครงการ`) from matching generic `admin`
  const supplyKeywords = [
    'คลังสินค้า',
    'คลัง',
    'สโตร์',
    'store',
    'warehouse',
    'จัดซื้อ',
    'purchasing',
    'procurement',
    'purchase',
    'ขนส่ง',
    'จัดส่ง',
    'logistics',
    'โลจิสติกส์',
    'shipping',
    'transport',
    'driver',
    'พนักงานขับรถ',
  ];

  return supplyKeywords.some((kw) => combined.includes(kw));
}
