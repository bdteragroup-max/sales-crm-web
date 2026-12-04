'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Award,
  Building2,
  CalendarClock,
  Compass,
  Eye,
  EyeOff,
  FilePlus2,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  PhoneCall,
  Play,
  RefreshCw,
  Sun,
  Target,
  TrendingUp,
  Trophy,
  Tv,
  Zap,
} from 'lucide-react';
import { getPersonInitial } from '@/app/lib/presenceDepartments';
import { getSalesTvBoardData } from '@/app/actions/tvSalesBoard';
import type {
  SalesTvBoardData,
  TvPipelineStageItem,
  TvQuotationFeedItem,
  TvSalesLeaderboardEntry,
  TvSurveyQueueItem,
  TvTelesalesLeaderboardEntry,
} from '@/app/lib/tvSalesTypes';

type TvDisplaySlide = 'GRID_ALL' | 'FOCUS_PIPELINE' | 'FOCUS_TEAM_SURVEY';
type LeaderboardMode = 'SALES' | 'TELESALES';

const SLIDE_ORDER: TvDisplaySlide[] = ['GRID_ALL', 'FOCUS_PIPELINE', 'FOCUS_TEAM_SURVEY'];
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
    redBadge: 'bg-red-50 text-[#ff2301] border-red-200',
  };
}

function formatCompactMoney(amount: number, hideMoney: boolean): string {
  if (hideMoney) return '•••';
  if (!Number.isFinite(amount) || amount === 0) return '฿0';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) {
    return `฿${(amount / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 10_000) {
    return `฿${(amount / 1_000).toFixed(0)}K`;
  }
  return `฿${Math.round(amount).toLocaleString('th-TH')}`;
}

function formatMillionLabel(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0 ล้านบาท';
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toLocaleString('th-TH', {
      maximumFractionDigits: 2,
    })} ล้านบาท`;
  }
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
  if (!iso) return 'รอนัดวัน';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'รอนัดวัน';
  return d.toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
  });
}

function formatSurveyStatusLabel(
  status: string,
  estimationStatus?: string | null
): {
  label: string;
  tone: 'emerald' | 'amber' | 'sky' | 'violet';
} {
  if (status === 'Completed' || status === 'เสร็จสิ้น') {
    return { label: 'สำรวจเสร็จแล้ว', tone: 'emerald' };
  }
  if (
    estimationStatus === 'Pending' ||
    estimationStatus === 'Requested' ||
    status === 'Submitted'
  ) {
    return { label: 'รอประเมินราคา', tone: 'violet' };
  }
  if (status === 'In Progress') {
    return { label: 'กำลังสำรวจ', tone: 'sky' };
  }
  return { label: 'รอดำเนินการ', tone: 'amber' };
}

export default function SalesTvClient({
  initialData,
}: {
  initialData: SalesTvBoardData;
}) {
  const [data, setData] = useState<SalesTvBoardData>(initialData);
  const [selectedBranch, setSelectedBranch] = useState<string>(
    initialData.selectedBranch || 'ALL'
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [hideMoney, setHideMoney] = useState<boolean>(!initialData.isManagerView);
  const [autoCycleSlides, setAutoCycleSlides] = useState<boolean>(false);
  const [activeSlide, setActiveSlide] = useState<TvDisplaySlide>('GRID_ALL');
  const [slideProgress, setSlideProgress] = useState<number>(0);

  const [leaderboardTab, setLeaderboardTab] = useState<LeaderboardMode>('SALES');
  const [autoFlipLeaderboard, setAutoFlipLeaderboard] = useState<boolean>(true);
  const [quotePageIdx, setQuotePageIdx] = useState<number>(0);
  const [surveyPageIdx, setSurveyPageIdx] = useState<number>(0);
  const [leaderPageIdx, setLeaderPageIdx] = useState<number>(0);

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
    async (branchOverride?: string) => {
      const targetBranch = branchOverride ?? selectedBranch;
      setIsRefreshing(true);
      try {
        const res = await getSalesTvBoardData({ branch: targetBranch });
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
    [selectedBranch]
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
      setQuotePageIdx((prev) => {
        const pages = Math.max(
          1,
          Math.ceil(data.quotationsToday.items.length / ROWS_PER_CARD_GRID)
        );
        return (prev + 1) % pages;
      });
      setSurveyPageIdx((prev) => {
        const pages = Math.max(
          1,
          Math.ceil(data.surveyQueue.items.length / ROWS_PER_CARD_GRID)
        );
        return (prev + 1) % pages;
      });
      if (autoFlipLeaderboard && data.telesalesLeaderboard.length > 0) {
        setLeaderboardTab((prev) => (prev === 'SALES' ? 'TELESALES' : 'SALES'));
        setLeaderPageIdx(0);
      }
    }, 11_000);
    return () => clearInterval(pager);
  }, [
    autoFlipLeaderboard,
    data.quotationsToday.items.length,
    data.surveyQueue.items.length,
    data.telesalesLeaderboard.length,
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

  const handleBranchChange = async (nextBranch: string) => {
    setSelectedBranch(nextBranch);
    setQuotePageIdx(0);
    setSurveyPageIdx(0);
    setLeaderPageIdx(0);
    await refreshLiveBoard(nextBranch);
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

  const pagedQuotes = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(data.quotationsToday.items.length / ROWS_PER_CARD_GRID)
    );
    const safeIdx = quotePageIdx % totalPages;
    return {
      items: data.quotationsToday.items.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.quotationsToday.items, quotePageIdx]);

  const pagedSurveys = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(data.surveyQueue.items.length / ROWS_PER_CARD_GRID)
    );
    const safeIdx = surveyPageIdx % totalPages;
    return {
      items: data.surveyQueue.items.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.surveyQueue.items, surveyPageIdx]);

  const activeLeaderListLength =
    leaderboardTab === 'SALES'
      ? data.salesLeaderboard.length
      : data.telesalesLeaderboard.length;

  const leaderTotalPages = Math.max(
    1,
    Math.ceil(activeLeaderListLength / ROWS_PER_CARD_GRID)
  );
  const safeLeaderPageIdx = leaderPageIdx % leaderTotalPages;

  const maxStageMetric = useMemo(() => {
    if (hideMoney) {
      return Math.max(1, ...data.pipelineStages.map((s) => s.count));
    }
    return Math.max(
      1,
      ...data.pipelineStages.map((s) => (s.amount > 0 ? s.amount : s.count))
    );
  }, [data.pipelineStages, hideMoney]);

  const ui = useMemo(() => getThemeTokens(darkMode), [darkMode]);

  const pctClamped = Math.min(100, Math.max(0, data.targetSummary.achievementPercent));
  const projectedClamped = Math.min(100, Math.max(0, data.targetSummary.projectedPercent));
  const ringCircumference = 2 * Math.PI * 46;
  const ringStrokeOffset = ringCircumference - (pctClamped / 100) * ringCircumference;

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-hidden flex flex-col select-none transition-colors duration-300 ${ui.root}`}
    >
      {/* ── 1. SYMMETRICAL TOP COMMAND HEADER ── */}
      <header className={`border-b px-4 lg:px-6 py-2.5 shrink-0 relative w-full max-w-full overflow-hidden ${ui.header}`}>
        <div className="grid grid-cols-1 xl:grid-cols-12 items-center gap-3">
          {/* Left (4 cols): Back + Brand + Title */}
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
                  บอร์ดทีวีฝ่ายขาย &amp; เทเลเซลส์
                </h1>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${ui.emeraldBadge}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>LIVE</span>
                </span>
                {syncError && (
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${ui.amberBadge}`}>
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

          {/* Center (5 cols): Branch Selector + View Switcher + Auto-Slide */}
          <div className="xl:col-span-5 flex flex-wrap items-center xl:justify-center gap-2">
            {data.canSelectBranch && data.availableBranches.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Building2 size={14} className="text-[#ff2301] shrink-0" />
                <select
                  value={selectedBranch}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  className={`h-8 px-2.5 rounded-xl border text-xs font-bold outline-none cursor-pointer ${ui.pill}`}
                >
                  <option value="ALL">ทุกสาขาทั่วประเทศ</option>
                  {data.availableBranches.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={`inline-flex items-center p-0.5 rounded-xl border ${ui.segmentedWrap}`}>
              {(
                [
                  { id: 'GRID_ALL', label: 'ครบ 5 หมวด' },
                  { id: 'FOCUS_PIPELINE', label: 'ไปป์ไลน์ & ใบเสนอราคา' },
                  { id: 'FOCUS_TEAM_SURVEY', label: 'อันดับทีม & สำรวจ' },
                ] as { id: TvDisplaySlide; label: string }[]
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
                    className={`h-7 px-2.5 rounded-lg text-xs font-bold transition cursor-pointer ${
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
              className={`h-8 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer ${
                autoCycleSlides ? ui.redBadge : ui.pill
              }`}
            >
              {autoCycleSlides ? <Pause size={13} /> : <Play size={13} />}
              <span className="hidden sm:inline">
                {autoCycleSlides ? 'กำลังสลับสไลด์' : 'วนสไลด์'}
              </span>
            </button>
          </div>

          {/* Right (3 cols): Action Buttons + Live Clock */}
          <div className="xl:col-span-3 flex items-center xl:justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setHideMoney((v) => !v)}
              title="ซ่อนหรือแสดงตัวเลขยอดเงินบาทบนจอทีวี"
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
              className={`w-8 h-8 rounded-xl border flex items-center justify-center transition cursor-pointer ${ui.pill}`}
            >
              {darkMode ? <Sun size={14} /> : <Moon size={14} />}
            </button>

            <button
              type="button"
              onClick={() => refreshLiveBoard()}
              disabled={isRefreshing}
              title="ดึงข้อมูลสดทันที"
              className={`w-8 h-8 rounded-xl border flex items-center justify-center transition cursor-pointer ${ui.pill}`}
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin text-[#ff2301]' : ''} />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="ขยายเต็มจอโทรทัศน์ (Fullscreen)"
              className={`w-8 h-8 rounded-xl border flex items-center justify-center transition cursor-pointer ${ui.pill}`}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>

            <div className={`pl-2.5 ml-1 border-l text-right hidden sm:block ${ui.divider}`}>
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
        {/* ── ROW 0: 4 UNIFORM HEADLINE PULSE CARDS (100% Equal Width & Height) ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch min-w-0">
          {/* KPI Tile 1: ยอดปิดการขายเทียบเป้า 120M */}
          <div className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}>
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ปิดการขายเดือนนี้ {!hideMoney && `(เป้า ${formatMillionLabel(data.targetSummary.targetAmount)})`}
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {hideMoney
                  ? `${data.targetSummary.achievementPercent.toFixed(1)}% ของเป้า`
                  : formatCompactMoney(data.targetSummary.closedWonAmount, false)}
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.emeraldBadge}`}>
              {data.targetSummary.closedWonCount} ดีล
            </span>
          </div>

          {/* KPI Tile 2: ใบเสนอราคาออกใหม่วันนี้ */}
          <div className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}>
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ใบเสนอราคาออกใหม่วันนี้ (สะสมเดือนนี้ {data.quotationsToday.monthNewCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.quotationsToday.todayCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ฉบับวันนี้</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.redBadge}`}>
              {hideMoney
                ? `QT เดือนนี้ ${data.quotationsToday.monthNewCount}`
                : formatCompactMoney(data.quotationsToday.todayTotalAmount, false)}
            </span>
          </div>

          {/* KPI Tile 3: คิวสำรวจหน้างาน */}
          <div className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}>
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                คิวสำรวจหน้างาน (รอประเมิน {data.surveyQueue.waitingEstimationCount} งาน)
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.surveyQueue.pendingActiveCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>คิวกำลังเดิน</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.amberBadge}`}>
              นัดวันนี้ {data.surveyQueue.todayScheduledCount}
            </span>
          </div>

          {/* KPI Tile 4: ชีพจรเทเลเซลส์วันนี้ */}
          <div className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}>
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                เทเลเซลส์โทรวันนี้ (โทรกลับวันนี้ {data.telesalesPulse.callbacksToday} ราย)
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.telesalesPulse.callsToday}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>สาย</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.skyBadge}`}>
              สนใจ +{data.telesalesPulse.interestedToday}
            </span>
          </div>
        </div>

        {/* =================================================================== */}
        {/* SLIDE 1: ALL 5 SECTIONS IN SYMMETRICAL 12-COL BENTO GRID            */}
        {/* =================================================================== */}
        {activeSlide === 'GRID_ALL' && (
          <div className="flex-1 min-w-0 flex flex-col gap-3.5">
            {/* MIDDLE ROW: [4 cols Monthly Target] + [8 cols 5-Stage Pipeline] (Matched Height) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch min-w-0">
              {/* 1. เปอร์เซ็นต์เทียบเป้าเดือนนี้ */}
              <section
                className={`lg:col-span-4 min-w-0 overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3.5 h-full ${ui.card}`}
              >
                {/* Matched 40px Card Header */}
                <div className="flex items-center justify-between gap-2 min-h-[40px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.redBadge}`}>
                      <Target size={17} />
                    </div>
                    <div className="min-w-0">
                      <h2 className={`text-sm font-black truncate ${ui.heading}`}>
                        เปอร์เซ็นต์เทียบเป้าเดือนนี้
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        {!hideMoney
                          ? `เป้ายอดขาย ${formatMillionLabel(data.targetSummary.targetAmount)}`
                          : `ผ่านไป ${data.targetSummary.daysElapsedInMonth}/${data.targetSummary.daysTotalInMonth} วันของเดือน`}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-black shrink-0 ${
                      data.targetSummary.achievementPercent >= 100
                        ? ui.emeraldBadge
                        : data.targetSummary.achievementPercent >=
                          data.targetSummary.timeProgressPercent
                        ? ui.skyBadge
                        : ui.amberBadge
                    }`}
                  >
                    {data.targetSummary.achievementPercent >= 100
                      ? 'ทะลุเป้า!'
                      : data.targetSummary.achievementPercent >=
                        data.targetSummary.timeProgressPercent
                      ? 'ตามแผน'
                      : 'เร่งปิดดีล'}
                  </span>
                </div>

                {/* Symmetrical Center: Ring Gauge + 2 Equal Metric Boxes */}
                <div className="grid grid-cols-12 items-center gap-3 my-auto">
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
                          stroke={
                            data.targetSummary.achievementPercent >= 100
                              ? '#10b981'
                              : '#ff2301'
                          }
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringStrokeOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className={`text-xl font-black font-mono tabular-nums leading-none ${ui.heading}`}>
                          {data.targetSummary.achievementPercent.toFixed(1)}%
                        </span>
                        <span className={`text-[10px] font-bold mt-1 ${ui.muted}`}>เทียบเป้า</span>
                      </div>
                    </div>
                  </div>

                  <div className="col-span-7 min-w-0 grid grid-cols-1 grid-rows-2 gap-2">
                    <div className={`min-w-0 overflow-hidden p-2.5 rounded-xl border flex flex-col justify-center ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={`font-semibold ${ui.muted}`}>ยอดปิดแล้ว</span>
                        <span className={`font-mono font-bold ${ui.emeraldText}`}>
                          {data.targetSummary.closedWonCount} ดีล
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        {hideMoney
                          ? `${data.targetSummary.achievementPercent.toFixed(1)}% ของเป้าเดือน`
                          : formatCompactMoney(data.targetSummary.closedWonAmount, false)}
                      </div>
                    </div>

                    <div className={`min-w-0 overflow-hidden p-2.5 rounded-xl border flex flex-col justify-center ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={`font-semibold ${ui.muted}`}>จ่อปิด (รอ PO)</span>
                        <span className={`font-mono font-bold ${ui.violetText}`}>
                          {data.targetSummary.waitingPoCount} ดีล
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        {hideMoney
                          ? `คาดการณ์รวม ${projectedClamped.toFixed(1)}%`
                          : `${formatCompactMoney(data.targetSummary.waitingPoAmount, false)} (${projectedClamped.toFixed(1)}%)`}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Matched Bottom Progress Footer */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={`font-semibold ${ui.muted}`}>
                      ระยะเวลาเดือนนี้ ({data.targetSummary.daysElapsedInMonth}/{data.targetSummary.daysTotalInMonth} วัน)
                    </span>
                    <span className={`font-mono font-bold ${ui.body}`}>
                      {data.targetSummary.timeProgressPercent}% ของเดือน
                    </span>
                  </div>
                  <div className={`w-full h-2 rounded-full overflow-hidden ${ui.trackBg}`}>
                    <div
                      className="h-full rounded-full bg-slate-400 transition-all duration-500"
                      style={{ width: `${data.targetSummary.timeProgressPercent}%` }}
                    />
                  </div>
                </div>
              </section>

              {/* 2. Pipeline แยกตาม Stage */}
              <section
                className={`lg:col-span-8 min-w-0 overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3.5 h-full ${ui.card}`}
              >
                {/* Matched 40px Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 min-h-[40px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.skyBadge}`}>
                      <Layers size={17} />
                    </div>
                    <div className="min-w-0">
                      <h2 className={`text-sm font-black truncate ${ui.heading}`}>
                        Pipeline แยกตาม Stage (สถานะดีลปัจจุบัน)
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        ดีลกำลังเดินในท่อ {data.targetSummary.activePipelineCount} รายการ
                        {!hideMoney &&
                          ` • มูลค่ารวมในท่อ ${formatCompactMoney(
                            data.targetSummary.activePipelineAmount,
                            false
                          )}`}
                      </p>
                    </div>
                  </div>

                  <span className={`px-3 py-1 rounded-xl border text-[11px] font-bold ${ui.subCard}`}>
                    สายโทรเดือนนี้:{' '}
                    <strong className="font-mono text-[#ff2301]">
                      {data.telesalesPulse.callsMonth.toLocaleString('th-TH')}
                    </strong>{' '}
                    สาย ({data.telesalesPulse.callGoalPercent}%)
                  </span>
                </div>

                {/* 5 Symmetrical Stage Pillars */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 flex-1 items-stretch min-w-0">
                  {data.pipelineStages.map((st) => (
                    <PipelineStageCard
                      key={st.id}
                      stage={st}
                      maxMetric={maxStageMetric}
                      hideMoney={hideMoney}
                      ui={ui}
                    />
                  ))}
                </div>
              </section>
            </div>

            {/* BOTTOM ROW: 3 IDENTICAL-WIDTH, IDENTICAL-HEIGHT 4-ROW CARDS */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch flex-1 min-w-0">
              <QuotationsFeedCard
                quotationsToday={data.quotationsToday}
                paged={pagedQuotes}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setQuotePageIdx}
                hideMoney={hideMoney}
                ui={ui}
                className="lg:col-span-4"
              />

              <SurveyQueueCard
                surveyQueue={data.surveyQueue}
                paged={pagedSurveys}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setSurveyPageIdx}
                ui={ui}
                className="lg:col-span-4"
              />

              <TeamLeaderboardCard
                salesLeaderboard={data.salesLeaderboard}
                telesalesLeaderboard={data.telesalesLeaderboard}
                activeTab={leaderboardTab}
                onSelectTab={(t) => {
                  setLeaderboardTab(t);
                  setLeaderPageIdx(0);
                  setAutoFlipLeaderboard(false);
                }}
                pageIdx={safeLeaderPageIdx}
                totalPages={leaderTotalPages}
                onSelectPage={setLeaderPageIdx}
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
        {/* SLIDE 2: FOCUS ON PIPELINE BY STAGE + TODAY'S NEW QUOTATIONS        */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_PIPELINE' && (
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
                      เจาะลึก Pipeline แยกตาม Stage
                    </h2>
                    <p className={`text-xs ${ui.muted}`}>
                      รวมดีลกำลังติดตาม {data.targetSummary.activePipelineCount} ดีล • ปิดการขายเดือนนี้{' '}
                      {data.targetSummary.closedWonCount} ดีล ({data.targetSummary.achievementPercent}% ของเป้า)
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 flex-1 items-stretch">
                {data.pipelineStages.map((st) => (
                  <PipelineStageCard
                    key={st.id}
                    stage={st}
                    maxMetric={maxStageMetric}
                    hideMoney={hideMoney}
                    ui={ui}
                  />
                ))}
              </div>
            </section>

            <QuotationsFeedCard
              quotationsToday={data.quotationsToday}
              paged={{
                items: data.quotationsToday.items.slice(0, ROWS_PER_CARD_FOCUS),
                page: 1,
                totalPages: 1,
              }}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={setQuotePageIdx}
              hideMoney={hideMoney}
              ui={ui}
              className="lg:col-span-5"
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* SLIDE 3: FOCUS ON TEAM LEADERBOARD (SALES + TELESALES) & SURVEYS    */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_TEAM_SURVEY' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch flex-1 min-w-0">
            <TeamLeaderboardCard
              salesLeaderboard={data.salesLeaderboard}
              telesalesLeaderboard={data.telesalesLeaderboard}
              activeTab="SALES"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              hideMoney={hideMoney}
              darkMode={darkMode}
              ui={ui}
              lockedTitle="อันดับผลงานฝ่ายขายประจำเดือน"
              className="lg:col-span-4"
            />

            <TeamLeaderboardCard
              salesLeaderboard={data.salesLeaderboard}
              telesalesLeaderboard={data.telesalesLeaderboard}
              activeTab="TELESALES"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              hideMoney={hideMoney}
              darkMode={darkMode}
              ui={ui}
              lockedTitle="อันดับผลงานเทเลเซลส์ประจำเดือน"
              className="lg:col-span-4"
            />

            <SurveyQueueCard
              surveyQueue={data.surveyQueue}
              paged={{
                items: data.surveyQueue.items.slice(0, ROWS_PER_CARD_FOCUS),
                page: 1,
                totalPages: 1,
              }}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={setSurveyPageIdx}
              ui={ui}
              className="lg:col-span-4"
            />
          </div>
        )}
      </main>

      {/* ── 3. SYMMETRICAL BOTTOM LIVE ACTIVITY TICKER ── */}
      <footer className={`border-t px-4 lg:px-6 py-2 shrink-0 flex items-center gap-3 overflow-hidden ${ui.ticker}`}>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#ff2301] text-white text-[11px] font-black shrink-0">
          <Zap size={12} />
          <span>ความเคลื่อนไหวล่าสุด</span>
        </span>

        <div className="flex-1 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-6 whitespace-nowrap text-xs">
            {data.tickerEvents.length === 0 ? (
              <span className={ui.muted}>
                กำลังติดตามรายการใบเสนอราคาใหม่ คิวสำรวจหน้างาน และผลงานทีมขายแบบเรียลไทม์...
              </span>
            ) : (
              data.tickerEvents.map((ev) => {
                const badgeStyle =
                  ev.category === 'WON'
                    ? ui.emeraldBadge
                    : ev.category === 'QUOTE'
                    ? ui.redBadge
                    : ev.category === 'SURVEY'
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
/* SUB-COMPONENT 1: PIPELINE STAGE PILLAR CARD                                */
/* ────────────────────────────────────────────────────────────────────────── */
function PipelineStageCard({
  stage,
  maxMetric,
  hideMoney,
  ui,
}: {
  stage: TvPipelineStageItem;
  maxMetric: number;
  hideMoney: boolean;
  ui: ThemeTokens;
}) {
  const metricVal = hideMoney ? stage.count : stage.amount > 0 ? stage.amount : stage.count;
  const fillPct = Math.max(8, Math.min(100, Math.round((metricVal / maxMetric) * 100)));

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
          <span className={`text-xs font-bold ${ui.muted}`}>ดีล</span>
        </div>
        <div
          className="text-xs font-black font-mono tabular-nums mt-1 truncate"
          style={{ color: stage.colorHex }}
        >
          {hideMoney
            ? `สัดส่วน ${stage.sharePercent}% ของท่อ`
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
/* SUB-COMPONENT 2: TODAY'S NEW QUOTATIONS FEED CARD (FIXED UNIFORM ROWS)     */
/* ────────────────────────────────────────────────────────────────────────── */
function QuotationsFeedCard({
  quotationsToday,
  paged,
  rowSlots,
  onSelectPage,
  hideMoney,
  ui,
  className = '',
}: {
  quotationsToday: SalesTvBoardData['quotationsToday'];
  paged: { items: TvQuotationFeedItem[]; page: number; totalPages: number };
  rowSlots: number;
  onSelectPage: (idx: number) => void;
  hideMoney: boolean;
  ui: ThemeTokens;
  className?: string;
}) {
  const showingFallbackRecent =
    quotationsToday.todayCount === 0 && quotationsToday.items.length > 0;
  const emptyCount = Math.max(0, rowSlots - paged.items.length);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      {/* Uniform 40px Card Header */}
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.redBadge}`}>
            <FilePlus2 size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              ใบเสนอราคาออกใหม่วันนี้
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              {showingFallbackRecent
                ? 'วันนี้ 0 ฉบับ • แสดงรายการล่าสุดของเดือนนี้'
                : `สะสมทั้งเดือนนี้ ${quotationsToday.monthNewCount} ฉบับ`}
            </p>
          </div>
        </div>

        <span className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${ui.redBadge}`}>
          <span className="text-sm">{quotationsToday.todayCount}</span>
          <span className="text-[10px]">ฉบับวันนี้</span>
        </span>
      </div>

      {/* Uniform Fixed-Height Slot Grid — MUST enforce minmax(0, 1fr) column so long subjects never expand grid! */}
      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {paged.items.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <FilePlus2 size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ยังไม่มีรายการใบเสนอราคาในขอบเขตที่เลือก
            </p>
          </div>
        ) : (
          <>
            {paged.items.map((q) => {
              const repLabel = q.salespersonNickname
                ? `${q.salespersonName} (${q.salespersonNickname})`
                : q.salespersonName;
              return (
                <div
                  key={q.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.redBadge}`}>
                        {q.quotationNumber}
                      </span>
                      {!q.isToday && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold shrink-0 ${ui.pill}`}>
                          ล่าสุด
                        </span>
                      )}
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {q.customerName}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="truncate min-w-0 flex-1">{q.subject}</span>
                      <span className="shrink-0">•</span>
                      <span className="font-semibold shrink-0 max-w-[140px] truncate">{repLabel}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1">
                    {!hideMoney && (
                      <div className={`text-xs font-black font-mono tabular-nums ${ui.emeraldText}`}>
                        {formatCompactMoney(q.amount, false)}
                      </div>
                    )}
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {q.isToday
                        ? `${formatShortTimeBkk(q.createdAtIso)} น.`
                        : formatShortDateBkk(q.createdAtIso)}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-qt-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      {/* Uniform 20px Card Footer */}
      <CardPagerFooter
        page={paged.page}
        totalPages={paged.totalPages}
        accentClass="bg-[#ff2301]"
        onSelectPage={onSelectPage}
        rightHint={`รวมเดือนนี้ ${quotationsToday.monthNewCount} ฉบับ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 3: SITE SURVEY QUEUE CARD (FIXED UNIFORM ROWS)               */
/* ────────────────────────────────────────────────────────────────────────── */
function SurveyQueueCard({
  surveyQueue,
  paged,
  rowSlots,
  onSelectPage,
  ui,
  className = '',
}: {
  surveyQueue: SalesTvBoardData['surveyQueue'];
  paged: { items: TvSurveyQueueItem[]; page: number; totalPages: number };
  rowSlots: number;
  onSelectPage: (idx: number) => void;
  ui: ThemeTokens;
  className?: string;
}) {
  const emptyCount = Math.max(0, rowSlots - paged.items.length);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      {/* Uniform 40px Card Header */}
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.amberBadge}`}>
            <Compass size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              คิวสำรวจหน้างาน (Survey)
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              รอประเมินราคา {surveyQueue.waitingEstimationCount} • สำรวจเสร็จเดือนนี้{' '}
              {surveyQueue.completedMonthCount}
            </p>
          </div>
        </div>

        <span className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${ui.amberBadge}`}>
          <span>วันนี้ {surveyQueue.todayScheduledCount}</span>
          <span>•</span>
          <span>คิว {surveyQueue.pendingActiveCount}</span>
        </span>
      </div>

      {/* Uniform Fixed-Height Slot Grid — MUST enforce minmax(0, 1fr) column so long locations never expand grid! */}
      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {paged.items.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <CalendarClock size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ไม่มีคิวสำรวจหน้างานที่ค้างอยู่ในขณะนี้
            </p>
          </div>
        ) : (
          <>
            {paged.items.map((sv) => {
              const st = formatSurveyStatusLabel(sv.status, sv.estimationStatus);
              const badgeCls =
                st.tone === 'emerald'
                  ? ui.emeraldBadge
                  : st.tone === 'violet'
                  ? ui.violetBadge
                  : st.tone === 'sky'
                  ? ui.skyBadge
                  : ui.amberBadge;

              return (
                <div
                  key={sv.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.amberBadge}`}>
                        {sv.surveyNumber}
                      </span>
                      {sv.isToday && (
                        <span className="px-1.5 py-0.5 rounded bg-[#ff2301] text-white text-[10px] font-black shrink-0">
                          วันนี้
                        </span>
                      )}
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {sv.customerName}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="truncate min-w-0 flex-1">{sv.projectName || sv.location}</span>
                      <span className="shrink-0">•</span>
                      <span className="font-semibold shrink-0 max-w-[135px] truncate">{sv.salespersonName}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-0.5 pl-1">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${badgeCls}`}>
                      {st.label}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {formatShortDateBkk(sv.surveyDateIso)}
                      {sv.gridProvider ? ` • ${sv.gridProvider}` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-sv-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      {/* Uniform 20px Card Footer */}
      <CardPagerFooter
        page={paged.page}
        totalPages={paged.totalPages}
        accentClass="bg-amber-500"
        onSelectPage={onSelectPage}
        rightHint={`สำรวจเสร็จเดือนนี้ ${surveyQueue.completedMonthCount} งาน`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 4: TEAM LEADERBOARD CARD (FIXED UNIFORM ROWS)                */
/* ────────────────────────────────────────────────────────────────────────── */
function TeamLeaderboardCard({
  salesLeaderboard,
  telesalesLeaderboard,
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
  salesLeaderboard: TvSalesLeaderboardEntry[];
  telesalesLeaderboard: TvTelesalesLeaderboardEntry[];
  activeTab: LeaderboardMode;
  onSelectTab: (tab: LeaderboardMode) => void;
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

  const salesSlice = salesLeaderboard.slice(
    pageIdx * rowSlots,
    (pageIdx + 1) * rowSlots
  );
  const teleSlice = telesalesLeaderboard.slice(
    pageIdx * rowSlots,
    (pageIdx + 1) * rowSlots
  );
  const currentCount = activeTab === 'SALES' ? salesSlice.length : teleSlice.length;
  const emptyCount = Math.max(0, rowSlots - currentCount);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      {/* Uniform 40px Card Header */}
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.emeraldBadge}`}>
            <Trophy size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              {lockedTitle || 'อันดับผลงานทีม (เดือนนี้)'}
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              {activeTab === 'SALES'
                ? 'จัดอันดับจากยอดปิดการขาย & ดีลรอ PO'
                : 'จัดอันดับจากนัดหมายสำเร็จ & จำนวนสายโทร'}
            </p>
          </div>
        </div>

        {!lockedTitle && (
          <div className={`h-8 inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
            <button
              type="button"
              onClick={() => onSelectTab('SALES')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === 'SALES' ? 'bg-[#ff2301] text-white' : ui.muted
              }`}
            >
              ฝ่ายขาย
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('TELESALES')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === 'TELESALES' ? 'bg-[#ff2301] text-white' : ui.muted
              }`}
            >
              เทเลเซลส์
            </button>
          </div>
        )}
      </div>

      {/* Uniform Fixed-Height Slot Grid — MUST enforce minmax(0, 1fr) column! */}
      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {activeTab === 'SALES' ? (
          salesSlice.length === 0 ? (
            <div
              style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
              className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
            >
              <Award size={24} className={ui.muted} />
              <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
                กำลังรวบรวมสถิติผลงานทีมขายในเดือนนี้
              </p>
            </div>
          ) : (
            <>
              {salesSlice.map((row, idx) => {
                const rank = pageIdx * rowSlots + idx + 1;
                const pctBar = Math.min(
                  100,
                  Math.max(6, row.targetPercent || (row.wonDealsCount > 0 ? 45 : 12))
                );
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
                              style={{ width: `${pctBar}%` }}
                            />
                          </div>
                          <span className={`text-[10px] truncate min-w-0 ${ui.muted}`}>
                            ปิด {row.wonDealsCount} • QT {row.quotesMonthCount}
                            {row.waitingPoCount > 0 ? ` • รอ PO ${row.waitingPoCount}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 pl-1">
                      <div className={`text-xs font-black font-mono tabular-nums ${ui.emeraldText}`}>
                        {hideMoney
                          ? row.targetAmount > 0
                            ? `${row.targetPercent}% ของเป้า`
                            : `${row.wonDealsCount} ดีล`
                          : formatCompactMoney(row.closedWonAmount, false)}
                      </div>
                      <div className={`text-[10px] font-mono max-w-[96px] truncate ${ui.muted}`}>
                        {row.targetAmount > 0 ? `${row.targetPercent}% เป้า` : row.branch || 'ฝ่ายขาย'}
                      </div>
                    </div>
                  </div>
                );
              })}
              {Array.from({ length: emptyCount }).map((_, idx) => (
                <div
                  key={`empty-sl-${idx}`}
                  className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
                />
              ))}
            </>
          )
        ) : teleSlice.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <PhoneCall size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ยังไม่มีบันทึกการโทรเทเลเซลส์ในเดือนนี้
            </p>
          </div>
        ) : (
          <>
            {teleSlice.map((row, idx) => {
              const rank = pageIdx * rowSlots + idx + 1;
              const barW = Math.min(100, Math.max(6, row.callGoalPercent));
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

                    <div className={`w-7 h-7 rounded-full border text-xs font-black flex items-center justify-center shrink-0 ${ui.skyBadge}`}>
                      {getPersonInitial(row.fullName)}
                    </div>

                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-xs font-black truncate min-w-0 ${ui.heading}`}>
                          {row.fullName}
                        </span>
                        {row.nickname && (
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-black shrink-0 ${ui.skyBadge}`}>
                            {row.nickname}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-1 min-w-0 overflow-hidden">
                        <div className={`w-20 h-1.5 rounded-full overflow-hidden shrink-0 ${ui.trackBg}`}>
                          <div
                            className="h-full rounded-full bg-sky-500"
                            style={{ width: `${barW}%` }}
                          />
                        </div>
                        <span className={`text-[10px] truncate min-w-0 ${ui.muted}`}>
                          วันนี้ {row.callsToday} • เดือนนี้ {row.callsMonth} สาย
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1">
                    <div className={`text-xs font-black font-mono tabular-nums ${ui.emeraldText}`}>
                      สนใจ {row.interestedMonth} ราย
                    </div>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      วันนี้ +{row.interestedToday} • {row.callGoalPercent}% เป้า
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-tl-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      {/* Uniform 20px Card Footer */}
      <CardPagerFooter
        page={pageIdx + 1}
        totalPages={totalPages}
        accentClass="bg-emerald-500"
        onSelectPage={onSelectPage}
        rightHint={
          activeTab === 'SALES'
            ? `ทีมขายที่มีผลงาน ${salesLeaderboard.length} ท่าน`
            : `ทีมเทเลเซลส์ ${telesalesLeaderboard.length} ท่าน`
        }
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* UNIFORM CARD FOOTER (KEEPS ALL 3 BOTTOM CARDS PIXEL-ALIGNED)               */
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
    <div className={`pt-2 border-t flex items-center justify-between text-[11px] min-h-[24px] ${ui.divider}`}>
      <span className={ui.muted}>{rightHint}</span>

      {totalPages > 1 ? (
        <div className="flex items-center gap-1.5">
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
        <span className={`font-mono ${ui.muted}`}>หน้า 1/1</span>
      )}
    </div>
  );
}
