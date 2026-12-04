import {
  isHeadOfSalesAndMarketing,
  isReadOnlyExecutive,
  isSuperUser,
} from '@/app/lib/roleHelper';
import { isProjectAdminUserRole } from '@/app/lib/peaPermitConfig';

export interface TvProjectStageItem {
  id: 'PLANNING' | 'IN_PROGRESS' | 'COMMISSIONING_PERMIT' | 'DELAYED' | 'COMPLETED';
  label: string;
  subLabel: string;
  count: number;
  amount: number;
  sharePercent: number;
  colorHex: string;
}

export interface TvProjectDeadlineItem {
  id: string;
  projectNumber: string;
  name: string;
  clientName: string;
  province: string;
  category: string;
  progressPct: number;
  amount: number;
  dueDateIso: string | null;
  daysRemaining: number | null; // negative = overdue
  milestoneLabel: string;
  managerName: string;
  managerNickname: string | null;
}

export interface TvPeaPermitBoardItem {
  projectId: string;
  projectNumber: string;
  clientName: string;
  projectName: string;
  authority: 'PEA' | 'MEA';
  portalName: string;
  capacityLabel: string;
  workflowStatus: string;
  statusShortLabel: string;
  statusTone: 'emerald' | 'sky' | 'amber' | 'rose' | 'violet';
  pendingAdminReview: boolean;
  docsProgressLabel: string;
  hasMandatoryEngineerDocs: boolean;
  updatedAtIso: string;
}

export interface TvProjectTeamWorkloadEntry {
  userId: string;
  fullName: string;
  nickname: string | null;
  roleLabel: string;
  activeProjectsCount: number;
  completedProjectsCount: number;
  overdueProjectsCount: number;
  avgProgressPct: number;
  activePortfolioAmount: number;
}

export interface TvProjectSiteActivityItem {
  id: string;
  badgeCode: string;
  projectName: string;
  clientOrLocation: string;
  teamLabel: string;
  statusLabel: string;
  statusTone: 'emerald' | 'sky' | 'amber' | 'violet';
  dateIso: string;
  isToday: boolean;
}

export interface TvProjectTickerEvent {
  id: string;
  category: 'COMPLETED' | 'DEADLINE' | 'PERMIT' | 'SITE';
  badge: string;
  text: string;
}

export interface ProjectsTvBoardData {
  generatedAtIso: string;
  monthLabelTh: string;
  scopeLabel: string;
  selectedCategory: string;
  availableCategories: string[];
  isManagerOrAdminView: boolean;

  // Row 0 + Row 1 Left Health Summary
  healthSummary: {
    totalProjectsCount: number;
    activeProjectsCount: number;
    activePortfolioAmount: number;
    completedProjectsCount: number;
    completedThisMonthCount: number;
    onTrackActiveCount: number;
    dueSoonCount: number; // <= 30 days
    overdueCount: number;
    avgActiveProgressPct: number;
    completionRatePct: number;
  };

  permitSummary: {
    totalTrackedCount: number;
    pendingAdminReviewCount: number;
    inPortalCount: number;
    approvedConnectedCount: number;
  };

  sitePulse: {
    siteTasksTodayCount: number;
    upcomingSiteTasksCount: number;
    dailyLogsThisMonthCount: number;
  };

  // Row 1 Right: 5 Lifecycle Stages
  lifecycleStages: TvProjectStageItem[];

  // Row 2 Left: Upcoming Deadlines & Installments
  deadlineItems: TvProjectDeadlineItem[];

  // Row 2 Center: PEA / MEA Permit Tracker
  peaPermitItems: TvPeaPermitBoardItem[];

  // Row 2 Right: PM / Engineer Workload & Site Schedule
  teamWorkload: TvProjectTeamWorkloadEntry[];
  siteActivities: TvProjectSiteActivityItem[];

  // Bottom Live Ticker
  tickerEvents: TvProjectTickerEvent[];
}

/**
 * Checks whether a user role/department can view `/tv-views/projects`:
 * Allowed: แอดมินโปรเจค, Project Manager, วิศวกรโครงการ/วิศวกรรม, ผจก.ขายและการตลาด, Executive, Super Admin.
 */
export function canAccessProjectsTvBoard(
  role?: string | null,
  department?: string | null,
  position?: string | null
): boolean {
  if (
    isSuperUser(role) ||
    isReadOnlyExecutive(role) ||
    isHeadOfSalesAndMarketing(role) ||
    isProjectAdminUserRole(role)
  ) {
    return true;
  }

  const combined = [role, department, position]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const projectKeywords = [
    'project',
    'โครงการ',
    'โปรเจค',
    'โปรเจกต์',
    'engineer',
    'วิศวกร',
    'วิศวกรรม',
  ];

  // Exclude pure service repair staff unless their title/dept explicitly mentions project
  if (
    (combined.includes('service') || combined.includes('ซ่อม')) &&
    !['project', 'โครงการ', 'โปรเจค', 'โปรเจกต์'].some((k) => combined.includes(k))
  ) {
    return false;
  }

  return projectKeywords.some((kw) => combined.includes(kw));
}
