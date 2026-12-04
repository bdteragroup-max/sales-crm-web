'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Award,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  Filter,
  FolderKanban,
  HardHat,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sun,
  TrendingUp,
  Tv,
  Users,
  Zap,
} from 'lucide-react';
import { getPersonInitial } from '@/app/lib/presenceDepartments';
import { getProjectsTvBoardData } from '@/app/actions/tvProjectsBoard';
import type {
  ProjectsTvBoardData,
  TvPeaPermitBoardItem,
  TvProjectDeadlineItem,
  TvProjectSiteActivityItem,
  TvProjectStageItem,
  TvProjectTeamWorkloadEntry,
} from '@/app/lib/tvProjectsTypes';

type TvProjectSlide = 'GRID_ALL' | 'FOCUS_EXECUTION' | 'FOCUS_PERMIT_TEAM';
type TeamCardTab = 'WORKLOAD' | 'SITE';

const SLIDE_ORDER: TvProjectSlide[] = ['GRID_ALL', 'FOCUS_EXECUTION', 'FOCUS_PERMIT_TEAM'];
const SLIDE_DURATION_SEC = 22;
const AUTO_REFRESH_INTERVAL_MS = 45_000;
const ROWS_PER_CARD_GRID = 4;
const ROWS_PER_CARD_FOCUS = 6;

interface ThemeTokens {
  root: string;
  header: string;
  card: string;
  subCard: string;
  emptySlot: string;
  divider: string;
  trackBg: string;
  heading: string;
  body: string;
  muted: string;
  pill: string;
  segmentedWrap: string;
  ticker: string;
  emeraldText: string;
  emeraldBadge: string;
  amberText: string;
  amberBadge: string;
  skyText: string;
  skyBadge: string;
  violetText: string;
  violetBadge: string;
  roseText: string;
  roseBadge: string;
  redBadge: string;
}

function getThemeTokens(darkMode: boolean): ThemeTokens {
  if (darkMode) {
    return {
      root: 'bg-[#060b16] text-slate-100',
      header: 'bg-[#0b1324] border-slate-800',
      card: 'bg-[#0d172a] border-slate-800 shadow-lg shadow-black/20',
      subCard: 'bg-[#132038] border-slate-700/70',
      emptySlot: 'bg-[#0f1a2e]/50 border-slate-800/70',
      divider: 'border-slate-800',
      trackBg: 'bg-slate-900',
      heading: 'text-white',
      body: 'text-slate-200',
      muted: 'text-slate-400',
      pill: 'bg-slate-800/90 border-slate-700 text-slate-200 hover:bg-slate-700',
      segmentedWrap: 'bg-slate-900 border-slate-800',
      ticker: 'bg-[#091020] border-slate-800',
      emeraldText: 'text-emerald-400',
      emeraldBadge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      amberText: 'text-amber-400',
      amberBadge: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
      skyText: 'text-sky-400',
      skyBadge: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
      violetText: 'text-violet-400',
      violetBadge: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
      roseText: 'text-rose-400',
      roseBadge: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
      redBadge: 'bg-[#ff2301]/15 text-[#ff2301] border-[#ff2301]/30',
    };
  }

  return {
    root: 'bg-slate-100/90 text-slate-900',
    header: 'bg-white border-slate-200/90 shadow-2xs',
    card: 'bg-white border-slate-200/90 shadow-2xs',
    subCard: 'bg-slate-50/90 border-slate-200/80',
    emptySlot: 'bg-slate-50/45 border-slate-200/50',
    divider: 'border-slate-200',
    trackBg: 'bg-slate-200/80',
    heading: 'text-slate-900',
    body: 'text-slate-700',
    muted: 'text-slate-500',
    pill: 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50',
    segmentedWrap: 'bg-slate-100 border-slate-200',
    ticker: 'bg-white border-slate-200',
    emeraldText: 'text-emerald-600',
    emeraldBadge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amberText: 'text-amber-600',
    amberBadge: 'bg-amber-50 text-amber-700 border-amber-200',
    skyText: 'text-sky-600',
    skyBadge: 'bg-sky-50 text-sky-700 border-sky-200',
    violetText: 'text-violet-600',
    violetBadge: 'bg-violet-50 text-violet-700 border-violet-200',
    roseText: 'text-rose-600',
    roseBadge: 'bg-rose-50 text-rose-700 border-rose-200',
    redBadge: 'bg-red-50 text-[#ff2301] border-red-200',
  };
}

function formatCompactMoney(amount: number, hideMoney: boolean): string {
  if (hideMoney) return '•••';
  if (!Number.isFinite(amount) || amount === 0) return '฿0';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) return `฿${(amount / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `฿${(amount / 1_000).toFixed(0)}K`;
  return `฿${Math.round(amount).toLocaleString('th-TH')}`;
}

function formatShortTimeBkk(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortDateBkk(iso?: string | null): string {
  if (!iso) return 'ไม่ระบุวัน';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'ไม่ระบุวัน';
  return d.toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
  });
}

export default function ProjectsTvClient({
  initialData,
}: {
  initialData: ProjectsTvBoardData;
}) {
  const [data, setData] = useState<ProjectsTvBoardData>(initialData);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    initialData.selectedCategory || 'ALL'
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [hideMoney, setHideMoney] = useState<boolean>(!initialData.isManagerOrAdminView);
  const [autoCycleSlides, setAutoCycleSlides] = useState<boolean>(false);
  const [activeSlide, setActiveSlide] = useState<TvProjectSlide>('GRID_ALL');
  const [slideProgress, setSlideProgress] = useState<number>(0);

  const [teamTab, setTeamTab] = useState<TeamCardTab>('WORKLOAD');
  const [autoFlipTeamTab, setAutoFlipTeamTab] = useState<boolean>(true);
  const [deadlinePageIdx, setDeadlinePageIdx] = useState<number>(0);
  const [permitPageIdx, setPermitPageIdx] = useState<number>(0);
  const [teamPageIdx, setTeamPageIdx] = useState<number>(0);

  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [nowClock, setNowClock] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNowClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const refreshLiveBoard = useCallback(
    async (categoryOverride?: string) => {
      const targetCat = categoryOverride ?? selectedCategory;
      setIsRefreshing(true);
      try {
        const res = await getProjectsTvBoardData({ category: targetCat });
        if (res.success && res.data) {
          setData(res.data);
          setSyncError(false);
        } else {
          setSyncError(true);
        }
      } catch {
        setSyncError(true);
      } finally {
        setIsRefreshing(false);
      }
    },
    [selectedCategory]
  );

  useEffect(() => {
    const poll = setInterval(() => {
      refreshLiveBoard();
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(poll);
  }, [refreshLiveBoard]);

  useEffect(() => {
    if (!autoCycleSlides) {
      setSlideProgress(0);
      return;
    }
    const stepMs = 250;
    const increment = (stepMs / (SLIDE_DURATION_SEC * 1000)) * 100;
    const interval = setInterval(() => {
      setSlideProgress((prev) => {
        if (prev + increment >= 100) {
          setActiveSlide((cur) => {
            const idx = SLIDE_ORDER.indexOf(cur);
            return SLIDE_ORDER[(idx + 1) % SLIDE_ORDER.length];
          });
          return 0;
        }
        return prev + increment;
      });
    }, stepMs);
    return () => clearInterval(interval);
  }, [autoCycleSlides]);

  useEffect(() => {
    const pager = setInterval(() => {
      setDeadlinePageIdx((prev) => {
        const pages = Math.max(
          1,
          Math.ceil(data.deadlineItems.length / ROWS_PER_CARD_GRID)
        );
        return (prev + 1) % pages;
      });
      setPermitPageIdx((prev) => {
        const pages = Math.max(
          1,
          Math.ceil(data.peaPermitItems.length / ROWS_PER_CARD_GRID)
        );
        return (prev + 1) % pages;
      });
      if (autoFlipTeamTab && data.siteActivities.length > 0) {
        setTeamTab((prev) => (prev === 'WORKLOAD' ? 'SITE' : 'WORKLOAD'));
        setTeamPageIdx(0);
      }
    }, 11_000);
    return () => clearInterval(pager);
  }, [
    autoFlipTeamTab,
    data.deadlineItems.length,
    data.peaPermitItems.length,
    data.siteActivities.length,
  ]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen permission errors
    }
  };

  const handleCategoryChange = async (nextCat: string) => {
    setSelectedCategory(nextCat);
    setDeadlinePageIdx(0);
    setPermitPageIdx(0);
    setTeamPageIdx(0);
    await refreshLiveBoard(nextCat);
  };

  const clockTimeStr = useMemo(
    () =>
      nowClock.toLocaleTimeString('th-TH', {
        timeZone: 'Asia/Bangkok',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [nowClock]
  );

  const clockDateStr = useMemo(
    () =>
      nowClock.toLocaleDateString('th-TH', {
        timeZone: 'Asia/Bangkok',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [nowClock]
  );

  const pagedDeadlines = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(data.deadlineItems.length / ROWS_PER_CARD_GRID)
    );
    const safeIdx = deadlinePageIdx % totalPages;
    return {
      items: data.deadlineItems.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.deadlineItems, deadlinePageIdx]);

  const pagedPermits = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(data.peaPermitItems.length / ROWS_PER_CARD_GRID)
    );
    const safeIdx = permitPageIdx % totalPages;
    return {
      items: data.peaPermitItems.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.peaPermitItems, permitPageIdx]);

  const activeTeamLen =
    teamTab === 'WORKLOAD' ? data.teamWorkload.length : data.siteActivities.length;
  const teamTotalPages = Math.max(1, Math.ceil(activeTeamLen / ROWS_PER_CARD_GRID));
  const safeTeamPageIdx = teamPageIdx % teamTotalPages;

  const maxStageMetric = useMemo(
    () => Math.max(1, ...data.lifecycleStages.map((s) => s.count)),
    [data.lifecycleStages]
  );

  const ui = useMemo(() => getThemeTokens(darkMode), [darkMode]);

  const avgProgClamped = Math.min(100, Math.max(0, data.healthSummary.avgActiveProgressPct));
  const ringCircumference = 2 * Math.PI * 46;
  const ringStrokeOffset =
    ringCircumference - (avgProgClamped / 100) * ringCircumference;

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-hidden flex flex-col select-none transition-colors duration-300 ${ui.root}`}
    >
      {/* ── 1. SYMMETRICAL TOP COMMAND HEADER ── */}
      <header
        className={`border-b px-4 lg:px-6 py-2.5 shrink-0 relative w-full max-w-full overflow-hidden ${ui.header}`}
      >
        <div className="grid grid-cols-1 xl:grid-cols-12 items-center gap-3">
          {/* Left (4 cols): Back + Brand + Board Title */}
          <div className="xl:col-span-4 flex items-center gap-3 min-w-0">
            <Link
              href="/tv-views"
              title="กลับหน้าศูนย์รวมบอร์ดทีวี"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition shrink-0 ${ui.pill}`}
            >
              <ArrowLeft size={16} />
            </Link>

            <div className="w-9 h-9 rounded-xl bg-[#ff2301] text-white flex items-center justify-center shadow-sm shrink-0">
              <Tv size={18} />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className={`text-sm lg:text-base font-black truncate ${ui.heading}`}>
                  บอร์ดทีวีโปรเจค &amp; วิศวกรรมโซลาร์
                </h1>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${ui.emeraldBadge}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>LIVE</span>
                </span>
                {syncError && (
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${ui.amberBadge}`}
                  >
                    ออฟไลน์ชั่วคราว
                  </span>
                )}
              </div>
              <div className={`text-[11px] flex items-center gap-1.5 truncate ${ui.muted}`}>
                <span>{data.monthLabelTh}</span>
                <span>•</span>
                <span className="font-bold text-[#ff2301] truncate">{data.scopeLabel}</span>
                <span>•</span>
                <span className="shrink-0">อัปเดต {formatShortTimeBkk(data.generatedAtIso)} น.</span>
              </div>
            </div>
          </div>

          {/* Center (5 cols): Category Selector + Slide Switcher + Auto-Cycle */}
          <div className="xl:col-span-5 flex flex-wrap xl:flex-nowrap items-center xl:justify-center gap-1.5 min-w-0">
            {data.availableCategories.length > 0 && (
              <div className="flex items-center gap-1 shrink-0">
                <Filter size={13} className="text-[#ff2301] shrink-0" />
                <select
                  value={selectedCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className={`h-8 max-w-[150px] px-2 rounded-xl border text-xs font-bold truncate outline-none cursor-pointer ${ui.pill}`}
                >
                  <option value="ALL">ทุกหมวดโครงการ</option>
                  {data.availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
              {(
                [
                  { id: 'GRID_ALL', label: 'ครบ 5 หมวด' },
                  { id: 'FOCUS_EXECUTION', label: 'ขั้นตอน & ส่งมอบ' },
                  { id: 'FOCUS_PERMIT_TEAM', label: 'ขออนุญาต PEA & ทีม' },
                ] as { id: TvProjectSlide; label: string }[]
              ).map((tab) => {
                const active = activeSlide === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveSlide(tab.id);
                      setSlideProgress(0);
                    }}
                    className={`h-7 px-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#ff2301] text-white shadow-2xs'
                        : `${ui.muted} hover:opacity-90`
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setAutoCycleSlides((v) => !v)}
              title="เล่นสลับสไลด์อัตโนมัติทุก 22 วินาที"
              className={`h-8 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                autoCycleSlides ? ui.redBadge : ui.pill
              }`}
            >
              {autoCycleSlides ? <Pause size={13} /> : <Play size={13} />}
              <span className="hidden sm:inline">
                {autoCycleSlides ? 'สลับสไลด์' : 'วนสไลด์'}
              </span>
            </button>
          </div>

          {/* Right (3 cols): Action Controls + Live Clock */}
          <div className="xl:col-span-3 flex items-center xl:justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setHideMoney((v) => !v)}
              title="ซ่อนหรือแสดงมูลค่าสัญญาบนจอทีวี"
              className={`h-8 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer ${
                hideMoney ? ui.amberBadge : ui.pill
              }`}
            >
              {hideMoney ? <EyeOff size={13} /> : <Eye size={13} />}
              <span>{hideMoney ? 'ซ่อนยอด ฿' : 'แสดงยอด ฿'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title="สลับโทนสว่าง / โทนมืด"
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition cursor-pointer ${ui.pill}`}
            >
              {darkMode ? <Sun size={14} /> : <Moon size={14} />}
            </button>

            <button
              type="button"
              onClick={() => refreshLiveBoard()}
              disabled={isRefreshing}
              title="ดึงข้อมูลสดทันที"
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition cursor-pointer ${ui.pill}`}
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin text-[#ff2301]' : ''} />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="ขยายเต็มจอโทรทัศน์ (Fullscreen)"
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition cursor-pointer ${ui.pill}`}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>

            <div className={`pl-2.5 ml-1 border-l text-right hidden sm:block shrink-0 ${ui.divider}`}>
              <div className={`text-base font-black font-mono leading-none tabular-nums ${ui.heading}`}>
                {clockTimeStr}
              </div>
              <div className={`text-[10px] font-semibold mt-0.5 ${ui.muted}`}>{clockDateStr}</div>
            </div>
          </div>
        </div>

        {autoCycleSlides && (
          <div className={`absolute left-0 right-0 bottom-0 h-0.5 overflow-hidden ${ui.trackBg}`}>
            <div
              className="h-full bg-[#ff2301] transition-all duration-200"
              style={{ width: `${slideProgress}%` }}
            />
          </div>
        )}
      </header>

      {/* ── 2. MAIN SYMMETRICAL STAGE ── */}
      <main className="flex-1 min-w-0 w-full max-w-[2400px] mx-auto p-3.5 lg:px-5 lg:py-3.5 flex flex-col gap-3.5 overflow-x-hidden">
        {/* ── ROW 0: 4 UNIFORM HEADLINE PULSE CARDS (74px Equal Height) ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch min-w-0">
          {/* Tile 1: Active Projects */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                โครงการกำลังดำเนินการ (ทั้งหมด {data.healthSummary.totalProjectsCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.healthSummary.activeProjectsCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>โครงการ</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.emeraldBadge}`}>
              {hideMoney
                ? `เสร็จแล้ว ${data.healthSummary.completedProjectsCount}`
                : formatCompactMoney(data.healthSummary.activePortfolioAmount, false)}
            </span>
          </div>

          {/* Tile 2: Deadlines & Overdue */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ใกล้ครบกำหนดส่งมอบ ≤ 30 วัน
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.healthSummary.dueSoonCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>โครงการ</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.healthSummary.overdueCount > 0 ? ui.roseBadge : ui.emeraldBadge
              }`}
            >
              {data.healthSummary.overdueCount > 0
                ? `เกินกำหนด ${data.healthSummary.overdueCount}`
                : 'ไม่มีงานเกินกำหนด'}
            </span>
          </div>

          {/* Tile 3: PEA / MEA Connection Permits */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ขออนุญาตขนานไฟ PEA / MEA (ยื่นระบบ {data.permitSummary.inPortalCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.permitSummary.totalTrackedCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>รายการติดตาม</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.permitSummary.pendingAdminReviewCount > 0
                  ? ui.redBadge
                  : ui.violetBadge
              }`}
            >
              {data.permitSummary.pendingAdminReviewCount > 0
                ? `รอตรวจ ${data.permitSummary.pendingAdminReviewCount}`
                : `อนุมัติแล้ว ${data.permitSummary.approvedConnectedCount}`}
            </span>
          </div>

          {/* Tile 4: Site Tasks & Daily Logs */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                คิวเข้าหน้างานวันนี้ (Daily Log เดือนนี้ {data.sitePulse.dailyLogsThisMonthCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.sitePulse.siteTasksTodayCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ไซต์วันนี้</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.skyBadge}`}>
              นัดล่วงหน้า {data.sitePulse.upcomingSiteTasksCount}
            </span>
          </div>
        </div>

        {/* =================================================================== */}
        {/* SLIDE 1: ALL 5 SECTIONS IN SYMMETRICAL 12-COL BENTO GRID            */}
        {/* =================================================================== */}
        {activeSlide === 'GRID_ALL' && (
          <div className="flex-1 min-w-0 flex flex-col gap-3.5">
            {/* MIDDLE ROW: [4 cols Overall Progress Health] + [8 cols 5-Stage Project Lifecycle] */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch min-w-0">
              {/* 1. สุขภาพและความคืบหน้าโครงการ */}
              <section
                className={`lg:col-span-4 min-w-0 overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3.5 h-full ${ui.card}`}
              >
                <div className="flex items-center justify-between gap-2 min-h-[40px]">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.redBadge}`}>
                      <ShieldCheck size={17} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className={`text-sm font-black truncate ${ui.heading}`}>
                        ความคืบหน้าโครงการเฉลี่ย
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        จากโครงการที่กำลังดำเนินการ {data.healthSummary.activeProjectsCount} โครงการ
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-black shrink-0 ${
                      data.healthSummary.overdueCount === 0 ? ui.emeraldBadge : ui.amberBadge
                    }`}
                  >
                    {data.healthSummary.overdueCount === 0 ? 'ตรงตามแผน' : 'มีงานเร่งรัด'}
                  </span>
                </div>

                {/* Symmetrical Center: Ring Gauge + 2 Equal Metric Boxes */}
                <div className="grid grid-cols-12 items-center gap-3 my-auto min-w-0">
                  <div className="col-span-5 flex items-center justify-center">
                    <div className="relative w-28 h-28 flex items-center justify-center">
                      <svg className="w-full h-full -rotate-90" viewBox="0 0 108 108">
                        <circle
                          cx="54"
                          cy="54"
                          r="46"
                          fill="none"
                          stroke={darkMode ? '#1e293b' : '#e2e8f0'}
                          strokeWidth="10"
                        />
                        <circle
                          cx="54"
                          cy="54"
                          r="46"
                          fill="none"
                          stroke={avgProgClamped >= 75 ? '#10b981' : '#ff2301'}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringStrokeOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className={`text-xl font-black font-mono tabular-nums leading-none ${ui.heading}`}>
                          {avgProgClamped}%
                        </span>
                        <span className={`text-[10px] font-bold mt-1 ${ui.muted}`}>คืบหน้าเฉลี่ย</span>
                      </div>
                    </div>
                  </div>

                  <div className="col-span-7 min-w-0 grid grid-cols-1 grid-rows-2 gap-2">
                    <div className={`min-w-0 overflow-hidden p-2.5 rounded-xl border flex flex-col justify-center ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={`font-semibold ${ui.muted}`}>ตามแผนปกติ</span>
                        <span className={`font-mono font-bold ${ui.emeraldText}`}>
                          {data.healthSummary.onTrackActiveCount} โครงการ
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        ส่งมอบเดือนนี้ {data.healthSummary.completedThisMonthCount} งาน
                      </div>
                    </div>

                    <div className={`min-w-0 overflow-hidden p-2.5 rounded-xl border flex flex-col justify-center ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={`font-semibold ${ui.muted}`}>ต้องเร่งรัด / เกินกำหนด</span>
                        <span className={`font-mono font-bold ${ui.roseText}`}>
                          {data.healthSummary.overdueCount} โครงการ
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        ใกล้ครบกำหนด {data.healthSummary.dueSoonCount} งาน
                      </div>
                    </div>
                  </div>
                </div>

                {/* Matched Bottom Progress Footer */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={`font-semibold ${ui.muted}`}>
                      อัตราส่งมอบเสร็จสะสม ({data.healthSummary.completedProjectsCount}/{data.healthSummary.totalProjectsCount})
                    </span>
                    <span className={`font-mono font-bold ${ui.body}`}>
                      {data.healthSummary.completionRatePct}% สำเร็จแล้ว
                    </span>
                  </div>
                  <div className={`w-full h-2 rounded-full overflow-hidden ${ui.trackBg}`}>
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${data.healthSummary.completionRatePct}%` }}
                    />
                  </div>
                </div>
              </section>

              {/* 2. โครงการแยกตามขั้นตอน (5 Lifecycle Stage Pillars) */}
              <section
                className={`lg:col-span-8 min-w-0 overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3.5 h-full ${ui.card}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 min-h-[40px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.skyBadge}`}>
                      <Layers size={17} />
                    </div>
                    <div className="min-w-0">
                      <h2 className={`text-sm font-black truncate ${ui.heading}`}>
                        สถานะโครงการแยกตามขั้นตอน (Project Lifecycle)
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        รวมทั้งหมด {data.healthSummary.totalProjectsCount} โครงการ • กำลังติดตั้งและทดสอบ{' '}
                        {data.healthSummary.activeProjectsCount} โครงการ
                      </p>
                    </div>
                  </div>

                  <span className={`px-3 py-1 rounded-xl border text-[11px] font-bold ${ui.subCard}`}>
                    ขนานไฟสำเร็จ:{' '}
                    <strong className={`font-mono ${ui.emeraldText}`}>
                      {data.permitSummary.approvedConnectedCount}
                    </strong>{' '}
                    โครงการ
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 flex-1 items-stretch min-w-0">
                  {data.lifecycleStages.map((st) => (
                    <ProjectStagePillar
                      key={st.id}
                      stage={st}
                      maxCount={maxStageMetric}
                      hideMoney={hideMoney}
                      ui={ui}
                    />
                  ))}
                </div>
              </section>
            </div>

            {/* BOTTOM ROW: 3 IDENTICAL-WIDTH, IDENTICAL-HEIGHT 4-ROW CARDS */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch flex-1 min-w-0">
              <DeadlinesFeedCard
                items={pagedDeadlines.items}
                page={pagedDeadlines.page}
                totalPages={pagedDeadlines.totalPages}
                totalActiveCount={data.deadlineItems.length}
                overdueCount={data.healthSummary.overdueCount}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setDeadlinePageIdx}
                hideMoney={hideMoney}
                ui={ui}
                className="lg:col-span-4"
              />

              <PeaPermitTrackerCard
                items={pagedPermits.items}
                page={pagedPermits.page}
                totalPages={pagedPermits.totalPages}
                permitSummary={data.permitSummary}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setPermitPageIdx}
                ui={ui}
                className="lg:col-span-4"
              />

              <TeamAndSiteCard
                teamWorkload={data.teamWorkload}
                siteActivities={data.siteActivities}
                activeTab={teamTab}
                onSelectTab={(t) => {
                  setTeamTab(t);
                  setTeamPageIdx(0);
                  setAutoFlipTeamTab(false);
                }}
                pageIdx={safeTeamPageIdx}
                totalPages={teamTotalPages}
                onSelectPage={setTeamPageIdx}
                rowSlots={ROWS_PER_CARD_GRID}
                hideMoney={hideMoney}
                darkMode={darkMode}
                ui={ui}
                className="lg:col-span-4"
              />
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* SLIDE 2: FOCUS ON LIFECYCLE STAGES & UPCOMING DEADLINES             */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_EXECUTION' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch flex-1 min-w-0">
            <section
              className={`lg:col-span-7 min-w-0 overflow-hidden rounded-2xl border p-5 flex flex-col justify-between gap-4 h-full ${ui.card}`}
            >
              <div className="flex items-center justify-between min-h-[40px]">
                <div className="flex items-center gap-2.5">
                  <div className={`w-9 h-9 rounded-xl border flex items-center justify-center ${ui.skyBadge}`}>
                    <TrendingUp size={18} />
                  </div>
                  <div>
                    <h2 className={`text-base font-black ${ui.heading}`}>
                      เจาะลึกขั้นตอนการดำเนินโครงการ
                    </h2>
                    <p className={`text-xs ${ui.muted}`}>
                      กำลังดำเนินการ {data.healthSummary.activeProjectsCount} โครงการ • ความคืบหน้าเฉลี่ย{' '}
                      {data.healthSummary.avgActiveProgressPct}%
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 flex-1 items-stretch min-w-0">
                {data.lifecycleStages.map((st) => (
                  <ProjectStagePillar
                    key={st.id}
                    stage={st}
                    maxCount={maxStageMetric}
                    hideMoney={hideMoney}
                    ui={ui}
                  />
                ))}
              </div>
            </section>

            <DeadlinesFeedCard
              items={data.deadlineItems.slice(0, ROWS_PER_CARD_FOCUS)}
              page={1}
              totalPages={1}
              totalActiveCount={data.deadlineItems.length}
              overdueCount={data.healthSummary.overdueCount}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={setDeadlinePageIdx}
              hideMoney={hideMoney}
              ui={ui}
              className="lg:col-span-5"
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* SLIDE 3: FOCUS ON PEA/MEA PERMITS + PM WORKLOAD + SITE SCHEDULE     */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_PERMIT_TEAM' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch flex-1 min-w-0">
            <PeaPermitTrackerCard
              items={data.peaPermitItems.slice(0, ROWS_PER_CARD_FOCUS)}
              page={1}
              totalPages={1}
              permitSummary={data.permitSummary}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={setPermitPageIdx}
              ui={ui}
              className="lg:col-span-4"
            />

            <TeamAndSiteCard
              teamWorkload={data.teamWorkload}
              siteActivities={data.siteActivities}
              activeTab="WORKLOAD"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              hideMoney={hideMoney}
              darkMode={darkMode}
              ui={ui}
              lockedTitle="ภาระงานทีม PM & วิศวกรโครงการ"
              className="lg:col-span-4"
            />

            <TeamAndSiteCard
              teamWorkload={data.teamWorkload}
              siteActivities={data.siteActivities}
              activeTab="SITE"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              hideMoney={hideMoney}
              darkMode={darkMode}
              ui={ui}
              lockedTitle="ตารางเข้าหน้างาน & Daily Log ล่าสุด"
              className="lg:col-span-4"
            />
          </div>
        )}
      </main>

      {/* ── 3. SYMMETRICAL BOTTOM LIVE ACTIVITY TICKER ── */}
      <footer
        className={`border-t px-4 lg:px-6 py-2 shrink-0 flex items-center gap-3 overflow-hidden ${ui.ticker}`}
      >
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#ff2301] text-white text-[11px] font-black shrink-0">
          <Zap size={12} />
          <span>อัปเดตโครงการสด</span>
        </span>

        <div className="flex-1 overflow-x-auto no-scrollbar min-w-0">
          <div className="flex items-center gap-6 whitespace-nowrap text-xs">
            {data.tickerEvents.length === 0 ? (
              <span className={ui.muted}>
                กำลังติดตามความคืบหน้าโครงการ กำหนดส่งมอบ และสถานะขออนุญาตการไฟฟ้าแบบเรียลไทม์...
              </span>
            ) : (
              data.tickerEvents.map((ev) => {
                const badgeStyle =
                  ev.category === 'COMPLETED'
                    ? ui.emeraldBadge
                    : ev.category === 'PERMIT'
                    ? ui.redBadge
                    : ev.category === 'DEADLINE'
                    ? ui.amberBadge
                    : ui.skyBadge;
                return (
                  <div key={ev.id} className="inline-flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${badgeStyle}`}>
                      {ev.badge}
                    </span>
                    <span className={`font-semibold ${ui.body}`}>{ev.text}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 1: PROJECT LIFECYCLE STAGE PILLAR                            */
/* ────────────────────────────────────────────────────────────────────────── */
function ProjectStagePillar({
  stage,
  maxCount,
  hideMoney,
  ui,
}: {
  stage: TvProjectStageItem;
  maxCount: number;
  hideMoney: boolean;
  ui: ThemeTokens;
}) {
  const fillPct = Math.max(8, Math.min(100, Math.round((stage.count / maxCount) * 100)));

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 h-full ${ui.subCard}`}
      style={{ borderTopWidth: '3px', borderTopColor: stage.colorHex }}
    >
      <div>
        <div className="flex items-center justify-between gap-1">
          <span className={`text-xs font-black truncate ${ui.heading}`}>{stage.label}</span>
          <span
            className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0"
            style={{
              backgroundColor: `${stage.colorHex}1f`,
              color: stage.colorHex,
            }}
          >
            {stage.sharePercent}%
          </span>
        </div>
        <span className={`text-[10px] block truncate mt-0.5 ${ui.muted}`}>{stage.subLabel}</span>
      </div>

      <div className="my-auto py-1">
        <div className="flex items-baseline gap-1.5">
          <span className={`text-2xl lg:text-3xl font-black font-mono tabular-nums leading-none ${ui.heading}`}>
            {stage.count}
          </span>
          <span className={`text-xs font-bold ${ui.muted}`}>โครงการ</span>
        </div>
        <div
          className="text-xs font-black font-mono tabular-nums mt-1 truncate"
          style={{ color: stage.colorHex }}
        >
          {hideMoney
            ? `สัดส่วน ${stage.sharePercent}% ของทั้งหมด`
            : formatCompactMoney(stage.amount, false)}
        </div>
      </div>

      <div className={`w-full h-2 rounded-full overflow-hidden ${ui.trackBg}`}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${fillPct}%`, backgroundColor: stage.colorHex }}
        />
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 2: DEADLINES & INSTALLMENT HANDOVER QUEUE CARD               */
/* ────────────────────────────────────────────────────────────────────────── */
function DeadlinesFeedCard({
  items,
  page,
  totalPages,
  totalActiveCount,
  overdueCount,
  rowSlots,
  onSelectPage,
  hideMoney,
  ui,
  className = '',
}: {
  items: TvProjectDeadlineItem[];
  page: number;
  totalPages: number;
  totalActiveCount: number;
  overdueCount: number;
  rowSlots: number;
  onSelectPage: (idx: number) => void;
  hideMoney: boolean;
  ui: ThemeTokens;
  className?: string;
}) {
  const emptyCount = Math.max(0, rowSlots - items.length);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.amberBadge}`}>
            <CalendarClock size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              กำหนดส่งมอบ &amp; งวดงานโครงการ
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              เรียงลำดับตามความเร่งด่วนของกำหนดส่งมอบ ({totalActiveCount} โครงการ)
            </p>
          </div>
        </div>

        <span
          className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${
            overdueCount > 0 ? ui.roseBadge : ui.amberBadge
          }`}
        >
          {overdueCount > 0 ? `เกินกำหนด ${overdueCount}` : 'ตามแผน'}
        </span>
      </div>

      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {items.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <CheckCircle2 size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ไม่มีโครงการที่ค้างส่งมอบในขณะนี้
            </p>
          </div>
        ) : (
          <>
            {items.map((item) => {
              const pmLabel = item.managerNickname
                ? `${item.managerName} (${item.managerNickname})`
                : item.managerName;
              const isOverdue = item.daysRemaining !== null && item.daysRemaining < 0;
              const isUrgent =
                item.daysRemaining !== null &&
                item.daysRemaining >= 0 &&
                item.daysRemaining <= 14;

              const dueBadgeCls = isOverdue
                ? ui.roseBadge
                : isUrgent
                ? ui.amberBadge
                : ui.skyBadge;

              const dueText =
                item.daysRemaining === null
                  ? `คืบหน้า ${item.progressPct}%`
                  : item.daysRemaining < 0
                  ? `เกิน ${Math.abs(item.daysRemaining)} วัน`
                  : item.daysRemaining === 0
                  ? 'ส่งมอบวันนี้!'
                  : `อีก ${item.daysRemaining} วัน`;

              return (
                <div
                  key={item.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.amberBadge}`}>
                        {item.projectNumber}
                      </span>
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {item.clientName !== '-' ? item.clientName : item.name}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="truncate min-w-0 flex-1">{item.name}</span>
                      <span className="shrink-0">•</span>
                      <span className="font-semibold shrink-0 max-w-[130px] truncate">{pmLabel}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${dueBadgeCls}`}>
                      {dueText}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {hideMoney
                        ? `${item.progressPct}% • ${formatShortDateBkk(item.dueDateIso)}`
                        : `${item.progressPct}% • ${formatCompactMoney(item.amount, false)}`}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-dl-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      <CardPagerFooter
        page={page}
        totalPages={totalPages}
        accentClass="bg-amber-500"
        onSelectPage={onSelectPage}
        rightHint={`กำลังติดตาม ${totalActiveCount} โครงการ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 3: PEA / MEA CONNECTION PERMIT TRACKER CARD                  */
/* ────────────────────────────────────────────────────────────────────────── */
function PeaPermitTrackerCard({
  items,
  page,
  totalPages,
  permitSummary,
  rowSlots,
  onSelectPage,
  ui,
  className = '',
}: {
  items: TvPeaPermitBoardItem[];
  page: number;
  totalPages: number;
  permitSummary: ProjectsTvBoardData['permitSummary'];
  rowSlots: number;
  onSelectPage: (idx: number) => void;
  ui: ThemeTokens;
  className?: string;
}) {
  const emptyCount = Math.max(0, rowSlots - items.length);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.redBadge}`}>
            <Zap size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              ขออนุญาตขนานไฟ PEA / MEA
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              ยื่นระบบ {permitSummary.inPortalCount} • ขนานไฟสำเร็จ{' '}
              {permitSummary.approvedConnectedCount}
            </p>
          </div>
        </div>

        <span className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${ui.redBadge}`}>
          <span>รอตรวจ {permitSummary.pendingAdminReviewCount}</span>
        </span>
      </div>

      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {items.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <Zap size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ยังไม่มีรายการยื่นขออนุญาตขนานไฟฟ้าในหมวดที่เลือก
            </p>
          </div>
        ) : (
          <>
            {items.map((item) => {
              const toneCls =
                item.statusTone === 'emerald'
                  ? ui.emeraldBadge
                  : item.statusTone === 'violet'
                  ? ui.violetBadge
                  : item.statusTone === 'sky'
                  ? ui.skyBadge
                  : item.statusTone === 'rose'
                  ? ui.roseBadge
                  : ui.amberBadge;

              return (
                <div
                  key={item.projectId}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.redBadge}`}>
                        {item.projectNumber}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-black shrink-0 ${ui.pill}`}>
                        {item.authority} ({item.portalName})
                      </span>
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {item.clientName}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="font-semibold shrink-0">{item.docsProgressLabel}</span>
                      <span className="shrink-0">•</span>
                      <span className="font-mono font-semibold shrink-0">{item.capacityLabel}</span>
                      <span className="shrink-0">•</span>
                      <span className="truncate min-w-0 flex-1">{item.projectName}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                      {item.statusShortLabel}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      อัปเดต {formatShortDateBkk(item.updatedAtIso)}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-pea-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      <CardPagerFooter
        page={page}
        totalPages={totalPages}
        accentClass="bg-[#ff2301]"
        onSelectPage={onSelectPage}
        rightHint={`ติดตามรวม ${permitSummary.totalTrackedCount} โครงการ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 4: PM / ENGINEER WORKLOAD & SITE ACTIVITIES CARD             */
/* ────────────────────────────────────────────────────────────────────────── */
function TeamAndSiteCard({
  teamWorkload,
  siteActivities,
  activeTab,
  onSelectTab,
  pageIdx,
  totalPages,
  onSelectPage,
  rowSlots,
  hideMoney,
  darkMode,
  ui,
  lockedTitle,
  className = '',
}: {
  teamWorkload: TvProjectTeamWorkloadEntry[];
  siteActivities: TvProjectSiteActivityItem[];
  activeTab: TeamCardTab;
  onSelectTab: (tab: TeamCardTab) => void;
  pageIdx: number;
  totalPages: number;
  onSelectPage: (idx: number) => void;
  rowSlots: number;
  hideMoney: boolean;
  darkMode: boolean;
  ui: ThemeTokens;
  lockedTitle?: string;
  className?: string;
}) {
  const rankBadgeStyle = (rank: number) => {
    if (rank === 1) return 'bg-amber-400 text-slate-950 font-black';
    if (rank === 2) return 'bg-slate-300 text-slate-900 font-black';
    if (rank === 3) return 'bg-amber-700 text-white font-black';
    return darkMode
      ? 'bg-slate-800 text-slate-300 font-bold'
      : 'bg-slate-200 text-slate-700 font-bold';
  };

  const workloadSlice = teamWorkload.slice(
    pageIdx * rowSlots,
    (pageIdx + 1) * rowSlots
  );
  const siteSlice = siteActivities.slice(
    pageIdx * rowSlots,
    (pageIdx + 1) * rowSlots
  );
  const currentLen = activeTab === 'WORKLOAD' ? workloadSlice.length : siteSlice.length;
  const emptyCount = Math.max(0, rowSlots - currentLen);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.emeraldBadge}`}>
            <HardHat size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              {lockedTitle || 'ภาระงานทีมโปรเจค & ไซต์งาน'}
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              {activeTab === 'WORKLOAD'
                ? 'เฉพาะพนักงาน PM / วิศวกร / แอดมินโครงการ'
                : 'ตารางเข้าพื้นที่ติดตั้ง & รายงาน Daily Log'}
            </p>
          </div>
        </div>

        {!lockedTitle && (
          <div className={`h-8 inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
            <button
              type="button"
              onClick={() => onSelectTab('WORKLOAD')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === 'WORKLOAD' ? 'bg-[#ff2301] text-white' : ui.muted
              }`}
            >
              ทีม PM/วิศวกร
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('SITE')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === 'SITE' ? 'bg-[#ff2301] text-white' : ui.muted
              }`}
            >
              เข้าไซต์งาน
            </button>
          </div>
        )}
      </div>

      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {activeTab === 'WORKLOAD' ? (
          workloadSlice.length === 0 ? (
            <div
              style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
              className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
            >
              <Users size={24} className={ui.muted} />
              <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
                ยังไม่มีข้อมูลผู้รับผิดชอบโครงการในหมวดที่เลือก
              </p>
            </div>
          ) : (
            <>
              {workloadSlice.map((row, idx) => {
                const rank = pageIdx * rowSlots + idx + 1;
                const barW = Math.min(100, Math.max(8, row.avgProgressPct));
                return (
                  <div
                    key={row.userId}
                    className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
                      <span
                        className={`w-6 h-6 rounded-lg text-xs font-mono flex items-center justify-center shrink-0 ${rankBadgeStyle(
                          rank
                        )}`}
                      >
                        {rank}
                      </span>

                      <div className={`w-7 h-7 rounded-full border text-xs font-black flex items-center justify-center shrink-0 ${ui.redBadge}`}>
                        {getPersonInitial(row.fullName)}
                      </div>

                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`text-xs font-black truncate min-w-0 ${ui.heading}`}>
                            {row.fullName}
                          </span>
                          {row.nickname && (
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-black shrink-0 ${ui.redBadge}`}>
                              {row.nickname}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1 min-w-0 overflow-hidden">
                          <div className={`w-20 h-1.5 rounded-full overflow-hidden shrink-0 ${ui.trackBg}`}>
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${barW}%` }}
                            />
                          </div>
                          <span className={`text-[10px] truncate min-w-0 ${ui.muted}`}>
                            เฉลี่ย {row.avgProgressPct}% • เสร็จแล้ว {row.completedProjectsCount}
                            {row.overdueProjectsCount > 0 ? ` • เร่ง ${row.overdueProjectsCount}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 pl-1">
                      <div className={`text-xs font-black font-mono tabular-nums ${ui.emeraldText}`}>
                        กำลังดูแล {row.activeProjectsCount}
                      </div>
                      <div className={`text-[10px] font-mono max-w-[100px] truncate ${ui.muted}`}>
                        {hideMoney
                          ? row.roleLabel
                          : formatCompactMoney(row.activePortfolioAmount, false)}
                      </div>
                    </div>
                  </div>
                );
              })}
              {Array.from({ length: emptyCount }).map((_, idx) => (
                <div
                  key={`empty-wl-${idx}`}
                  className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
                />
              ))}
            </>
          )
        ) : siteSlice.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <FolderKanban size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ยังไม่มีตารางเข้าพื้นที่ติดตั้งในสัปดาห์นี้
            </p>
          </div>
        ) : (
          <>
            {siteSlice.map((s) => {
              const badgeCls =
                s.statusTone === 'emerald'
                  ? ui.emeraldBadge
                  : s.statusTone === 'violet'
                  ? ui.violetBadge
                  : s.statusTone === 'amber'
                  ? ui.amberBadge
                  : ui.skyBadge;

              return (
                <div
                  key={s.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.skyBadge}`}>
                        {s.badgeCode}
                      </span>
                      {s.isToday && (
                        <span className="px-1.5 py-0.5 rounded bg-[#ff2301] text-white text-[10px] font-black shrink-0">
                          วันนี้
                        </span>
                      )}
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {s.projectName}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="truncate min-w-0 flex-1">{s.clientOrLocation}</span>
                      <span className="shrink-0">•</span>
                      <span className="font-semibold shrink-0 max-w-[130px] truncate">{s.teamLabel}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${badgeCls}`}>
                      {s.statusLabel}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {formatShortDateBkk(s.dateIso)}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-st-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      <CardPagerFooter
        page={pageIdx + 1}
        totalPages={totalPages}
        accentClass="bg-emerald-500"
        onSelectPage={onSelectPage}
        rightHint={
          activeTab === 'WORKLOAD'
            ? `ทีมดูแลโครงการ ${teamWorkload.length} ท่าน`
            : `กิจกรรมหน้างาน ${siteActivities.length} รายการ`
        }
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* UNIFORM CARD FOOTER                                                        */
/* ────────────────────────────────────────────────────────────────────────── */
function CardPagerFooter({
  page,
  totalPages,
  accentClass,
  onSelectPage,
  rightHint,
  ui,
}: {
  page: number;
  totalPages: number;
  accentClass: string;
  onSelectPage: (idx: number) => void;
  rightHint: string;
  ui: ThemeTokens;
}) {
  return (
    <div
      className={`pt-2 border-t flex items-center justify-between text-[11px] min-h-[24px] ${ui.divider}`}
    >
      <span className={`truncate ${ui.muted}`}>{rightHint}</span>

      {totalPages > 1 ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`font-mono ${ui.muted}`}>
            {page}/{totalPages}
          </span>
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSelectPage(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  page === i + 1 ? `w-5 ${accentClass}` : 'w-2 bg-slate-400/50'
                }`}
              />
            ))}
          </div>
        </div>
      ) : (
        <span className={`font-mono shrink-0 ${ui.muted}`}>หน้า 1/1</span>
      )}
    </div>
  );
}
