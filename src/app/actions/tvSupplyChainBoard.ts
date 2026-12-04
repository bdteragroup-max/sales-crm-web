'use server';

import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { getUser } from '@/app/lib/dal';
import { matchBranch, normalizePersonName } from '@/app/lib/roleHelper';
import { isNonReturnableRequisitionType } from '@/app/lib/requisitionUtils';
import { isExecutiveExcludedFromEmployeeSales } from '@/app/lib/tvSalesTypes';
import {
  canAccessSupplyChainTvBoard,
  type SupplyChainTvBoardData,
  type TvLogisticsTripItem,
  type TvProcurementQueueItem,
  type TvSupplyChainStageItem,
  type TvSupplyTeamMemberEntry,
  type TvSupplyTickerEvent,
  type TvWarehouseReqItem,
} from '@/app/lib/tvSupplyChainTypes';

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

const BRANCH_LABELS: Record<string, string> = {
  'BKK-HQ': 'สำนักงานใหญ่ (กทม.)',
  'BKK-WH': 'คลัง Tera Warehouse 62',
  CMI01: 'สาขาเชียงใหม่',
  KK01: 'สาขาขอนแก่น',
  KRI01: 'สาขากาญจนบุรี',
  NMA01: 'สาขานครราชสีมา',
  NRT: 'สาขานครศรีธรรมราช',
  PSNL01: 'สาขาพิษณุโลก',
  ROI01: 'สาขาร้อยเอ็ด',
  SMK: 'สาขาสมุทรสาคร',
  SN01: 'สาขาสกลนคร',
  SRN01: 'สาขาสุรินทร์',
  SRT01: 'สาขาสุราษฎร์ธานี',
  UB01: 'สาขาอุบลราชธานี',
  UDN01: 'สาขาอุดรธานี',
};

function formatBranchCode(raw?: string | null): string {
  if (!raw || !raw.trim()) return 'BKK-HQ';
  const upper = raw.trim().toUpperCase();
  if (BRANCH_LABELS[upper]) return upper;
  for (const code of Object.keys(BRANCH_LABELS)) {
    if (matchBranch(raw, code)) return code;
  }
  return raw.trim();
}

function formatBranchLabel(code: string): string {
  return BRANCH_LABELS[code.toUpperCase()] || code;
}

function getBangkokDates(now = new Date()) {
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

  return {
    todayStart: new Date(`${todayStr}T00:00:00+07:00`),
    todayEnd: new Date(`${todayStr}T23:59:59.999+07:00`),
    monthStart: new Date(`${monthStartStr}T00:00:00+07:00`),
    monthEnd: new Date(`${monthEndStr}T23:59:59.999+07:00`),
    monthLabelTh: `${THAI_MONTH_NAMES[month - 1] || ''} ${year + 543}`,
  };
}

function summarizeRequisitionItems(itemsJson: unknown): { summary: string; count: number } {
  if (!Array.isArray(itemsJson) || itemsJson.length === 0) {
    return { summary: 'วัสดุอุปกรณ์ตามใบเบิก', count: 0 };
  }
  const names: string[] = [];
  for (const raw of itemsJson) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const detail = String(rec.detail || rec.name || rec.item || '').trim();
    const qty = rec.quantity !== undefined && rec.quantity !== null ? String(rec.quantity).trim() : '';
    const unit = String(rec.unit || '').trim();
    if (detail) {
      names.push(qty ? `${detail} (${qty}${unit ? ` ${unit}` : ''})` : detail);
    }
  }
  if (names.length === 0) {
    return { summary: `วัสดุอุปกรณ์ ${itemsJson.length} รายการ`, count: itemsJson.length };
  }
  const head = names.slice(0, 2).join(', ');
  const more = names.length > 2 ? ` +อีก ${names.length - 2} รายการ` : '';
  return { summary: `${head}${more}`, count: itemsJson.length };
}

function cleanSingleLineText(raw?: string | null, fallback = '-'): string {
  if (!raw) return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

export async function getSupplyChainTvBoardData(options?: {
  branch?: string | null;
}): Promise<{
  success: boolean;
  data?: SupplyChainTvBoardData;
  error?: string;
  unauthorized?: boolean;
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

    const hrCurrent = currentUser.employeeId
      ? await teraDb.employees
          .findUnique({
            where: { emp_id: currentUser.employeeId },
            select: {
              departments: { select: { name: true } },
              job_positions: { select: { title: true } },
            },
          })
          .catch(() => null)
      : null;

    const allowed = canAccessSupplyChainTvBoard(
      currentUser.role,
      currentUser.employeeSale?.department || hrCurrent?.departments?.name,
      currentUser.employeeSale?.position || hrCurrent?.job_positions?.title
    );

    if (!allowed) {
      return {
        success: false,
        unauthorized: true,
        error:
          'บอร์ดทีวีนี้สงวนสิทธิ์เฉพาะ ฝ่ายคลังสินค้า (Store), ฝ่ายจัดซื้อ, ฝ่ายขนส่ง และผู้บริหารเท่านั้น',
      };
    }

    const now = new Date();
    const bkk = getBangkokDates(now);

    // Parallel fetch across Procurement, Warehouse/Store, Logistics, and Users/HR
    const [
      prRowsRaw,
      poRowsRaw,
      reqRowsRaw,
      tripsRowsRaw,
      goodsReturnsMonthCount,
      allUsersRaw,
      hrEmployeesRaw,
    ] = await Promise.all([
      prisma.purchaseRequest.findMany({
        select: {
          id: true,
          prNumber: true,
          projectName: true,
          itemList: true,
          requestedBy: true,
          reportedBy: true,
          recordedAt: true,
          createdAt: true,
          purchaseOrders: {
            select: { id: true, poNumber: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 400,
      }),
      prisma.purchaseOrder.findMany({
        select: {
          id: true,
          poNumber: true,
          prNumber: true,
          vendorName: true,
          jobName: true,
          itemList: true,
          totalAmount: true,
          deliveryDate: true,
          receiveStatus: true,
          receivedBy: true,
          receivedAt: true,
          reportedBy: true,
          recordedAt: true,
          createdAt: true,
          updatedAt: true,
          purchaseRequest: {
            select: { projectName: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 600,
      }),
      prisma.materialRequisition.findMany({
        select: {
          id: true,
          requisitionNumber: true,
          date: true,
          company: true,
          items: true,
          status: true,
          requisitionType: true,
          projectName: true,
          branch: true,
          destinationSite: true,
          deliveryDate: true,
          storeStaffId: true,
          storeStaffName: true,
          dispensedAt: true,
          receivedAt: true,
          transportId: true,
          transportName: true,
          transportSignedAt: true,
          returnRequestedAt: true,
          createdAt: true,
          updatedAt: true,
          requester: {
            select: {
              id: true,
              fullName: true,
              employeeId: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 600,
      }),
      prisma.logisticsTrip
        .findMany({
          select: {
            id: true,
            tripNumber: true,
            tripDate: true,
            departureTime: true,
            status: true,
            transportType: true,
            vehiclePlate: true,
            vehicleName: true,
            courierName: true,
            driverUserId: true,
            driverEmployeeId: true,
            driverName: true,
            routeZone: true,
            originBranch: true,
            createdAt: true,
            updatedAt: true,
            stops: {
              select: {
                id: true,
                status: true,
                customerName: true,
                province: true,
                deliveredAt: true,
              },
              orderBy: { stopOrder: 'asc' },
            },
          },
          orderBy: [{ tripDate: 'desc' }, { createdAt: 'desc' }],
          take: 400,
        })
        .catch(() => []),
      prisma.goodsReturn
        .count({
          where: {
            date: { gte: bkk.monthStart, lte: bkk.monthEnd },
          },
        })
        .catch(() => 0),
      prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          employeeId: true,
          fullName: true,
          role: true,
          position: true,
          employeeSale: {
            select: {
              department: true,
              position: true,
            },
          },
        },
      }),
      teraDb.employees
        .findMany({
          select: {
            emp_id: true,
            name: true,
            nickname: true,
            departments: { select: { name: true } },
            job_positions: { select: { title: true, node_type: true } },
          },
        })
        .catch(() => []),
    ]);

    // Build HR & User lookup maps + Executive exclusion helper
    const hrByEmpId = new Map<
      string,
      { nickname: string | null; dept: string | null; pos: string | null; nodeType: string | null }
    >();
    const hrByNormName = new Map<
      string,
      { nickname: string | null; dept: string | null; pos: string | null; nodeType: string | null }
    >();

    for (const emp of hrEmployeesRaw) {
      const nick = emp.nickname?.trim() || null;
      const dept = emp.departments?.name?.trim() || null;
      const pos = emp.job_positions?.title?.trim() || null;
      const nodeType = emp.job_positions?.node_type?.trim() || null;
      if (emp.emp_id) {
        hrByEmpId.set(emp.emp_id.trim().toUpperCase(), { nickname: nick, dept, pos, nodeType });
      }
      const fullNorm = normalizePersonName(emp.name);
      if (fullNorm) {
        hrByNormName.set(fullNorm, { nickname: nick, dept, pos, nodeType });
      }
    }

    const userById = new Map<
      string,
      {
        id: string;
        fullName: string;
        nickname: string | null;
        isExcludedExecutive: boolean;
      }
    >();
    const userByNormName = new Map<
      string,
      {
        id: string;
        fullName: string;
        nickname: string | null;
        isExcludedExecutive: boolean;
      }
    >();

    for (const u of allUsersRaw) {
      const empKey = (u.employeeId || '').trim().toUpperCase();
      const norm = normalizePersonName(u.fullName);
      const hrInfo = hrByEmpId.get(empKey) || (norm ? hrByNormName.get(norm) : undefined);
      const excluded = isExecutiveExcludedFromEmployeeSales({
        role: u.role,
        fullName: u.fullName,
        crmDepartment: u.employeeSale?.department || null,
        crmPosition: u.employeeSale?.position || u.position || null,
        hrDepartment: hrInfo?.dept || null,
        hrTitle: hrInfo?.pos || null,
        hrNodeType: hrInfo?.nodeType || null,
      });
      const entry = {
        id: u.id,
        fullName: u.fullName,
        nickname: hrInfo?.nickname || null,
        isExcludedExecutive: excluded,
      };
      userById.set(u.id, entry);
      if (norm) userByNormName.set(norm, entry);
    }

    const resolvePersonMeta = (
      userId?: string | null,
      empId?: string | null,
      rawName?: string | null
    ): { fullName: string; nickname: string | null; isExcludedExecutive: boolean } => {
      if (userId && userById.has(userId)) {
        return userById.get(userId)!;
      }
      const cleanName = (rawName || '').trim();
      const norm = normalizePersonName(cleanName);
      if (norm && userByNormName.has(norm)) {
        return userByNormName.get(norm)!;
      }
      const hrInfo =
        (empId ? hrByEmpId.get(empId.trim().toUpperCase()) : undefined) ||
        (norm ? hrByNormName.get(norm) : undefined);
      const excluded = isExecutiveExcludedFromEmployeeSales({
        fullName: cleanName,
        hrDepartment: hrInfo?.dept || null,
        hrTitle: hrInfo?.pos || null,
        hrNodeType: hrInfo?.nodeType || null,
      });
      return {
        fullName: cleanName || 'ไม่ระบุชื่อ',
        nickname: hrInfo?.nickname || null,
        isExcludedExecutive: excluded,
      };
    };

    // Collect available branches from Requisitions + Trips
    const branchSet = new Set<string>(['BKK-HQ', 'BKK-WH']);
    for (const r of reqRowsRaw) {
      if (r.branch) branchSet.add(formatBranchCode(r.branch));
    }
    for (const t of tripsRowsRaw) {
      if (t.originBranch) branchSet.add(formatBranchCode(t.originBranch));
    }

    const availableBranches = Array.from(branchSet)
      .sort((a, b) => {
        if (a === 'BKK-HQ') return -1;
        if (b === 'BKK-HQ') return 1;
        if (a === 'BKK-WH') return -1;
        if (b === 'BKK-WH') return 1;
        return formatBranchLabel(a).localeCompare(formatBranchLabel(b), 'th');
      })
      .map((code) => ({
        code,
        label: formatBranchLabel(code),
      }));

    const requestedBranch = (options?.branch || 'ALL').trim();
    const selectedBranch =
      requestedBranch && requestedBranch !== 'ALL' ? formatBranchCode(requestedBranch) : 'ALL';

    // Filter Requisitions & Trips by branch if selected (PR/PO are centralized HQ procurement, shown across HQ/ALL or matching branch hint)
    const scopedReqs =
      selectedBranch === 'ALL'
        ? reqRowsRaw
        : reqRowsRaw.filter((r) => matchBranch(r.branch || 'BKK-HQ', selectedBranch));

    const scopedTrips =
      selectedBranch === 'ALL'
        ? tripsRowsRaw
        : tripsRowsRaw.filter((t) => matchBranch(t.originBranch || 'BKK-HQ', selectedBranch));

    // ── 1. PROCUREMENT METRICS & QUEUE (PR & PO) ──
    const openPrs = prRowsRaw.filter((pr) => pr.purchaseOrders.length === 0);
    const prMonthCount = prRowsRaw.filter((pr) => {
      const dt = pr.recordedAt || pr.createdAt;
      return dt >= bkk.monthStart && dt <= bkk.monthEnd;
    }).length;

    let pendingPoCount = 0;
    let pendingPoAmount = 0;
    let overduePoCount = 0;
    let receivedPoMonthCount = 0;
    let receivedPoMonthAmount = 0;

    const procurementCandidates: Array<TvProcurementQueueItem & { sortScore: number }> = [];

    // Open PRs waiting for PO creation
    for (const pr of openPrs) {
      const createdDt = pr.recordedAt || pr.createdAt;
      const ageDays = Math.floor((now.getTime() - createdDt.getTime()) / 86_400_000);
      procurementCandidates.push({
        id: `pr-${pr.id}`,
        docType: 'PR',
        docNumber: pr.prNumber,
        vendorOrRequester: cleanSingleLineText(pr.requestedBy || pr.reportedBy, 'รอฝ่ายจัดซื้อออก PO'),
        projectOrJobName: cleanSingleLineText(pr.projectName, 'สั่งซื้อวัสดุ/สต็อกคลัง'),
        itemSummary: cleanSingleLineText(pr.itemList, 'รายการขอซื้อตามใบ PR'),
        amount: null,
        dueDateIso: createdDt.toISOString(),
        daysRemaining: null,
        statusLabel: ageDays > 3 ? `รอออก PO ${ageDays} วัน` : 'รอออกใบ PO',
        statusTone: ageDays > 3 ? 'amber' : 'sky',
        sortScore: 200 - Math.min(ageDays, 60),
      });
    }

    for (const po of poRowsRaw) {
      const statusNorm = (po.receiveStatus || '').trim().toLowerCase();
      const isCancelled = statusNorm === 'cancelled' || statusNorm === 'canceled' || statusNorm === 'ยกเลิก';
      if (isCancelled) continue;

      const isReceived = statusNorm === 'received' || statusNorm === 'รับของแล้ว';
      const amt = po.totalAmount ? Number(po.totalAmount) : 0;

      if (isReceived) {
        const recDt = po.receivedAt || po.updatedAt || po.createdAt;
        if (recDt >= bkk.monthStart && recDt <= bkk.monthEnd) {
          receivedPoMonthCount += 1;
          receivedPoMonthAmount += amt;
        }
        continue;
      }

      // Pending inbound PO
      pendingPoCount += 1;
      pendingPoAmount += amt;

      let daysRem: number | null = null;
      if (po.deliveryDate) {
        daysRem = Math.ceil((po.deliveryDate.getTime() - bkk.todayStart.getTime()) / 86_400_000);
        if (daysRem < 0) {
          overduePoCount += 1;
        }
      }

      const tone: TvProcurementQueueItem['statusTone'] =
        daysRem !== null && daysRem < 0
          ? 'rose'
          : daysRem !== null && daysRem <= 3
          ? 'amber'
          : statusNorm.includes('partial') || statusNorm.includes('บางส่วน')
          ? 'violet'
          : 'sky';

      const statusLabel =
        daysRem !== null && daysRem < 0
          ? `เลยกำหนด ${Math.abs(daysRem)} วัน`
          : daysRem === 0
          ? 'นัดส่งเข้าวันนี้'
          : daysRem !== null && daysRem <= 7
          ? `เข้าคลังใน ${daysRem} วัน`
          : statusNorm.includes('partial') || statusNorm.includes('บางส่วน')
          ? 'รับแล้วบางส่วน'
          : 'รอร้านค้าส่งของ';

      procurementCandidates.push({
        id: `po-${po.id}`,
        docType: 'PO',
        docNumber: po.poNumber,
        vendorOrRequester: cleanSingleLineText(po.vendorName, 'ผู้ขาย/ซัพพลายเออร์'),
        projectOrJobName: cleanSingleLineText(
          po.purchaseRequest?.projectName || po.jobName,
          po.prNumber ? `อ้างอิง ${po.prNumber}` : 'สต็อกคลังสินค้า'
        ),
        itemSummary: cleanSingleLineText(po.itemList, 'รายการสั่งซื้อตามใบ PO'),
        amount: amt > 0 ? amt : null,
        dueDateIso: po.deliveryDate ? po.deliveryDate.toISOString() : null,
        daysRemaining: daysRem,
        statusLabel,
        statusTone: tone,
        sortScore: daysRem !== null ? daysRem : 90,
      });
    }

    procurementCandidates.sort((a, b) => a.sortScore - b.sortScore);
    const procurementItems: TvProcurementQueueItem[] = procurementCandidates
      .slice(0, 16)
      .map(({ sortScore: _unused, ...rest }) => rest);

    // ── 2. WAREHOUSE / STORE REQUISITIONS & RETURNS ──
    let waitingPickCount = 0;
    let pendingApprovalCount = 0;
    let waitingTransportSignCount = 0;
    let returnPendingCount = 0;
    let dispensedMonthCount = 0;

    const warehouseCandidates: Array<TvWarehouseReqItem & { priority: number; ts: number }> = [];

    for (const req of scopedReqs) {
      const st = (req.status || '').trim().toUpperCase();
      if (st === 'REJECTED' || st === 'CANCELLED') continue;

      if (
        req.dispensedAt &&
        req.dispensedAt >= bkk.monthStart &&
        req.dispensedAt <= bkk.monthEnd
      ) {
        dispensedMonthCount += 1;
      }

      const isWaitingPick = st === 'APPROVED' && !req.dispensedAt;
      const isPendingApproval = st === 'PENDING_APPROVAL' || st === 'PENDING';
      const isReturnPending =
        st === 'RETURN_PENDING' ||
        (Boolean(req.returnRequestedAt) && st !== 'RETURNED') ||
        (!isNonReturnableRequisitionType(req.requisitionType) &&
          st === 'COMPLETED' &&
          req.requisitionType === 'BORROW_EQUIPMENT');
      const isWaitingTransport =
        Boolean(req.dispensedAt) &&
        !req.transportSignedAt &&
        !req.receivedAt &&
        (st === 'APPROVED' || st === 'DISPENSED');

      if (isWaitingPick) waitingPickCount += 1;
      if (isPendingApproval) pendingApprovalCount += 1;
      if (isWaitingTransport) waitingTransportSignCount += 1;
      if (isReturnPending) returnPendingCount += 1;

      if (!isWaitingPick && !isWaitingTransport && !isReturnPending && !isPendingApproval) {
        continue;
      }

      const reqMeta = resolvePersonMeta(
        req.requester?.id,
        req.requester?.employeeId,
        req.requester?.fullName
      );
      const { summary, count } = summarizeRequisitionItems(req.items);
      const branchCode = formatBranchCode(req.branch);

      let statusLabel = 'รอคลังจัดของ';
      let statusTone: TvWarehouseReqItem['statusTone'] = 'amber';
      let priority = 1;

      if (isWaitingPick) {
        statusLabel = 'รอคลังจ่ายของ';
        statusTone = 'rose';
        priority = 1;
      } else if (isWaitingTransport) {
        statusLabel = 'รอขนส่งรับของ';
        statusTone = 'sky';
        priority = 2;
      } else if (isReturnPending) {
        statusLabel = req.returnRequestedAt ? 'แจ้งคืนรอนับรับ' : 'ยืมใช้งาน/รอคืน';
        statusTone = 'violet';
        priority = 3;
      } else {
        statusLabel = 'รออนุมัติใบเบิก';
        statusTone = 'amber';
        priority = 4;
      }

      warehouseCandidates.push({
        id: req.id,
        requisitionNumber: req.requisitionNumber,
        requisitionType: req.requisitionType || 'PROJECT',
        branch: formatBranchLabel(branchCode),
        projectOrSite: cleanSingleLineText(
          req.projectName || req.destinationSite,
          formatBranchLabel(branchCode)
        ),
        itemSummary: summary,
        itemCount: count,
        requesterName: reqMeta.fullName,
        requesterNickname: reqMeta.nickname,
        statusLabel,
        statusTone,
        updatedAtIso: (req.updatedAt || req.createdAt).toISOString(),
        priority,
        ts: (req.updatedAt || req.createdAt).getTime(),
      });
    }

    warehouseCandidates.sort((a, b) => a.priority - b.priority || b.ts - a.ts);
    const warehouseItems: TvWarehouseReqItem[] = warehouseCandidates
      .slice(0, 16)
      .map(({ priority: _p, ts: _t, ...rest }) => rest);

    // ── 3. LOGISTICS TRIPS & DELIVERY STOPS ──
    let tripsTodayCount = 0;
    let activeInTransitCount = 0;
    let plannedUpcomingCount = 0;
    let stopsTodayTotal = 0;
    let stopsTodayDelivered = 0;
    let stopsMonthDelivered = 0;
    let stopsMonthTotal = 0;
    let failedOrRescheduledStopsCount = 0;

    const tripCandidates: Array<TvLogisticsTripItem & { priority: number; ts: number }> = [];

    for (const trip of scopedTrips) {
      const tStatus = (trip.status || 'PLANNED').toUpperCase();
      if (tStatus === 'CANCELLED') continue;

      const isToday = trip.tripDate >= bkk.todayStart && trip.tripDate <= bkk.todayEnd;
      const isThisMonth = trip.tripDate >= bkk.monthStart && trip.tripDate <= bkk.monthEnd;
      const isActive = tStatus === 'IN_TRANSIT' || tStatus === 'LOADING';
      const isPlannedFuture = tStatus === 'PLANNED' && trip.tripDate >= bkk.todayStart;

      const totalStops = trip.stops.length;
      const deliveredStops = trip.stops.filter(
        (s) => (s.status || '').toUpperCase() === 'DELIVERED'
      ).length;
      const failedStops = trip.stops.filter((s) =>
        ['FAILED', 'RESCHEDULED'].includes((s.status || '').toUpperCase())
      ).length;

      if (isToday) {
        tripsTodayCount += 1;
        stopsTodayTotal += totalStops;
        stopsTodayDelivered += deliveredStops;
      }
      if (isActive) {
        activeInTransitCount += 1;
      }
      if (isPlannedFuture) {
        plannedUpcomingCount += 1;
      }
      if (isThisMonth) {
        stopsMonthTotal += totalStops;
        stopsMonthDelivered += deliveredStops;
        failedOrRescheduledStopsCount += failedStops;
      }

      // Show active trips, today's trips, upcoming trips, or recent completed trips
      const driverMeta = resolvePersonMeta(
        trip.driverUserId,
        trip.driverEmployeeId,
        trip.driverName
      );

      let statusLabel = 'วางแผนทริป';
      let statusTone: TvLogisticsTripItem['statusTone'] = 'amber';
      let priority = 3;

      if (tStatus === 'IN_TRANSIT') {
        statusLabel = 'กำลังวิ่งจัดส่ง';
        statusTone = 'sky';
        priority = 1;
      } else if (tStatus === 'LOADING') {
        statusLabel = 'กำลังขึ้นของ';
        statusTone = 'violet';
        priority = 2;
      } else if (tStatus === 'PLANNED') {
        statusLabel = isToday ? 'รอออกรถวันนี้' : 'วางแผนล่วงหน้า';
        statusTone = 'amber';
        priority = isToday ? 2 : 3;
      } else if (tStatus === 'COMPLETED') {
        statusLabel = 'ปิดทริปสำเร็จ';
        statusTone = 'emerald';
        priority = 4;
      }

      const vehicleLabel =
        trip.transportType === 'COURIER'
          ? cleanSingleLineText(trip.courierName, 'ขนส่งเอกชน')
          : cleanSingleLineText(
              trip.vehiclePlate || trip.vehicleName,
              'รถขนส่งบริษัท'
            );

      const stopProvinces = Array.from(
        new Set(trip.stops.map((s) => s.province?.trim()).filter(Boolean))
      );
      const routeZone = cleanSingleLineText(
        trip.routeZone || (stopProvinces.length > 0 ? stopProvinces.slice(0, 2).join(' • ') : null),
        formatBranchLabel(formatBranchCode(trip.originBranch))
      );

      tripCandidates.push({
        id: trip.id,
        tripNumber: trip.tripNumber,
        tripDateIso: trip.tripDate.toISOString(),
        departureTime: trip.departureTime || null,
        status: tStatus,
        statusLabel,
        statusTone,
        vehicleLabel,
        driverName: driverMeta.fullName,
        driverNickname: driverMeta.nickname,
        routeZone,
        originBranch: formatBranchLabel(formatBranchCode(trip.originBranch)),
        totalStops,
        deliveredStops,
        isToday,
        priority,
        ts: trip.tripDate.getTime(),
      });
    }

    tripCandidates.sort((a, b) => a.priority - b.priority || b.ts - a.ts);
    const logisticsTrips: TvLogisticsTripItem[] = tripCandidates
      .slice(0, 16)
      .map(({ priority: _p, ts: _t, ...rest }) => rest);

    // ── 4. EMPLOYEE-ONLY SUPPLY CHAIN TEAM LEADERBOARD (NO EXECUTIVES) ──
    const teamStatsMap = new Map<
      string,
      {
        fullName: string;
        nickname: string | null;
        dept: 'ขนส่ง' | 'คลังสินค้า' | 'จัดซื้อ';
        tripsCount: number;
        stopsDelivered: number;
        storeDispensed: number;
        poHandled: number;
      }
    >();

    const upsertTeamMember = (
      meta: { fullName: string; nickname: string | null; isExcludedExecutive: boolean },
      defaultDept: 'ขนส่ง' | 'คลังสินค้า' | 'จัดซื้อ'
    ) => {
      if (meta.isExcludedExecutive) return null;
      const norm = normalizePersonName(meta.fullName);
      if (!norm || norm === 'ไม่ระบุชื่อ' || norm === 'ไม่ระบุ') return null;
      let rec = teamStatsMap.get(norm);
      if (!rec) {
        rec = {
          fullName: meta.fullName,
          nickname: meta.nickname,
          dept: defaultDept,
          tripsCount: 0,
          stopsDelivered: 0,
          storeDispensed: 0,
          poHandled: 0,
        };
        teamStatsMap.set(norm, rec);
      }
      return rec;
    };

    // Count monthly trips & delivered stops per driver
    for (const trip of scopedTrips) {
      if ((trip.status || '').toUpperCase() === 'CANCELLED') continue;
      if (trip.tripDate < bkk.monthStart || trip.tripDate > bkk.monthEnd) continue;
      const meta = resolvePersonMeta(trip.driverUserId, trip.driverEmployeeId, trip.driverName);
      const rec = upsertTeamMember(meta, 'ขนส่ง');
      if (!rec) continue;
      rec.dept = 'ขนส่ง';
      rec.tripsCount += 1;
      rec.stopsDelivered += trip.stops.filter(
        (s) => (s.status || '').toUpperCase() === 'DELIVERED'
      ).length;
    }

    // Count monthly store dispenses per store staff
    for (const req of scopedReqs) {
      if (req.dispensedAt && req.dispensedAt >= bkk.monthStart && req.dispensedAt <= bkk.monthEnd) {
        const meta = resolvePersonMeta(req.storeStaffId, null, req.storeStaffName);
        const rec = upsertTeamMember(meta, 'คลังสินค้า');
        if (rec) {
          rec.storeDispensed += 1;
        }
      }
    }

    // Count monthly POs recorded/received per purchasing/store staff
    if (selectedBranch === 'ALL' || selectedBranch === 'BKK-HQ' || selectedBranch === 'BKK-WH') {
      for (const po of poRowsRaw) {
        const dt = po.recordedAt || po.createdAt;
        if (dt >= bkk.monthStart && dt <= bkk.monthEnd && po.reportedBy) {
          const meta = resolvePersonMeta(null, null, po.reportedBy);
          const rec = upsertTeamMember(meta, 'จัดซื้อ');
          if (rec) {
            rec.poHandled += 1;
          }
        }
        if (
          po.receivedAt &&
          po.receivedAt >= bkk.monthStart &&
          po.receivedAt <= bkk.monthEnd &&
          po.receivedBy
        ) {
          const meta = resolvePersonMeta(null, null, po.receivedBy);
          const rec = upsertTeamMember(meta, 'คลังสินค้า');
          if (rec) {
            rec.storeDispensed += 1;
          }
        }
      }
    }

    const rawTeamList = Array.from(teamStatsMap.entries())
      .map(([key, r]) => {
        const totalActionsCount =
          r.tripsCount * 2 + r.stopsDelivered + r.storeDispensed + r.poHandled;
        let primaryMetricLabel = `${totalActionsCount} รายการ`;
        let secondaryMetricLabel = 'ปฏิบัติงานเดือนนี้';

        if (r.dept === 'ขนส่ง' && r.tripsCount > 0) {
          primaryMetricLabel = `${r.tripsCount} ทริป`;
          secondaryMetricLabel = `ส่งสำเร็จ ${r.stopsDelivered} จุด${
            r.storeDispensed > 0 ? ` • เบิก/รับ ${r.storeDispensed}` : ''
          }`;
        } else if (r.dept === 'คลังสินค้า' && r.storeDispensed > 0) {
          primaryMetricLabel = `จ่าย/รับ ${r.storeDispensed}`;
          secondaryMetricLabel =
            r.poHandled > 0 ? `ออก PO ${r.poHandled} ใบ • สโตร์คลัง` : 'จ่ายใบเบิก & รับของเข้าคลัง';
        } else if (r.poHandled > 0) {
          primaryMetricLabel = `${r.poHandled} PO`;
          secondaryMetricLabel =
            r.storeDispensed > 0
              ? `ตรวจรับคลัง ${r.storeDispensed} รายการ`
              : 'ดำเนินการสั่งซื้อเดือนนี้';
        }

        return {
          key,
          fullName: r.fullName,
          nickname: r.nickname,
          departmentBadge: r.dept,
          primaryMetricLabel,
          secondaryMetricLabel,
          totalActionsCount,
        };
      })
      .filter((x) => x.totalActionsCount > 0)
      .sort((a, b) => b.totalActionsCount - a.totalActionsCount)
      .slice(0, 12);

    const maxTeamScore = Math.max(1, rawTeamList[0]?.totalActionsCount || 1);
    const teamLeaderboard: TvSupplyTeamMemberEntry[] = rawTeamList.map((item) => ({
      ...item,
      scoreBarPercent: Math.max(12, Math.round((item.totalActionsCount / maxTeamScore) * 100)),
    }));

    // ── 5. OVERALL FULFILLMENT HEALTH & 5 END-TO-END STAGES ──
    const completedOpsMonthCount =
      receivedPoMonthCount + dispensedMonthCount + stopsMonthDelivered;
    const activeWorkloadTotal =
      waitingPickCount +
      Math.max(0, stopsMonthTotal - stopsMonthDelivered) +
      overduePoCount;
    const fulfillmentDenom = Math.max(1, completedOpsMonthCount + activeWorkloadTotal);
    const fulfillmentRatePct =
      completedOpsMonthCount === 0 && activeWorkloadTotal === 0
        ? 100
        : Math.min(100, Math.round((completedOpsMonthCount / fulfillmentDenom) * 100));

    const urgentAttentionCount =
      overduePoCount + waitingPickCount + failedOrRescheduledStopsCount;

    const poDenom = Math.max(1, receivedPoMonthCount + pendingPoCount);
    const poInboundCompletionPct = Math.round((receivedPoMonthCount / poDenom) * 100);

    const stageCounts = {
      prOpen: openPrs.length,
      poInbound: pendingPoCount,
      storePick: waitingPickCount + waitingTransportSignCount,
      inTransit: activeInTransitCount + tripsTodayCount,
      completedMtd: completedOpsMonthCount,
    };
    const stageTotal = Math.max(
      1,
      stageCounts.prOpen +
        stageCounts.poInbound +
        stageCounts.storePick +
        stageCounts.inTransit +
        stageCounts.completedMtd
    );

    const flowStages: TvSupplyChainStageItem[] = [
      {
        id: 'PR_OPEN',
        label: '1. ขอซื้อ PR รอออก PO',
        subLabel: 'Purchase Requisition',
        count: stageCounts.prOpen,
        subMetricLabel: `ออกใหม่เดือนนี้ ${prMonthCount} ใบ`,
        sharePercent: Math.round((stageCounts.prOpen / stageTotal) * 100),
        colorHex: '#0ea5e9',
      },
      {
        id: 'PO_INBOUND',
        label: '2. PO รอรับเข้าคลัง',
        subLabel: 'Inbound PO Pending',
        count: stageCounts.poInbound,
        subMetricLabel:
          overduePoCount > 0 ? `เลยกำหนดส่ง ${overduePoCount} ใบ` : 'ตามกำหนดนัดส่ง',
        sharePercent: Math.round((stageCounts.poInbound / stageTotal) * 100),
        colorHex: '#3b82f6',
      },
      {
        id: 'STORE_PICK',
        label: '3. คลังรอจัด/ปล่อยของ',
        subLabel: 'Warehouse Pick & Pack',
        count: stageCounts.storePick,
        subMetricLabel: `รอจ่าย ${waitingPickCount} • รอขนส่งเซ็น ${waitingTransportSignCount}`,
        sharePercent: Math.round((stageCounts.storePick / stageTotal) * 100),
        colorHex: '#8b5cf6',
      },
      {
        id: 'IN_TRANSIT',
        label: '4. ทริปขนส่งวันนี้ / วิ่งงาน',
        subLabel: 'Active Fleet & Delivery',
        count: stageCounts.inTransit,
        subMetricLabel: `กำลังวิ่ง ${activeInTransitCount} • ส่งวันนี้ ${stopsTodayDelivered}/${stopsTodayTotal} จุด`,
        sharePercent: Math.round((stageCounts.inTransit / stageTotal) * 100),
        colorHex: '#f59e0b',
      },
      {
        id: 'COMPLETED_MTD',
        label: '5. รับเข้า & ส่งมอบเดือนนี้',
        subLabel: 'Fulfilled MTD',
        count: stageCounts.completedMtd,
        subMetricLabel: `PO รับ ${receivedPoMonthCount} • จ่ายเบิก ${dispensedMonthCount} • ส่ง ${stopsMonthDelivered} จุด`,
        sharePercent: Math.round((stageCounts.completedMtd / stageTotal) * 100),
        colorHex: '#10b981',
      },
    ];

    // ── 6. LIVE BOTTOM TICKER EVENTS ──
    const tickerEvents: TvSupplyTickerEvent[] = [];

    for (const trip of logisticsTrips.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-trip-${trip.id}`,
        category: 'LOGISTICS',
        badge: trip.statusLabel,
        text: `${trip.tripNumber} • ${trip.vehicleLabel} (${trip.routeZone}) ส่งแล้ว ${trip.deliveredStops}/${trip.totalStops} จุด`,
      });
    }
    for (const req of warehouseItems.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-req-${req.id}`,
        category: 'WAREHOUSE',
        badge: req.statusLabel,
        text: `${req.requisitionNumber} • ${req.projectOrSite} (${req.itemSummary})`,
      });
    }
    for (const proc of procurementItems.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-proc-${proc.id}`,
        category: 'PROCUREMENT',
        badge: proc.docType === 'PR' ? 'ใบขอซื้อ PR' : 'ใบสั่งซื้อ PO',
        text: `${proc.docNumber} • ${proc.vendorOrRequester} (${proc.statusLabel})`,
      });
    }

    if (tickerEvents.length === 0) {
      tickerEvents.push({
        id: 'tk-default',
        category: 'WAREHOUSE',
        badge: 'คลัง • จัดซื้อ • ขนส่ง',
        text: `อัปเดตสถานะคลังสินค้า จัดซื้อ และขนส่งประจำเดือน ${bkk.monthLabelTh} แบบเรียลไทม์`,
      });
    }

    const scopeLabel =
      selectedBranch === 'ALL'
        ? 'ทุกสาขา & คลังสินค้าทั่วประเทศ (เฉพาะพนักงานคลัง • จัดซื้อ • ขนส่ง)'
        : `${formatBranchLabel(selectedBranch)} (เฉพาะพนักงานคลัง • จัดซื้อ • ขนส่ง)`;

    return {
      success: true,
      data: {
        generatedAtIso: now.toISOString(),
        monthLabelTh: bkk.monthLabelTh,
        scopeLabel,
        selectedBranch,
        availableBranches,
        procurementSummary: {
          openPrCount: openPrs.length,
          prMonthCount,
          pendingPoCount,
          pendingPoAmount,
          overduePoCount,
          receivedPoMonthCount,
          receivedPoMonthAmount,
        },
        warehouseSummary: {
          waitingPickCount,
          pendingApprovalCount,
          waitingTransportSignCount,
          returnPendingCount,
          dispensedMonthCount,
          goodsReturnsMonthCount,
        },
        logisticsSummary: {
          tripsTodayCount,
          activeInTransitCount,
          plannedUpcomingCount,
          stopsTodayTotal,
          stopsTodayDelivered,
          stopsMonthDelivered,
          stopsMonthTotal,
          failedOrRescheduledStopsCount,
        },
        fulfillmentHealth: {
          fulfillmentRatePct,
          completedOpsMonthCount,
          urgentAttentionCount,
          poInboundCompletionPct,
        },
        flowStages,
        procurementItems,
        warehouseItems,
        logisticsTrips,
        teamLeaderboard,
        tickerEvents,
      },
    };
  } catch (err) {
    console.error('[getSupplyChainTvBoardData] error:', err);
    return {
      success: false,
      error: 'ไม่สามารถดึงข้อมูลบอร์ดคลังสินค้า จัดซื้อ และขนส่งได้ในขณะนี้',
    };
  }
}
