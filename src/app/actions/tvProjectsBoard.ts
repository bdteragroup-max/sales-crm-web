'use server';

import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { getUser } from '@/app/lib/dal';
import {
  isHeadOfSalesAndMarketing,
  isReadOnlyExecutive,
  isSuperUser,
} from '@/app/lib/roleHelper';
import {
  UTILITY_AUTHORITY_META,
  WORKFLOW_STATUS_OPTIONS,
  computePeaPermitProgress,
  isProjectAdminUserRole,
} from '@/app/lib/peaPermitConfig';
import { dbListAllPeaPermits, mapRawPeaPermitRow } from '@/app/lib/peaPermitDb';
import { calculateProjectProgress, resolveProjectAmounts } from '@/app/lib/project-utils';
import { isExecutiveExcludedFromEmployeeSales } from '@/app/lib/tvSalesTypes';
import {
  canAccessProjectsTvBoard,
  type ProjectsTvBoardData,
  type TvPeaPermitBoardItem,
  type TvProjectDeadlineItem,
  type TvProjectSiteActivityItem,
  type TvProjectStageItem,
  type TvProjectTeamWorkloadEntry,
  type TvProjectTickerEvent,
} from '@/app/lib/tvProjectsTypes';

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

function isCompletedStatus(status?: string | null): boolean {
  const s = (status || '').trim().toLowerCase();
  return s === 'completed' || s === 'เสร็จสิ้น' || s === 'ส่งมอบแล้ว' || s === 'closed';
}

function isCancelledStatus(status?: string | null): boolean {
  const s = (status || '').trim().toLowerCase();
  return s === 'cancelled' || s === 'canceled' || s === 'ยกเลิก';
}

function isDelayedOrHoldStatus(status?: string | null): boolean {
  const s = (status || '').trim().toLowerCase();
  return (
    s.includes('delay') ||
    s.includes('hold') ||
    s.includes('ล่าช้า') ||
    s.includes('ชะลอ') ||
    s.includes('ปัญหา')
  );
}

function extractUpcomingInstallmentMilestone(
  installmentsData: unknown,
  todayStart: Date
): { dueDate: Date; label: string } | null {
  if (!installmentsData || typeof installmentsData !== 'object') return null;
  const rawList = Array.isArray(installmentsData)
    ? installmentsData
    : Array.isArray((installmentsData as Record<string, unknown>).installments)
    ? ((installmentsData as Record<string, unknown>).installments as unknown[])
    : [];

  let best: { dueDate: Date; label: string } | null = null;
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const dueRaw = typeof obj.dueDate === 'string' ? obj.dueDate.trim() : '';
    if (!dueRaw) continue;
    const d = new Date(dueRaw);
    if (Number.isNaN(d.getTime())) continue;
    // Pick earliest upcoming installment (or closest recent within 14 days if unpaid)
    if (d.getTime() >= todayStart.getTime() - 14 * 86_400_000) {
      if (!best || d.getTime() < best.dueDate.getTime()) {
        const title =
          typeof obj.title === 'string' && obj.title.trim()
            ? obj.title.trim()
            : `งวดที่ ${i + 1}`;
        best = { dueDate: d, label: title };
      }
    }
  }
  return best;
}

export async function getProjectsTvBoardData(options?: {
  category?: string;
}): Promise<{
  success: boolean;
  unauthorized?: boolean;
  error?: string;
  data?: ProjectsTvBoardData;
}> {
  try {
    const sessionUser = await getUser();
    if (!sessionUser) {
      return { success: false, unauthorized: true, error: 'กรุณาเข้าสู่ระบบก่อนเปิดบอร์ดทีวี' };
    }

    const currentUser = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      include: {
        employeeSale: true,
        managedProjects: { select: { id: true }, take: 1 },
        projectMembers: { select: { id: true }, take: 1 },
      },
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

    const hasRoleAccess = canAccessProjectsTvBoard(
      currentUser.role,
      currentUser.employeeSale?.department || hrCurrent?.departments?.name,
      currentUser.employeeSale?.position || hrCurrent?.job_positions?.title
    );
    const hasAssignedProjects =
      currentUser.managedProjects.length > 0 || currentUser.projectMembers.length > 0;

    if (!hasRoleAccess && !hasAssignedProjects) {
      return {
        success: false,
        unauthorized: true,
        error:
          'บอร์ดทีวีนี้สงวนสิทธิ์เฉพาะ แอดมินโปรเจค, Project Manager, วิศวกรโครงการ และผู้บริหารเท่านั้น',
      };
    }

    const now = new Date();
    const bkk = getBangkokDates(now);

    const isManagerOrAdminView =
      isSuperUser(currentUser.role) ||
      isReadOnlyExecutive(currentUser.role) ||
      isHeadOfSalesAndMarketing(currentUser.role) ||
      isProjectAdminUserRole(currentUser.role) ||
      (currentUser.role || '').toLowerCase().includes('manager') ||
      (currentUser.role || '').toLowerCase().includes('ผู้จัดการ');

    // Parallel queries: Projects, PEA Permits, Users + HR Nicknames, Technician Site Tasks, Daily Logs
    const [
      allProjectsRaw,
      rawPeaPermitRows,
      allUsersRaw,
      hrEmployeesRaw,
      siteTasksRaw,
      recentDailyLogsRaw,
      dailyLogsMonthCount,
    ] = await Promise.all([
      prisma.project.findMany({
        select: {
          id: true,
          projectNumber: true,
          name: true,
          clientName: true,
          province: true,
          district: true,
          siteAddress: true,
          projectCategory: true,
          status: true,
          managerId: true,
          startDate: true,
          endDate: true,
          deliveryDate: true,
          createdAt: true,
          updatedAt: true,
          amountBeforeVat: true,
          amountIncludingVat: true,
          projectValue: true,
          installmentsData: true,
          preChecklist: true,
          photoChecklist: true,
          hvChecklist: true,
          checklistImages: true,
          isHighVoltage: true,
          tasks: {
            select: {
              weight: true,
              actualPct: true,
              status: true,
            },
          },
          members: {
            select: {
              userId: true,
              role: true,
            },
          },
          job: {
            select: {
              jobNumber: true,
              companyCode: true,
              customerName: true,
              quotation: {
                select: {
                  salespersonId: true,
                  actualClosingAmount: true,
                  totalAmountBeforeVat: true,
                  salesBeforeVat: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),

      dbListAllPeaPermits().catch(() => []),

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

      prisma.technicianTask.findMany({
        where: {
          projectId: { not: null },
          scheduledDate: {
            gte: new Date(bkk.todayStart.getTime() - 2 * 86_400_000),
            lte: new Date(bkk.todayEnd.getTime() + 14 * 86_400_000),
          },
        },
        select: {
          id: true,
          title: true,
          taskType: true,
          scheduledDate: true,
          status: true,
          location: true,
          technicianIds: true,
          projectId: true,
          project: {
            select: {
              projectNumber: true,
              name: true,
              clientName: true,
              province: true,
            },
          },
        },
        orderBy: { scheduledDate: 'asc' },
        take: 30,
      }),

      prisma.projectDailyLog.findMany({
        select: {
          id: true,
          projectId: true,
          reportedBy: true,
          date: true,
          workSummary: true,
          workerCount: true,
          createdAt: true,
          project: {
            select: {
              projectNumber: true,
              name: true,
              clientName: true,
            },
          },
        },
        orderBy: { date: 'desc' },
        take: 15,
      }),

      prisma.projectDailyLog.count({
        where: {
          date: {
            gte: bkk.monthStart,
            lte: bkk.monthEnd,
          },
        },
      }),
    ]);

    // Build User + HR lookup (and exclude Executives from employee workload rankings)
    const normKey = (raw?: string | null) =>
      (raw || '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .trim()
        .replace(/\([^)]*\)/g, '')
        .replace(/^(?:ว่าที่\s*ร\.ต\.|ว่าที่ร้อยตรี|นางสาว|น\.ส\.|นาง|นาย|คุณ|ดร\.)\s*/i, '')
        .replace(/\s+/g, '')
        .trim()
        .toLowerCase();

    const hrByEmpId = new Map<string, (typeof hrEmployeesRaw)[number]>();
    const hrByName = new Map<string, (typeof hrEmployeesRaw)[number]>();
    for (const emp of hrEmployeesRaw) {
      if (emp.emp_id) hrByEmpId.set(emp.emp_id.trim().toUpperCase(), emp);
      const nk = normKey(emp.name);
      if (nk && !hrByName.has(nk)) hrByName.set(nk, emp);
    }

    const userLookup = new Map<
      string,
      {
        id: string;
        fullName: string;
        nickname: string | null;
        role: string;
        isActive: boolean;
        isExecutive: boolean;
      }
    >();

    for (const u of allUsersRaw) {
      const hr =
        (u.employeeId ? hrByEmpId.get(u.employeeId.trim().toUpperCase()) : undefined) ||
        hrByName.get(normKey(u.fullName));
      const rawNick = hr?.nickname?.trim() || u.employeeSale?.nickname?.trim() || null;
      const cleanNick = rawNick && rawNick !== '-' ? rawNick : null;
      const isExec = isExecutiveExcludedFromEmployeeSales({
        fullName: u.fullName,
        role: u.role,
        crmPosition: u.employeeSale?.position,
        crmDepartment: u.employeeSale?.department,
        hrTitle: hr?.job_positions?.title,
        hrDepartment: hr?.departments?.name,
        hrNodeType: hr?.job_positions?.node_type,
      });

      userLookup.set(u.id, {
        id: u.id,
        fullName: (u.fullName || '').replace(/u?undefined/gi, '').trim(),
        nickname: cleanNick,
        role: u.role || 'วิศวกรโครงการ',
        isActive: u.isActive !== false,
        isExecutive: isExec,
      });
    }

    // Collect distinct categories
    const availableCategories = Array.from(
      new Set(
        allProjectsRaw
          .map((p) => (p.projectCategory || '').trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b, 'th'));

    const selectedCategory = (options?.category || 'ALL').trim();
    const scopedProjects =
      selectedCategory && selectedCategory !== 'ALL'
        ? allProjectsRaw.filter(
            (p) => (p.projectCategory || '').trim() === selectedCategory
          )
        : allProjectsRaw;

    const scopeLabel =
      selectedCategory && selectedCategory !== 'ALL'
        ? `หมวด ${selectedCategory}`
        : 'ทุกหมวดโครงการทั้งหมด';

    // Map PEA Permit rows by projectId
    const projectById = new Map(scopedProjects.map((p) => [p.id, p]));
    const permitByProjectId = new Map<string, ReturnType<typeof mapRawPeaPermitRow>>();
    for (const row of rawPeaPermitRows) {
      const proj = projectById.get(row.project_id);
      if (!proj) continue;
      permitByProjectId.set(row.project_id, mapRawPeaPermitRow(row, proj));
    }

    // ── Process Projects: Stages, Health, Deadlines & Team Workload ──
    const stageBuckets: Record<
      TvProjectStageItem['id'],
      { count: number; amount: number }
    > = {
      PLANNING: { count: 0, amount: 0 },
      IN_PROGRESS: { count: 0, amount: 0 },
      COMMISSIONING_PERMIT: { count: 0, amount: 0 },
      DELAYED: { count: 0, amount: 0 },
      COMPLETED: { count: 0, amount: 0 },
    };

    let activeProjectsCount = 0;
    let activePortfolioAmount = 0;
    let completedProjectsCount = 0;
    let completedThisMonthCount = 0;
    let onTrackActiveCount = 0;
    let dueSoonCount = 0;
    let overdueCount = 0;
    let sumActiveProgress = 0;

    const deadlineCandidates: TvProjectDeadlineItem[] = [];
    const workloadMap = new Map<
      string,
      {
        activeCount: number;
        completedCount: number;
        overdueCount: number;
        progressSum: number;
        activeAmount: number;
      }
    >();

    const touchMemberStat = (uid: string) => {
      if (!workloadMap.has(uid)) {
        workloadMap.set(uid, {
          activeCount: 0,
          completedCount: 0,
          overdueCount: 0,
          progressSum: 0,
          activeAmount: 0,
        });
      }
      return workloadMap.get(uid)!;
    };

    for (const proj of scopedProjects) {
      if (isCancelledStatus(proj.status)) continue;

      const amounts = resolveProjectAmounts(proj);
      const contractAmt = amounts.beforeVat > 0 ? amounts.beforeVat : amounts.includingVat;
      const completed = isCompletedStatus(proj.status);
      const rawProgress = calculateProjectProgress(proj);
      const progressPct = completed ? 100 : rawProgress;

      const effectiveDueDate = proj.endDate || proj.deliveryDate || null;
      const daysToEnd = effectiveDueDate
        ? Math.ceil(
            (effectiveDueDate.getTime() - bkk.todayStart.getTime()) / 86_400_000
          )
        : null;

      const isOverdue = !completed && daysToEnd !== null && daysToEnd < 0;
      const isDelayed = !completed && (isOverdue || isDelayedOrHoldStatus(proj.status));
      const linkedPermit = permitByProjectId.get(proj.id);
      const isInPermitOrCommissioning =
        !completed &&
        !isDelayed &&
        (progressPct >= 80 ||
          (linkedPermit &&
            (linkedPermit.workflowStatus === 'READY_TO_SUBMIT' ||
              linkedPermit.workflowStatus === 'SUBMITTED_PORTAL' ||
              linkedPermit.workflowStatus === 'UTILITY_INSPECTION')));

      // Classify lifecycle stage
      let stageId: TvProjectStageItem['id'] = 'IN_PROGRESS';
      if (completed) {
        stageId = 'COMPLETED';
      } else if (isDelayed) {
        stageId = 'DELAYED';
      } else if (isInPermitOrCommissioning) {
        stageId = 'COMMISSIONING_PERMIT';
      } else if (
        (proj.status || '').toLowerCase() === 'planning' ||
        progressPct === 0
      ) {
        stageId = 'PLANNING';
      } else {
        stageId = 'IN_PROGRESS';
      }

      stageBuckets[stageId].count += 1;
      stageBuckets[stageId].amount += contractAmt;

      if (completed) {
        completedProjectsCount += 1;
        const doneDate = proj.deliveryDate || proj.updatedAt;
        if (
          doneDate.getTime() >= bkk.monthStart.getTime() &&
          doneDate.getTime() <= bkk.monthEnd.getTime()
        ) {
          completedThisMonthCount += 1;
        }
      } else {
        activeProjectsCount += 1;
        activePortfolioAmount += contractAmt;
        sumActiveProgress += progressPct;

        if (isOverdue) {
          overdueCount += 1;
        } else {
          onTrackActiveCount += 1;
          if (daysToEnd !== null && daysToEnd >= 0 && daysToEnd <= 30) {
            dueSoonCount += 1;
          }
        }

        // Build deadline / installment queue item for active projects
        const nextInst = extractUpcomingInstallmentMilestone(
          proj.installmentsData,
          bkk.todayStart
        );
        const chosenDate = effectiveDueDate || nextInst?.dueDate || null;
        const chosenDays = chosenDate
          ? Math.ceil(
              (chosenDate.getTime() - bkk.todayStart.getTime()) / 86_400_000
            )
          : null;
        const mgrMeta = proj.managerId ? userLookup.get(proj.managerId) : undefined;
        const mgrName =
          mgrMeta && !mgrMeta.isExecutive
            ? mgrMeta.fullName
            : 'ทีมวิศวกรรมโครงการ';
        const mgrNick = mgrMeta && !mgrMeta.isExecutive ? mgrMeta.nickname : null;

        deadlineCandidates.push({
          id: proj.id,
          projectNumber: proj.projectNumber,
          name: proj.name,
          clientName: proj.clientName || proj.job?.customerName || '-',
          province: proj.province || '-',
          category: proj.projectCategory || 'ทั่วไป',
          progressPct,
          amount: contractAmt,
          dueDateIso: chosenDate ? chosenDate.toISOString() : null,
          daysRemaining: chosenDays,
          milestoneLabel: nextInst ? nextInst.label : 'กำหนดส่งมอบโครงการ',
          managerName: mgrName,
          managerNickname: mgrNick,
        });
      }

      // Attribute workload to non-executive PM + Project Members
      const assignedIds = new Set<string>();
      if (proj.managerId) assignedIds.add(proj.managerId);
      for (const m of proj.members) {
        if (m.userId) assignedIds.add(m.userId);
      }

      for (const uid of assignedIds) {
        const uMeta = userLookup.get(uid);
        if (!uMeta || uMeta.isExecutive || !uMeta.isActive) continue;
        const st = touchMemberStat(uid);
        if (completed) {
          st.completedCount += 1;
        } else {
          st.activeCount += 1;
          st.progressSum += progressPct;
          st.activeAmount += contractAmt;
          if (isOverdue) st.overdueCount += 1;
        }
      }
    }

    // Sort Deadlines: Overdue (most negative) -> Soonest positive due date -> Highest value active projects
    deadlineCandidates.sort((a, b) => {
      const aHas = a.daysRemaining !== null;
      const bHas = b.daysRemaining !== null;
      if (aHas && bHas) return a.daysRemaining! - b.daysRemaining!;
      if (aHas !== bHas) return aHas ? -1 : 1;
      return b.amount - a.amount;
    });

    const totalNonCancelled = activeProjectsCount + completedProjectsCount;
    const avgActiveProgressPct =
      activeProjectsCount > 0 ? Math.round(sumActiveProgress / activeProjectsCount) : 0;
    const completionRatePct =
      totalNonCancelled > 0
        ? Math.round((completedProjectsCount / totalNonCancelled) * 100)
        : 0;

    const totalStageAmount = Object.values(stageBuckets).reduce(
      (s, b) => s + b.amount,
      0
    );

    const makeStage = (
      id: TvProjectStageItem['id'],
      label: string,
      subLabel: string,
      colorHex: string
    ): TvProjectStageItem => {
      const b = stageBuckets[id];
      const sharePercent =
        totalNonCancelled > 0
          ? Math.round((b.count / totalNonCancelled) * 100)
          : totalStageAmount > 0
          ? Math.round((b.amount / totalStageAmount) * 100)
          : 0;
      return {
        id,
        label,
        subLabel,
        count: b.count,
        amount: b.amount,
        sharePercent,
        colorHex,
      };
    };

    const lifecycleStages: TvProjectStageItem[] = [
      makeStage('PLANNING', '1. วางแผน / เตรียมงาน', 'Planning & Prep', '#0ea5e9'),
      makeStage('IN_PROGRESS', '2. กำลังติดตั้ง', 'Site Installation', '#f59e0b'),
      makeStage(
        'COMMISSIONING_PERMIT',
        '3. ทดสอบ / ยื่นขนานไฟ',
        'Testing & PEA/MEA',
        '#8b5cf6'
      ),
      makeStage('DELAYED', '4. ล่าช้า / เร่งรัด', 'Delayed / Overdue', '#ef4444'),
      makeStage('COMPLETED', '5. ส่งมอบสำเร็จ', 'Completed Handover', '#10b981'),
    ];

    // ── Build PEA / MEA Permit Tracker List ──
    let pendingAdminReviewCount = 0;
    let inPortalCount = 0;
    let approvedConnectedCount = 0;

    const peaPermitItems: TvPeaPermitBoardItem[] = [];
    for (const [projectId, rec] of permitByProjectId.entries()) {
      const proj = projectById.get(projectId);
      if (!proj) continue;
      const prog = computePeaPermitProgress(rec, proj.checklistImages);
      const authMeta = UTILITY_AUTHORITY_META[rec.authority];
      const wfMeta =
        WORKFLOW_STATUS_OPTIONS.find((w) => w.value === rec.workflowStatus) ||
        WORKFLOW_STATUS_OPTIONS[0];

      if (rec.pendingAdminReview) pendingAdminReviewCount += 1;
      if (
        rec.workflowStatus === 'SUBMITTED_PORTAL' ||
        rec.workflowStatus === 'UTILITY_INSPECTION'
      ) {
        inPortalCount += 1;
      }
      if (rec.workflowStatus === 'APPROVED_CONNECTED') {
        approvedConnectedCount += 1;
      }

      let statusTone: TvPeaPermitBoardItem['statusTone'] = 'amber';
      if (rec.workflowStatus === 'APPROVED_CONNECTED') statusTone = 'emerald';
      else if (
        rec.workflowStatus === 'SUBMITTED_PORTAL' ||
        rec.workflowStatus === 'UTILITY_INSPECTION'
      ) {
        statusTone = 'violet';
      } else if (rec.workflowStatus === 'READY_TO_SUBMIT') {
        statusTone = 'sky';
      } else if (rec.pendingAdminReview) {
        statusTone = 'rose';
      }

      peaPermitItems.push({
        projectId,
        projectNumber: proj.projectNumber,
        clientName: proj.clientName || proj.job?.customerName || '-',
        projectName: proj.name,
        authority: rec.authority,
        portalName: authMeta.portalName,
        capacityLabel: rec.pvCapacityKwp ? `${rec.pvCapacityKwp} kWp` : 'Solar',
        workflowStatus: rec.workflowStatus,
        statusShortLabel: rec.pendingAdminReview
          ? 'รอแอดมินโปรเจคตรวจ'
          : wfMeta.shortLabel,
        statusTone,
        pendingAdminReview: rec.pendingAdminReview,
        docsProgressLabel: `เอกสาร ${prog.docsReceivedCount}/${prog.docsTotalCount} • รูป ${prog.photoSectionsReady}/8 • กว. ${prog.engineerDocsAttachedCount}/2`,
        hasMandatoryEngineerDocs: prog.hasEngineerLicense,
        updatedAtIso: rec.updatedAt,
      });
    }

    // Also include active Solar projects that haven't saved a permit row yet so the tracker is rich even on day 1
    if (peaPermitItems.length < 8) {
      for (const proj of scopedProjects) {
        if (peaPermitItems.length >= 12) break;
        if (permitByProjectId.has(proj.id) || isCompletedStatus(proj.status) || isCancelledStatus(proj.status)) {
          continue;
        }
        const cat = (proj.projectCategory || '').toLowerCase();
        if (!cat.includes('solar') && !proj.name.toLowerCase().includes('solar') && !proj.name.includes('โซลาร์')) {
          continue;
        }
        const kwpMatch = proj.name.match(/(\d+(?:\.\d+)?)\s*(?:kwp|กิโลวัตต์)/i);
        peaPermitItems.push({
          projectId: proj.id,
          projectNumber: proj.projectNumber,
          clientName: proj.clientName || proj.job?.customerName || '-',
          projectName: proj.name,
          authority: 'PEA',
          portalName: 'PPIM',
          capacityLabel: kwpMatch ? `${kwpMatch[1]} kWp` : 'Solar',
          workflowStatus: 'COLLECTING_DOCS',
          statusShortLabel: 'รอรวบรวมเอกสารยื่น',
          statusTone: 'amber',
          pendingAdminReview: false,
          docsProgressLabel: 'พร้อมเริ่มกรอกเอกสารขออนุญาตขนานไฟ',
          hasMandatoryEngineerDocs: false,
          updatedAtIso: proj.updatedAt.toISOString(),
        });
      }
    }

    // ── Build PM & Engineer Workload Ranking (Employees ONLY — Zero Executives) ──
    const teamWorkload: TvProjectTeamWorkloadEntry[] = Array.from(
      workloadMap.entries()
    )
      .map(([uid, st]) => {
        const meta = userLookup.get(uid)!;
        const avgPct =
          st.activeCount > 0 ? Math.round(st.progressSum / st.activeCount) : 100;
        return {
          userId: uid,
          fullName: meta.fullName,
          nickname: meta.nickname,
          roleLabel: meta.role,
          activeProjectsCount: st.activeCount,
          completedProjectsCount: st.completedCount,
          overdueProjectsCount: st.overdueCount,
          avgProgressPct: avgPct,
          activePortfolioAmount: st.activeAmount,
        };
      })
      .filter((r) => r.activeProjectsCount > 0 || r.completedProjectsCount > 0)
      .sort((a, b) => {
        if (b.activeProjectsCount !== a.activeProjectsCount) {
          return b.activeProjectsCount - a.activeProjectsCount;
        }
        return b.completedProjectsCount - a.completedProjectsCount;
      })
      .slice(0, 12);

    // ── Build Site Schedule & Daily Log Feed ──
    let siteTasksTodayCount = 0;
    let upcomingSiteTasksCount = 0;
    const siteActivities: TvProjectSiteActivityItem[] = [];

    for (const t of siteTasksRaw) {
      if (t.projectId && !projectById.has(t.projectId)) continue;
      const isToday =
        t.scheduledDate.getTime() >= bkk.todayStart.getTime() &&
        t.scheduledDate.getTime() <= bkk.todayEnd.getTime();
      if (isToday) siteTasksTodayCount += 1;
      if (t.scheduledDate.getTime() >= bkk.todayStart.getTime()) {
        upcomingSiteTasksCount += 1;
      }

      const techNames = (t.technicianIds || [])
        .map((id) => {
          const u = userLookup.get(id);
          if (!u || u.isExecutive) return null;
          return u.nickname ? `${u.fullName} (${u.nickname})` : u.fullName;
        })
        .filter(Boolean);

      const done = t.status === 'COMPLETED' || t.status === 'เสร็จสิ้น';
      siteActivities.push({
        id: `task-${t.id}`,
        badgeCode: t.project?.projectNumber || 'SITE',
        projectName: t.title || t.project?.name || 'งานเข้าพื้นที่โครงการ',
        clientOrLocation: t.location || t.project?.clientName || t.project?.province || '-',
        teamLabel: techNames.length > 0 ? techNames.join(', ') : `ทีมช่าง (${t.taskType})`,
        statusLabel: done ? 'เข้าดำเนินการเสร็จ' : isToday ? 'เข้าหน้างานวันนี้' : 'นัดเข้าหน้างาน',
        statusTone: done ? 'emerald' : isToday ? 'amber' : 'sky',
        dateIso: t.scheduledDate.toISOString(),
        isToday,
      });
    }

    for (const log of recentDailyLogsRaw) {
      if (siteActivities.length >= 12) break;
      if (!projectById.has(log.projectId)) continue;
      const isToday =
        log.date.getTime() >= bkk.todayStart.getTime() &&
        log.date.getTime() <= bkk.todayEnd.getTime();
      siteActivities.push({
        id: `log-${log.id}`,
        badgeCode: log.project?.projectNumber || 'LOG',
        projectName: log.workSummary || log.project?.name || 'บันทึกความคืบหน้ารายวัน',
        clientOrLocation: log.project?.clientName || '-',
        teamLabel: log.workerCount
          ? `ทีมหน้างาน ${log.workerCount} คน`
          : 'รายงาน Daily Log',
        statusLabel: 'ส่ง Daily Log แล้ว',
        statusTone: 'violet',
        dateIso: log.date.toISOString(),
        isToday,
      });
    }

    // ── Build Bottom Live Ticker ──
    const tickerEvents: TvProjectTickerEvent[] = [];

    for (const p of peaPermitItems.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-pea-${p.projectId}`,
        category: 'PERMIT',
        badge: `ขออนุญาต ${p.authority}`,
        text: `${p.projectNumber} • ${p.clientName} (${p.capacityLabel}) — ${p.statusShortLabel}`,
      });
    }

    for (const d of deadlineCandidates.slice(0, 3)) {
      const dueTxt =
        d.daysRemaining === null
          ? `คืบหน้า ${d.progressPct}%`
          : d.daysRemaining < 0
          ? `เกินกำหนด ${Math.abs(d.daysRemaining)} วัน`
          : `กำหนดส่งมอบในอีก ${d.daysRemaining} วัน`;
      tickerEvents.push({
        id: `tk-dl-${d.id}`,
        category: 'DEADLINE',
        badge: 'ติดตามกำหนดส่งมอบ',
        text: `${d.projectNumber} • ${d.clientName} (${dueTxt})`,
      });
    }

    for (const s of siteActivities.slice(0, 3)) {
      tickerEvents.push({
        id: `tk-st-${s.id}`,
        category: 'SITE',
        badge: s.statusLabel,
        text: `${s.badgeCode} • ${s.projectName} (${s.teamLabel})`,
      });
    }

    return {
      success: true,
      data: {
        generatedAtIso: now.toISOString(),
        monthLabelTh: bkk.monthLabelTh,
        scopeLabel,
        selectedCategory,
        availableCategories,
        isManagerOrAdminView,
        healthSummary: {
          totalProjectsCount: totalNonCancelled,
          activeProjectsCount,
          activePortfolioAmount,
          completedProjectsCount,
          completedThisMonthCount,
          onTrackActiveCount,
          dueSoonCount,
          overdueCount,
          avgActiveProgressPct,
          completionRatePct,
        },
        permitSummary: {
          totalTrackedCount: peaPermitItems.length,
          pendingAdminReviewCount,
          inPortalCount,
          approvedConnectedCount,
        },
        sitePulse: {
          siteTasksTodayCount,
          upcomingSiteTasksCount,
          dailyLogsThisMonthCount: dailyLogsMonthCount,
        },
        lifecycleStages,
        deadlineItems: deadlineCandidates.slice(0, 12),
        peaPermitItems: peaPermitItems.slice(0, 12),
        teamWorkload,
        siteActivities: siteActivities.slice(0, 12),
        tickerEvents,
      },
    };
  } catch (err: unknown) {
    console.error('[getProjectsTvBoardData] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลบอร์ดทีวีโปรเจคได้',
    };
  }
}
