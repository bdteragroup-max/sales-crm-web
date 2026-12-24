'use server';

import { revalidatePath } from 'next/cache';
import prisma from '@/app/lib/db';
import { resolveLogisticsPermissions } from '@/app/actions/logistics';
import { toBangkokDateKey } from '@/app/lib/logisticsTypes';
import {
  LOGISTICS_DELAY_CATEGORIES,
  type DeliveryTimelinessStatus,
  type LogisticsDailyBucket,
  type LogisticsDashboardData,
  type LogisticsDelayReasonBreakdownItem,
  type LogisticsDriverBreakdownItem,
  type TransportDamageCaseSummary,
  type UnifiedDeliverySourceType,
  type UnifiedLogisticsDeliveryItem,
} from '@/app/lib/logisticsDashboardTypes';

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

type GlobalRemarksSchemaState = typeof globalThis & {
  __logisticsRemarksSchemaReady?: boolean;
  __logisticsRemarksSchemaPromise?: Promise<void> | null;
};

const globalRemarksState = globalThis as GlobalRemarksSchemaState;

export async function ensureLogisticsRemarksSchema(): Promise<void> {
  if (globalRemarksState.__logisticsRemarksSchemaReady) return;
  if (globalRemarksState.__logisticsRemarksSchemaPromise) {
    return globalRemarksState.__logisticsRemarksSchemaPromise;
  }

  const run = async () => {
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "logistics_delivery_remarks" (
          "delivery_key" VARCHAR(120) PRIMARY KEY,
          "source_type" VARCHAR(30) NOT NULL,
          "source_id" TEXT NOT NULL,
          "stop_id" TEXT,
          "job_id" TEXT,
          "requisition_id" TEXT,
          "repair_delivery_id" TEXT,
          "reference_number" VARCHAR(80),
          "is_late_override" BOOLEAN,
          "delay_category" VARCHAR(60),
          "delay_reason" TEXT,
          "has_damage" BOOLEAN NOT NULL DEFAULT false,
          "damage_type" VARCHAR(100),
          "damage_note" TEXT,
          "damage_report_case_no" VARCHAR(80),
          "updated_by_id" TEXT,
          "updated_by_name" VARCHAR(150),
          "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
          "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "idx_log_deliv_remarks_stop" ON "logistics_delivery_remarks"("stop_id");
        CREATE INDEX IF NOT EXISTS "idx_log_deliv_remarks_job" ON "logistics_delivery_remarks"("job_id");
        CREATE INDEX IF NOT EXISTS "idx_log_deliv_remarks_req" ON "logistics_delivery_remarks"("requisition_id");
        CREATE INDEX IF NOT EXISTS "idx_log_deliv_remarks_rd" ON "logistics_delivery_remarks"("repair_delivery_id");
        ALTER TABLE "logistics_delivery_remarks" ENABLE ROW LEVEL SECURITY;
      `);
      globalRemarksState.__logisticsRemarksSchemaReady = true;
    } finally {
      globalRemarksState.__logisticsRemarksSchemaPromise = null;
    }
  };

  globalRemarksState.__logisticsRemarksSchemaPromise = run();
  return globalRemarksState.__logisticsRemarksSchemaPromise;
}

interface RawDeliveryRemarkRow {
  delivery_key: string;
  source_type: string;
  source_id: string;
  stop_id: string | null;
  job_id: string | null;
  requisition_id: string | null;
  repair_delivery_id: string | null;
  reference_number: string | null;
  is_late_override: boolean | null;
  delay_category: string | null;
  delay_reason: string | null;
  has_damage: boolean;
  damage_type: string | null;
  damage_note: string | null;
  damage_report_case_no: string | null;
  updated_by_id: string | null;
  updated_by_name: string | null;
  updated_at: Date;
}

function getBangkokCurrentMonthYear(): { month: number; yearCe: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(new Date());
  const month = Number(parts.find((p) => p.type === 'month')?.value || new Date().getMonth() + 1);
  const yearCe = Number(parts.find((p) => p.type === 'year')?.value || new Date().getFullYear());
  return { month, yearCe };
}

function getBangkokMonthBounds(yearCe: number, month: number): {
  monthStart: Date;
  monthEnd: Date;
  daysInMonth: number;
} {
  const mm = String(month).padStart(2, '0');
  const nextYear = month === 12 ? yearCe + 1 : yearCe;
  const nextMm = String(month === 12 ? 1 : month + 1).padStart(2, '0');
  const daysInMonth = new Date(yearCe, month, 0).getDate();
  return {
    monthStart: new Date(`${yearCe}-${mm}-01T00:00:00.000+07:00`),
    monthEnd: new Date(`${nextYear}-${nextMm}-01T00:00:00.000+07:00`),
    daysInMonth,
  };
}

function diffCalendarDays(targetKey: string, endKey: string): number {
  const [ty, tm, td] = targetKey.split('-').map(Number);
  const [ey, em, ed] = endKey.split('-').map(Number);
  const tUtc = Date.UTC(ty, tm - 1, td);
  const eUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.round((eUtc - tUtc) / 86400000));
}

function summarizeRequisitionItemsShort(itemsJson: unknown): string {
  if (!Array.isArray(itemsJson) || itemsJson.length === 0) return 'รายการวัสดุตามใบเบิก';
  const parts = itemsJson
    .slice(0, 3)
    .map((raw) => {
      if (!raw || typeof raw !== 'object') return '';
      const r = raw as Record<string, unknown>;
      const name = String(r.detail || r.name || '').trim();
      const qty = r.quantity !== undefined && r.quantity !== '' ? ` x${String(r.quantity)}` : '';
      return `${name}${qty}`.trim();
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'รายการวัสดุตามใบเบิก';
}

export async function getLogisticsDashboardData(params?: {
  yearCe?: number;
  month?: number;
}): Promise<{
  success: boolean;
  data?: LogisticsDashboardData;
  unauthorized?: boolean;
  error?: string;
}> {
  try {
    await ensureLogisticsRemarksSchema();
    const { user, permissions } = await resolveLogisticsPermissions();
    if (!user || !permissions) {
      return { success: false, unauthorized: true, error: 'กรุณาเข้าสู่ระบบ' };
    }
    if (!permissions.canAccess) {
      return {
        success: false,
        unauthorized: true,
        error: 'สงวนสิทธิ์เฉพาะแผนกขนส่ง คลังสินค้า จัดซื้อ และผู้บริหาร',
      };
    }

    const cur = getBangkokCurrentMonthYear();
    const yearCe = params?.yearCe && params.yearCe >= 2020 ? params.yearCe : cur.yearCe;
    const month = params?.month && params.month >= 1 && params.month <= 12 ? params.month : cur.month;
    const { monthStart, monthEnd, daysInMonth } = getBangkokMonthBounds(yearCe, month);
    const monthLabelTh = `${THAI_MONTH_NAMES[month - 1] || ''} ${yearCe + 543}`;

    // Query all 4 delivery sources + DamageReports in parallel
    const [tripStops, jobLogsAndScheduled, repairDeliveries, requisitions, damageReportsRaw] =
      await Promise.all([
        prisma.logisticsTripStop
          .findMany({
            where: {
              trip: { status: { not: 'CANCELLED' } },
              OR: [
                { deliveredAt: { gte: monthStart, lt: monthEnd } },
                {
                  deliveredAt: null,
                  OR: [
                    { targetDate: { gte: monthStart, lt: monthEnd } },
                    { trip: { tripDate: { gte: monthStart, lt: monthEnd } } },
                  ],
                },
              ],
            },
            include: {
              trip: {
                select: {
                  id: true,
                  tripNumber: true,
                  tripDate: true,
                  status: true,
                  transportType: true,
                  vehiclePlate: true,
                  courierName: true,
                  driverName: true,
                },
              },
            },
            orderBy: [{ deliveredAt: 'desc' }, { createdAt: 'desc' }],
          })
          .catch(() => []),

        prisma.job.findMany({
          where: {
            OR: [
              {
                stepLogs: {
                  some: {
                    step: { in: ['delivery', 'store_send', 'service_return'] },
                    completedAt: { gte: monthStart, lt: monthEnd },
                  },
                },
              },
              { deliveryDate: { gte: monthStart, lt: monthEnd } },
              {
                currentStep: { in: ['delivery', 'service_return'] },
                requiredDeliveryDate: { gte: monthStart, lt: monthEnd },
              },
            ],
          },
          select: {
            id: true,
            jobNumber: true,
            jobType: true,
            customerName: true,
            item: true,
            currentStep: true,
            deliveryMethod: true,
            courierCompany: true,
            deliveryDate: true,
            requiredDeliveryDate: true,
            updatedAt: true,
            stepLogs: {
              where: { step: { in: ['delivery', 'store_send', 'service_return'] } },
              orderBy: { completedAt: 'desc' },
              select: {
                step: true,
                completedBy: true,
                completedAt: true,
                note: true,
              },
            },
            quotation: {
              select: {
                company: {
                  select: {
                    shippingAddress: true,
                    shippingProvince: true,
                    address: true,
                    province: true,
                  },
                },
              },
            },
          },
        }),

        prisma.repairDelivery.findMany({
          where: {
            status: { not: 'Cancelled' },
            OR: [
              { deliveryDate: { gte: monthStart, lt: monthEnd } },
              { signedCompletedAt: { gte: monthStart, lt: monthEnd } },
              {
                deliveryDate: null,
                createdAt: { gte: monthStart, lt: monthEnd },
              },
            ],
          },
          select: {
            id: true,
            deliveryNumber: true,
            jobId: true,
            jobName: true,
            company: true,
            customer: true,
            siteAddress: true,
            address: true,
            deliveryDate: true,
            signedCompletedAt: true,
            sigReceiverUrl: true,
            nameSender: true,
            sender: true,
            status: true,
            updatedAt: true,
          },
        }),

        prisma.materialRequisition.findMany({
          where: {
            status: {
              in: [
                'APPROVED',
                'IN_PROGRESS',
                'DISPENSED',
                'COMPLETED',
                'RETURN_PENDING',
                'RETURNED',
              ],
            },
            OR: [
              { receivedAt: { gte: monthStart, lt: monthEnd } },
              { transportSignedAt: { gte: monthStart, lt: monthEnd } },
              {
                receivedAt: null,
                deliveryDate: { gte: monthStart, lt: monthEnd },
              },
            ],
          },
          select: {
            id: true,
            requisitionNumber: true,
            company: true,
            projectName: true,
            destinationSite: true,
            branch: true,
            items: true,
            status: true,
            deliveryDate: true,
            receivedAt: true,
            transportName: true,
            transportType: true,
            transportCompany: true,
          },
        }),

        prisma.damageReport
          .findMany({
            where: {
              status: { not: 'CANCELLED' },
              OR: [
                { incidentDate: { gte: monthStart, lt: monthEnd } },
                { discoveredDate: { gte: monthStart, lt: monthEnd } },
                { createdAt: { gte: monthStart, lt: monthEnd } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              caseNumber: true,
              itemName: true,
              damageType: true,
              damagedQuantity: true,
              unit: true,
              status: true,
              incidentDate: true,
              discoveredDate: true,
              reporterName: true,
              reporterDepartment: true,
              suspectedCause: true,
              duringIncident: true,
              siteLocation: true,
            },
          })
          .catch(() => []),
      ]);

    // Index jobs by ID for quick requiredDeliveryDate enrichment on TripStops
    const jobById = new Map(jobLogsAndScheduled.map((j) => [j.id, j]));

    // Track covered source IDs to prevent double counting
    const coveredJobIds = new Set<string>();
    const coveredReqIds = new Set<string>();
    const coveredRdIds = new Set<string>();

    interface DraftUnifiedRow {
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
      targetDate: Date | null;
      deliveredAt: Date | null;
      isDelivered: boolean;
      stopStatus: string | null;
      fallbackFailReason: string | null;
    }

    const drafts: DraftUnifiedRow[] = [];

    // 1. Add TripStops first (richest operational record)
    for (const st of tripStops) {
      if (st.jobId) coveredJobIds.add(st.jobId);
      if (st.requisitionId) coveredReqIds.add(st.requisitionId);
      if (st.repairDeliveryId) coveredRdIds.add(st.repairDeliveryId);

      const linkedJob = st.jobId ? jobById.get(st.jobId) : undefined;
      const srcType = (
        ['JOB', 'REQUISITION', 'REPAIR_DELIVERY', 'MANUAL'].includes(st.sourceType)
          ? st.sourceType
          : 'MANUAL'
      ) as UnifiedDeliverySourceType;

      const canonicalKey = st.jobId
        ? `JOB:${st.jobId}`
        : st.requisitionId
          ? `REQ:${st.requisitionId}`
          : st.repairDeliveryId
            ? `RD:${st.repairDeliveryId}`
            : `STOP:${st.id}`;

      const sourceId = st.jobId || st.requisitionId || st.repairDeliveryId || st.id;
      const isExternal =
        st.trip.transportType === 'EXTERNAL' || st.deliveryMethod === 'courier';
      const carrierLabel = isExternal
        ? st.courierCompany || st.trip.courierName || st.trip.driverName || 'ขนส่งเอกชน'
        : st.trip.driverName || 'พนักงานขับรถ';

      const effectiveTarget =
        st.targetDate || linkedJob?.requiredDeliveryDate || st.trip.tripDate || null;

      drafts.push({
        deliveryKey: canonicalKey,
        sourceType: srcType,
        sourceId,
        stopId: st.id,
        jobId: st.jobId,
        requisitionId: st.requisitionId,
        repairDeliveryId: st.repairDeliveryId,
        referenceNumber: st.referenceNumber || linkedJob?.jobNumber || st.trip.tripNumber,
        tripId: st.trip.id,
        tripNumber: st.trip.tripNumber,
        customerName: st.customerName,
        destination: st.destination || st.province || '-',
        itemSummary: st.itemSummary || linkedJob?.item || '-',
        driverOrCarrier: carrierLabel,
        transportMethod: isExternal ? 'EXTERNAL' : 'INTERNAL',
        vehiclePlate: st.trip.vehiclePlate,
        targetDate: effectiveTarget ? new Date(effectiveTarget) : null,
        deliveredAt: st.deliveredAt ? new Date(st.deliveredAt) : null,
        isDelivered: st.status === 'DELIVERED',
        stopStatus: st.status,
        fallbackFailReason: st.failReason || null,
      });
    }

    // 2. Add Jobs not already covered by TripStops
    for (const j of jobLogsAndScheduled) {
      if (coveredJobIds.has(j.id)) continue;
      coveredJobIds.add(j.id);

      const latestDelivLog = j.stepLogs[0];
      const isDelivered = Boolean(latestDelivLog);
      const actualDelivAt = latestDelivLog?.completedAt || (isDelivered ? j.deliveryDate : null);

      const isCourier = j.deliveryMethod === 'courier';
      const carrierLabel = isCourier
        ? j.courierCompany || 'ขนส่งเอกชน'
        : latestDelivLog?.completedBy || 'ทีมขนส่ง';
      const comp = j.quotation?.company;
      const dest =
        [comp?.shippingAddress || comp?.address, comp?.shippingProvince || comp?.province]
          .filter(Boolean)
          .join(' ') || '-';

      drafts.push({
        deliveryKey: `JOB:${j.id}`,
        sourceType: 'JOB',
        sourceId: j.id,
        stopId: null,
        jobId: j.id,
        requisitionId: null,
        repairDeliveryId: null,
        referenceNumber: j.jobNumber,
        tripId: null,
        tripNumber: null,
        customerName: j.customerName,
        destination: dest,
        itemSummary: j.item || j.jobType || '-',
        driverOrCarrier: carrierLabel,
        transportMethod: isCourier ? 'EXTERNAL' : 'INTERNAL',
        vehiclePlate: null,
        targetDate: j.requiredDeliveryDate ? new Date(j.requiredDeliveryDate) : j.deliveryDate ? new Date(j.deliveryDate) : null,
        deliveredAt: actualDelivAt ? new Date(actualDelivAt) : null,
        isDelivered,
        stopStatus: null,
        fallbackFailReason: null,
      });
    }

    // 3. Add RepairDeliveries (DN) not already covered by TripStops or Jobs
    for (const rd of repairDeliveries) {
      if (coveredRdIds.has(rd.id)) continue;
      if (rd.jobId && coveredJobIds.has(rd.jobId)) continue;
      coveredRdIds.add(rd.id);

      const isDelivered = Boolean(rd.sigReceiverUrl) || rd.status === 'Completed';
      const actualAt = isDelivered
        ? rd.signedCompletedAt || rd.deliveryDate || rd.updatedAt
        : null;

      drafts.push({
        deliveryKey: `RD:${rd.id}`,
        sourceType: 'REPAIR_DELIVERY',
        sourceId: rd.id,
        stopId: null,
        jobId: rd.jobId || null,
        requisitionId: null,
        repairDeliveryId: rd.id,
        referenceNumber: rd.deliveryNumber,
        tripId: null,
        tripNumber: null,
        customerName: rd.company || rd.customer || rd.jobName || rd.deliveryNumber,
        destination: rd.siteAddress || rd.address || '-',
        itemSummary: rd.jobName || 'ใบส่งมอบงาน/สินค้า (DN)',
        driverOrCarrier: rd.nameSender || rd.sender || 'ทีมขนส่ง',
        transportMethod: 'INTERNAL',
        vehiclePlate: null,
        targetDate: rd.deliveryDate ? new Date(rd.deliveryDate) : null,
        deliveredAt: actualAt ? new Date(actualAt) : null,
        isDelivered,
        stopStatus: null,
        fallbackFailReason: null,
      });
    }

    // 4. Add MaterialRequisitions not already covered by TripStops
    for (const req of requisitions) {
      if (coveredReqIds.has(req.id)) continue;
      coveredReqIds.add(req.id);

      const isDelivered = Boolean(req.receivedAt) || req.status === 'COMPLETED';
      const isExternal = req.transportType === 'EXTERNAL';

      drafts.push({
        deliveryKey: `REQ:${req.id}`,
        sourceType: 'REQUISITION',
        sourceId: req.id,
        stopId: null,
        jobId: null,
        requisitionId: req.id,
        repairDeliveryId: null,
        referenceNumber: req.requisitionNumber,
        tripId: null,
        tripNumber: null,
        customerName: req.projectName || `ใบเบิก (${req.company})`,
        destination: req.destinationSite || req.projectName || req.branch || '-',
        itemSummary: summarizeRequisitionItemsShort(req.items),
        driverOrCarrier: req.transportName || req.transportCompany || 'ทีมขนส่ง',
        transportMethod: isExternal ? 'EXTERNAL' : 'INTERNAL',
        vehiclePlate: null,
        targetDate: req.deliveryDate ? new Date(req.deliveryDate) : null,
        deliveredAt: req.receivedAt ? new Date(req.receivedAt) : null,
        isDelivered,
        stopStatus: null,
        fallbackFailReason: null,
      });
    }

    // Fetch remarks for all candidate keys / IDs in one query
    const candidateKeys = drafts.map((d) => d.deliveryKey);
    const stopIds = drafts.map((d) => d.stopId).filter((v): v is string => Boolean(v));

    let remarkRows: RawDeliveryRemarkRow[] = [];
    if (candidateKeys.length > 0 || stopIds.length > 0) {
      remarkRows = await prisma.$queryRaw<RawDeliveryRemarkRow[]>`
        SELECT
          "delivery_key",
          "source_type",
          "source_id",
          "stop_id",
          "job_id",
          "requisition_id",
          "repair_delivery_id",
          "reference_number",
          "is_late_override",
          "delay_category",
          "delay_reason",
          "has_damage",
          "damage_type",
          "damage_note",
          "damage_report_case_no",
          "updated_by_id",
          "updated_by_name",
          "updated_at"
        FROM "logistics_delivery_remarks"
        WHERE "delivery_key" = ANY(${candidateKeys}::text[])
           OR ("stop_id" IS NOT NULL AND "stop_id" = ANY(${stopIds}::text[]))
      `;
    }

    const remarkByKey = new Map<string, RawDeliveryRemarkRow>();
    const remarkByStopId = new Map<string, RawDeliveryRemarkRow>();
    for (const r of remarkRows) {
      remarkByKey.set(r.delivery_key, r);
      if (r.stop_id) remarkByStopId.set(r.stop_id, r);
    }

    const todayKey = toBangkokDateKey(new Date());

    // Build final unified items & KPIs
    let completedDeliveries = 0;
    let pendingOnScheduleCount = 0;
    let onTimeCount = 0;
    let lateDeliveredCount = 0;
    let overduePendingCount = 0;
    let lateWithReasonCount = 0;
    let damagedDeliveriesCount = 0;

    // Daily buckets for the selected month
    const dailyMap = new Map<string, LogisticsDailyBucket>();
    const mmStr = String(month).padStart(2, '0');
    for (let day = 1; day <= daysInMonth; day++) {
      const ddStr = String(day).padStart(2, '0');
      const dKey = `${yearCe}-${mmStr}-${ddStr}`;
      dailyMap.set(dKey, {
        dayLabel: `${day}`,
        dateKey: dKey,
        onTime: 0,
        late: 0,
        damaged: 0,
        total: 0,
      });
    }

    const delayReasonCounts = new Map<string, number>();
    const driverMap = new Map<
      string,
      { name: string; onTime: number; late: number; damaged: number; pending: number; total: number }
    >();

    const linkedDamageCaseNumbers = new Set<string>();

    const deliveries: UnifiedLogisticsDeliveryItem[] = drafts.map((d) => {
      const remark =
        remarkByKey.get(d.deliveryKey) || (d.stopId ? remarkByStopId.get(d.stopId) : undefined);

      const targetKey = d.targetDate ? toBangkokDateKey(d.targetDate) : null;
      const deliveredKey = d.deliveredAt ? toBangkokDateKey(d.deliveredAt) : null;

      const delayCategory = remark?.delay_category || null;
      const delayReason = remark?.delay_reason || d.fallbackFailReason || null;
      const isLateOverride = remark?.is_late_override ?? null;

      let timeliness: DeliveryTimelinessStatus = 'PENDING';
      let daysLate = 0;

      if (d.isDelivered) {
        completedDeliveries++;
        const autoLate = Boolean(targetKey && deliveredKey && deliveredKey > targetKey);
        const isLate =
          isLateOverride === true
            ? true
            : isLateOverride === false
              ? false
              : autoLate || Boolean(delayCategory || remark?.delay_reason);

        if (isLate) {
          timeliness = 'LATE_DELIVERED';
          lateDeliveredCount++;
          if (targetKey && deliveredKey && deliveredKey > targetKey) {
            daysLate = diffCalendarDays(targetKey, deliveredKey);
          }
          if (delayCategory || delayReason) {
            lateWithReasonCount++;
          }
        } else {
          timeliness = 'ON_TIME';
          onTimeCount++;
        }
      } else {
        const isFailedStop = d.stopStatus === 'FAILED' || d.stopStatus === 'RESCHEDULED';
        const isPastDue = Boolean(targetKey && todayKey > targetKey);
        if (isLateOverride === true || isFailedStop || isPastDue) {
          timeliness = 'LATE_PENDING';
          overduePendingCount++;
          if (targetKey && todayKey > targetKey) {
            daysLate = diffCalendarDays(targetKey, todayKey);
          }
          if (delayCategory || delayReason) {
            lateWithReasonCount++;
          }
        } else {
          timeliness = 'PENDING';
          pendingOnScheduleCount++;
        }
      }

      const hasDamage = Boolean(remark?.has_damage);
      if (hasDamage) {
        damagedDeliveriesCount++;
      }
      if (remark?.damage_report_case_no) {
        linkedDamageCaseNumbers.add(remark.damage_report_case_no.trim().toUpperCase());
      }

      // Populate Daily Bucket (anchored by deliveredAt or targetDate)
      const bucketDateKey = deliveredKey || targetKey;
      if (bucketDateKey && dailyMap.has(bucketDateKey)) {
        const b = dailyMap.get(bucketDateKey)!;
        b.total++;
        if (timeliness === 'ON_TIME') b.onTime++;
        if (timeliness === 'LATE_DELIVERED' || timeliness === 'LATE_PENDING') b.late++;
        if (hasDamage) b.damaged++;
      }

      // Delay Reason Aggregation
      if (timeliness === 'LATE_DELIVERED' || timeliness === 'LATE_PENDING') {
        const catKey = delayCategory || (delayReason ? 'OTHER' : 'UNSPECIFIED');
        delayReasonCounts.set(catKey, (delayReasonCounts.get(catKey) || 0) + 1);
      }

      // Driver / Carrier Aggregation
      const driverKey = (d.driverOrCarrier || 'ไม่ระบุผู้ส่ง').trim();
      if (!driverMap.has(driverKey)) {
        driverMap.set(driverKey, {
          name: driverKey,
          onTime: 0,
          late: 0,
          damaged: 0,
          pending: 0,
          total: 0,
        });
      }
      const drv = driverMap.get(driverKey)!;
      drv.total++;
      if (timeliness === 'ON_TIME') drv.onTime++;
      else if (timeliness === 'LATE_DELIVERED' || timeliness === 'LATE_PENDING') drv.late++;
      else drv.pending++;
      if (hasDamage) drv.damaged++;

      return {
        deliveryKey: d.deliveryKey,
        sourceType: d.sourceType,
        sourceId: d.sourceId,
        stopId: d.stopId,
        jobId: d.jobId,
        requisitionId: d.requisitionId,
        repairDeliveryId: d.repairDeliveryId,
        referenceNumber: d.referenceNumber,
        tripId: d.tripId,
        tripNumber: d.tripNumber,
        customerName: d.customerName,
        destination: d.destination,
        itemSummary: d.itemSummary,
        driverOrCarrier: driverKey,
        transportMethod: d.transportMethod,
        vehiclePlate: d.vehiclePlate,
        targetDate: d.targetDate ? d.targetDate.toISOString() : null,
        deliveredAt: d.deliveredAt ? d.deliveredAt.toISOString() : null,
        isDelivered: d.isDelivered,
        timeliness,
        daysLate,
        isLateOverride,
        delayCategory,
        delayReason,
        hasDamage,
        damageType: remark?.damage_type || null,
        damageNote: remark?.damage_note || null,
        damageReportCaseNo: remark?.damage_report_case_no || null,
        remarkUpdatedBy: remark?.updated_by_name || null,
        remarkUpdatedAt: remark?.updated_at ? new Date(remark.updated_at).toISOString() : null,
      };
    });

    // Sort deliveries: Late missing reason & Damaged first, then Late, then On-time/Pending by date desc
    deliveries.sort((a, b) => {
      const score = (x: UnifiedLogisticsDeliveryItem) => {
        if (
          (x.timeliness === 'LATE_DELIVERED' || x.timeliness === 'LATE_PENDING') &&
          !x.delayCategory &&
          !x.delayReason
        )
          return 0;
        if (x.hasDamage) return 1;
        if (x.timeliness === 'LATE_PENDING') return 2;
        if (x.timeliness === 'LATE_DELIVERED') return 3;
        if (x.timeliness === 'PENDING') return 4;
        return 5;
      };
      const sa = score(a);
      const sb = score(b);
      if (sa !== sb) return sa - sb;
      const ta = new Date(a.deliveredAt || a.targetDate || 0).getTime();
      const tb = new Date(b.deliveredAt || b.targetDate || 0).getTime();
      return tb - ta;
    });

    // Filter DamageReport cases related to transport/delivery
    const transportKeywords = ['ขนส่ง', 'จัดส่ง', 'ส่งของ', 'ระหว่างทาง', 'รถขนส่ง', 'ขับรถ', 'logistic', 'transport'];
    const transportDamageCases: TransportDamageCaseSummary[] = damageReportsRaw
      .filter((dr) => {
        if (linkedDamageCaseNumbers.has(dr.caseNumber.toUpperCase())) return true;
        const hay = [
          dr.reporterDepartment,
          dr.damageType,
          dr.suspectedCause,
          dr.duringIncident,
          dr.siteLocation,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return transportKeywords.some((kw) => hay.includes(kw));
      })
      .map((dr) => ({
        id: dr.id,
        caseNumber: dr.caseNumber,
        itemName: dr.itemName,
        damageType: dr.damageType,
        damagedQuantity: dr.damagedQuantity,
        unit: dr.unit,
        status: dr.status,
        incidentDate: (dr.incidentDate || dr.discoveredDate)?.toISOString() || null,
        reporterName: dr.reporterName,
        reporterDepartment: dr.reporterDepartment,
        suspectedCause: dr.suspectedCause,
      }));

    const totalDeliveries = deliveries.length;
    const lateTotalCount = lateDeliveredCount + overduePendingCount;
    const evaluatedCount = onTimeCount + lateTotalCount;
    const onTimeRatePct =
      evaluatedCount > 0 ? Math.round((onTimeCount / evaluatedCount) * 1000) / 10 : 100;
    const lateRatePct =
      evaluatedCount > 0 ? Math.round((lateTotalCount / evaluatedCount) * 1000) / 10 : 0;
    const intactDeliveriesCount = Math.max(0, totalDeliveries - damagedDeliveriesCount);
    const intactRatePct =
      totalDeliveries > 0
        ? Math.round((intactDeliveriesCount / totalDeliveries) * 1000) / 10
        : 100;
    const lateMissingReasonCount = Math.max(0, lateTotalCount - lateWithReasonCount);

    const delayReasonsBreakdown: LogisticsDelayReasonBreakdownItem[] = [];
    for (const [key, count] of delayReasonCounts.entries()) {
      if (count <= 0) continue;
      if (key === 'UNSPECIFIED') {
        delayReasonsBreakdown.push({
          key: 'UNSPECIFIED',
          label: 'ยังไม่ระบุสาเหตุล่าช้า',
          count,
          pct: lateTotalCount > 0 ? Math.round((count / lateTotalCount) * 100) : 0,
          color: '#94a3b8',
        });
      } else {
        const meta = LOGISTICS_DELAY_CATEGORIES.find((c) => c.key === key);
        delayReasonsBreakdown.push({
          key,
          label: meta ? meta.shortLabel : key,
          count,
          pct: lateTotalCount > 0 ? Math.round((count / lateTotalCount) * 100) : 0,
          color: meta ? meta.color : '#64748b',
        });
      }
    }
    delayReasonsBreakdown.sort((a, b) => b.count - a.count);

    const driverBreakdown: LogisticsDriverBreakdownItem[] = Array.from(driverMap.values())
      .map((d) => {
        const denom = d.onTime + d.late;
        return {
          ...d,
          onTimeRatePct: denom > 0 ? Math.round((d.onTime / denom) * 100) : 100,
        };
      })
      .sort((a, b) => b.total - a.total);

    return {
      success: true,
      data: {
        yearCe,
        month,
        monthLabelTh,
        canEditRemarks: permissions.canPlanTrips,
        kpis: {
          totalDeliveries,
          completedDeliveries,
          pendingOnScheduleCount,
          onTimeCount,
          onTimeRatePct,
          lateTotalCount,
          lateDeliveredCount,
          overduePendingCount,
          lateRatePct,
          lateWithReasonCount,
          lateMissingReasonCount,
          damagedDeliveriesCount,
          intactDeliveriesCount,
          intactRatePct,
          transportDamageCasesCount: transportDamageCases.length,
          slaPassed: evaluatedCount === 0 || lateRatePct <= 5,
        },
        dailyTrend: Array.from(dailyMap.values()),
        delayReasonsBreakdown,
        driverBreakdown,
        deliveries,
        transportDamageCases,
      },
    };
  } catch (err: unknown) {
    console.error('[getLogisticsDashboardData] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลแดชบอร์ดขนส่งได้',
    };
  }
}

export interface UpsertLogisticsDeliveryRemarkInput {
  deliveryKey: string;
  sourceType: UnifiedDeliverySourceType;
  sourceId: string;
  stopId?: string | null;
  jobId?: string | null;
  requisitionId?: string | null;
  repairDeliveryId?: string | null;
  referenceNumber?: string | null;
  isLateOverride?: boolean | null;
  delayCategory?: string | null;
  delayReason?: string | null;
  hasDamage: boolean;
  damageType?: string | null;
  damageNote?: string | null;
  damageReportCaseNo?: string | null;
}

export async function upsertLogisticsDeliveryRemark(
  input: UpsertLogisticsDeliveryRemarkInput
): Promise<{ success: boolean; error?: string }> {
  try {
    await ensureLogisticsRemarksSchema();
    const { user, permissions } = await resolveLogisticsPermissions();
    if (!user || !permissions?.canPlanTrips) {
      return { success: false, error: 'ไม่มีสิทธิ์บันทึกข้อมูลสาเหตุการจัดส่ง' };
    }

    const deliveryKey = (input.deliveryKey || '').trim();
    if (!deliveryKey) {
      return { success: false, error: 'ไม่พบรหัสอ้างอิงรายการจัดส่ง' };
    }

    const cleanDelayCategory = (input.delayCategory || '').trim() || null;
    const cleanDelayReason = (input.delayReason || '').trim() || null;
    const hasDamage = Boolean(input.hasDamage);
    const cleanDamageType = hasDamage ? (input.damageType || '').trim() || null : null;
    const cleanDamageNote = hasDamage ? (input.damageNote || '').trim() || null : null;
    const cleanCaseNo = hasDamage ? (input.damageReportCaseNo || '').trim() || null : null;
    const lateOverride =
      input.isLateOverride === true ? true : input.isLateOverride === false ? false : null;

    await prisma.$executeRaw`
      INSERT INTO "logistics_delivery_remarks" (
        "delivery_key",
        "source_type",
        "source_id",
        "stop_id",
        "job_id",
        "requisition_id",
        "repair_delivery_id",
        "reference_number",
        "is_late_override",
        "delay_category",
        "delay_reason",
        "has_damage",
        "damage_type",
        "damage_note",
        "damage_report_case_no",
        "updated_by_id",
        "updated_by_name",
        "created_at",
        "updated_at"
      ) VALUES (
        ${deliveryKey},
        ${input.sourceType},
        ${input.sourceId},
        ${input.stopId || null},
        ${input.jobId || null},
        ${input.requisitionId || null},
        ${input.repairDeliveryId || null},
        ${input.referenceNumber || null},
        ${lateOverride},
        ${cleanDelayCategory},
        ${cleanDelayReason},
        ${hasDamage},
        ${cleanDamageType},
        ${cleanDamageNote},
        ${cleanCaseNo},
        ${user.id},
        ${user.fullName},
        NOW(),
        NOW()
      )
      ON CONFLICT ("delivery_key") DO UPDATE SET
        "stop_id" = COALESCE(EXCLUDED."stop_id", "logistics_delivery_remarks"."stop_id"),
        "job_id" = COALESCE(EXCLUDED."job_id", "logistics_delivery_remarks"."job_id"),
        "requisition_id" = COALESCE(EXCLUDED."requisition_id", "logistics_delivery_remarks"."requisition_id"),
        "repair_delivery_id" = COALESCE(EXCLUDED."repair_delivery_id", "logistics_delivery_remarks"."repair_delivery_id"),
        "reference_number" = COALESCE(EXCLUDED."reference_number", "logistics_delivery_remarks"."reference_number"),
        "is_late_override" = EXCLUDED."is_late_override",
        "delay_category" = EXCLUDED."delay_category",
        "delay_reason" = EXCLUDED."delay_reason",
        "has_damage" = EXCLUDED."has_damage",
        "damage_type" = EXCLUDED."damage_type",
        "damage_note" = EXCLUDED."damage_note",
        "damage_report_case_no" = EXCLUDED."damage_report_case_no",
        "updated_by_id" = EXCLUDED."updated_by_id",
        "updated_by_name" = EXCLUDED."updated_by_name",
        "updated_at" = NOW()
    `;

    revalidatePath('/logistics/dashboard');
    revalidatePath('/logistics');
    return { success: true };
  } catch (err: unknown) {
    console.error('[upsertLogisticsDeliveryRemark] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'บันทึกข้อมูลไม่สำเร็จ',
    };
  }
}
