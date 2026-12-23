"use server";

import prisma from "@/app/lib/db";
import { getUser } from "@/app/lib/dal";

export async function getBDReportData(targetUserId?: string, month?: number, year?: number, filterOptions?: { dateType: 'ASSIGNED' | 'COMPLETED' | 'DEADLINE', startDate?: Date, endDate?: Date }) {
  try {
    const currentUser = await getUser();
    if (!currentUser) return { success: false, error: 'Unauthorized' };

    let effectiveUserId = targetUserId || currentUser.id;

    const now = new Date();
    const targetMonth = month !== undefined ? month : now.getMonth();
    const targetYear = year !== undefined ? year : now.getFullYear();

    const startOfMonth = new Date(targetYear, targetMonth, 1);
    const endOfMonth = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59, 999);

    let projectBaseFilter: any = {};
    let taskBaseFilter: any = {};
    let dueDateFilter: any = undefined;

    if (filterOptions?.startDate && filterOptions?.endDate) {
      const s = new Date(filterOptions.startDate);
      s.setHours(0, 0, 0, 0);
      const e = new Date(filterOptions.endDate);
      e.setHours(23, 59, 59, 999);
      if (filterOptions.dateType === 'ASSIGNED') {
        projectBaseFilter = {
          OR: [
            { intakeDate: { gte: s, lte: e } },
            { intakeDate: null, createdAt: { gte: s, lte: e } },
          ],
        };
        taskBaseFilter = { createdAt: { gte: s, lte: e } };
        dueDateFilter = undefined;
      } else if (filterOptions.dateType === 'COMPLETED') {
        projectBaseFilter = { completedAt: { gte: s, lte: e } };
        taskBaseFilter = { completedAt: { gte: s, lte: e } };
        dueDateFilter = undefined;
      } else if (filterOptions.dateType === 'DEADLINE') {
        projectBaseFilter = {};
        taskBaseFilter = { dueDate: { gte: s, lte: e } };
        dueDateFilter = { gte: s, lte: e };
      }
    }

    // Active Projects (owner = person OR member = person, status IN_PROGRESS)
    const activeProjects = await prisma.bDProject.findMany({
      where: {
        OR: [
          { ownerId: effectiveUserId },
          { members: { some: { id: effectiveUserId } } }
        ],
        status: 'IN_PROGRESS',
        ...projectBaseFilter
      },
      include: { workType: true }
    });

    // Taskless projects: major projects with no tasks/sub-projects that should still count as work items
    const tasklessProjects = await prisma.bDProject.findMany({
      where: {
        OR: [
          { ownerId: effectiveUserId },
          { members: { some: { id: effectiveUserId } } },
          { ownerId: null, requesterId: effectiveUserId }
        ],
        tasks: { none: {} },
        subProjects: { none: {} },
        ...projectBaseFilter
      },
      include: { workType: true }
    });

    const tasklessActive = tasklessProjects.filter(p => p.status === 'IN_PROGRESS' || p.status === 'PENDING_REVIEW');
    const tasklessCompleted = tasklessProjects.filter(p => p.status === 'COMPLETED');

    // Active Tasks (assignee = person, status NOT IN COMPLETED, SKIPPED)
    const activeTasksCount = await prisma.bDTask.count({
      where: {
        assigneeId: effectiveUserId,
        status: { in: ['PENDING', 'IN_PROGRESS'] },
        ...taskBaseFilter
      }
    });

    // Blocked Tasks
    const blockedTasks = await prisma.bDTask.findMany({
      where: {
        assigneeId: effectiveUserId,
        blockedReason: { not: null },
        ...taskBaseFilter
      },
      include: {
        project: { select: { id: true, name: true } }
      }
    });

    // Completed this month / range (filtered by dueDate)
    const completedTasksThisMonth = await prisma.bDTask.count({
      where: {
        assigneeId: effectiveUserId,
        status: 'COMPLETED',
        ...(dueDateFilter ? { dueDate: dueDateFilter } : taskBaseFilter)
      }
    });

    // Completed taskless projects for this period
    const completedTasklessThisMonth = await prisma.bDProject.count({
      where: {
        AND: [
          {
            OR: [
              { ownerId: effectiveUserId },
              { members: { some: { id: effectiveUserId } } },
              { ownerId: null, requesterId: effectiveUserId }
            ]
          },
          ...(dueDateFilter
            ? [{ OR: [{ deadline: dueDateFilter }, { deadline: null, completedAt: dueDateFilter }] }]
            : [projectBaseFilter])
        ],
        status: 'COMPLETED',
        tasks: { none: {} },
        subProjects: { none: {} },
      }
    });

    // Charts Data

    // 1. Tasks by Status (include taskless projects as virtual items)
    const tasksByStatusAgg = await prisma.bDTask.groupBy({
      by: ['status'],
      where: { assigneeId: effectiveUserId, ...taskBaseFilter },
      _count: { status: true }
    });

    // Merge taskless project statuses into tasksByStatus
    const statusMap: Record<string, number> = {};
    tasksByStatusAgg.forEach(t => { statusMap[t.status] = (statusMap[t.status] || 0) + t._count.status; });
    tasklessProjects.forEach(p => {
      const st = p.status === 'PENDING_REVIEW' ? 'PENDING' : p.status;
      statusMap[st] = (statusMap[st] || 0) + 1;
    });

    let periodStart = startOfMonth;
    let periodEnd = endOfMonth;
    if (filterOptions?.startDate && filterOptions?.endDate) {
      periodStart = new Date(filterOptions.startDate);
      periodStart.setHours(0, 0, 0, 0);
      periodEnd = new Date(filterOptions.endDate);
      periodEnd.setHours(23, 59, 59, 999);
    }

    // Monthly Support Tickets for this user
    const completedTicketsThisMonth = await prisma.supportTicket.count({
      where: {
        assigneeId: effectiveUserId,
        status: 'RESOLVED',
        resolvedAt: { gte: periodStart, lte: periodEnd }
      }
    });

    const assignedTicketsThisMonth = await prisma.supportTicket.count({
      where: {
        assigneeId: effectiveUserId,
        createdAt: { gte: periodStart, lte: periodEnd }
      }
    });

    const activeTicketsCount = await prisma.supportTicket.count({
      where: {
        assigneeId: effectiveUserId,
        status: { not: 'RESOLVED' }
      }
    });

    // 2. Trend Data (last 6 months or custom range)
    let trendStartDate = new Date();
    trendStartDate.setMonth(trendStartDate.getMonth() - 5);
    trendStartDate.setDate(1);
    trendStartDate.setHours(0, 0, 0, 0);

    let trendEndDate = new Date();

    if (filterOptions?.startDate && filterOptions?.endDate) {
      trendStartDate = new Date(filterOptions.startDate);
      trendEndDate = new Date(filterOptions.endDate);
      trendEndDate.setHours(23, 59, 59, 999);
    }

    const recentlyCompletedTasks = await prisma.bDTask.findMany({
      where: {
        assigneeId: effectiveUserId,
        status: 'COMPLETED',
        completedAt: { gte: trendStartDate, lte: trendEndDate }
      },
      select: { completedAt: true }
    });

    // Also fetch completed taskless projects for trend data
    const recentlyCompletedTasklessProjects = await prisma.bDProject.findMany({
      where: {
        OR: [
          { ownerId: effectiveUserId },
          { members: { some: { id: effectiveUserId } } },
          { ownerId: null, requesterId: effectiveUserId }
        ],
        status: 'COMPLETED',
        tasks: { none: {} },
        subProjects: { none: {} },
        completedAt: { gte: trendStartDate, lte: trendEndDate }
      },
      select: { completedAt: true }
    });

    // Also fetch completed support tickets for trend data
    const recentlyCompletedTickets = await prisma.supportTicket.findMany({
      where: {
        assigneeId: effectiveUserId,
        status: 'RESOLVED',
        resolvedAt: { gte: trendStartDate, lte: trendEndDate }
      },
      select: { resolvedAt: true }
    });

    // Merge taskless project and ticket completions into the trend completed list
    const allRecentlyCompleted = [
      ...recentlyCompletedTasks,
      ...recentlyCompletedTasklessProjects,
      ...recentlyCompletedTickets.map(t => ({ completedAt: t.resolvedAt }))
    ];

    const recentlyAssignedTasks = await prisma.bDTask.findMany({
      where: {
        assigneeId: effectiveUserId,
        createdAt: { gte: trendStartDate, lte: trendEndDate }
      },
      select: { createdAt: true }
    });

    // Also fetch taskless projects created in trend range
    const recentlyCreatedTasklessProjects = await prisma.bDProject.findMany({
      where: {
        OR: [
          { ownerId: effectiveUserId },
          { members: { some: { id: effectiveUserId } } },
          { ownerId: null, requesterId: effectiveUserId }
        ],
        tasks: { none: {} },
        subProjects: { none: {} },
        createdAt: { gte: trendStartDate, lte: trendEndDate }
      },
      select: { createdAt: true }
    });

    // Also fetch tickets assigned in trend range
    const recentlyAssignedTickets = await prisma.supportTicket.findMany({
      where: {
        assigneeId: effectiveUserId,
        createdAt: { gte: trendStartDate, lte: trendEndDate }
      },
      select: { createdAt: true }
    });

    const allRecentlyAssigned = [
      ...recentlyAssignedTasks,
      ...recentlyCreatedTasklessProjects,
      ...recentlyAssignedTickets.map(t => ({ createdAt: t.createdAt }))
    ];

    // 3. Projects by Work Type (Active) - for existing pie chart
    const workTypeCounts = activeProjects.reduce((acc: any, proj) => {
      const typeName = proj.workType?.name || 'Unknown';
      acc[typeName] = (acc[typeName] || 0) + 1;
      return acc;
    }, {});

    // 4. Skills & Competencies (Completed tasks by Work Type) - for Radar Chart
    const completedTasksWithWorkType = await prisma.bDTask.findMany({
      where: {
        assigneeId: effectiveUserId,
        status: 'COMPLETED',
        ...(dueDateFilter ? { dueDate: dueDateFilter } : taskBaseFilter)
      },
      include: {
        project: { include: { workType: true } }
      }
    });

    const radarWorkTypeCounts = completedTasksWithWorkType.reduce((acc: any, task) => {
      const typeName = task.project?.workType?.name || 'Unknown';
      acc[typeName] = (acc[typeName] || 0) + 1;
      return acc;
    }, {});

    // Also count completed taskless projects in radar competencies
    const completedTasklessForRadar = await prisma.bDProject.findMany({
      where: {
        OR: [
          { ownerId: effectiveUserId },
          { members: { some: { id: effectiveUserId } } },
          { ownerId: null, requesterId: effectiveUserId }
        ],
        status: 'COMPLETED',
        tasks: { none: {} },
        subProjects: { none: {} },
        ...(dueDateFilter ? { deadline: dueDateFilter } : projectBaseFilter)
      },
      include: { workType: true }
    });
    completedTasklessForRadar.forEach(p => {
      const typeName = p.workType?.name || 'Unknown';
      radarWorkTypeCounts[typeName] = (radarWorkTypeCounts[typeName] || 0) + 1;
    });

    const targetUser = await prisma.user.findUnique({
      where: { id: effectiveUserId },
      select: { fullName: true }
    });

    return {
      success: true,
      data: {
        targetUser,
        kpi: {
          activeProjects: activeProjects.length,
          activeTasks: activeTasksCount + tasklessActive.length,
          blockedTasks: blockedTasks.length,
          completedThisMonth: completedTasksThisMonth + completedTasklessThisMonth,
          completedTicketsThisMonth,
          assignedTicketsThisMonth,
          activeTickets: activeTicketsCount
        },
        blockedTasksList: blockedTasks.map(t => {
          const daysBlocked = t.blockedAt ? Math.floor((now.getTime() - t.blockedAt.getTime()) / (1000 * 3600 * 24)) : 0;
          return {
            id: t.id,
            name: t.name,
            projectName: t.project.name,
            blockedReason: t.blockedReason,
            waitingOn: t.waitingOn,
            daysBlocked
          };
        }),
        charts: {
          tasksByStatus: Object.entries(statusMap).map(([status, count]) => {
            let label = status;
            if (status === 'COMPLETED') label = 'เสร็จสิ้น';
            if (status === 'IN_PROGRESS') label = 'กำลังดำเนินการ';
            if (status === 'PENDING') label = 'รอดำเนินการ';
            if (status === 'ON_HOLD') label = 'ระงับชั่วคราว';
            return { name: label, value: count };
          }),
          trendData: {
            completed: allRecentlyCompleted,
            assigned: allRecentlyAssigned,
            trendStartDate,
            trendEndDate
          },
          projectsByWorkType: Object.entries(workTypeCounts).map(([name, count]) => ({ name, value: count })),
          competencies: Object.entries(radarWorkTypeCounts).map(([name, count]) => ({ subject: name, A: count, fullMark: 100 }))
        }
      }
    };
  } catch (error) {
    console.error('Error fetching BD report:', error);
    return { success: false, error: 'Failed to fetch report data' };
  }
}

export async function getBDTeamOverview(filterOptions?: { dateType: 'ASSIGNED' | 'COMPLETED' | 'DEADLINE', startDate?: Date, endDate?: Date }) {
  try {
    const currentUser = await getUser();
    if (!currentUser) {
      return { success: false, error: 'Unauthorized' };
    }

    const now = new Date();

    // Include users who have the BD role or have owned/member/requested BD projects
    const bdProjectUsers = await prisma.bDProject.findMany({
      where: { OR: [{ ownerId: { not: null } }, { members: { some: {} } }] },
      select: { ownerId: true, members: { select: { id: true } } },
    });

    const projectUserIds = new Set<string>();
    bdProjectUsers.forEach(p => {
      if (p.ownerId) projectUserIds.add(p.ownerId);
      p.members.forEach(m => projectUserIds.add(m.id));
    });

    const ownerIds = Array.from(projectUserIds);

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { isActive: true, role: { in: ['Business Development', 'BD Intern'] } },
          { id: { in: ownerIds } }
        ]
      },
      select: { id: true, fullName: true, role: true, isActive: true }
    });

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    startOfMonth.setHours(0, 0, 0, 0);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    let periodStart = startOfMonth;
    let periodEnd = endOfMonth;
    const hasCustomRange = Boolean(filterOptions?.startDate && filterOptions?.endDate);

    let projectBaseFilter: any = {};
    let taskBaseFilter: any = {};
    let dueDateFilter: any = undefined;

    if (filterOptions?.startDate && filterOptions?.endDate) {
      const s = new Date(filterOptions.startDate);
      s.setHours(0, 0, 0, 0);
      const e = new Date(filterOptions.endDate);
      e.setHours(23, 59, 59, 999);
      periodStart = new Date(s);
      periodEnd = new Date(e);

      if (filterOptions.dateType === 'ASSIGNED') {
        projectBaseFilter = {
          OR: [
            { intakeDate: { gte: s, lte: e } },
            { intakeDate: null, createdAt: { gte: s, lte: e } },
          ],
        };
        taskBaseFilter = { createdAt: { gte: s, lte: e } };
        dueDateFilter = undefined;
      } else if (filterOptions.dateType === 'COMPLETED') {
        projectBaseFilter = { completedAt: { gte: s, lte: e } };
        taskBaseFilter = { completedAt: { gte: s, lte: e } };
        dueDateFilter = undefined;
      } else if (filterOptions.dateType === 'DEADLINE') {
        projectBaseFilter = { deadline: { gte: s, lte: e } };
        taskBaseFilter = { dueDate: { gte: s, lte: e } };
        dueDateFilter = { gte: s, lte: e };
      }
    }

    const overview = await Promise.all(users.map(async u => {
      const userProjectFilter = {
        OR: [
          { ownerId: u.id },
          { members: { some: { id: u.id } } },
          { ownerId: null, requesterId: u.id }
        ]
      };

      const activeProjects = await prisma.bDProject.count({
        where: {
          status: 'IN_PROGRESS',
          ...projectBaseFilter,
          ...userProjectFilter
        }
      });

      // Taskless projects: major projects with no tasks/sub-projects
      const tasklessProjectsForUser = await prisma.bDProject.findMany({
        where: {
          ...userProjectFilter,
          tasks: { none: {} },
          subProjects: { none: {} },
          ...projectBaseFilter
        },
        select: { status: true }
      });
      const tasklessInProgress = tasklessProjectsForUser.filter(p => p.status === 'IN_PROGRESS').length;
      const tasklessPending = tasklessProjectsForUser.filter(p => p.status === 'PENDING_REVIEW').length;
      const tasklessCompletedCount = tasklessProjectsForUser.filter(p => p.status === 'COMPLETED').length;

      // If filtering by COMPLETED (dueDate), don't apply dueDate filter to active/blocked tasks since they may not have a due date
      const pendingFilter = filterOptions?.dateType === 'COMPLETED' ? {} : taskBaseFilter;

      const activeTasks = await prisma.bDTask.count({ where: { assigneeId: u.id, status: { in: ['PENDING', 'IN_PROGRESS'] }, ...pendingFilter } });
      const inProgressTasks = await prisma.bDTask.count({ where: { assigneeId: u.id, status: 'IN_PROGRESS', ...pendingFilter } });
      const pendingTasks = await prisma.bDTask.count({ where: { assigneeId: u.id, status: 'PENDING', ...pendingFilter } });
      const blockedTasks = await prisma.bDTask.count({ where: { assigneeId: u.id, blockedReason: { not: null }, ...pendingFilter } });
      const completedThisMonth = await prisma.bDTask.count({
        where: {
          assigneeId: u.id,
          status: 'COMPLETED',
          ...(dueDateFilter ? { dueDate: dueDateFilter } : taskBaseFilter)
        }
      });

      // Completed taskless projects for this period
      const completedTasklessThisMonth = await prisma.bDProject.count({
        where: {
          AND: [
            userProjectFilter,
            ...(dueDateFilter
              ? [{ OR: [{ deadline: dueDateFilter }, { deadline: null, completedAt: dueDateFilter }] }]
              : [projectBaseFilter])
          ],
          status: 'COMPLETED',
          tasks: { none: {} },
          subProjects: { none: {} },
        }
      });

      const completedProjectsThisMonth = await prisma.bDProject.count({
        where: {
          AND: [
            userProjectFilter,
            ...(dueDateFilter
              ? [{ OR: [{ deadline: dueDateFilter }, { deadline: null, completedAt: dueDateFilter }] }]
              : [projectBaseFilter])
          ],
          status: 'COMPLETED',
        }
      });

      const totalAssigned = await prisma.bDTask.count({ where: { assigneeId: u.id, ...taskBaseFilter } });
      const completedCount = await prisma.bDTask.count({ where: { assigneeId: u.id, status: 'COMPLETED', ...taskBaseFilter } });
      const blockedCount = await prisma.bDTask.count({ where: { assigneeId: u.id, blockedReason: { not: null }, ...taskBaseFilter } });

      // Include taskless projects in totals for accurate percentages
      const totalTasklessForUser = tasklessProjectsForUser.length;
      const totalItems = totalAssigned + totalTasklessForUser;
      const completedItems = completedCount + tasklessCompletedCount;

      const completionPercentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
      const blockedPercentage = totalItems > 0 ? Math.round((blockedCount / totalItems) * 100) : 0;

      const ticketsCompletedThisMonth = await prisma.supportTicket.count({
        where: {
          assigneeId: u.id,
          status: 'RESOLVED',
          resolvedAt: { gte: periodStart, lte: periodEnd }
        }
      });

      const ticketsAssignedThisMonth = await prisma.supportTicket.count({
        where: {
          assigneeId: u.id,
          createdAt: { gte: periodStart, lte: periodEnd }
        }
      });

      const ticketsActive = await prisma.supportTicket.count({
        where: {
          assigneeId: u.id,
          status: { not: 'RESOLVED' }
        }
      });

      return {
        userId: u.id,
        fullName: u.isActive ? u.fullName : `${u.fullName} (พ้นสภาพ)`,
        _isActive: u.isActive,
        activeProjects,
        completedProjectsThisMonth,
        activeTasks: activeTasks + tasklessInProgress + tasklessPending,
        inProgressTasks: inProgressTasks + tasklessInProgress,
        pendingTasks: pendingTasks + tasklessPending,
        blockedTasks,
        completedThisMonth: completedThisMonth + completedTasklessThisMonth,
        ticketsCompletedThisMonth,
        ticketsAssignedThisMonth,
        ticketsActive,
        completionPercentage,
        blockedPercentage
      };
    }));

    const filteredOverview = overview
      .filter((row) => {
        if (row._isActive) return true;
        return (
          row.activeProjects > 0 ||
          row.activeTasks > 0 ||
          row.ticketsActive > 0 ||
          row.completedProjectsThisMonth > 0 ||
          row.completedThisMonth > 0 ||
          row.ticketsCompletedThisMonth > 0 ||
          row.ticketsAssignedThisMonth > 0
        );
      })
      .map(({ _isActive: _omit, ...rest }) => rest);

    // Team task status (include taskless projects)
    const teamTaskStatusRaw = await prisma.bDTask.groupBy({
      by: ['status'],
      _count: true,
      where: { ...taskBaseFilter }
    });

    // Also count taskless projects by status for the team pie chart
    const allTasklessProjects = await prisma.bDProject.findMany({
      where: {
        tasks: { none: {} },
        subProjects: { none: {} },
        ...projectBaseFilter
      },
      select: { status: true }
    });

    const teamStatusMap: Record<string, number> = {};
    teamTaskStatusRaw.forEach(s => { teamStatusMap[s.status] = (teamStatusMap[s.status] || 0) + s._count; });
    allTasklessProjects.forEach(p => {
      const st = p.status === 'PENDING_REVIEW' ? 'PENDING' : p.status;
      teamStatusMap[st] = (teamStatusMap[st] || 0) + 1;
    });

    const teamTaskStatus = Object.entries(teamStatusMap).map(([status, count]) => ({
      name: status === 'COMPLETED' ? 'เสร็จสิ้น' : status === 'IN_PROGRESS' ? 'กำลังดำเนินการ' : status === 'PENDING' ? 'รอดำเนินการ' : status,
      value: count,
      fill: status === 'COMPLETED' ? '#10b981' : status === 'IN_PROGRESS' ? '#3b82f6' : status === 'PENDING' ? '#f59e0b' : '#ef4444'
    }));

    // Gantt Projects (In Progress or Pending)
    const activeProjectsList = await prisma.bDProject.findMany({
      where: { status: { in: ['IN_PROGRESS', 'PENDING_REVIEW'] }, ...projectBaseFilter },
      select: { id: true, name: true, intakeDate: true, createdAt: true, deadline: true, color: true }
    });
    const ganttProjects = activeProjectsList.map(p => ({
      id: p.id,
      name: p.name,
      startDate: p.intakeDate || p.createdAt,
      endDate: p.deadline || new Date(),
      color: p.color || '#3b82f6'
    }));

    // Project Progress
    const projectProgressRaw = await prisma.bDProject.findMany({
      where: { status: { in: ['IN_PROGRESS', 'PENDING_REVIEW'] }, ...projectBaseFilter },
      include: {
        tasks: { select: { status: true } },
        subProjects: { select: { status: true } },
        owner: { select: { fullName: true } }
      }
    });

    const projectProgress = projectProgressRaw.map(p => {
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter(t => t.status === 'COMPLETED').length;
      const totalSub = p.subProjects.length;
      const completedSub = p.subProjects.filter(s => s.status === 'COMPLETED').length;

      const totalItems = totalTasks + totalSub;
      const completedItems = completedTasks + completedSub;
      let progress: number;
      if (totalItems > 0) {
        progress = Math.round((completedItems / totalItems) * 100);
      } else {
        // Major projects with no tasks/sub-projects: count the project itself
        if (p.status === 'COMPLETED') progress = 100;
        else if (p.status === 'IN_PROGRESS') progress = 50;
        else progress = 0;
      }

      return {
        id: p.id,
        name: p.name,
        progress,
        totalTasks,
        completedTasks,
        totalSubProjects: totalSub,
        completedSubProjects: completedSub,
        status: p.status,
        ownerName: p.owner?.fullName || 'Unassigned'
      };
    });

    // Team-wide support ticket summary
    const teamTicketsCompletedThisMonth = await prisma.supportTicket.count({
      where: {
        status: 'RESOLVED',
        ...(hasCustomRange ? { resolvedAt: { gte: periodStart, lte: periodEnd } } : { resolvedAt: { gte: periodStart, lte: periodEnd } })
      }
    });

    const teamTicketsAssignedThisMonth = await prisma.supportTicket.count({
      where: {
        createdAt: { gte: periodStart, lte: periodEnd }
      }
    });

    const teamTicketsActive = await prisma.supportTicket.count({
      where: {
        status: { not: 'RESOLVED' }
      }
    });

    // =========================================================================
    // FULL DEPARTMENT ANALYTICS (Projects, WorkTypes, Urgency, Time-Series Trend)
    // =========================================================================
    const allFilteredProjectsRaw = await prisma.bDProject.findMany({
      where: { ...projectBaseFilter },
      include: {
        workType: { select: { id: true, name: true } },
        owner: { select: { id: true, fullName: true } },
        requester: { select: { id: true, fullName: true } },
        members: { select: { id: true, fullName: true } },
        tasks: { select: { status: true, blockedReason: true } },
        subProjects: { select: { status: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    let completedProjectsCount = 0;
    let inProgressProjectsCount = 0;
    let pendingProjectsCount = 0;
    let onHoldProjectsCount = 0;
    let overdueProjectsCount = 0;
    let blockedProjectsCount = 0;
    let turnaroundSumDays = 0;
    let turnaroundCount = 0;

    const workTypeMap = new Map<
      string,
      { name: string; total: number; completed: number; inProgress: number; pending: number; onHold: number }
    >();

    const urgencyMap: Record<'Urgent' | 'High' | 'Normal', { total: number; completed: number; active: number }> = {
      Urgent: { total: 0, completed: 0, active: 0 },
      High: { total: 0, completed: 0, active: 0 },
      Normal: { total: 0, completed: 0, active: 0 },
    };

    const allProjectsReport = allFilteredProjectsRaw.map((p) => {
      if (p.status === 'COMPLETED') completedProjectsCount++;
      else if (p.status === 'IN_PROGRESS') inProgressProjectsCount++;
      else if (p.status === 'ON_HOLD') onHoldProjectsCount++;
      else pendingProjectsCount++;

      const firstBlockedTask = p.tasks.find((t) => Boolean(t.blockedReason));
      const isBlocked =
        p.status !== 'COMPLETED' && (Boolean(p.blockedReason) || Boolean(firstBlockedTask));
      if (isBlocked) blockedProjectsCount++;

      const isOverdue =
        p.status !== 'COMPLETED' && Boolean(p.deadline && new Date(p.deadline) < now);
      if (isOverdue) overdueProjectsCount++;

      // Turnaround calculation (intakeDate || createdAt -> completedAt)
      let turnaroundDays: number | null = null;
      if (p.status === 'COMPLETED' && p.completedAt) {
        const startRef = p.intakeDate ? new Date(p.intakeDate) : new Date(p.createdAt);
        const endRef = new Date(p.completedAt);
        const diff = Math.max(0, Math.round((endRef.getTime() - startRef.getTime()) / 86400000));
        turnaroundDays = diff;
        turnaroundSumDays += diff;
        turnaroundCount++;
      }

      // WorkType aggregation
      const wtName = p.workType?.name || 'ทั่วไป';
      if (!workTypeMap.has(wtName)) {
        workTypeMap.set(wtName, {
          name: wtName,
          total: 0,
          completed: 0,
          inProgress: 0,
          pending: 0,
          onHold: 0,
        });
      }
      const wtEntry = workTypeMap.get(wtName)!;
      wtEntry.total++;
      if (p.status === 'COMPLETED') wtEntry.completed++;
      else if (p.status === 'IN_PROGRESS') wtEntry.inProgress++;
      else if (p.status === 'ON_HOLD') wtEntry.onHold++;
      else wtEntry.pending++;

      // Urgency aggregation
      const urgKey: 'Urgent' | 'High' | 'Normal' =
        p.urgency === 'Urgent' ? 'Urgent' : p.urgency === 'High' ? 'High' : 'Normal';
      urgencyMap[urgKey].total++;
      if (p.status === 'COMPLETED') urgencyMap[urgKey].completed++;
      else urgencyMap[urgKey].active++;

      // Progress calculation
      const totalTasks = p.tasks.length;
      const completedTasks = p.tasks.filter((t) => t.status === 'COMPLETED').length;
      const totalSub = p.subProjects.length;
      const completedSub = p.subProjects.filter((s) => s.status === 'COMPLETED').length;
      const totalItems = totalTasks + totalSub;
      const completedItems = completedTasks + completedSub;

      let progress = 0;
      if (p.status === 'COMPLETED') {
        progress = 100;
      } else if (totalItems > 0) {
        progress = Math.round((completedItems / totalItems) * 100);
      } else if (p.status === 'IN_PROGRESS') {
        progress = 50;
      }

      return {
        id: p.id,
        name: p.name,
        objective: p.objective || '',
        workTypeName: wtName,
        urgency: urgKey,
        status: p.status,
        ownerName: p.owner?.fullName || 'ยังไม่กำหนด',
        requesterName: p.requester?.fullName || '-',
        memberNames: p.members.map((m) => m.fullName).join(', '),
        intakeDate: p.intakeDate || p.createdAt,
        deadline: p.deadline,
        completedAt: p.completedAt,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        totalTasks,
        completedTasks,
        totalSubProjects: totalSub,
        completedSubProjects: completedSub,
        progress,
        isOverdue,
        isBlocked,
        blockedReason: p.blockedReason || firstBlockedTask?.blockedReason || '',
        turnaroundDays,
      };
    });

    const totalProjectsCount = allFilteredProjectsRaw.length;
    const projectCompletionRate =
      totalProjectsCount > 0 ? Math.round((completedProjectsCount / totalProjectsCount) * 100) : 0;
    const avgTurnaroundDays =
      turnaroundCount > 0 ? Math.round((turnaroundSumDays / turnaroundCount) * 10) / 10 : null;

    const workTypeBreakdown = Array.from(workTypeMap.values())
      .map((wt) => ({
        ...wt,
        active: wt.inProgress + wt.pending + wt.onHold,
        completionRate: wt.total > 0 ? Math.round((wt.completed / wt.total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    const urgencyBreakdown = [
      { key: 'Urgent', name: 'ด่วนมาก (Urgent)', ...urgencyMap.Urgent, color: '#f43f5e' },
      { key: 'High', name: 'ด่วน (High)', ...urgencyMap.High, color: '#f59e0b' },
      { key: 'Normal', name: 'ปกติ (Normal)', ...urgencyMap.Normal, color: '#64748b' },
    ];

    const projectStatusBreakdown = [
      { key: 'COMPLETED', name: 'เสร็จสิ้น', value: completedProjectsCount, fill: '#10b981' },
      { key: 'IN_PROGRESS', name: 'กำลังดำเนินการ', value: inProgressProjectsCount, fill: '#3b82f6' },
      { key: 'PENDING_REVIEW', name: 'รอการพิจารณา', value: pendingProjectsCount, fill: '#f59e0b' },
      { key: 'ON_HOLD', name: 'ระงับชั่วคราว', value: onHoldProjectsCount, fill: '#94a3b8' },
    ].filter((s) => s.value > 0);

    // =========================================================================
    // DEPARTMENT TIME-SERIES TREND (Line & Bar Combo Chart)
    // =========================================================================
    let trendStart: Date;
    let trendEnd: Date;
    if (hasCustomRange && filterOptions?.startDate && filterOptions?.endDate) {
      trendStart = new Date(filterOptions.startDate);
      trendStart.setHours(0, 0, 0, 0);
      trendEnd = new Date(filterOptions.endDate);
      trendEnd.setHours(23, 59, 59, 999);
    } else {
      // Default: last 6 months up to today
      trendStart = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
      trendEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    }

    const trendDiffDays = Math.ceil((trendEnd.getTime() - trendStart.getTime()) / 86400000);
    const useDailyTrend = trendDiffDays <= 45;

    type TrendBucket = {
      key: string;
      label: string;
      projectsIntake: number;
      projectsCompleted: number;
      tasksAssigned: number;
      tasksCompleted: number;
      ticketsAssigned: number;
      ticketsResolved: number;
    };

    const thaiShortMonths = [
      'ม.ค.',
      'ก.พ.',
      'มี.ค.',
      'เม.ย.',
      'พ.ค.',
      'มิ.ย.',
      'ก.ค.',
      'ส.ค.',
      'ก.ย.',
      'ต.ค.',
      'พ.ย.',
      'ธ.ค.',
    ];

    const trendBuckets: TrendBucket[] = [];
    const bucketMap = new Map<string, TrendBucket>();

    const toLocalKeyDay = (dt: Date) =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const toLocalKeyMonth = (dt: Date) =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;

    if (useDailyTrend) {
      const cur = new Date(trendStart);
      while (cur <= trendEnd) {
        const key = toLocalKeyDay(cur);
        const label = `${cur.getDate()} ${thaiShortMonths[cur.getMonth()]}`;
        const b: TrendBucket = {
          key,
          label,
          projectsIntake: 0,
          projectsCompleted: 0,
          tasksAssigned: 0,
          tasksCompleted: 0,
          ticketsAssigned: 0,
          ticketsResolved: 0,
        };
        trendBuckets.push(b);
        bucketMap.set(key, b);
        cur.setDate(cur.getDate() + 1);
      }
    } else {
      const cur = new Date(trendStart.getFullYear(), trendStart.getMonth(), 1);
      while (
        cur.getFullYear() < trendEnd.getFullYear() ||
        (cur.getFullYear() === trendEnd.getFullYear() && cur.getMonth() <= trendEnd.getMonth())
      ) {
        const key = toLocalKeyMonth(cur);
        const thaiYr = String((cur.getFullYear() + 543) % 100).padStart(2, '0');
        const label = `${thaiShortMonths[cur.getMonth()]} ${thaiYr}`;
        const b: TrendBucket = {
          key,
          label,
          projectsIntake: 0,
          projectsCompleted: 0,
          tasksAssigned: 0,
          tasksCompleted: 0,
          ticketsAssigned: 0,
          ticketsResolved: 0,
        };
        trendBuckets.push(b);
        bucketMap.set(key, b);
        cur.setMonth(cur.getMonth() + 1);
      }
    }

    const [trendProjectsRaw, trendTasksRaw, trendTicketsRaw] = await Promise.all([
      prisma.bDProject.findMany({
        where: {
          OR: [
            { intakeDate: { gte: trendStart, lte: trendEnd } },
            { createdAt: { gte: trendStart, lte: trendEnd } },
            { completedAt: { gte: trendStart, lte: trendEnd } },
          ],
        },
        select: {
          status: true,
          intakeDate: true,
          createdAt: true,
          completedAt: true,
          updatedAt: true,
        },
      }),
      prisma.bDTask.findMany({
        where: {
          OR: [
            { createdAt: { gte: trendStart, lte: trendEnd } },
            { completedAt: { gte: trendStart, lte: trendEnd } },
          ],
        },
        select: {
          status: true,
          createdAt: true,
          completedAt: true,
        },
      }),
      prisma.supportTicket.findMany({
        where: {
          OR: [
            { createdAt: { gte: trendStart, lte: trendEnd } },
            { resolvedAt: { gte: trendStart, lte: trendEnd } },
          ],
        },
        select: {
          status: true,
          createdAt: true,
          resolvedAt: true,
        },
      }),
    ]);

    const getBucket = (dt?: Date | null) => {
      if (!dt) return undefined;
      const d = new Date(dt);
      return bucketMap.get(useDailyTrend ? toLocalKeyDay(d) : toLocalKeyMonth(d));
    };

    trendProjectsRaw.forEach((p) => {
      const intakeRef = p.intakeDate || p.createdAt;
      const bIn = getBucket(intakeRef);
      if (bIn) bIn.projectsIntake++;

      if (p.status === 'COMPLETED') {
        const compRef = p.completedAt || p.updatedAt;
        const bOut = getBucket(compRef);
        if (bOut) bOut.projectsCompleted++;
      }
    });

    trendTasksRaw.forEach((t) => {
      const bIn = getBucket(t.createdAt);
      if (bIn) bIn.tasksAssigned++;
      if (t.status === 'COMPLETED' && t.completedAt) {
        const bOut = getBucket(t.completedAt);
        if (bOut) bOut.tasksCompleted++;
      }
    });

    trendTicketsRaw.forEach((tk) => {
      const bIn = getBucket(tk.createdAt);
      if (bIn) bIn.ticketsAssigned++;
      if (tk.status === 'RESOLVED' && tk.resolvedAt) {
        const bOut = getBucket(tk.resolvedAt);
        if (bOut) bOut.ticketsResolved++;
      }
    });

    return {
      success: true,
      data: {
        userStats: filteredOverview,
        teamTaskStatus,
        ganttProjects,
        projectProgress,
        teamTicketSummary: {
          completedThisMonth: teamTicketsCompletedThisMonth,
          assignedThisMonth: teamTicketsAssignedThisMonth,
          active: teamTicketsActive,
        },
        departmentKpis: {
          totalProjects: totalProjectsCount,
          completedProjects: completedProjectsCount,
          inProgressProjects: inProgressProjectsCount,
          pendingProjects: pendingProjectsCount,
          onHoldProjects: onHoldProjectsCount,
          overdueProjectsCount,
          blockedProjectsCount,
          projectCompletionRate,
          avgTurnaroundDays,
        },
        departmentTrend: trendBuckets,
        workTypeBreakdown,
        urgencyBreakdown,
        projectStatusBreakdown,
        allProjectsReport,
      },
    };
  } catch (error) {
    console.error('Error fetching team overview:', error);
    return { success: false, error: 'Failed to fetch team overview' };
  }
}

export async function getBDTeamMembers() {
  try {
    const bdProjectOwners = await prisma.bDProject.findMany({
      where: {
        ownerId: { not: null },
        status: { in: ['IN_PROGRESS', 'PENDING_REVIEW'] },
      },
      select: { ownerId: true },
      distinct: ['ownerId']
    });

    const openTicketAssignees = await prisma.supportTicket.findMany({
      where: {
        assigneeId: { not: null },
        status: { not: 'RESOLVED' },
      },
      select: { assigneeId: true },
      distinct: ['assigneeId'],
    });

    const ownerIds = Array.from(
      new Set([
        ...bdProjectOwners.map(p => p.ownerId as string),
        ...openTicketAssignees.map(t => t.assigneeId as string),
      ])
    );

    const rawMembers = await prisma.user.findMany({
      where: {
        OR: [
          {
            isActive: true,
            OR: [
              { role: { in: ['Business Development', 'BD Intern', 'SUPER_ADMIN'] } },
              { role: { contains: 'MGR' } },
            ],
          },
          { id: { in: ownerIds } }
        ]
      },
      select: { id: true, fullName: true, role: true, isActive: true },
      orderBy: { fullName: 'asc' },
    });

    const members = rawMembers.map((m) => ({
      id: m.id,
      fullName: m.isActive ? m.fullName : `${m.fullName} (พ้นสภาพ - มีงานค้าง)`,
      role: m.role,
    }));

    return { success: true, data: members };
  } catch (error) {
    return { success: false, error: 'Failed to fetch team members' };
  }
}
