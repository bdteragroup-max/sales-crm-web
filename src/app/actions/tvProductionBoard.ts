'use server';

import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { getUser } from '@/app/lib/dal';
import { normalizePersonName } from '@/app/lib/roleHelper';
import { isExecutiveExcludedFromEmployeeSales } from '@/app/lib/tvSalesTypes';
import {
  canAccessProductionTechTvBoard,
  type ProductionTechTvBoardData,
  type TvProductionOrderQueueItem,
  type TvProductionStageItem,
  type TvProductionTickerEvent,
  type TvServiceRepairQueueItem,
  type TvTechnicianScheduleItem,
  type TvWorkshopFocusScope,
  type TvWorkshopTeamEntry,
} from '@/app/lib/tvProductionTypes';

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

function cleanSingleLine(raw?: string | null, fallback = '-'): string {
  if (!raw) return fallback;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

export async function getProductionTechTvBoardData(options?: {
  scope?: string | null;
}): Promise<{
  success: boolean;
  data?: ProductionTechTvBoardData;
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

    const allowed = canAccessProductionTechTvBoard(
      currentUser.role,
      currentUser.employeeSale?.department || hrCurrent?.departments?.name,
      currentUser.employeeSale?.position || hrCurrent?.job_positions?.title
    );

    if (!allowed) {
      return {
        success: false,
        unauthorized: true,
        error:
          'บอร์ดทีวีนี้สงวนสิทธิ์เฉพาะ ฝ่ายผลิต, ช่างประกอบตู้, ช่างเทคนิค, ศูนย์บริการซ่อม และผู้บริหารเท่านั้น',
      };
    }

    const now = new Date();
    const bkk = getBangkokDates(now);

    const rawScope = (options?.scope || 'ALL').trim().toUpperCase();
    const selectedScope: TvWorkshopFocusScope =
      rawScope === 'PRODUCTION_ONLY'
        ? 'PRODUCTION_ONLY'
        : rawScope === 'SERVICE_ONLY'
        ? 'SERVICE_ONLY'
        : 'ALL';

    // Parallel fetch across Production Orders, Cabinet Assembly/QC/FAT, Repair Orders, Claims, Service Desk, Technician Tasks, and HR
    const [
      ordersRaw,
      cabinetJobsRaw,
      repairJobsRaw,
      claimsRaw,
      serviceCallsRaw,
      techTasksRaw,
      allUsersRaw,
      hrEmployeesRaw,
    ] = await Promise.all([
      prisma.order.findMany({
        select: {
          id: true,
          orderNumber: true,
          status: true,
          value: true,
          priority: true,
          targetDeliveryDate: true,
          productionDeadline: true,
          qcStatus: true,
          qcBy: true,
          qcAt: true,
          isProduceToStock: true,
          cabinetCount: true,
          createdAt: true,
          updatedAt: true,
          company: {
            select: { companyName: true },
          },
          quotation: {
            select: {
              quotationNumber: true,
              subject: true,
              company: { select: { companyName: true } },
            },
          },
          assignedTechnicians: {
            select: { id: true, fullName: true },
          },
          assignments: {
            select: {
              userId: true,
              contractorName: true,
              user: { select: { id: true, fullName: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 500,
      }),
      prisma.cabinetAssemblyJob.findMany({
        select: {
          id: true,
          orderId: true,
          technicianId: true,
          jobNumber: true,
          cabinetIndex: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          technician: {
            select: { id: true, fullName: true, employeeId: true },
          },
          qcReport: {
            select: { qcStatus: true, qcInspectorName: true, updatedAt: true },
          },
          fatReport: {
            select: { fatStatus: true, testerName: true, updatedAt: true },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 600,
      }),
      prisma.job.findMany({
        where: {
          repairOrder: { isNot: null },
        },
        select: {
          id: true,
          jobNumber: true,
          customerName: true,
          currentStep: true,
          createdAt: true,
          updatedAt: true,
          repairOrder: {
            select: {
              id: true,
              symptoms: true,
              workType: true,
              technicianName: true,
              customerCompany: true,
              receivedDate: true,
              sentDate: true,
              updatedAt: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 400,
      }),
      prisma.serviceClaim.findMany({
        select: {
          id: true,
          claimNumber: true,
          brand: true,
          model: true,
          symptoms: true,
          urgency: true,
          status: true,
          reporterName: true,
          serviceHandledBy: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      prisma.serviceCallLog.findMany({
        select: {
          id: true,
          caseNumber: true,
          companyName: true,
          contactName: true,
          inverterModel: true,
          reportedIssue: true,
          status: true,
          responsibleId: true,
          responsibleName: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 300,
      }),
      prisma.technicianTask.findMany({
        where: {
          scheduledDate: {
            gte: new Date(bkk.monthStart.getTime() - 7 * 86_400_000),
            lte: new Date(bkk.todayEnd.getTime() + 21 * 86_400_000),
          },
        },
        select: {
          id: true,
          taskType: true,
          title: true,
          scheduledDate: true,
          startTime: true,
          endTime: true,
          technicianIds: true,
          location: true,
          status: true,
          completedAt: true,
          project: {
            select: { projectNumber: true, name: true, clientName: true },
          },
          job: {
            select: { jobNumber: true, customerName: true },
          },
        },
        orderBy: { scheduledDate: 'asc' },
        take: 400,
      }),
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

    // Build HR + User maps & Executive Exclusion Helper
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
        role: string;
        isExcludedExecutive: boolean;
      }
    >();
    const userByNormName = new Map<
      string,
      {
        id: string;
        fullName: string;
        nickname: string | null;
        role: string;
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
        role: u.role,
        isExcludedExecutive: excluded,
      };
      userById.set(u.id, entry);
      if (norm) userByNormName.set(norm, entry);
    }

    const resolvePersonMeta = (
      userId?: string | null,
      empId?: string | null,
      rawName?: string | null
    ): { fullName: string; nickname: string | null; role: string; isExcludedExecutive: boolean } => {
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
        fullName: cleanName || 'ไม่ระบุช่าง',
        nickname: hrInfo?.nickname || null,
        role: hrInfo?.pos || '',
        isExcludedExecutive: excluded,
      };
    };

    const formatNameWithNick = (meta: { fullName: string; nickname: string | null }) =>
      meta.nickname ? `${meta.fullName} (${meta.nickname})` : meta.fullName;

    // ── 1. PRODUCTION ORDERS & CABINET QC / FAT ──
    let activeOrdersCount = 0;
    let waitingConfirmOrPartsCount = 0;
    let inProductionCount = 0;
    let overdueOrdersCount = 0;
    let activeCabinetsCount = 0;
    let completedOrdersMonthCount = 0;
    let activeOrdersValue = 0;

    let waitingQcCount = 0;
    let waitingFatCount = 0;
    let failedQcCount = 0;
    let passedQcCount = 0;

    // Count cabinet-level QC/FAT statuses
    for (const cab of cabinetJobsRaw) {
      const cStat = (cab.status || '').toUpperCase();
      const qcStat = (cab.qcReport?.qcStatus || '').toLowerCase();
      const fatStat = (cab.fatReport?.fatStatus || '').toLowerCase();

      if (cStat === 'WAITING_FAT' || (fatStat.includes('pending') && qcStat.includes('pass'))) {
        waitingFatCount += 1;
      }
      if (qcStat.includes('fail') || qcStat.includes('reject') || qcStat.includes('ไม่ผ่าน')) {
        failedQcCount += 1;
      } else if (qcStat.includes('pass') || qcStat.includes('ผ่าน')) {
        passedQcCount += 1;
      }
    }

    const prodQueueCandidates: Array<TvProductionOrderQueueItem & { sortScore: number }> = [];

    for (const ord of ordersRaw) {
      const st = (ord.status || '').trim();
      const stLower = st.toLowerCase();
      const isCancelled = stLower.includes('ยกเลิก') || stLower === 'cancelled' || stLower === 'canceled';
      if (isCancelled) continue;

      const isCompleted =
        st === 'เสร็จสิ้น' ||
        st === 'ส่งมอบแล้ว' ||
        stLower === 'completed' ||
        stLower === 'delivered';

      const qcUpper = (ord.qcStatus || '').toUpperCase();
      if (qcUpper === 'PASS' || qcUpper === 'PASSED') passedQcCount += 1;
      if (qcUpper === 'FAIL' || qcUpper === 'FAILED') failedQcCount += 1;

      if (isCompleted) {
        if (ord.updatedAt >= bkk.monthStart && ord.updatedAt <= bkk.monthEnd) {
          completedOrdersMonthCount += 1;
        }
        continue;
      }

      // Active Order
      activeOrdersCount += 1;
      activeCabinetsCount += Math.max(1, ord.cabinetCount || 1);
      activeOrdersValue += Number(ord.value || 0);

      const isQcStage =
        st === 'ตรวจสอบคุณภาพ' ||
        stLower.includes('qc') ||
        stLower.includes('fat') ||
        qcUpper === 'FAIL';
      const isWaitingStage =
        st === 'รอยืนยัน' || st === 'รอดำเนินการ' || stLower === 'pending' || !st;

      if (isQcStage) {
        waitingQcCount += 1;
      } else if (isWaitingStage) {
        waitingConfirmOrPartsCount += 1;
      } else {
        inProductionCount += 1;
      }

      const deadlineDt = ord.productionDeadline || ord.targetDeliveryDate;
      let daysRemaining: number | null = null;
      if (deadlineDt) {
        daysRemaining = Math.ceil((deadlineDt.getTime() - bkk.todayStart.getTime()) / 86_400_000);
        if (daysRemaining < 0) {
          overdueOrdersCount += 1;
        }
      }

      // Resolve assigned technician(s)
      const techNames: string[] = [];
      for (const t of ord.assignedTechnicians) {
        const m = resolvePersonMeta(t.id, null, t.fullName);
        if (!m.isExcludedExecutive) techNames.push(formatNameWithNick(m));
      }
      if (techNames.length === 0) {
        for (const a of ord.assignments) {
          if (a.user) {
            const m = resolvePersonMeta(a.user.id, null, a.user.fullName);
            if (!m.isExcludedExecutive) techNames.push(formatNameWithNick(m));
          } else if (a.contractorName) {
            techNames.push(a.contractorName.trim());
          }
        }
      }
      const technicianLabel =
        techNames.length > 0
          ? techNames.length > 1
            ? `${techNames[0]} +${techNames.length - 1}`
            : techNames[0]
          : 'รอมอบหมายช่างตู้';

      const customerLabel = ord.isProduceToStock
        ? 'ผลิตเข้าสต็อกกลาง (Stock)'
        : cleanSingleLine(
            ord.company?.companyName || ord.quotation?.company?.companyName,
            ord.quotation?.quotationNumber || 'ลูกค้าใบสั่งผลิต'
          );

      const jobOrItemSummary = cleanSingleLine(
        ord.quotation?.subject,
        `ประกอบตู้ควบคุม ${Math.max(1, ord.cabinetCount || 1)} ตู้`
      );

      let statusLabel = st || 'กำลังผลิต';
      let statusTone: TvProductionOrderQueueItem['statusTone'] = 'sky';

      if (qcUpper === 'FAIL') {
        statusLabel = 'QC แก้ไขด่วน';
        statusTone = 'rose';
      } else if (daysRemaining !== null && daysRemaining < 0) {
        statusLabel = `เลยกำหนด ${Math.abs(daysRemaining)} วัน`;
        statusTone = 'rose';
      } else if (isQcStage) {
        statusLabel = 'รอตรวจ QC/FAT';
        statusTone = 'violet';
      } else if (isWaitingStage) {
        statusLabel = 'รอผลิต/อะไหล่';
        statusTone = 'amber';
      } else if (daysRemaining !== null && daysRemaining <= 3) {
        statusLabel = daysRemaining === 0 ? 'ส่งมอบวันนี้' : `อีก ${daysRemaining} วัน`;
        statusTone = 'amber';
      } else {
        statusLabel = 'กำลังประกอบตู้';
        statusTone = 'sky';
      }

      const sortScore =
        qcUpper === 'FAIL'
          ? -1000
          : daysRemaining !== null
          ? daysRemaining
          : isQcStage
          ? 15
          : 45;

      prodQueueCandidates.push({
        id: ord.id,
        orderNumber: ord.orderNumber,
        customerOrStockLabel: customerLabel,
        jobOrItemSummary,
        cabinetCount: Math.max(1, ord.cabinetCount || 1),
        technicianLabel,
        amount: Number(ord.value || 0),
        deadlineIso: deadlineDt ? deadlineDt.toISOString() : null,
        daysRemaining,
        statusLabel,
        statusTone,
        sortScore,
      });
    }

    prodQueueCandidates.sort((a, b) => a.sortScore - b.sortScore);
    const productionItems: TvProductionOrderQueueItem[] =
      selectedScope === 'SERVICE_ONLY'
        ? []
        : prodQueueCandidates.slice(0, 16).map(({ sortScore: _s, ...rest }) => rest);

    const qcCheckedTotal = passedQcCount + failedQcCount;
    const qcPassRatePct =
      qcCheckedTotal === 0 ? 100 : Math.round((passedQcCount / qcCheckedTotal) * 100);

    // ── 2. SERVICE REPAIR ORDERS (RO), CLAIMS & SERVICE DESK ──
    let activeRepairOrdersCount = 0;
    let completedRepairsMonthCount = 0;
    const serviceCandidates: Array<TvServiceRepairQueueItem & { priority: number; ts: number }> = [];

    for (const rj of repairJobsRaw) {
      const step = (rj.currentStep || '').toLowerCase();
      const isClosedOrDone = ['closed', 'service_return', 'accounting', 'cancelled'].includes(step);
      if (isClosedOrDone) {
        if (rj.updatedAt >= bkk.monthStart && rj.updatedAt <= bkk.monthEnd && step !== 'cancelled') {
          completedRepairsMonthCount += 1;
        }
        continue;
      }

      activeRepairOrdersCount += 1;
      const ro = rj.repairOrder;
      const techMeta = resolvePersonMeta(null, null, ro?.technicianName);
      const assigneeLabel = ro?.technicianName
        ? formatNameWithNick(techMeta)
        : 'รอมอบหมายช่างซ่อม';

      serviceCandidates.push({
        id: `ro-${rj.id}`,
        docType: 'RO',
        docNumber: rj.jobNumber,
        customerName: cleanSingleLine(ro?.customerCompany || rj.customerName, 'ลูกค้าส่งซ่อม'),
        modelOrSymptom: cleanSingleLine(ro?.symptoms || ro?.workType, 'ตรวจเช็คและซ่อมอุปกรณ์'),
        assigneeLabel,
        statusLabel: step.includes('wait') ? 'รออะไหล่/ประเมิน' : 'กำลังซ่อมในศูนย์',
        statusTone: step.includes('wait') ? 'amber' : 'sky',
        updatedAtIso: (ro?.updatedAt || rj.updatedAt).toISOString(),
        priority: 2,
        ts: (ro?.updatedAt || rj.updatedAt).getTime(),
      });
    }

    let urgentClaimsCount = 0;
    for (const cl of claimsRaw) {
      const st = (cl.status || '').toUpperCase();
      if (['REJECTED', 'CLOSED', 'CONVERTED_RO', 'CONVERTED_CR'].includes(st)) continue;

      const urg = (cl.urgency || 'NORMAL').toUpperCase();
      const isUrgent = urg === 'URGENT' || urg === 'CRITICAL';
      if (isUrgent || st === 'PENDING') {
        urgentClaimsCount += 1;
      }

      const handlerMeta = resolvePersonMeta(null, null, cl.serviceHandledBy || cl.reporterName);
      serviceCandidates.push({
        id: `cl-${cl.id}`,
        docType: 'CLAIM',
        docNumber: cl.claimNumber,
        customerName: cleanSingleLine(
          `${cl.brand ? `${cl.brand} ` : ''}${cl.model}`,
          'รายการแจ้งเคลมสินค้า'
        ),
        modelOrSymptom: cleanSingleLine(cl.symptoms, 'ตรวจสอบอาการเคลม'),
        assigneeLabel: cl.serviceHandledBy
          ? formatNameWithNick(handlerMeta)
          : `ผู้แจ้ง: ${cleanSingleLine(cl.reporterName, '-')}`,
        statusLabel: urg === 'CRITICAL' ? 'เคลมด่วนวิกฤต' : isUrgent ? 'เคลมเร่งด่วน' : 'รอตรวจเคลม',
        statusTone: isUrgent ? 'rose' : 'violet',
        updatedAtIso: cl.updatedAt.toISOString(),
        priority: isUrgent ? 1 : 3,
        ts: cl.updatedAt.getTime(),
      });
    }

    let openServiceCasesCount = 0;
    for (const sc of serviceCallsRaw) {
      const st = (sc.status || '').toLowerCase();
      if (st.includes('close') || st.includes('complete') || st.includes('เสร็จ') || st.includes('ปิดเคส')) {
        continue;
      }
      openServiceCasesCount += 1;
      const respMeta = resolvePersonMeta(sc.responsibleId, null, sc.responsibleName);
      serviceCandidates.push({
        id: `sc-${sc.id}`,
        docType: 'CASE',
        docNumber: sc.caseNumber,
        customerName: cleanSingleLine(sc.companyName || sc.contactName, 'ลูกค้าแจ้งซ่อม'),
        modelOrSymptom: cleanSingleLine(
          `${sc.inverterModel ? `${sc.inverterModel}: ` : ''}${sc.reportedIssue}`,
          'เคสแจ้งปัญหา Service Desk'
        ),
        assigneeLabel: sc.responsibleName || sc.responsibleId
          ? formatNameWithNick(respMeta)
          : 'รอจ่ายงานช่าง',
        statusLabel: st.includes('onsite') || st.includes('หน้างาน') ? 'นัดเข้าหน้างาน' : 'เคสเปิดติดตาม',
        statusTone: 'amber',
        updatedAtIso: sc.updatedAt.toISOString(),
        priority: 3,
        ts: sc.updatedAt.getTime(),
      });
    }

    serviceCandidates.sort((a, b) => a.priority - b.priority || b.ts - a.ts);
    const serviceRepairItems: TvServiceRepairQueueItem[] =
      selectedScope === 'PRODUCTION_ONLY'
        ? []
        : serviceCandidates.slice(0, 16).map(({ priority: _p, ts: _t, ...rest }) => rest);

    // ── 3. TECHNICIAN SCHEDULE & WORKSHOP TEAM LEADERBOARD (EMPLOYEE-ONLY) ──
    let tasksTodayCount = 0;
    let tasksInProgressTodayCount = 0;
    let upcomingTasksCount = 0;
    let completedTasksMonthCount = 0;

    const scheduleCandidates: Array<TvTechnicianScheduleItem & { priority: number; ts: number }> = [];

    for (const tk of techTasksRaw) {
      const st = (tk.status || 'ASSIGNED').toUpperCase();
      if (st === 'CANCELLED') continue;

      const isToday = tk.scheduledDate >= bkk.todayStart && tk.scheduledDate <= bkk.todayEnd;
      const isFuture = tk.scheduledDate > bkk.todayEnd;
      const isCompleted = st === 'COMPLETED';

      if (
        isCompleted &&
        (tk.completedAt || tk.scheduledDate) >= bkk.monthStart &&
        (tk.completedAt || tk.scheduledDate) <= bkk.monthEnd
      ) {
        completedTasksMonthCount += 1;
      }

      if (isToday) {
        tasksTodayCount += 1;
        if (st === 'IN_PROGRESS') tasksInProgressTodayCount += 1;
      } else if (isFuture && !isCompleted) {
        upcomingTasksCount += 1;
      }

      if (tk.scheduledDate < bkk.todayStart && isCompleted) continue;

      const techNames = tk.technicianIds
        .map((id) => resolvePersonMeta(id, null, null))
        .filter((m) => !m.isExcludedExecutive && m.fullName !== 'ไม่ระบุช่าง')
        .map((m) => formatNameWithNick(m));

      const teamLabel =
        techNames.length === 0
          ? 'ทีมช่างเทคนิค'
          : techNames.length === 1
          ? techNames[0]
          : `${techNames[0]} +${techNames.length - 1}`;

      const badgeCode =
        tk.project?.projectNumber || tk.job?.jobNumber || tk.taskType.slice(0, 10).toUpperCase();

      const locationLabel = cleanSingleLine(
        tk.location || tk.project?.clientName || tk.job?.customerName,
        'เวิร์กชอป / หน้างานลูกค้า'
      );

      let statusLabel = isToday ? 'คิวช่างวันนี้' : 'นัดหมายล่วงหน้า';
      let statusTone: TvTechnicianScheduleItem['statusTone'] = isToday ? 'amber' : 'violet';
      let priority = isToday ? 2 : 3;

      if (isCompleted) {
        statusLabel = 'ปฏิบัติงานเสร็จ';
        statusTone = 'emerald';
        priority = 4;
      } else if (st === 'IN_PROGRESS') {
        statusLabel = 'กำลังปฏิบัติงาน';
        statusTone = 'sky';
        priority = 1;
      }

      const timeLabel = tk.startTime
        ? `${tk.startTime}${tk.endTime ? `-${tk.endTime}` : ''} น.`
        : isToday
        ? 'วันนี้'
        : 'ตามนัดหมาย';

      scheduleCandidates.push({
        id: tk.id,
        taskCode: badgeCode,
        title: cleanSingleLine(tk.title, tk.project?.name || 'งานช่างเทคนิค'),
        locationLabel,
        teamLabel,
        timeLabel,
        statusLabel,
        statusTone,
        scheduledDateIso: tk.scheduledDate.toISOString(),
        isToday,
        priority,
        ts: tk.scheduledDate.getTime(),
      });
    }

    scheduleCandidates.sort((a, b) => a.priority - b.priority || a.ts - b.ts);
    const technicianScheduleItems: TvTechnicianScheduleItem[] = scheduleCandidates
      .slice(0, 16)
      .map(({ priority: _p, ts: _t, ...rest }) => rest);

    // Build Employee-Only Workshop & Technician Team Leaderboard
    const teamMap = new Map<
      string,
      {
        fullName: string;
        nickname: string | null;
        roleBadge: 'ช่างตู้/ผลิต' | 'ช่างเทคนิค' | 'งานซ่อม/บริการ';
        cabinetsCount: number;
        qcFatCount: number;
        repairsCount: number;
        fieldTasksCount: number;
      }
    >();

    const upsertTech = (
      meta: { fullName: string; nickname: string | null; role: string; isExcludedExecutive: boolean },
      defaultBadge: 'ช่างตู้/ผลิต' | 'ช่างเทคนิค' | 'งานซ่อม/บริการ'
    ) => {
      if (meta.isExcludedExecutive) return null;
      const norm = normalizePersonName(meta.fullName);
      if (!norm || norm === 'ไม่ระบุช่าง' || norm === 'ไม่ระบุ') return null;
      let rec = teamMap.get(norm);
      if (!rec) {
        rec = {
          fullName: meta.fullName,
          nickname: meta.nickname,
          roleBadge: defaultBadge,
          cabinetsCount: 0,
          qcFatCount: 0,
          repairsCount: 0,
          fieldTasksCount: 0,
        };
        teamMap.set(norm, rec);
      }
      return rec;
    };

    if (selectedScope !== 'SERVICE_ONLY') {
      for (const cab of cabinetJobsRaw) {
        if (cab.updatedAt < bkk.monthStart || cab.updatedAt > bkk.monthEnd) continue;
        const meta = resolvePersonMeta(
          cab.technician.id,
          cab.technician.employeeId,
          cab.technician.fullName
        );
        const rec = upsertTech(meta, 'ช่างตู้/ผลิต');
        if (rec) {
          rec.cabinetsCount += 1;
        }
        if (cab.qcReport?.qcInspectorName) {
          const qcMeta = resolvePersonMeta(null, null, cab.qcReport.qcInspectorName);
          const qcRec = upsertTech(qcMeta, 'ช่างตู้/ผลิต');
          if (qcRec) qcRec.qcFatCount += 1;
        }
        if (cab.fatReport?.testerName) {
          const fatMeta = resolvePersonMeta(null, null, cab.fatReport.testerName);
          const fatRec = upsertTech(fatMeta, 'ช่างตู้/ผลิต');
          if (fatRec) fatRec.qcFatCount += 1;
        }
      }

      for (const ord of ordersRaw) {
        if (ord.updatedAt < bkk.monthStart || ord.updatedAt > bkk.monthEnd) continue;
        for (const t of ord.assignedTechnicians) {
          const meta = resolvePersonMeta(t.id, null, t.fullName);
          const rec = upsertTech(meta, 'ช่างตู้/ผลิต');
          if (rec) rec.cabinetsCount += Math.max(1, ord.cabinetCount || 1);
        }
      }
    }

    if (selectedScope !== 'PRODUCTION_ONLY') {
      for (const rj of repairJobsRaw) {
        if (rj.updatedAt < bkk.monthStart || rj.updatedAt > bkk.monthEnd) continue;
        if (rj.repairOrder?.technicianName) {
          const meta = resolvePersonMeta(null, null, rj.repairOrder.technicianName);
          const rec = upsertTech(meta, 'งานซ่อม/บริการ');
          if (rec) rec.repairsCount += 1;
        }
      }

      for (const tk of techTasksRaw) {
        if (tk.scheduledDate < bkk.monthStart || tk.scheduledDate > bkk.monthEnd) continue;
        for (const uid of tk.technicianIds) {
          const meta = resolvePersonMeta(uid, null, null);
          const rec = upsertTech(meta, 'ช่างเทคนิค');
          if (rec) rec.fieldTasksCount += 1;
        }
      }
    }

    const rawTeamList = Array.from(teamMap.entries())
      .map(([key, r]) => {
        const totalPoints =
          r.cabinetsCount * 2 + r.qcFatCount + r.repairsCount * 2 + r.fieldTasksCount * 2;
        const parts: string[] = [];
        if (r.cabinetsCount > 0) parts.push(`ตู้ผลิต ${r.cabinetsCount}`);
        if (r.qcFatCount > 0) parts.push(`QC/FAT ${r.qcFatCount}`);
        if (r.repairsCount > 0) parts.push(`งานซ่อม ${r.repairsCount}`);
        if (r.fieldTasksCount > 0) parts.push(`ออกงาน ${r.fieldTasksCount}`);

        const primaryMetricLabel =
          r.cabinetsCount > 0 && r.cabinetsCount >= r.repairsCount && r.cabinetsCount >= r.fieldTasksCount
            ? `${r.cabinetsCount} งานตู้`
            : r.repairsCount > 0 && r.repairsCount >= r.fieldTasksCount
            ? `${r.repairsCount} งานซ่อม`
            : r.fieldTasksCount > 0
            ? `${r.fieldTasksCount} คิวช่าง`
            : `QC/FAT ${r.qcFatCount}`;

        return {
          key,
          fullName: r.fullName,
          nickname: r.nickname,
          roleBadge: r.roleBadge,
          primaryMetricLabel,
          secondaryMetricLabel: parts.join(' • ') || 'ปฏิบัติงานเดือนนี้',
          totalPoints,
        };
      })
      .filter((x) => x.totalPoints > 0)
      .sort((a, b) => b.totalPoints - a.totalPoints)
      .slice(0, 12);

    const maxPts = Math.max(1, rawTeamList[0]?.totalPoints || 1);
    const teamLeaderboard: TvWorkshopTeamEntry[] = rawTeamList.map((item) => ({
      ...item,
      scoreBarPercent: Math.max(14, Math.round((item.totalPoints / maxPts) * 100)),
    }));

    // ── 4. OVERALL HEALTH & 5 WORKSHOP/FIELD STAGES ──
    const completedTotalMonthCount =
      completedOrdersMonthCount + completedRepairsMonthCount + completedTasksMonthCount;
    const urgentAttentionCount = overdueOrdersCount + failedQcCount + urgentClaimsCount;

    const healthGood = completedTotalMonthCount + passedQcCount;
    const healthBad = overdueOrdersCount + failedQcCount;
    const qualityAndOnTimePct =
      healthGood + healthBad === 0
        ? 100
        : Math.min(100, Math.round((healthGood / (healthGood + healthBad)) * 100));

    const s1 = waitingConfirmOrPartsCount;
    const s2 = inProductionCount;
    const s3 = waitingQcCount + waitingFatCount;
    const s4 = activeRepairOrdersCount + urgentClaimsCount + tasksTodayCount;
    const s5 = completedTotalMonthCount;
    const stageTotal = Math.max(1, s1 + s2 + s3 + s4 + s5);

    const flowStages: TvProductionStageItem[] = [
      {
        id: 'WAITING_PARTS',
        label: '1. รอผลิต / เตรียมอะไหล่',
        subLabel: 'Order Queue & Parts',
        count: s1,
        subMetricLabel: 'ใบสั่งผลิตรอยืนยัน/เบิกของ',
        sharePercent: Math.round((s1 / stageTotal) * 100),
        colorHex: '#0ea5e9',
      },
      {
        id: 'ASSEMBLING',
        label: '2. กำลังประกอบตู้ / ผลิต',
        subLabel: 'Cabinet Assembly',
        count: s2,
        subMetricLabel: `รวมกำลังประกอบ ${activeCabinetsCount} ตู้`,
        sharePercent: Math.round((s2 / stageTotal) * 100),
        colorHex: '#3b82f6',
      },
      {
        id: 'QC_FAT',
        label: '3. รอตรวจ QC & ทดสอบ FAT',
        subLabel: 'Quality & FAT Test',
        count: s3,
        subMetricLabel: `รอ QC ${waitingQcCount} • รอ FAT ${waitingFatCount}`,
        sharePercent: Math.round((s3 / stageTotal) * 100),
        colorHex: '#8b5cf6',
      },
      {
        id: 'SERVICE_REPAIR',
        label: '4. งานซ่อม RO • เคลม • หน้างาน',
        subLabel: 'Repair & Field Techs',
        count: s4,
        subMetricLabel: `ซ่อม RO ${activeRepairOrdersCount} • ช่างวันนี้ ${tasksTodayCount}`,
        sharePercent: Math.round((s4 / stageTotal) * 100),
        colorHex: '#f59e0b',
      },
      {
        id: 'COMPLETED_MTD',
        label: '5. ผลิต & ซ่อมเสร็จเดือนนี้',
        subLabel: 'Completed MTD',
        count: s5,
        subMetricLabel: `ผลิต ${completedOrdersMonthCount} • ซ่อม ${completedRepairsMonthCount} • ช่าง ${completedTasksMonthCount}`,
        sharePercent: Math.round((s5 / stageTotal) * 100),
        colorHex: '#10b981',
      },
    ];

    // ── 5. LIVE TICKER ──
    const tickerEvents: TvProductionTickerEvent[] = [];
    for (const p of productionItems.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-p-${p.id}`,
        category: 'PRODUCTION',
        badge: p.statusLabel,
        text: `${p.orderNumber} • ${p.customerOrStockLabel} (${p.cabinetCount} ตู้ • ${p.technicianLabel})`,
      });
    }
    for (const sr of serviceRepairItems.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-sr-${sr.id}`,
        category: 'REPAIR',
        badge: sr.statusLabel,
        text: `${sr.docNumber} • ${sr.customerName} (${sr.modelOrSymptom})`,
      });
    }
    for (const sk of technicianScheduleItems.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-sk-${sk.id}`,
        category: 'SCHEDULE',
        badge: sk.statusLabel,
        text: `${sk.taskCode} • ${sk.title} (${sk.teamLabel} • ${sk.timeLabel})`,
      });
    }
    if (tickerEvents.length === 0) {
      tickerEvents.push({
        id: 'tk-empty',
        category: 'PRODUCTION',
        badge: 'ฝ่ายผลิต & ช่างเทคนิค',
        text: `ติดตามสถานะใบสั่งผลิตตู้ QC/FAT งานซ่อม RO และตารางทีมช่างประจำเดือน ${bkk.monthLabelTh}`,
      });
    }

    const scopeLabel =
      selectedScope === 'PRODUCTION_ONLY'
        ? 'เฉพาะสายงานผลิตตู้ & QC/FAT (เฉพาะพนักงานช่าง•ผลิต)'
        : selectedScope === 'SERVICE_ONLY'
        ? 'เฉพาะสายงานซ่อม RO • เคลม & ช่างเทคนิค (เฉพาะพนักงานช่าง•บริการ)'
        : 'รวมฝ่ายผลิตตู้ • QC/FAT • งานซ่อม & ช่างเทคนิค (เฉพาะพนักงานปฏิบัติงาน)';

    return {
      success: true,
      data: {
        generatedAtIso: now.toISOString(),
        monthLabelTh: bkk.monthLabelTh,
        scopeLabel,
        selectedScope,
        productionSummary: {
          activeOrdersCount,
          waitingConfirmOrPartsCount,
          inProductionCount,
          overdueOrdersCount,
          activeCabinetsCount,
          completedOrdersMonthCount,
          activeOrdersValue,
        },
        qcFatSummary: {
          waitingQcCount,
          waitingFatCount,
          failedQcCount,
          passedQcCount,
          qcPassRatePct,
        },
        serviceSummary: {
          activeRepairOrdersCount,
          urgentClaimsCount,
          openServiceCasesCount,
          completedRepairsMonthCount,
        },
        scheduleSummary: {
          tasksTodayCount,
          tasksInProgressTodayCount,
          upcomingTasksCount,
          completedTasksMonthCount,
        },
        workshopHealth: {
          qualityAndOnTimePct,
          completedTotalMonthCount,
          urgentAttentionCount,
        },
        flowStages,
        productionItems,
        serviceRepairItems,
        technicianScheduleItems,
        teamLeaderboard,
        tickerEvents,
      },
    };
  } catch (err) {
    console.error('[getProductionTechTvBoardData] error:', err);
    return {
      success: false,
      error: 'ไม่สามารถดึงข้อมูลบอร์ดฝ่ายผลิตและช่างเทคนิคได้ในขณะนี้',
    };
  }
}
