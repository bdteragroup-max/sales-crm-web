export type LogisticsDelayCategoryKey =
  | 'TRAFFIC_WEATHER'
  | 'WAREHOUSE_PROD_DELAY'
  | 'CUSTOMER_RESCHEDULE'
  | 'VEHICLE_ISSUE'
  | 'FLEET_CAPACITY'
  | 'COURIER_DELAY'
  | 'DOC_ACCOUNTING_HOLD'
  | 'OTHER';

export const LOGISTICS_DELAY_CATEGORIES: Array<{
  key: LogisticsDelayCategoryKey;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  {
    key: 'CUSTOMER_RESCHEDULE',
    label: 'ลูกค้าเลื่อนนัด / หน้างานไม่พร้อม / ติดต่อผู้รับไม่ได้',
    shortLabel: 'ลูกค้าเลื่อนนัด/ไม่พร้อม',
    color: '#f59e0b',
  },
  {
    key: 'WAREHOUSE_PROD_DELAY',
    label: 'รอสินค้าจากคลัง / ฝ่ายผลิตหรือ QC เสร็จล่าช้า',
    shortLabel: 'รอของคลัง/ผลิตช้า',
    color: '#f97316',
  },
  {
    key: 'TRAFFIC_WEATHER',
    label: 'การจราจรติดขัด / สภาพอากาศ (ฝนตกหนัก/น้ำท่วม)',
    shortLabel: 'รถติด/สภาพอากาศ',
    color: '#3b82f6',
  },
  {
    key: 'COURIER_DELAY',
    label: 'ขนส่งเอกชน (Courier / รถร่วม) จัดส่งล่าช้า',
    shortLabel: 'ขนส่งเอกชนล่าช้า',
    color: '#8b5cf6',
  },
  {
    key: 'FLEET_CAPACITY',
    label: 'คิวรถเต็ม / ปริมาณงานล้นรอบวิ่งรถ',
    shortLabel: 'คิวรถเต็ม/งานล้นรอบ',
    color: '#ec4899',
  },
  {
    key: 'VEHICLE_ISSUE',
    label: 'รถขนส่งขัดข้อง / ซ่อมบำรุง / อุบัติเหตุ',
    shortLabel: 'รถเสีย/อุบัติเหตุ',
    color: '#ef4444',
  },
  {
    key: 'DOC_ACCOUNTING_HOLD',
    label: 'รอเอกสารวางบิล / รอเคลียร์ยอดชำระเงินก่อนส่ง',
    shortLabel: 'รอเอกสาร/เคลียร์ยอด',
    color: '#06b6d4',
  },
  {
    key: 'OTHER',
    label: 'สาเหตุอื่นๆ (ระบุรายละเอียด)',
    shortLabel: 'อื่นๆ',
    color: '#64748b',
  },
];

export const LOGISTICS_DAMAGE_TYPES = [
  'กล่อง/บรรจุภัณฑ์บุบฉีกขาด',
  'ตัวเครื่อง/สินค้ามีรอยขีดข่วนหรือบุบ',
  'สินค้าแตกหัก/ชำรุดระหว่างขนส่ง',
  'เปียกชื้น/โดนน้ำระหว่างขนส่ง',
  'อุปกรณ์ไม่ครบ/สูญหายระหว่างนำส่ง',
  'อื่นๆ',
] as const;

export function getDelayCategoryLabel(key?: string | null): string {
  if (!key) return '';
  const found = LOGISTICS_DELAY_CATEGORIES.find((c) => c.key === key);
  return found ? found.shortLabel : key;
}

export type DeliveryTimelinessStatus =
  | 'ON_TIME'
  | 'LATE_DELIVERED'
  | 'LATE_PENDING'
  | 'PENDING';

export type UnifiedDeliverySourceType =
  | 'JOB'
  | 'REQUISITION'
  | 'REPAIR_DELIVERY'
  | 'MANUAL';

export interface UnifiedLogisticsDeliveryItem {
  deliveryKey: string;
  sourceType: UnifiedDeliverySourceType;
  sourceId: string;
  stopId: string | null;
  jobId: string | null;
  requisitionId: string | null;
  repairDeliveryId: string | null;
  referenceNumber: string;
  tripId: string | null;
  tripNumber: string | null;
  customerName: string;
  destination: string;
  itemSummary: string;
  driverOrCarrier: string;
  transportMethod: 'INTERNAL' | 'EXTERNAL';
  vehiclePlate: string | null;
  targetDate: string | null;
  deliveredAt: string | null;
  isDelivered: boolean;
  timeliness: DeliveryTimelinessStatus;
  daysLate: number;
  isLateOverride: boolean | null;
  delayCategory: string | null;
  delayReason: string | null;
  hasDamage: boolean;
  damageType: string | null;
  damageNote: string | null;
  damageReportCaseNo: string | null;
  remarkUpdatedBy: string | null;
  remarkUpdatedAt: string | null;
}

export interface TransportDamageCaseSummary {
  id: string;
  caseNumber: string;
  itemName: string;
  damageType: string;
  damagedQuantity: number;
  unit: string;
  status: string;
  incidentDate: string | null;
  reporterName: string;
  reporterDepartment: string | null;
  suspectedCause: string | null;
}

export interface LogisticsDashboardKpis {
  totalDeliveries: number;
  completedDeliveries: number;
  pendingOnScheduleCount: number;
  onTimeCount: number;
  onTimeRatePct: number;
  lateTotalCount: number;
  lateDeliveredCount: number;
  overduePendingCount: number;
  lateRatePct: number;
  lateWithReasonCount: number;
  lateMissingReasonCount: number;
  damagedDeliveriesCount: number;
  intactDeliveriesCount: number;
  intactRatePct: number;
  transportDamageCasesCount: number;
  slaPassed: boolean;
}

export interface LogisticsDailyBucket {
  dayLabel: string;
  dateKey: string;
  onTime: number;
  late: number;
  damaged: number;
  total: number;
}

export interface LogisticsDelayReasonBreakdownItem {
  key: string;
  label: string;
  count: number;
  pct: number;
  color: string;
}

export interface LogisticsDriverBreakdownItem {
  name: string;
  onTime: number;
  late: number;
  damaged: number;
  pending: number;
  total: number;
  onTimeRatePct: number;
}

export interface LogisticsDashboardData {
  yearCe: number;
  month: number;
  monthLabelTh: string;
  canEditRemarks: boolean;
  kpis: LogisticsDashboardKpis;
  dailyTrend: LogisticsDailyBucket[];
  delayReasonsBreakdown: LogisticsDelayReasonBreakdownItem[];
  driverBreakdown: LogisticsDriverBreakdownItem[];
  deliveries: UnifiedLogisticsDeliveryItem[];
  transportDamageCases: TransportDamageCaseSummary[];
}
