"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { getBDReportData, getBDTeamOverview, getBDTeamMembers } from '@/app/actions/bd-reports';
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
  LineChart,
  Line,
  AreaChart,
  Area,
  ComposedChart,
  CartesianGrid,
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
} from 'recharts';
import Link from 'next/link';
import { getBdCombinedWorkload } from '@/app/actions/bd-combined';
import {
  BarChart3,
  LayoutDashboard,
  KanbanSquare,
  Download,
  RefreshCw,
  Calendar,
  ChevronRight,
  User,
  Users,
  FolderKanban,
  CheckCircle2,
  Activity,
  Clock,
  TrendingUp,
  AlertTriangle,
  Ticket,
  MonitorPlay,
  ArrowUpRight,
  FileText,
  FileSpreadsheet,
  Printer,
  Percent,
  X,
  Sparkles,
  Target,
  Layers,
  ChevronDown,
  Flame,
  Search,
  Plus,
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface Props {
  currentUserId: string;
  canViewTeam: boolean;
}

function stripEmojis(str: string = ''): string {
  if (!str) return '';
  return str
    .replace(
      /[\u{1F300}-\u{1FAFF}]|[\u{2600}-\u{27BF}]|[\u{1F600}-\u{1F64F}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2300}-\u{23FF}]|[\u{2B50}]|[\u{200D}]|[\u{FE0E}-\u{FE0F}]/gu,
      ''
    )
    .replace(
      /([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g,
      ''
    )
    .trim();
}

const PALETTE = {
  brand: '#ff2301',
  completed: '#10b981', // emerald-500
  inProgress: '#3b82f6', // blue-500
  pending: '#f59e0b', // amber-500
  slate: '#94a3b8', // slate-400
  blocked: '#f43f5e', // rose-500
  tickets: '#8b5cf6', // violet-500
};

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#06b6d4', '#ec4899'];

const CustomChartTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white/95 backdrop-blur-sm px-3.5 py-2.5 rounded-xl border border-slate-200/90 shadow-xl text-xs space-y-1.5 z-50">
        {label && (
          <div className="font-bold text-slate-800 pb-1 border-b border-slate-100">{label}</div>
        )}
        {payload.map((entry: any, index: number) => (
          <div key={`item-${index}`} className="flex items-center justify-between gap-4 text-slate-600">
            <span className="flex items-center gap-1.5 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || entry.stroke || entry.fill }}
              />
              {entry.name}:
            </span>
            <span className="font-bold text-slate-900">{entry.value}</span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

function formatThaiDate(d?: string | Date | null): string {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

function getStatusThaiLabel(status: string): string {
  switch (status) {
    case 'COMPLETED':
      return 'เสร็จสิ้น';
    case 'IN_PROGRESS':
      return 'กำลังดำเนินการ';
    case 'PENDING_REVIEW':
      return 'รอการพิจารณา';
    case 'ON_HOLD':
      return 'ระงับชั่วคราว';
    default:
      return status;
  }
}

function getUrgencyThaiLabel(urgency: string): string {
  switch (urgency) {
    case 'Urgent':
      return 'ด่วนมาก';
    case 'High':
      return 'ด่วน';
    default:
      return 'ปกติ';
  }
}

export default function ReportsClientPage({ currentUserId, canViewTeam }: Props) {
  const [viewMode, setViewMode] = useState<'TEAM' | 'INDIVIDUAL'>('TEAM');
  const [selectedUserId, setSelectedUserId] = useState<string>(currentUserId);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Team / Department Analytics State
  const [departmentKpis, setDepartmentKpis] = useState<any>(null);
  const [departmentTrend, setDepartmentTrend] = useState<any[]>([]);
  const [workTypeBreakdown, setWorkTypeBreakdown] = useState<any[]>([]);
  const [urgencyBreakdown, setUrgencyBreakdown] = useState<any[]>([]);
  const [projectStatusBreakdown, setProjectStatusBreakdown] = useState<any[]>([]);
  const [allProjectsReport, setAllProjectsReport] = useState<any[]>([]);
  const [teamData, setTeamData] = useState<any[]>([]);
  const [ganttProjects, setGanttProjects] = useState<any[]>([]);
  const [teamTicketSummary, setTeamTicketSummary] = useState<{
    completedThisMonth: number;
    assignedThisMonth: number;
    active: number;
  } | null>(null);

  // Individual Report State
  const [reportData, setReportData] = useState<any>(null);

  // Live Workload State
  const [liveWorkload, setLiveWorkload] = useState<any[]>([]);
  const [liveWorkloadLoading, setLiveWorkloadLoading] = useState(false);

  // Date & Period Filters
  const [dateType, setDateType] = useState<'ASSIGNED' | 'COMPLETED' | 'DEADLINE'>('ASSIGNED');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  // Interactive Chart Switches
  const [trendChartStyle, setTrendChartStyle] = useState<'COMBO' | 'LINE' | 'BAR'>('COMBO');
  const [trendMetricScope, setTrendMetricScope] = useState<'PROJECTS' | 'ALL_WORK'>('PROJECTS');

  // Project Table Filters & Detail Tab
  const [projectTableTab, setProjectTableTab] = useState<'TABLE' | 'GANTT'>('TABLE');
  const [projectSearch, setProjectSearch] = useState('');
  const [projectStatusFilter, setProjectStatusFilter] = useState<
    'ALL' | 'COMPLETED' | 'IN_PROGRESS' | 'PENDING_REVIEW' | 'ATTENTION'
  >('ALL');
  const [projectWorkTypeFilter, setProjectWorkTypeFilter] = useState<string>('ALL');

  // Export Menu Dropdown
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const formatDateToLocalISO = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  useEffect(() => {
    async function loadMembers() {
      const membersRes = await getBDTeamMembers();
      if (membersRes.success && membersRes.data) {
        setTeamMembers(membersRes.data);
      }
    }
    loadMembers();
  }, []);

  useEffect(() => {
    loadReportData();
  }, [viewMode, selectedUserId, dateType, startDate, endDate]);

  const loadLiveWorkload = async (filterOpts?: {
    startDate?: Date;
    endDate?: Date;
    dateType?: 'ASSIGNED' | 'COMPLETED';
  }) => {
    setLiveWorkloadLoading(true);
    try {
      const res = await getBdCombinedWorkload(filterOpts);
      if (res.success && res.data) {
        setLiveWorkload(res.data.userWorkloads);
      }
    } catch (e) {
      console.error('loadLiveWorkload exception:', e);
    }
    setLiveWorkloadLoading(false);
  };

  const loadReportData = async () => {
    setLoading(true);
    setRefreshing(true);
    try {
      const filterOpts =
        startDate && endDate
          ? {
              dateType,
              startDate: new Date(startDate),
              endDate: new Date(endDate),
            }
          : undefined;

      if (viewMode === 'TEAM') {
        const res = await getBDTeamOverview(filterOpts);
        if (res.success && res.data) {
          setTeamData(res.data.userStats || []);
          setGanttProjects(res.data.ganttProjects || []);
          setTeamTicketSummary(res.data.teamTicketSummary || null);
          setDepartmentKpis(res.data.departmentKpis || null);
          setDepartmentTrend(res.data.departmentTrend || []);
          setWorkTypeBreakdown(res.data.workTypeBreakdown || []);
          setUrgencyBreakdown(res.data.urgencyBreakdown || []);
          setProjectStatusBreakdown(res.data.projectStatusBreakdown || []);
          setAllProjectsReport(res.data.allProjectsReport || []);

          loadLiveWorkload(
            filterOpts
              ? {
                  startDate: filterOpts.startDate,
                  endDate: filterOpts.endDate,
                  dateType: filterOpts.dateType === 'COMPLETED' ? 'COMPLETED' : 'ASSIGNED',
                }
              : undefined
          );
        }
      } else {
        const res = await getBDReportData(selectedUserId, undefined, undefined, filterOpts);
        if (res.success) {
          setReportData(res.data);
        }
      }
    } catch (e) {
      console.error('loadReportData exception:', e);
    }
    setLoading(false);
    setRefreshing(false);
  };

  // Date Presets
  const applyDatePreset = (
    preset: 'ALL' | 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QUARTER' | 'LAST_6_MONTHS' | 'THIS_YEAR'
  ) => {
    if (preset === 'ALL') {
      setStartDate('');
      setEndDate('');
      return;
    }
    const now = new Date();
    if (preset === 'THIS_MONTH') {
      setStartDate(formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth(), 1)));
      setEndDate(formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
    } else if (preset === 'LAST_MONTH') {
      setStartDate(formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setEndDate(formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (preset === 'THIS_QUARTER') {
      const q = Math.floor(now.getMonth() / 3);
      setStartDate(formatDateToLocalISO(new Date(now.getFullYear(), q * 3, 1)));
      setEndDate(formatDateToLocalISO(new Date(now.getFullYear(), (q + 1) * 3, 0)));
    } else if (preset === 'LAST_6_MONTHS') {
      setStartDate(formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() - 5, 1)));
      setEndDate(formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
    } else if (preset === 'THIS_YEAR') {
      setStartDate(formatDateToLocalISO(new Date(now.getFullYear(), 0, 1)));
      setEndDate(formatDateToLocalISO(new Date(now.getFullYear(), 11, 31)));
    }
  };

  const activePreset = useMemo(() => {
    if (!startDate || !endDate) return 'ALL';
    const now = new Date();
    if (
      startDate === formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth(), 1)) &&
      endDate === formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() + 1, 0))
    )
      return 'THIS_MONTH';
    if (
      startDate === formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() - 1, 1)) &&
      endDate === formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth(), 0))
    )
      return 'LAST_MONTH';
    const q = Math.floor(now.getMonth() / 3);
    if (
      startDate === formatDateToLocalISO(new Date(now.getFullYear(), q * 3, 1)) &&
      endDate === formatDateToLocalISO(new Date(now.getFullYear(), (q + 1) * 3, 0))
    )
      return 'THIS_QUARTER';
    if (
      startDate === formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() - 5, 1)) &&
      endDate === formatDateToLocalISO(new Date(now.getFullYear(), now.getMonth() + 1, 0))
    )
      return 'LAST_6_MONTHS';
    if (
      startDate === formatDateToLocalISO(new Date(now.getFullYear(), 0, 1)) &&
      endDate === formatDateToLocalISO(new Date(now.getFullYear(), 11, 31))
    )
      return 'THIS_YEAR';
    return 'CUSTOM';
  }, [startDate, endDate]);

  // Computed Department Trend Series
  const departmentTrendChartData = useMemo(() => {
    return departmentTrend.map((b) => {
      if (trendMetricScope === 'PROJECTS') {
        return {
          label: b.label,
          intake: b.projectsIntake,
          completed: b.projectsCompleted,
        };
      }
      return {
        label: b.label,
        intake: (b.projectsIntake || 0) + (b.tasksAssigned || 0) + (b.ticketsAssigned || 0),
        completed: (b.projectsCompleted || 0) + (b.tasksCompleted || 0) + (b.ticketsResolved || 0),
      };
    });
  }, [departmentTrend, trendMetricScope]);

  // Filtered Projects in the Full Department Project Table
  const filteredProjectsReport = useMemo(() => {
    return allProjectsReport.filter((p) => {
      if (projectStatusFilter === 'COMPLETED' && p.status !== 'COMPLETED') return false;
      if (projectStatusFilter === 'IN_PROGRESS' && p.status !== 'IN_PROGRESS') return false;
      if (projectStatusFilter === 'PENDING_REVIEW' && p.status !== 'PENDING_REVIEW') return false;
      if (projectStatusFilter === 'ATTENTION' && !p.isOverdue && !p.isBlocked) return false;

      if (projectWorkTypeFilter !== 'ALL' && p.workTypeName !== projectWorkTypeFilter) {
        return false;
      }

      if (projectSearch.trim()) {
        const q = projectSearch.toLowerCase();
        const matchName = (p.name || '').toLowerCase().includes(q);
        const matchOwner = (p.ownerName || '').toLowerCase().includes(q);
        const matchReq = (p.requesterName || '').toLowerCase().includes(q);
        const matchType = (p.workTypeName || '').toLowerCase().includes(q);
        const matchObj = (p.objective || '').toLowerCase().includes(q);
        if (!matchName && !matchOwner && !matchReq && !matchType && !matchObj) return false;
      }
      return true;
    });
  }, [allProjectsReport, projectStatusFilter, projectWorkTypeFilter, projectSearch]);

  const ganttTimeline = useMemo(() => {
    if (!ganttProjects || ganttProjects.length === 0) return null;
    const times = ganttProjects.flatMap((p) => [
      new Date(p.startDate).getTime(),
      new Date(p.endDate).getTime(),
    ]);
    const minStart = Math.min(...times);
    let maxEnd = Math.max(...times);
    if (minStart === maxEnd) maxEnd = minStart + 86400000;
    return { minStart, maxEnd, totalDuration: maxEnd - minStart };
  }, [ganttProjects]);

  const processedTeamData = useMemo(() => {
    return teamData.map((u) => ({
      ...u,
      fullName: stripEmojis(u.fullName),
      firstName: stripEmojis(u.fullName).split(' ')[0],
    }));
  }, [teamData]);

  const teamAvgCompletionPct = useMemo(() => {
    if (processedTeamData.length === 0) return 0;
    const sum = processedTeamData.reduce((acc, u) => acc + (u.completionPercentage || 0), 0);
    return Math.round(sum / processedTeamData.length);
  }, [processedTeamData]);

  // Individual Report Trend Buckets
  const processedIndividualTrendData = useMemo(() => {
    if (!reportData?.charts?.trendData) return [];
    const { completed, assigned, trendStartDate, trendEndDate } = reportData.charts.trendData;

    const start = trendStartDate
      ? new Date(trendStartDate)
      : new Date(new Date().setMonth(new Date().getMonth() - 5));
    const end = trendEndDate ? new Date(trendEndDate) : new Date();

    const diffDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 3600 * 24));
    const useDailyBuckets = diffDays <= 45;
    const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

    const buckets: any[] = [];

    if (useDailyBuckets) {
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        buckets.push({
          name: `${d.getDate()}/${d.getMonth() + 1}`,
          completed: 0,
          assigned: 0,
          dateString: formatDateToLocalISO(d),
        });
      }
    } else {
      const d = new Date(start.getFullYear(), start.getMonth(), 1);
      while (
        d <= end ||
        (d.getMonth() === end.getMonth() && d.getFullYear() === end.getFullYear())
      ) {
        const yr = String((d.getFullYear() + 543) % 100).padStart(2, '0');
        buckets.push({
          name: `${thaiMonths[d.getMonth()]} ${yr}`,
          completed: 0,
          assigned: 0,
          monthIndex: d.getMonth(),
          year: d.getFullYear(),
        });
        d.setMonth(d.getMonth() + 1);
      }
    }

    completed.forEach((t: any) => {
      if (!t.completedAt) return;
      const tTime = new Date(t.completedAt);
      if (useDailyBuckets) {
        const dStr = formatDateToLocalISO(tTime);
        const b = buckets.find((x) => x.dateString === dStr);
        if (b) b.completed += 1;
      } else {
        const b = buckets.find(
          (x) => x.monthIndex === tTime.getMonth() && x.year === tTime.getFullYear()
        );
        if (b) b.completed += 1;
      }
    });

    assigned.forEach((t: any) => {
      if (!t.createdAt) return;
      const tTime = new Date(t.createdAt);
      if (useDailyBuckets) {
        const dStr = formatDateToLocalISO(tTime);
        const b = buckets.find((x) => x.dateString === dStr);
        if (b) b.assigned += 1;
      } else {
        const b = buckets.find(
          (x) => x.monthIndex === tTime.getMonth() && x.year === tTime.getFullYear()
        );
        if (b) b.assigned += 1;
      }
    });

    return buckets;
  }, [reportData]);

  const paddedCompetencies = useMemo(() => {
    if (!reportData?.charts?.competencies) return [];
    const data = [...reportData.charts.competencies].map((c) => ({
      ...c,
      subject: stripEmojis(c.subject),
    }));
    if (data.length === 1) {
      data.push({ subject: ' ', A: 0, fullMark: 100 });
      data.push({ subject: '  ', A: 0, fullMark: 100 });
    } else if (data.length === 2) {
      data.push({ subject: ' ', A: 0, fullMark: 100 });
    }
    return data;
  }, [reportData]);

  const selectedMemberName = useMemo(() => {
    if (viewMode === 'INDIVIDUAL') {
      const m = teamMembers.find((x) => x.id === selectedUserId);
      return m
        ? stripEmojis(m.fullName)
        : reportData?.targetUser?.fullName
          ? stripEmojis(reportData.targetUser.fullName)
          : 'สมาชิกทีม';
    }
    return '';
  }, [viewMode, selectedUserId, teamMembers, reportData]);

  // =========================================================================
  // DATA EXPORT HANDLERS
  // =========================================================================
  const buildProjectExportRows = (list: any[]) =>
    list.map((p, idx) => ({
      'ลำดับ': idx + 1,
      'ชื่อโครงการ': stripEmojis(p.name),
      'ประเภทงาน': stripEmojis(p.workTypeName),
      'สถานะ': getStatusThaiLabel(p.status),
      'ความเร่งด่วน': getUrgencyThaiLabel(p.urgency),
      'ผู้รับผิดชอบหลัก': stripEmojis(p.ownerName),
      'ผู้ขอเปิดงาน': stripEmojis(p.requesterName),
      'สมาชิกทีม': stripEmojis(p.memberNames) || '-',
      'วันที่เปิดรับเรื่อง': p.intakeDate ? formatDateToLocalISO(new Date(p.intakeDate)) : '-',
      'กำหนดส่ง (Deadline)': p.deadline ? formatDateToLocalISO(new Date(p.deadline)) : '-',
      'วันที่เสร็จสิ้น': p.completedAt ? formatDateToLocalISO(new Date(p.completedAt)) : '-',
      'ระยะเวลาปิดงาน (วัน)': p.turnaroundDays !== null && p.turnaroundDays !== undefined ? p.turnaroundDays : '-',
      'งานย่อย (เสร็จ/ทั้งหมด)': `${p.completedTasks || 0}/${p.totalTasks || 0}`,
      'โครงการย่อย (เสร็จ/ทั้งหมด)': `${p.completedSubProjects || 0}/${p.totalSubProjects || 0}`,
      'ความคืบหน้า (%)': p.progress || 0,
      'เกินกำหนด': p.isOverdue ? 'ใช่' : 'ไม่ใช่',
      'ติดปัญหา': p.isBlocked ? p.blockedReason || 'ติดปัญหา' : '-',
      'วัตถุประสงค์ / รายละเอียด': p.objective || '-',
    }));

  const handleExportFullExcel = (onlyFilteredProjects = false) => {
    setExportMenuOpen(false);
    const wb = XLSX.utils.book_new();
    const todayStr = formatDateToLocalISO(new Date());

    if (viewMode === 'TEAM') {
      if (departmentKpis) {
        const kpiSheetRows = [
          {
            'หัวข้อรายงาน': 'สรุปภาพรวมแผนกพัฒนาธุรกิจ (BD Department Analytics)',
            'ช่วงเวลา': startDate && endDate ? `${startDate} ถึง ${endDate}` : 'ข้อมูลทั้งหมด (All Time)',
            'วันที่ส่งออกรายงาน': todayStr,
          },
          {},
          { 'ตัวชี้วัด (KPI)': 'โครงการทั้งหมด', 'จำนวน': departmentKpis.totalProjects },
          { 'ตัวชี้วัด (KPI)': 'โครงการที่เสร็จสิ้นแล้ว (COMPLETED)', 'จำนวน': departmentKpis.completedProjects },
          { 'ตัวชี้วัด (KPI)': 'โครงการกำลังดำเนินการ (IN_PROGRESS)', 'จำนวน': departmentKpis.inProgressProjects },
          { 'ตัวชี้วัด (KPI)': 'โครงการรอการพิจารณา (PENDING_REVIEW)', 'จำนวน': departmentKpis.pendingProjects },
          { 'ตัวชี้วัด (KPI)': 'โครงการระงับชั่วคราว (ON_HOLD)', 'จำนวน': departmentKpis.onHoldProjects },
          { 'ตัวชี้วัด (KPI)': 'อัตราความสำเร็จโครงการ (%)', 'จำนวน': `${departmentKpis.projectCompletionRate}%` },
          { 'ตัวชี้วัด (KPI)': 'โครงการที่เกินกำหนดส่ง (Overdue)', 'จำนวน': departmentKpis.overdueProjectsCount },
          { 'ตัวชี้วัด (KPI)': 'โครงการที่ติดปัญหา (Blocked)', 'จำนวน': departmentKpis.blockedProjectsCount },
          {
            'ตัวชี้วัด (KPI)': 'ระยะเวลาปิดงานเฉลี่ย (วัน)',
            'จำนวน': departmentKpis.avgTurnaroundDays !== null ? departmentKpis.avgTurnaroundDays : '-',
          },
          { 'ตัวชี้วัด (KPI)': 'Support Tickets ปิดงานแล้ว', 'จำนวน': teamTicketSummary?.completedThisMonth ?? 0 },
          { 'ตัวชี้วัด (KPI)': 'Support Tickets คงค้าง (Active)', 'จำนวน': teamTicketSummary?.active ?? 0 },
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiSheetRows), 'สรุปภาพรวมแผนก');
      }

      const targetProjects = onlyFilteredProjects ? filteredProjectsReport : allProjectsReport;
      if (targetProjects.length > 0) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(buildProjectExportRows(targetProjects)),
          onlyFilteredProjects ? 'โครงการที่กรอง' : 'โครงการทั้งหมด'
        );
      }

      if (!onlyFilteredProjects) {
        if (departmentTrend.length > 0) {
          const trendRows = departmentTrend.map((t) => ({
            'ช่วงเวลา': t.label,
            'โครงการรับเข้า': t.projectsIntake,
            'โครงการเสร็จสิ้น': t.projectsCompleted,
            'งานย่อย (Tasks) รับมอบ': t.tasksAssigned,
            'งานย่อย (Tasks) เสร็จสิ้น': t.tasksCompleted,
            'Tickets รับเข้า': t.ticketsAssigned,
            'Tickets ปิดงาน': t.ticketsResolved,
          }));
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(trendRows), 'แนวโน้มตามช่วงเวลา');
        }

        if (workTypeBreakdown.length > 0) {
          const wtRows = workTypeBreakdown.map((wt) => ({
            'ประเภทงาน': stripEmojis(wt.name),
            'จำนวนโครงการทั้งหมด': wt.total,
            'เสร็จสิ้นแล้ว': wt.completed,
            'กำลังดำเนินการ': wt.inProgress,
            'รอการพิจารณา': wt.pending,
            'ระงับชั่วคราว': wt.onHold,
            'อัตราสำเร็จ (%)': wt.completionRate,
          }));
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wtRows), 'สรุปตามประเภทงาน');
        }

        if (processedTeamData.length > 0) {
          const memberRows = processedTeamData.map((m: any) => ({
            'ชื่อสมาชิกทีม': m.fullName,
            'โครงการที่กำลังดูแล': m.activeProjects || 0,
            'โครงการที่ปิดสำเร็จ': m.completedProjectsThisMonth || 0,
            'งานย่อยกำลังทำ': m.inProgressTasks || 0,
            'งานย่อยรอดำเนินการ': m.pendingTasks || 0,
            'งานย่อยเสร็จสิ้น': m.completedThisMonth || 0,
            'งานที่ติดปัญหา': m.blockedTasks || 0,
            'Tickets ปิดสำเร็จ': m.ticketsCompletedThisMonth || 0,
            'Tickets รับมอบ': m.ticketsAssignedThisMonth || 0,
            'Tickets คงค้าง': m.ticketsActive || 0,
            'อัตราความสำเร็จ (%)': m.completionPercentage || 0,
          }));
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(memberRows), 'ผลงานรายบุคคล');
        }

        if (liveWorkload.length > 0) {
          const liveRows = liveWorkload.map((bd: any) => ({
            'ชื่อพนักงาน': stripEmojis(bd.name),
            'Tickets รอทำ': bd.tickets?.waiting || 0,
            'Tickets กำลังทำ': bd.tickets?.inProgress || 0,
            'Tickets เสร็จสิ้น (เดือนนี้)': bd.tickets?.completedThisMonth || 0,
            'Tickets เสร็จวันนี้': bd.tickets?.completedToday || 0,
            'Projects กำลังทำ': bd.projects?.inProgress || 0,
            'Projects คงเหลือ': bd.projects?.remaining || 0,
            'ความก้าวหน้าเฉลี่ย (%)': bd.projects?.avgProgress || 0,
          }));
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(liveRows), 'ภาระงานเรียลไทม์');
        }
      }
    } else if (reportData?.kpi) {
      const summaryRows = [
        {
          'ชื่อพนักงาน': selectedMemberName,
          'โครงการที่กำลังทำ': reportData.kpi.activeProjects || 0,
          'งานย่อยกำลังทำ': reportData.kpi.activeTasks || 0,
          'งานติดปัญหา': reportData.kpi.blockedTasks || 0,
          'งานที่เสร็จสิ้น': reportData.kpi.completedThisMonth || 0,
          'Tickets ปิดงาน': reportData.kpi.completedTicketsThisMonth || 0,
          'Tickets รับมอบ': reportData.kpi.assignedTicketsThisMonth || 0,
          'Tickets คงค้าง': reportData.kpi.activeTickets || 0,
        },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'สรุปผลงานรายบุคคล');

      if (processedIndividualTrendData.length > 0) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            processedIndividualTrendData.map((b) => ({
              'ช่วงเวลา': b.name,
              'งานที่ได้รับมอบหมาย': b.assigned,
              'งานที่เสร็จสิ้น': b.completed,
            }))
          ),
          'แนวโน้มผลงาน'
        );
      }

      if (reportData.charts?.competencies?.length > 0) {
        XLSX.utils.book_append_sheet(
          wb,
          XLSX.utils.json_to_sheet(
            reportData.charts.competencies.map((c: any) => ({
              'ประเภทงาน': stripEmojis(c.subject),
              'จำนวนงานที่สำเร็จ': c.A || 0,
            }))
          ),
          'ความเชี่ยวชาญตามประเภทงาน'
        );
      }
    }

    if (wb.SheetNames.length === 0) {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([{ 'ข้อความ': 'ไม่มีข้อมูลสำหรับส่งออกในช่วงเวลาที่เลือก' }]),
        'รายงาน'
      );
    }

    const suffix = onlyFilteredProjects ? 'Projects_Filtered' : viewMode;
    XLSX.writeFile(wb, `BD_Analytics_Report_${suffix}_${todayStr}.xlsx`);
  };

  const handleExportProjectsCsv = () => {
    setExportMenuOpen(false);
    const target = filteredProjectsReport.length > 0 ? filteredProjectsReport : allProjectsReport;
    const exportRows = buildProjectExportRows(target);
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BD_Projects_Report_${formatDateToLocalISO(new Date())}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintReport = () => {
    setExportMenuOpen(false);
    window.print();
  };

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-16">
      {/* ================================================================ */}
      {/* 1. SYMMETRICAL FULL-WIDTH TOP HERO HEADER                        */}
      {/* ================================================================ */}
      <header className="bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Left Wing: Icon, Breadcrumb & Title */}
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#ff2301] to-rose-600 shadow-md shadow-red-500/20 text-white flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                  <Link href="/bd/dashboard" className="hover:text-[#ff2301] transition-colors">
                    ธุรกิจและการพัฒนา (BD)
                  </Link>
                  <ChevronRight className="w-3 h-3" />
                  <span className="text-slate-700 font-semibold">
                    แดชบอร์ดรายงานและสถิติ (Analytics)
                  </span>
                </div>
                <div className="flex items-center gap-2.5 mt-0.5 flex-wrap">
                  <h1 className="text-xl md:text-2xl font-bold tracking-tight text-slate-900">
                    แดชบอร์ดวิเคราะห์ผลงานแผนก BD
                  </h1>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-[#ff2301] border border-red-200/70">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#ff2301] animate-pulse" />
                    Live Analytics
                  </span>
                </div>
              </div>
            </div>

            {/* Right Wing: Uniform h-9 Action Cluster */}
            <div className="flex flex-wrap items-center gap-2.5 print:hidden">
              <div className="h-9 inline-flex items-center p-1 bg-slate-100/90 rounded-xl border border-slate-200/60 text-xs font-medium text-slate-600">
                <Link
                  href="/bd/dashboard"
                  className="h-7 px-3 rounded-lg hover:bg-white hover:text-slate-900 transition-all flex items-center gap-1.5"
                >
                  <LayoutDashboard className="w-3.5 h-3.5 text-slate-500" />
                  <span>แดชบอร์ด</span>
                </Link>
                <Link
                  href="/bd/kanban"
                  className="h-7 px-3 rounded-lg hover:bg-white hover:text-slate-900 transition-all flex items-center gap-1.5"
                >
                  <KanbanSquare className="w-3.5 h-3.5 text-slate-500" />
                  <span>กระดานงาน</span>
                </Link>
                <Link
                  href="/bd/intake"
                  className="h-7 px-3 rounded-lg hover:bg-white hover:text-slate-900 transition-all flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500" />
                  <span>แจ้งงาน</span>
                </Link>
              </div>

              <button
                type="button"
                onClick={() => loadReportData()}
                disabled={refreshing}
                title="รีเฟรชข้อมูลล่าสุด"
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl text-slate-600 bg-slate-100/90 hover:bg-slate-200/80 border border-slate-200/60 transition-all"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#ff2301]' : ''}`} />
              </button>

              {/* Export Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-500/20 transition-all active:scale-95"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>นำข้อมูลออก</span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-90" />
                </button>

                {exportMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setExportMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-40 text-xs">
                      <div className="px-3.5 py-2 border-b border-slate-100 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        เลือกรูปแบบการนำข้อมูลออก
                      </div>
                      <button
                        type="button"
                        onClick={() => handleExportFullExcel(false)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-emerald-50/70 flex items-start gap-2.5 transition-colors"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-slate-800">รายงาน Excel ฉบับเต็ม (.xlsx)</div>
                          <div className="text-[11px] text-slate-500">
                            รวมทุกชีต: KPI, โครงการ, แนวโน้ม, ประเภทงาน, ทีมงาน
                          </div>
                        </div>
                      </button>
                      {viewMode === 'TEAM' && (
                        <button
                          type="button"
                          onClick={handleExportProjectsCsv}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-blue-50/70 flex items-start gap-2.5 transition-colors"
                        >
                          <FileText className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-bold text-slate-800">รายการโครงการ CSV (.csv)</div>
                            <div className="text-[11px] text-slate-500">
                              รองรับภาษาไทย เปิดต่อใน Google Sheets / BI ได้ทันที
                            </div>
                          </div>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handlePrintReport}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-start gap-2.5 transition-colors border-t border-slate-100"
                      >
                        <Printer className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-slate-800">พิมพ์แดชบอร์ด / บันทึก PDF</div>
                          <div className="text-[11px] text-slate-500">
                            ส่งออกหน้ากราฟและสรุปสถิติเป็นเอกสาร PDF
                          </div>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* ================================================================ */}
      {/* CENTERED MAX-W-7XL SYMMETRICAL MAIN CONTAINER                    */}
      {/* ================================================================ */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* 2. SYMMETRICAL FILTER COMMAND CARD (LEFT WING = RIGHT WING) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3.5 sm:px-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
          {/* Left Wing: Scope Toggle + Member Selector + Date Field Basis */}
          <div className="flex flex-wrap items-center gap-2">
            {canViewTeam && (
              <div className="h-9 inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => setViewMode('TEAM')}
                  className={`h-7 inline-flex items-center gap-1.5 px-3 text-xs font-bold rounded-lg transition-all ${
                    viewMode === 'TEAM'
                      ? 'bg-white text-[#ff2301] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>ภาพรวมทั้งแผนก</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('INDIVIDUAL')}
                  className={`h-7 inline-flex items-center gap-1.5 px-3 text-xs font-bold rounded-lg transition-all ${
                    viewMode === 'INDIVIDUAL'
                      ? 'bg-white text-[#ff2301] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>รายบุคคล</span>
                </button>
              </div>
            )}

            {viewMode === 'INDIVIDUAL' && (
              <div className="relative h-9 inline-flex items-center">
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="h-9 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl pl-8 pr-7 focus:border-[#ff2301] outline-none cursor-pointer appearance-none max-w-[200px] truncate"
                >
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {stripEmojis(m.fullName)}
                    </option>
                  ))}
                </select>
                <User className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              </div>
            )}

            <div className="relative h-9 inline-flex items-center">
              <select
                value={dateType}
                onChange={(e) => setDateType(e.target.value as any)}
                className="h-9 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-7 focus:border-[#ff2301] outline-none cursor-pointer appearance-none"
              >
                <option value="ASSIGNED">อ้างอิง: วันที่รับเรื่อง</option>
                <option value="COMPLETED">อ้างอิง: วันที่เสร็จสิ้น</option>
                <option value="DEADLINE">อ้างอิง: กำหนดส่ง</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Right Wing: Time Range Presets + Date Picker */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-9 inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70">
              {(
                [
                  { id: 'ALL', label: 'ทั้งหมด' },
                  { id: 'THIS_MONTH', label: 'เดือนนี้' },
                  { id: 'LAST_MONTH', label: 'เดือนก่อน' },
                  { id: 'THIS_QUARTER', label: 'ไตรมาสนี้' },
                  { id: 'LAST_6_MONTHS', label: '6 เดือน' },
                  { id: 'THIS_YEAR', label: 'ปีนี้' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDatePreset(p.id)}
                  className={`h-7 px-2.5 text-xs rounded-lg transition-all whitespace-nowrap ${
                    activePreset === p.id
                      ? 'bg-white text-[#ff2301] shadow-2xs font-bold'
                      : 'font-semibold text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="h-9 inline-flex items-center gap-1.5 px-3 bg-slate-50 border border-slate-200 rounded-xl">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="text-xs font-medium text-slate-700 bg-transparent outline-none w-[104px] cursor-pointer"
              />
              <span className="text-slate-300 text-xs select-none">-</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="text-xs font-medium text-slate-700 bg-transparent outline-none w-[104px] cursor-pointer"
              />
              {(startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => applyDatePreset('ALL')}
                  title="ล้างช่วงวันที่"
                  className="text-slate-400 hover:text-rose-500 p-0.5 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ================================================================ */}
        {/* MAIN BODY                                                        */}
        {/* ================================================================ */}
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-16 text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-100 flex items-center justify-center text-[#ff2301] mx-auto mb-3">
              <RefreshCw className="w-6 h-6 animate-spin" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">กำลังประมวลผลแดชบอร์ดสถิติแผนก BD...</h3>
            <p className="text-xs text-slate-500 mt-1">
              กำลังสรุปกราฟแนวโน้ม ประเภทงาน และประสิทธิภาพทีมแบบเรียลไทม์
            </p>
          </div>
        ) : viewMode === 'TEAM' ? (
          <div className="space-y-6">
            {/* ============================================================== */}
            {/* ROW 1: SYMMETRICAL 4-COLUMN EXECUTIVE KPI GRID (ALL h-36)       */}
            {/* ============================================================== */}
            {departmentKpis && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {/* KPI Card 1: Total & Active Pipeline */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      โครงการทั้งหมด
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <FolderKanban className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                      {departmentKpis.totalProjects}
                    </span>
                    <span className="text-xs font-medium text-slate-400">โครงการ</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-blue-700 font-semibold">
                      กำลังทำ {departmentKpis.inProgressProjects}
                    </span>
                    <span className="text-amber-700 font-semibold">
                      รอพิจารณา {departmentKpis.pendingProjects}
                    </span>
                  </div>
                </div>

                {/* KPI Card 2: Completed & Completion Rate */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                      โครงการเสร็จสิ้น
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-emerald-700 tracking-tight">
                      {departmentKpis.completedProjects}
                    </span>
                    <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/70">
                      สำเร็จ {departmentKpis.projectCompletionRate}%
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                        style={{ width: `${departmentKpis.projectCompletionRate}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* KPI Card 3: Turnaround & Attention Items */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
                      เวลาปิดงาน &amp; ติดตาม
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                      {departmentKpis.avgTurnaroundDays !== null
                        ? departmentKpis.avgTurnaroundDays
                        : '-'}
                    </span>
                    <span className="text-xs font-medium text-slate-400">วันเฉลี่ยต่อโครงการ</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-rose-600 font-semibold">
                      เกินกำหนด {departmentKpis.overdueProjectsCount}
                    </span>
                    <span className="text-rose-700 font-semibold">
                      ติดปัญหา {departmentKpis.blockedProjectsCount}
                    </span>
                  </div>
                </div>

                {/* KPI Card 4: Support Tickets Summary */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-violet-700 uppercase tracking-wider">
                      Support Tickets
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0">
                      <Ticket className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-violet-700 tracking-tight">
                      {teamTicketSummary?.completedThisMonth ?? 0}
                    </span>
                    <span className="text-xs font-medium text-slate-400">เคสปิดงานแล้ว</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-600 font-semibold">
                      รับเข้า {teamTicketSummary?.assignedThisMonth ?? 0}
                    </span>
                    <span className="text-violet-700 font-semibold">
                      คงค้าง {teamTicketSummary?.active ?? 0}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* ROW 2: SYMMETRICAL 50% / 50% PRIMARY CHARTS (BOTH h-72)        */}
            {/* ============================================================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              {/* Left 50%: Trend Chart (Combo / Line / Bar) */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-red-50 text-[#ff2301] border border-red-100 flex items-center justify-center shrink-0">
                      <TrendingUp className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        แนวโน้มงานรับเข้า vs งานเสร็จสิ้น
                      </h3>
                      <p className="text-xs text-slate-500">
                        เปรียบเทียบปริมาณงานเปิดใหม่กับงานที่ปิดสำเร็จตามช่วงเวลา
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                    <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setTrendChartStyle('COMBO')}
                        className={`px-2 py-1 rounded-md transition-all ${
                          trendChartStyle === 'COMBO'
                            ? 'bg-white text-[#ff2301] shadow-2xs font-bold'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        แท่ง+เส้น
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendChartStyle('LINE')}
                        className={`px-2 py-1 rounded-md transition-all ${
                          trendChartStyle === 'LINE'
                            ? 'bg-white text-[#ff2301] shadow-2xs font-bold'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        เส้น
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendChartStyle('BAR')}
                        className={`px-2 py-1 rounded-md transition-all ${
                          trendChartStyle === 'BAR'
                            ? 'bg-white text-[#ff2301] shadow-2xs font-bold'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        แท่ง
                      </button>
                    </div>
                  </div>
                </div>

                <div className="h-72">
                  {departmentTrendChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      {trendChartStyle === 'LINE' ? (
                        <AreaChart
                          data={departmentTrendChartData}
                          margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="gradIntake" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={PALETTE.inProgress} stopOpacity={0.22} />
                              <stop offset="95%" stopColor={PALETTE.inProgress} stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="gradCompleted" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={PALETTE.completed} stopOpacity={0.26} />
                              <stop offset="95%" stopColor={PALETTE.completed} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis
                            dataKey="label"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                          />
                          <YAxis
                            allowDecimals={false}
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                          />
                          <RechartsTooltip content={<CustomChartTooltip />} />
                          <Legend
                            verticalAlign="top"
                            height={32}
                            wrapperStyle={{ fontSize: '11.5px' }}
                            iconType="circle"
                          />
                          <Area
                            type="monotone"
                            dataKey="intake"
                            name="งานเปิดรับเข้า"
                            stroke={PALETTE.inProgress}
                            fill="url(#gradIntake)"
                            strokeWidth={2.5}
                            dot={{ r: 3.5, fill: PALETTE.inProgress }}
                          />
                          <Area
                            type="monotone"
                            dataKey="completed"
                            name="ดำเนินการเสร็จสิ้น"
                            stroke={PALETTE.completed}
                            fill="url(#gradCompleted)"
                            strokeWidth={2.5}
                            dot={{ r: 3.5, fill: PALETTE.completed }}
                          />
                        </AreaChart>
                      ) : trendChartStyle === 'BAR' ? (
                        <BarChart
                          data={departmentTrendChartData}
                          margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis
                            dataKey="label"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                          />
                          <YAxis
                            allowDecimals={false}
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                          />
                          <RechartsTooltip content={<CustomChartTooltip />} />
                          <Legend
                            verticalAlign="top"
                            height={32}
                            wrapperStyle={{ fontSize: '11.5px' }}
                            iconType="circle"
                          />
                          <Bar
                            dataKey="intake"
                            name="งานเปิดรับเข้า"
                            fill={PALETTE.inProgress}
                            radius={[5, 5, 0, 0]}
                            barSize={22}
                          />
                          <Bar
                            dataKey="completed"
                            name="ดำเนินการเสร็จสิ้น"
                            fill={PALETTE.completed}
                            radius={[5, 5, 0, 0]}
                            barSize={22}
                          />
                        </BarChart>
                      ) : (
                        <ComposedChart
                          data={departmentTrendChartData}
                          margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis
                            dataKey="label"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                          />
                          <YAxis
                            allowDecimals={false}
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                          />
                          <RechartsTooltip content={<CustomChartTooltip />} />
                          <Legend
                            verticalAlign="top"
                            height={32}
                            wrapperStyle={{ fontSize: '11.5px' }}
                            iconType="circle"
                          />
                          <Bar
                            dataKey="intake"
                            name="งานเปิดรับเข้า (แท่ง)"
                            fill="#93c5fd"
                            radius={[6, 6, 0, 0]}
                            barSize={26}
                          />
                          <Line
                            type="monotone"
                            dataKey="completed"
                            name="ดำเนินการเสร็จสิ้น (เส้น)"
                            stroke={PALETTE.completed}
                            strokeWidth={3}
                            dot={{
                              r: 4,
                              fill: PALETTE.completed,
                              strokeWidth: 2,
                              stroke: '#ffffff',
                            }}
                          />
                        </ComposedChart>
                      )}
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-full text-xs text-slate-400">
                      ไม่มีข้อมูลแนวโน้มในช่วงเวลาที่เลือก
                    </div>
                  )}
                </div>

                <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>ขอบเขตข้อมูลที่แสดง:</span>
                  <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 text-[11px] font-semibold print:hidden">
                    <button
                      type="button"
                      onClick={() => setTrendMetricScope('PROJECTS')}
                      className={`px-2.5 py-0.5 rounded-md transition-all ${
                        trendMetricScope === 'PROJECTS'
                          ? 'bg-white text-slate-900 shadow-2xs font-bold'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      เฉพาะโครงการ
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendMetricScope('ALL_WORK')}
                      className={`px-2.5 py-0.5 rounded-md transition-all ${
                        trendMetricScope === 'ALL_WORK'
                          ? 'bg-white text-slate-900 shadow-2xs font-bold'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      รวม Tasks &amp; Tickets
                    </button>
                  </div>
                </div>
              </div>

              {/* Right 50%: Projects by Work Type Bar Chart */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        ปริมาณงานแยกตามประเภทงาน
                      </h3>
                      <p className="text-xs text-slate-500">
                        เปรียบเทียบงานเสร็จสิ้น กำลังทำ และรอพิจารณาในแต่ละหมวดหมู่
                      </p>
                    </div>
                  </div>

                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                    {workTypeBreakdown.length} หมวดหมู่
                  </span>
                </div>

                <div className="h-72">
                  {workTypeBreakdown.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={workTypeBreakdown.slice(0, 8).map((w) => ({
                          ...w,
                          shortName:
                            stripEmojis(w.name).length > 12
                              ? `${stripEmojis(w.name).slice(0, 12)}…`
                              : stripEmojis(w.name),
                        }))}
                        margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis
                          dataKey="shortName"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <RechartsTooltip content={<CustomChartTooltip />} />
                        <Legend
                          verticalAlign="top"
                          height={32}
                          wrapperStyle={{ fontSize: '11.5px' }}
                          iconType="circle"
                        />
                        <Bar
                          dataKey="completed"
                          name="เสร็จสิ้นแล้ว"
                          stackId="wt"
                          fill={PALETTE.completed}
                          barSize={28}
                        />
                        <Bar
                          dataKey="inProgress"
                          name="กำลังดำเนินการ"
                          stackId="wt"
                          fill={PALETTE.inProgress}
                          barSize={28}
                        />
                        <Bar
                          dataKey="pending"
                          name="รอพิจารณา"
                          stackId="wt"
                          fill={PALETTE.pending}
                          radius={[6, 6, 0, 0]}
                          barSize={28}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-full text-xs text-slate-400">
                      ไม่มีข้อมูลประเภทงาน
                    </div>
                  )}
                </div>

                <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    หมวดงานสูงสุด:{' '}
                    <strong className="text-slate-800">
                      {workTypeBreakdown[0] ? stripEmojis(workTypeBreakdown[0].name) : '-'}
                    </strong>
                  </span>
                  <span>
                    {workTypeBreakdown[0]
                      ? `${workTypeBreakdown[0].total} โครงการ (สำเร็จ ${workTypeBreakdown[0].completionRate}%)`
                      : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* ============================================================== */}
            {/* ROW 3: SYMMETRICAL 50% / 50% SECONDARY CHARTS (BOTH h-72)      */}
            {/* ============================================================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              {/* Left 50%: Workload by Team Member Stacked Bar Chart */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                      <BarChart3 className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        ผลงานและภาระงานรายบุคคล
                      </h3>
                      <p className="text-xs text-slate-500">
                        เปรียบเทียบงานที่เสร็จแล้ว กำลังทำ และรอดำเนินการของสมาชิกทีม
                      </p>
                    </div>
                  </div>

                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                    {processedTeamData.length} คน
                  </span>
                </div>

                <div className="h-72">
                  {processedTeamData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[...processedTeamData].sort(
                          (a, b) =>
                            (b.completedThisMonth || 0) +
                            (b.inProgressTasks || 0) +
                            (b.pendingTasks || 0) -
                            ((a.completedThisMonth || 0) +
                              (a.inProgressTasks || 0) +
                              (a.pendingTasks || 0))
                        )}
                        margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis
                          dataKey="firstName"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <RechartsTooltip content={<CustomChartTooltip />} />
                        <Legend
                          verticalAlign="top"
                          height={32}
                          wrapperStyle={{ fontSize: '11.5px' }}
                          iconType="circle"
                        />
                        <Bar
                          dataKey="completedThisMonth"
                          name="แล้วเสร็จ"
                          stackId="member"
                          fill={PALETTE.completed}
                          barSize={28}
                        />
                        <Bar
                          dataKey="inProgressTasks"
                          name="กำลังทำ"
                          stackId="member"
                          fill={PALETTE.inProgress}
                          barSize={28}
                        />
                        <Bar
                          dataKey="pendingTasks"
                          name="รอดำเนินการ"
                          stackId="member"
                          fill={PALETTE.slate}
                          radius={[6, 6, 0, 0]}
                          barSize={28}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-full text-xs text-slate-400">
                      ไม่มีข้อมูลสมาชิกทีม
                    </div>
                  )}
                </div>

                <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>อัตราความสำเร็จเฉลี่ยของทีม</span>
                  <strong className="text-emerald-700 font-bold">{teamAvgCompletionPct}%</strong>
                </div>
              </div>

              {/* Right 50%: Symmetrical Status Donut & Urgency Distribution (Internal 50/50) */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                      <Percent className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        สัดส่วนสถานะ &amp; ความเร่งด่วนโครงการ
                      </h3>
                      <p className="text-xs text-slate-500">
                        โครงสร้างสถานะงานปัจจุบันควบคู่กับระดับความเร่งด่วนทั้งหมด
                      </p>
                    </div>
                  </div>

                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                    รวม {departmentKpis?.totalProjects || 0} งาน
                  </span>
                </div>

                <div className="h-72 grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
                  {/* Left Half: Donut Chart */}
                  <div className="h-56 sm:h-full">
                    {projectStatusBreakdown.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={projectStatusBreakdown}
                            cx="50%"
                            cy="48%"
                            innerRadius={48}
                            outerRadius={76}
                            paddingAngle={4}
                            dataKey="value"
                            nameKey="name"
                          >
                            {projectStatusBreakdown.map((entry, idx) => (
                              <Cell
                                key={`st-${idx}`}
                                fill={entry.fill || CHART_COLORS[idx % CHART_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <RechartsTooltip content={<CustomChartTooltip />} />
                          <Legend
                            verticalAlign="bottom"
                            height={36}
                            wrapperStyle={{ fontSize: '11px' }}
                            iconType="circle"
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex items-center justify-center h-full text-xs text-slate-400">
                        ไม่มีข้อมูลโครงการ
                      </div>
                    )}
                  </div>

                  {/* Right Half: Symmetrical Urgency Breakdown Cards */}
                  <div className="space-y-3">
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-rose-500" />
                      ระดับความเร่งด่วน (Urgency)
                    </div>
                    {urgencyBreakdown.map((u) => {
                      const totalProj = departmentKpis?.totalProjects || 1;
                      const pct = totalProj > 0 ? Math.round((u.total / totalProj) * 100) : 0;
                      return (
                        <div
                          key={u.key}
                          className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-800">{u.name}</span>
                            <span className="font-extrabold text-slate-900">
                              {u.total}{' '}
                              <span className="text-[10.5px] font-normal text-slate-500">
                                ({pct}%)
                              </span>
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${pct}%`, backgroundColor: u.color }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                            <span>เสร็จแล้ว {u.completed}</span>
                            <span>กำลังทำ/รอ {u.active}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>งานความสำคัญสูง (ด่วน + ด่วนมาก)</span>
                  <strong className="text-slate-800">
                    {(urgencyBreakdown[0]?.total || 0) + (urgencyBreakdown[1]?.total || 0)} โครงการ
                  </strong>
                </div>
              </div>
            </div>

            {/* ============================================================== */}
            {/* ROW 4: SYMMETRICAL 50% / 50% TEAM RANKING & LIVE WORKLOAD      */}
            {/* ============================================================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              {/* Left 50%: Team Performance Ranking */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden flex flex-col justify-between">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center shrink-0">
                      <Target className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        อันดับอัตราส่งงานสำเร็จของทีม
                      </h3>
                      <p className="text-xs text-slate-500">
                        คลิกชื่อสมาชิกเพื่อเปิดดูรายงานเจาะลึกรายบุคคล
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg shrink-0">
                    เรียงตาม % สำเร็จ
                  </span>
                </div>

                <div className="h-[320px] overflow-y-auto divide-y divide-slate-100 px-5">
                  {[...processedTeamData]
                    .sort((a, b) => (b.completionPercentage || 0) - (a.completionPercentage || 0))
                    .map((user: any, index: number) => {
                      const pct = user.completionPercentage || 0;
                      let badgeColor = 'bg-slate-100 text-slate-600 border-slate-200';
                      let badgeText = 'รอเริ่ม';
                      if (pct > 0 && pct < 60) {
                        badgeColor = 'bg-rose-50 text-rose-700 border-rose-200';
                        badgeText = 'เร่งติดตาม';
                      } else if (pct >= 60 && pct < 80) {
                        badgeColor = 'bg-amber-50 text-amber-700 border-amber-200';
                        badgeText = 'ตามเกณฑ์';
                      } else if (pct >= 80) {
                        badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        badgeText = 'ดีเยี่ยม';
                      }

                      return (
                        <button
                          key={user.userId}
                          type="button"
                          onClick={() => {
                            setSelectedUserId(user.userId);
                            setViewMode('INDIVIDUAL');
                          }}
                          className="w-full text-left flex items-center justify-between py-3 hover:bg-slate-50/80 transition-colors group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                index === 0
                                  ? 'bg-amber-100 text-amber-800'
                                  : index === 1
                                    ? 'bg-slate-200 text-slate-700'
                                    : index === 2
                                      ? 'bg-orange-100 text-orange-800'
                                      : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-800 group-hover:text-[#ff2301] truncate">
                                {user.fullName}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                เสร็จ {user.completedThisMonth || 0} · กำลังทำ {user.activeTasks || 0} · ติดขัด{' '}
                                {user.blockedTasks || 0}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="w-20 bg-slate-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                              <div
                                className={`h-full rounded-full ${
                                  pct >= 80
                                    ? 'bg-emerald-500'
                                    : pct >= 60
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs font-bold text-slate-800 min-w-[36px] text-right">
                              {pct}%
                            </span>
                            <span
                              className={`px-2 py-0.5 text-[10.5px] font-semibold rounded-md border min-w-[68px] text-center ${badgeColor}`}
                            >
                              {badgeText}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  {processedTeamData.length === 0 && (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      ไม่มีข้อมูลสมาชิกทีม
                    </div>
                  )}
                </div>

                <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>สมาชิกในรายงาน {processedTeamData.length} คน</span>
                  <span>
                    เฉลี่ยทั้งทีม <strong className="text-slate-800">{teamAvgCompletionPct}%</strong>
                  </span>
                </div>
              </div>

              {/* Right 50%: Live Workload Snapshot */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden flex flex-col justify-between">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                      <MonitorPlay className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        ภาระงานแบบเรียลไทม์ (Live Workload)
                      </h3>
                      <p className="text-xs text-slate-500">
                        สถานะ Support Tickets และโครงการปัจจุบันของทีมงานทุกคน
                      </p>
                    </div>
                  </div>

                  <Link
                    href="/bd/tickets/tv"
                    target="_blank"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-2xs transition-all shrink-0 print:hidden"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>จอ TV Mode</span>
                  </Link>
                </div>

                <div className="h-[320px] overflow-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                        <th className="px-4 py-2.5 whitespace-nowrap">พนักงาน</th>
                        <th className="px-2.5 py-2.5 text-center text-amber-700 border-l border-slate-200 whitespace-nowrap">
                          Ticket รอ
                        </th>
                        <th className="px-2.5 py-2.5 text-center text-blue-700 whitespace-nowrap">
                          Ticket ทำ
                        </th>
                        <th className="px-2.5 py-2.5 text-center text-emerald-700 whitespace-nowrap">
                          Ticket เสร็จ
                        </th>
                        <th className="px-2.5 py-2.5 text-center text-blue-700 border-l border-slate-200 whitespace-nowrap">
                          โปรเจกต์ทำ
                        </th>
                        <th className="px-2.5 py-2.5 text-center text-amber-700 whitespace-nowrap">
                          คงเหลือ
                        </th>
                        <th className="px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                          คืบหน้า
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {liveWorkloadLoading && liveWorkload.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="text-center py-12 text-slate-400">
                            กำลังโหลดข้อมูลเรียลไทม์...
                          </td>
                        </tr>
                      ) : liveWorkload.length > 0 ? (
                        liveWorkload.map((bd: any) => (
                          <tr key={bd.userId} className="hover:bg-slate-50/80 transition-colors">
                            <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                              {stripEmojis(bd.name)}
                            </td>
                            <td className="px-2.5 py-3 text-center text-amber-700 font-bold border-l border-slate-100">
                              {bd.tickets?.waiting || 0}
                            </td>
                            <td className="px-2.5 py-3 text-center text-blue-700 font-bold">
                              {bd.tickets?.inProgress || 0}
                            </td>
                            <td className="px-2.5 py-3 text-center text-emerald-700 font-bold">
                              {bd.tickets?.completedThisMonth || 0}
                            </td>
                            <td className="px-2.5 py-3 text-center text-blue-700 font-bold border-l border-slate-100">
                              {bd.projects?.inProgress || 0}
                            </td>
                            <td className="px-2.5 py-3 text-center text-amber-700 font-bold">
                              {bd.projects?.remaining || 0}
                            </td>
                            <td className="px-3 py-3 text-right font-bold text-slate-800">
                              {bd.projects?.avgProgress || 0}%
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={7} className="text-center py-12 text-slate-400">
                            ไม่มีข้อมูลภาระงาน
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>Tickets คงค้างรวม {teamTicketSummary?.active ?? 0} เคส</span>
                  <span>
                    ปิดงานแล้ว{' '}
                    <strong className="text-emerald-700">
                      {teamTicketSummary?.completedThisMonth ?? 0} เคส
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            {/* ============================================================== */}
            {/* ROW 5: FULL-WIDTH SYMMETRICAL PROJECT REPORT TABLE & GANTT     */}
            {/* ============================================================== */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              {/* Top Symmetrical Header */}
              <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="h-9 inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70 text-xs font-bold self-start">
                  <button
                    type="button"
                    onClick={() => setProjectTableTab('TABLE')}
                    className={`h-7 px-3 rounded-lg transition-all flex items-center gap-1.5 ${
                      projectTableTab === 'TABLE'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <FolderKanban className="w-3.5 h-3.5 text-[#ff2301]" />
                    <span>รายงานโครงการทั้งหมด ({filteredProjectsReport.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectTableTab('GANTT')}
                    className={`h-7 px-3 rounded-lg transition-all flex items-center gap-1.5 ${
                      projectTableTab === 'GANTT'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5 text-teal-600" />
                    <span>ไทม์ไลน์ Gantt ({ganttProjects.length})</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => handleExportFullExcel(true)}
                    className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Export ตารางนี้ (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportProjectsCsv}
                    className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              {projectTableTab === 'TABLE' ? (
                <>
                  {/* Symmetrical Filter Sub-bar */}
                  <div className="px-5 py-3.5 bg-slate-50/50 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'ALL', label: 'ทั้งหมด' },
                          { id: 'COMPLETED', label: 'เสร็จสิ้นแล้ว' },
                          { id: 'IN_PROGRESS', label: 'กำลังดำเนินการ' },
                          { id: 'PENDING_REVIEW', label: 'รอพิจารณา' },
                          { id: 'ATTENTION', label: 'เกินกำหนด / ติดปัญหา' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setProjectStatusFilter(st.id)}
                          className={`h-8 px-3 rounded-xl text-xs font-semibold transition-all ${
                            projectStatusFilter === st.id
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-100'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={projectWorkTypeFilter}
                        onChange={(e) => setProjectWorkTypeFilter(e.target.value)}
                        className="h-9 text-xs font-semibold border border-slate-200 rounded-xl px-3 bg-white text-slate-700 outline-none focus:border-[#ff2301]"
                      >
                        <option value="ALL">ทุกประเภทงาน</option>
                        {workTypeBreakdown.map((wt) => (
                          <option key={wt.name} value={wt.name}>
                            {stripEmojis(wt.name)} ({wt.total})
                          </option>
                        ))}
                      </select>

                      <div className="relative h-9 flex items-center">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                        <input
                          type="text"
                          value={projectSearch}
                          onChange={(e) => setProjectSearch(e.target.value)}
                          placeholder="ค้นหาชื่อโครงการ, ผู้รับผิดชอบ..."
                          className="h-9 pl-8 pr-7 text-xs border border-slate-200 rounded-xl bg-white outline-none focus:border-[#ff2301] w-56"
                        />
                        {projectSearch && (
                          <button
                            type="button"
                            onClick={() => setProjectSearch('')}
                            className="absolute right-2 text-slate-400 hover:text-slate-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[980px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                          <th className="px-5 py-3">ชื่อโครงการ</th>
                          <th className="px-3 py-3">ประเภทงาน</th>
                          <th className="px-3 py-3">สถานะ</th>
                          <th className="px-3 py-3">ผู้รับผิดชอบ</th>
                          <th className="px-3 py-3">วันรับเรื่อง</th>
                          <th className="px-3 py-3">กำหนดส่ง</th>
                          <th className="px-3 py-3">วันที่เสร็จสิ้น</th>
                          <th className="px-5 py-3 min-w-[150px]">ความคืบหน้า</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredProjectsReport.length > 0 ? (
                          filteredProjectsReport.map((proj) => (
                            <tr key={proj.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="px-5 py-3.5">
                                <Link
                                  href={`/bd/projects/${proj.id}`}
                                  className="font-bold text-slate-900 hover:text-[#ff2301] transition-colors inline-flex items-center gap-1"
                                >
                                  <span>{stripEmojis(proj.name)}</span>
                                  <ArrowUpRight className="w-3 h-3 text-slate-400 shrink-0" />
                                </Link>
                                <div className="flex items-center gap-2 mt-0.5 text-[10.5px] text-slate-400">
                                  <span>ผู้ขอ: {stripEmojis(proj.requesterName)}</span>
                                  {proj.urgency !== 'Normal' && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded font-semibold ${
                                        proj.urgency === 'Urgent'
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-amber-50 text-amber-700'
                                      }`}
                                    >
                                      {getUrgencyThaiLabel(proj.urgency)}
                                    </span>
                                  )}
                                  {proj.isBlocked && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">
                                      ติดปัญหา
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap font-medium text-slate-700">
                                {stripEmojis(proj.workTypeName)}
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap">
                                <span
                                  className={`px-2.5 py-0.5 text-[10.5px] rounded-full font-semibold border ${
                                    proj.status === 'COMPLETED'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : proj.status === 'IN_PROGRESS'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                                        : proj.status === 'ON_HOLD'
                                          ? 'bg-slate-100 text-slate-700 border-slate-200'
                                          : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                                >
                                  {getStatusThaiLabel(proj.status)}
                                </span>
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap text-slate-700">
                                {stripEmojis(proj.ownerName)}
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap text-slate-600">
                                {formatThaiDate(proj.intakeDate)}
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap">
                                <span
                                  className={
                                    proj.isOverdue ? 'text-rose-600 font-bold' : 'text-slate-600'
                                  }
                                >
                                  {formatThaiDate(proj.deadline)}
                                </span>
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap">
                                {proj.completedAt ? (
                                  <span className="text-emerald-700 font-semibold">
                                    {formatThaiDate(proj.completedAt)}
                                    {proj.turnaroundDays !== null && (
                                      <span className="text-[10px] text-slate-400 font-normal ml-1">
                                        ({proj.turnaroundDays} วัน)
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                                    <div
                                      className={`h-1.5 rounded-full transition-all ${
                                        proj.status === 'COMPLETED'
                                          ? 'bg-emerald-500'
                                          : 'bg-blue-600'
                                      }`}
                                      style={{ width: `${proj.progress}%` }}
                                    />
                                  </div>
                                  <span className="font-bold text-slate-700 min-w-[36px] text-right">
                                    {proj.progress}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={8} className="py-12 text-center text-xs text-slate-400">
                              ไม่พบรายการโครงการตามตัวกรองที่เลือก
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Symmetrical Table Footer */}
                  <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      แสดง <strong className="text-slate-800">{filteredProjectsReport.length}</strong> จากทั้งหมด{' '}
                      {allProjectsReport.length} โครงการ
                    </span>
                    <span>
                      เสร็จสิ้นในตารางนี้{' '}
                      <strong className="text-emerald-700">
                        {filteredProjectsReport.filter((p) => p.status === 'COMPLETED').length} โครงการ
                      </strong>
                    </span>
                  </div>
                </>
              ) : (
                /* Gantt Timeline Tab */
                <div className="p-5 overflow-x-auto">
                  <div className="min-w-[700px] space-y-3">
                    {ganttProjects.length > 0 && ganttTimeline ? (
                      ganttProjects.map((proj: any) => {
                        const start = new Date(proj.startDate).getTime();
                        const end = new Date(proj.endDate).getTime();
                        const leftPercent =
                          ((start - ganttTimeline.minStart) / ganttTimeline.totalDuration) * 100;
                        const widthPercent = Math.max(
                          3,
                          ((end - start) / ganttTimeline.totalDuration) * 100
                        );

                        return (
                          <div key={proj.id}>
                            <div className="flex justify-between text-[11px] text-slate-500 mb-1 px-1">
                              <Link
                                href={`/bd/projects/${proj.id}`}
                                className="font-semibold text-slate-800 hover:text-[#ff2301] truncate max-w-[360px]"
                              >
                                {stripEmojis(proj.name)}
                              </Link>
                              <span className="text-slate-400 font-mono text-[10.5px]">
                                {formatThaiDate(proj.startDate)} - {formatThaiDate(proj.endDate)}
                              </span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-xl h-7 relative overflow-hidden border border-slate-200/60">
                              <div
                                className="absolute top-0 bottom-0 rounded-lg flex items-center px-3 text-white text-[10.5px] font-semibold whitespace-nowrap overflow-hidden shadow-xs"
                                style={{
                                  backgroundColor: proj.color || '#3b82f6',
                                  left: `${leftPercent}%`,
                                  width: `${widthPercent}%`,
                                }}
                              >
                                {widthPercent > 12 ? stripEmojis(proj.name) : ''}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="text-center py-10 text-xs text-slate-400">
                        ไม่มีโครงการที่กำลังดำเนินการในไทม์ไลน์
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ================================================================ */
          /* INDIVIDUAL MEMBER REPORT (SYMMETRICAL 4-COL KPI + 50/50 CHARTS)  */
          /* ================================================================ */
          reportData && (
            <div className="space-y-6">
              {/* Symmetrical Member Banner */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#ff2301] to-rose-600 text-white flex items-center justify-center font-bold text-base shadow-xs shrink-0">
                    {selectedMemberName.charAt(0) || 'U'}
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                      รายงานผลงานรายบุคคล: {selectedMemberName}
                    </h2>
                    <p className="text-xs text-slate-500">
                      ช่วงเวลา: {startDate && endDate ? `${startDate} ถึง ${endDate}` : 'ข้อมูลทั้งหมด'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setViewMode('TEAM')}
                  className="h-9 px-4 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors self-start sm:self-auto print:hidden"
                >
                  ← กลับสู่ภาพรวมทั้งแผนก
                </button>
              </div>

              {/* Symmetrical 4-Column KPI Grid (Matches Department KPI Grid h-36) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      โครงการที่ดูแล
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                      <FolderKanban className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-slate-900">
                      {reportData.kpi.activeProjects}
                    </span>
                    <span className="text-xs text-slate-400">โครงการกำลังทำ</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>สถานะปัจจุบัน</span>
                    <span className="font-semibold text-blue-600">Active</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                      งานที่เสร็จสิ้น
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-emerald-700">
                      {reportData.kpi.completedThisMonth}
                    </span>
                    <span className="text-xs text-slate-400">รายการสำเร็จ</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>ผลงานส่งมอบ</span>
                    <span className="font-semibold text-emerald-700">Completed</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-700 uppercase tracking-wider">
                      งานกำลังทำ &amp; ติดขัด
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
                      <Activity className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-blue-700">
                      {reportData.kpi.activeTasks}
                    </span>
                    <span className="text-xs text-slate-400">รายการกำลังทำ</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">งานติดปัญหา</span>
                    <span className="font-bold text-rose-600">{reportData.kpi.blockedTasks} รายการ</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between h-36">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-violet-700 uppercase tracking-wider">
                      Support Tickets
                    </span>
                    <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center">
                      <Ticket className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-extrabold text-violet-700">
                      {reportData.kpi.completedTicketsThisMonth || 0}
                    </span>
                    <span className="text-xs text-slate-400">เคสปิดงาน</span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      รับมอบ {reportData.kpi.assignedTicketsThisMonth || 0}
                    </span>
                    <span className="font-semibold text-violet-700">
                      ค้าง {reportData.kpi.activeTickets || 0}
                    </span>
                  </div>
                </div>
              </div>

              {/* Symmetrical 50% / 50% Bar + Line Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-slate-100">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
                      <BarChart3 className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        กราฟแท่งผลงานที่ทำเสร็จย้อนหลัง
                      </h3>
                      <p className="text-xs text-slate-500">จำนวนงานที่ดำเนินการเสร็จในแต่ละช่วงเวลา</p>
                    </div>
                  </div>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={processedIndividualTrendData}
                        margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis
                          dataKey="name"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <RechartsTooltip content={<CustomChartTooltip />} />
                        <Legend verticalAlign="top" height={32} wrapperStyle={{ fontSize: '11.5px' }} />
                        <Bar
                          dataKey="completed"
                          name="งานที่เสร็จสิ้น"
                          fill={PALETTE.completed}
                          radius={[6, 6, 0, 0]}
                          barSize={30}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-slate-100">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
                      <TrendingUp className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        กราฟเส้นแนวโน้มงานรับมอบ vs เสร็จสิ้น
                      </h3>
                      <p className="text-xs text-slate-500">เปรียบเทียบปริมาณงานที่ได้รับกับการส่งมอบ</p>
                    </div>
                  </div>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={processedIndividualTrendData}
                        margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis
                          dataKey="name"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <RechartsTooltip content={<CustomChartTooltip />} />
                        <Legend verticalAlign="top" height={32} wrapperStyle={{ fontSize: '11.5px' }} />
                        <Line
                          type="monotone"
                          dataKey="assigned"
                          name="งานที่ได้รับมอบหมาย"
                          stroke={PALETTE.inProgress}
                          strokeWidth={2.5}
                          dot={{ r: 3.5 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="completed"
                          name="งานที่เสร็จสิ้น"
                          stroke={PALETTE.completed}
                          strokeWidth={2.5}
                          dot={{ r: 3.5 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Symmetrical 50% / 50% Radar & Donut */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-slate-100">
                    <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        ความเชี่ยวชาญตามประเภทงาน
                      </h3>
                      <p className="text-xs text-slate-500">สัดส่วนหมวดหมู่งานที่ดำเนินการเสร็จสมบูรณ์</p>
                    </div>
                  </div>
                  <div className="h-72">
                    {reportData.charts.competencies?.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <RadarChart cx="50%" cy="50%" outerRadius="70%" data={paddedCompetencies}>
                          <PolarGrid stroke="#e2e8f0" />
                          <PolarAngleAxis dataKey="subject" tick={{ fill: '#475569', fontSize: 11 }} />
                          <PolarRadiusAxis
                            angle={30}
                            domain={[0, 'dataMax']}
                            tick={{ fill: '#94a3b8', fontSize: 10 }}
                          />
                          <Radar
                            name="งานที่ทำสำเร็จ"
                            dataKey="A"
                            stroke="#8b5cf6"
                            fill="#8b5cf6"
                            fillOpacity={0.4}
                          />
                          <RechartsTooltip content={<CustomChartTooltip />} />
                        </RadarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        ยังไม่มีข้อมูลผลงานที่เสร็จสมบูรณ์
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-slate-100">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
                      <Percent className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        สัดส่วนสถานะงานทั้งหมด
                      </h3>
                      <p className="text-xs text-slate-500">กระจายตามสถานะปัจจุบันของงานที่รับผิดชอบ</p>
                    </div>
                  </div>
                  <div className="h-72">
                    {reportData.charts.tasksByStatus?.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={reportData.charts.tasksByStatus.map((t: any) => ({
                              ...t,
                              name: stripEmojis(t.name),
                            }))}
                            cx="50%"
                            cy="48%"
                            innerRadius={56}
                            outerRadius={82}
                            paddingAngle={4}
                            dataKey="value"
                            nameKey="name"
                          >
                            {reportData.charts.tasksByStatus.map((_e: any, index: number) => (
                              <Cell
                                key={`cell-${index}`}
                                fill={CHART_COLORS[index % CHART_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <RechartsTooltip content={<CustomChartTooltip />} />
                          <Legend verticalAlign="bottom" height={32} wrapperStyle={{ fontSize: '11px' }} />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-slate-400">
                        ไม่มีข้อมูล
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Full-Width Blocked Tasks Table */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 bg-rose-50/70 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-rose-800 font-bold text-sm">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>รายการงานที่ติดปัญหา (Blocked Tasks)</span>
                  </div>
                  <span className="text-xs font-semibold text-rose-700 bg-rose-100 px-2.5 py-0.5 rounded-full">
                    {reportData.blockedTasksList?.length || 0} รายการ
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white border-b border-slate-200/80 text-[11px] font-bold text-slate-600 uppercase">
                        <th className="px-5 py-3">โครงการ</th>
                        <th className="px-5 py-3">งาน</th>
                        <th className="px-5 py-3">สาเหตุ</th>
                        <th className="px-5 py-3">รอจาก</th>
                        <th className="px-5 py-3 text-right">ติดปัญหามาแล้ว</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.blockedTasksList?.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-emerald-600 font-semibold">
                            ไม่มีงานที่ติดปัญหาในขณะนี้
                          </td>
                        </tr>
                      ) : (
                        reportData.blockedTasksList?.map((t: any) => (
                          <tr key={t.id} className="hover:bg-slate-50/80">
                            <td className="px-5 py-3.5 font-semibold text-slate-800">
                              {stripEmojis(t.projectName)}
                            </td>
                            <td className="px-5 py-3.5 text-slate-700">{stripEmojis(t.name)}</td>
                            <td className="px-5 py-3.5 text-rose-600 font-medium">
                              {stripEmojis(t.blockedReason)}
                            </td>
                            <td className="px-5 py-3.5 text-slate-600">
                              {stripEmojis(t.waitingOn) || '-'}
                            </td>
                            <td className="px-5 py-3.5 text-right font-bold text-rose-700">
                              {t.daysBlocked} วัน
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )
        )}
      </main>
    </div>
  );
}
