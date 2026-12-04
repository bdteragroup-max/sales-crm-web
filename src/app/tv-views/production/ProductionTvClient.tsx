'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Award,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Eye,
  EyeOff,
  Filter,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sun,
  Tv,
  Users,
  Wrench,
} from 'lucide-react';
import { getProductionTechTvBoardData } from '@/app/actions/tvProductionBoard';
import type {
  ProductionTechTvBoardData,
  TvProductionOrderQueueItem,
  TvServiceRepairQueueItem,
  TvTechnicianScheduleItem,
  TvWorkshopFocusScope,
  TvWorkshopTeamEntry,
} from '@/app/lib/tvProductionTypes';

type TvProdSlide = 'GRID_ALL' | 'FOCUS_PRODUCTION_QC' | 'FOCUS_REPAIR_SCHEDULE';

const SLIDE_ORDER: TvProdSlide[] = [
  'GRID_ALL',
  'FOCUS_PRODUCTION_QC',
  'FOCUS_REPAIR_SCHEDULE',
];
const SLIDE_DURATION_MS = 22_000;
const DATA_REFRESH_MS = 45_000;
const ROWS_PER_CARD_GRID = 4;
const ROWS_PER_CARD_FOCUS = 6;

interface ThemeTokens {
  root: string;
  header: string;
  card: string;
  subCard: string;
  emptySlot: string;
  heading: string;
  subHeading: string;
  muted: string;
  divider: string;
  trackBg: string;
  pill: string;
  segmentedWrap: string;
  footer: string;
  emeraldBadge: string;
  amberBadge: string;
  skyBadge: string;
  violetBadge: string;
  roseBadge: string;
  redBadge: string;
}

function getThemeTokens(dark: boolean): ThemeTokens {
  if (dark) {
    return {
      root: 'bg-[#070d19] text-slate-100',
      header: 'bg-[#0b1324]/95 border-slate-800/90',
      card: 'bg-[#0f192d] border-slate-800/90 shadow-lg shadow-black/25',
      subCard: 'bg-[#132038] border-slate-800',
      emptySlot: 'bg-[#0b1426]/40 border-slate-800/50',
      heading: 'text-white',
      subHeading: 'text-slate-200',
      muted: 'text-slate-400',
      divider: 'border-slate-800',
      trackBg: 'bg-slate-800',
      pill: 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800',
      segmentedWrap: 'bg-slate-900 border-slate-800',
      footer: 'bg-[#0b1324] border-slate-800',
      emeraldBadge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      amberBadge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      skyBadge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      violetBadge: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
      roseBadge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      redBadge: 'bg-[#ff2301]/15 text-[#ff6b52] border-[#ff2301]/30',
    };
  }

  return {
    root: 'bg-[#f1f5f9] text-slate-900',
    header: 'bg-white border-slate-200/90 shadow-2xs',
    card: 'bg-white border-slate-200/90 shadow-xs',
    subCard: 'bg-slate-50/90 border-slate-200/80',
    emptySlot: 'bg-slate-50/40 border-slate-200/50',
    heading: 'text-slate-900',
    subHeading: 'text-slate-700',
    muted: 'text-slate-500',
    divider: 'border-slate-200',
    trackBg: 'bg-slate-200/90',
    pill: 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50',
    segmentedWrap: 'bg-slate-100 border-slate-200/90',
    footer: 'bg-white border-slate-200/90',
    emeraldBadge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amberBadge: 'bg-amber-50 text-amber-700 border-amber-200',
    skyBadge: 'bg-sky-50 text-sky-700 border-sky-200',
    violetBadge: 'bg-violet-50 text-violet-700 border-violet-200',
    roseBadge: 'bg-rose-50 text-rose-700 border-rose-200',
    redBadge: 'bg-red-50 text-[#ff2301] border-red-200',
  };
}

function formatCompactMoney(amount: number, hideMoney: boolean): string {
  if (!amount || amount <= 0) return 'งานผลิตภายใน';
  if (hideMoney) return '฿ ••••';
  if (amount >= 1_000_000) {
    return `฿${(amount / 1_000_000).toFixed(2)}M`;
  }
  if (amount >= 1_000) {
    return `฿${(amount / 1_000).toFixed(0)}K`;
  }
  return `฿${Math.round(amount).toLocaleString('th-TH')}`;
}

function formatShortTimeBkk(isoStr: string): string {
  try {
    return new Date(isoStr).toLocaleTimeString('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '--:--';
  }
}

function formatShortDateBkk(isoStr?: string | null): string {
  if (!isoStr) return 'ตามคิวผลิต';
  try {
    return new Date(isoStr).toLocaleDateString('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '-';
  }
}

function getInitialChar(name: string): string {
  const cleaned = name
    .replace(/^(นาย|นางสาว|นาง|น\.ส\.|คุณ|ดร\.|ว่าที่\s*ร\.ต\.)\s*/i, '')
    .trim();
  return cleaned.charAt(0) || 'ช';
}

export default function ProductionTvClient({
  initialData,
}: {
  initialData: ProductionTechTvBoardData;
}) {
  const [data, setData] = useState<ProductionTechTvBoardData>(initialData);
  const [selectedScope, setSelectedScope] = useState<TvWorkshopFocusScope>(
    initialData.selectedScope
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [hideMoney, setHideMoney] = useState<boolean>(false);
  const [activeSlide, setActiveSlide] = useState<TvProdSlide>('GRID_ALL');
  const [autoCycleSlides, setAutoCycleSlides] = useState<boolean>(false);
  const [slideProgress, setSlideProgress] = useState<number>(0);

  const [rightTab, setRightTab] = useState<'SCHEDULE' | 'TEAM'>('SCHEDULE');
  const [autoFlipRightTab, setAutoFlipRightTab] = useState<boolean>(true);

  const [prodPageIdx, setProdPageIdx] = useState<number>(0);
  const [servicePageIdx, setServicePageIdx] = useState<number>(0);
  const [rightPageIdx, setRightPageIdx] = useState<number>(0);
  const [tickerIdx, setTickerIdx] = useState<number>(0);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<boolean>(false);
  const [nowClock, setNowClock] = useState<Date>(() => new Date(initialData.generatedAtIso));

  const ui = useMemo(() => getThemeTokens(darkMode), [darkMode]);

  useEffect(() => {
    setNowClock(new Date());
    const timer = setInterval(() => setNowClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const refreshLiveBoard = useCallback(
    async (scopeOverride?: TvWorkshopFocusScope) => {
      setIsRefreshing(true);
      try {
        const targetScope = scopeOverride ?? selectedScope;
        const res = await getProductionTechTvBoardData({ scope: targetScope });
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
    [selectedScope]
  );

  useEffect(() => {
    const poll = setInterval(() => {
      refreshLiveBoard();
    }, DATA_REFRESH_MS);
    return () => clearInterval(poll);
  }, [refreshLiveBoard]);

  useEffect(() => {
    if (!autoCycleSlides) {
      setSlideProgress(0);
      return;
    }
    const stepMs = 250;
    const increment = (stepMs / SLIDE_DURATION_MS) * 100;
    const interval = setInterval(() => {
      setSlideProgress((prev) => {
        if (prev + increment >= 100) {
          setActiveSlide((curr) => {
            const idx = SLIDE_ORDER.indexOf(curr);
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
      setProdPageIdx((prev) => {
        const pages = Math.max(1, Math.ceil(data.productionItems.length / ROWS_PER_CARD_GRID));
        return (prev + 1) % pages;
      });
      setServicePageIdx((prev) => {
        const pages = Math.max(1, Math.ceil(data.serviceRepairItems.length / ROWS_PER_CARD_GRID));
        return (prev + 1) % pages;
      });
      if (
        autoFlipRightTab &&
        data.teamLeaderboard.length > 0 &&
        data.technicianScheduleItems.length > 0
      ) {
        setRightTab((prev) => (prev === 'SCHEDULE' ? 'TEAM' : 'SCHEDULE'));
        setRightPageIdx(0);
      }
      setTickerIdx((prev) =>
        data.tickerEvents.length > 0 ? (prev + 1) % data.tickerEvents.length : 0
      );
    }, 11_000);
    return () => clearInterval(pager);
  }, [
    autoFlipRightTab,
    data.productionItems.length,
    data.serviceRepairItems.length,
    data.technicianScheduleItems.length,
    data.teamLeaderboard.length,
    data.tickerEvents.length,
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

  const handleScopeChange = async (nextScope: TvWorkshopFocusScope) => {
    setSelectedScope(nextScope);
    setProdPageIdx(0);
    setServicePageIdx(0);
    setRightPageIdx(0);
    await refreshLiveBoard(nextScope);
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

  const pagedProduction = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(data.productionItems.length / ROWS_PER_CARD_GRID));
    const safeIdx = prodPageIdx % totalPages;
    return {
      items: data.productionItems.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.productionItems, prodPageIdx]);

  const pagedService = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(data.serviceRepairItems.length / ROWS_PER_CARD_GRID));
    const safeIdx = servicePageIdx % totalPages;
    return {
      items: data.serviceRepairItems.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.serviceRepairItems, servicePageIdx]);

  const activeRightLen =
    rightTab === 'SCHEDULE'
      ? data.technicianScheduleItems.length
      : data.teamLeaderboard.length;
  const rightTotalPages = Math.max(1, Math.ceil(activeRightLen / ROWS_PER_CARD_GRID));
  const safeRightPageIdx = rightPageIdx % rightTotalPages;

  // Ring Gauge math
  const qualityRateClamped = Math.min(
    100,
    Math.max(0, data.workshopHealth.qualityAndOnTimePct)
  );
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringStrokeOffset =
    ringCircumference - (qualityRateClamped / 100) * ringCircumference;

  return (
    <div className={`min-h-screen w-full flex flex-col select-none transition-colors duration-300 ${ui.root}`}>
      {/* ── 1. TOP COMMAND BAR (SYMMETRICAL 12-COLUMN SINGLE ROW) ── */}
      <header className={`relative border-b px-4 lg:px-6 py-2.5 shrink-0 ${ui.header}`}>
        <div className="max-w-[2400px] mx-auto grid grid-cols-1 xl:grid-cols-12 items-center gap-2.5">
          {/* Left (4 cols): Back + Brand + Live Scope */}
          <div className="xl:col-span-4 flex items-center gap-2.5 min-w-0">
            <Link
              href="/tv-views"
              title="กลับหน้าศูนย์รวมบอร์ดทีวี"
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition ${ui.pill}`}
            >
              <ArrowLeft size={15} />
            </Link>

            <div className="w-9 h-9 rounded-xl bg-[#ff2301] text-white flex items-center justify-center shadow-sm shrink-0">
              <Tv size={17} />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className={`text-sm lg:text-base font-black tracking-tight truncate ${ui.heading}`}>
                  บอร์ดฝ่ายผลิต • QC/FAT &amp; ช่างเทคนิค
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

          {/* Center (5 cols): Scope Filter + Slide Switcher + Auto-Cycle */}
          <div className="xl:col-span-5 flex flex-wrap xl:flex-nowrap items-center xl:justify-center gap-1.5 min-w-0">
            <div className="flex items-center gap-1 shrink-0">
              <Filter size={13} className="text-[#ff2301] shrink-0" />
              <select
                value={selectedScope}
                onChange={(e) => handleScopeChange(e.target.value as TvWorkshopFocusScope)}
                className={`h-8 max-w-[155px] px-2 rounded-xl border text-xs font-bold truncate outline-none cursor-pointer ${ui.pill}`}
              >
                <option value="ALL">รวมผลิต &amp; ช่างทั้งหมด</option>
                <option value="PRODUCTION_ONLY">เฉพาะผลิตตู้ &amp; QC/FAT</option>
                <option value="SERVICE_ONLY">เฉพาะงานซ่อม &amp; ช่างบริการ</option>
              </select>
            </div>

            <div className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
              {(
                [
                  { id: 'GRID_ALL', label: 'ครบทุกหมวด' },
                  { id: 'FOCUS_PRODUCTION_QC', label: 'ผลิตตู้ & QC/FAT' },
                  { id: 'FOCUS_REPAIR_SCHEDULE', label: 'งานซ่อม & ช่าง' },
                ] as { id: TvProdSlide; label: string }[]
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
              title="ซ่อนหรือแสดงมูลค่าคำสั่งผลิตบนจอทีวี"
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
          {/* Tile 1: Active Production Orders & Cabinets */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ใบสั่งผลิตกำลังดำเนินการ (รวม {data.productionSummary.activeCabinetsCount} ตู้)
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.productionSummary.activeOrdersCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ใบสั่งผลิต</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.productionSummary.overdueOrdersCount > 0 ? ui.roseBadge : ui.skyBadge
              }`}
            >
              {data.productionSummary.overdueOrdersCount > 0
                ? `เลยกำหนด ${data.productionSummary.overdueOrdersCount}`
                : formatCompactMoney(data.productionSummary.activeOrdersValue, hideMoney)}
            </span>
          </div>

          {/* Tile 2: QC & FAT Inspection Queue */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ตรวจคุณภาพ QC &amp; ทดสอบ FAT (ผ่าน {data.qcFatSummary.qcPassRatePct}%)
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.qcFatSummary.waitingQcCount + data.qcFatSummary.waitingFatCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>คิวรอตรวจ</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.qcFatSummary.failedQcCount > 0 ? ui.roseBadge : ui.violetBadge
              }`}
            >
              {data.qcFatSummary.failedQcCount > 0
                ? `ไม่ผ่าน QC ${data.qcFatSummary.failedQcCount}`
                : `รอ FAT ${data.qcFatSummary.waitingFatCount}`}
            </span>
          </div>

          {/* Tile 3: Active Repair Orders (RO) & Claims / Service Desk */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                งานซ่อม RO กำลังซ่อม (เคส Service Desk {data.serviceSummary.openServiceCasesCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.serviceSummary.activeRepairOrdersCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ใบรับซ่อม RO</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.serviceSummary.urgentClaimsCount > 0 ? ui.roseBadge : ui.amberBadge
              }`}
            >
              เคลมรอตรวจ {data.serviceSummary.urgentClaimsCount}
            </span>
          </div>

          {/* Tile 4: Technician Schedule Today & Monthly Completions */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ตารางงานช่างวันนี้ (นัดหมายล่วงหน้า {data.scheduleSummary.upcomingTasksCount} งาน)
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.scheduleSummary.tasksTodayCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>คิวช่างวันนี้</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.emeraldBadge}`}>
              ปิดงานเดือนนี้ {data.workshopHealth.completedTotalMonthCount}
            </span>
          </div>
        </div>

        {/* =================================================================== */}
        {/* SLIDE 1: ALL SECTIONS IN SYMMETRICAL 12-COL BENTO GRID              */}
        {/* =================================================================== */}
        {activeSlide === 'GRID_ALL' && (
          <div className="flex-1 min-w-0 flex flex-col gap-3.5">
            {/* MIDDLE ROW: [4 cols QC/FAT & Workshop Health] + [8 cols 5-Stage Workshop & Field Flow] */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch min-w-0">
              {/* 1. มาตรฐานคุณภาพ QC/FAT & อัตราปิดงาน */}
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
                        มาตรฐานการผลิต QC &amp; งานช่าง
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        สัดส่วนผ่านเกณฑ์คุณภาพและส่งมอบตรงตามกำหนด
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-black shrink-0 ${
                      data.workshopHealth.urgentAttentionCount === 0
                        ? ui.emeraldBadge
                        : ui.amberBadge
                    }`}
                  >
                    {data.workshopHealth.urgentAttentionCount === 0
                      ? 'ปกติตามแผน'
                      : `เร่งด่วน ${data.workshopHealth.urgentAttentionCount}`}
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
                          stroke={qualityRateClamped >= 80 ? '#10b981' : '#ff2301'}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringStrokeOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className={`text-xl font-black font-mono tabular-nums leading-none ${ui.heading}`}>
                          {qualityRateClamped}%
                        </span>
                        <span className={`text-[10px] font-bold mt-1 ${ui.muted}`}>ตามมาตรฐาน</span>
                      </div>
                    </div>
                  </div>

                  <div className="col-span-7 flex flex-col gap-2 min-w-0">
                    <div className={`rounded-xl border px-3 py-2 min-w-0 overflow-hidden ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={ui.muted}>ผลงานสำเร็จเดือนนี้</span>
                        <span className="font-bold text-emerald-600">
                          รวม {data.workshopHealth.completedTotalMonthCount} งาน
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        ผลิตเสร็จ {data.productionSummary.completedOrdersMonthCount} • ซ่อมเสร็จ{' '}
                        {data.serviceSummary.completedRepairsMonthCount}
                      </div>
                    </div>

                    <div className={`rounded-xl border px-3 py-2 min-w-0 overflow-hidden ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={ui.muted}>จุดต้องเร่งรัด / แก้ไข</span>
                        <span className="font-bold text-[#ff2301]">
                          เลยกำหนด {data.productionSummary.overdueOrdersCount}
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        แก้ QC {data.qcFatSummary.failedQcCount} • เคลมด่วน{' '}
                        {data.serviceSummary.urgentClaimsCount}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom QC Pass Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className={ui.muted}>
                      อัตราผ่าน QC สะสม (ผ่าน {data.qcFatSummary.passedQcCount} รายการ)
                    </span>
                    <span className={`font-mono font-bold ${ui.heading}`}>
                      {data.qcFatSummary.qcPassRatePct}% QC PASS
                    </span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${ui.trackBg}`}>
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${Math.min(100, data.qcFatSummary.qcPassRatePct)}%` }}
                    />
                  </div>
                </div>
              </section>

              {/* 2. สายพานงานผลิตตู้ & ช่างเทคนิค 5 ขั้นตอน */}
              <section
                className={`lg:col-span-8 min-w-0 overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3.5 h-full ${ui.card}`}
              >
                <div className="flex items-center justify-between gap-2 min-h-[40px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.skyBadge}`}>
                      <Layers size={17} />
                    </div>
                    <div className="min-w-0">
                      <h2 className={`text-sm font-black truncate ${ui.heading}`}>
                        สายพานงานผลิตตู้ • QC/FAT &amp; ช่างเทคนิค (Workshop &amp; Field Flow)
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        ภาพรวมงานในเวิร์กชอปประกอบตู้ ตรวจคุณภาพ งานซ่อมในศูนย์ และการออกหน้างานของทีมช่าง
                      </p>
                    </div>
                  </div>

                  <span className={`px-3 py-1 rounded-xl border text-[11px] font-bold shrink-0 ${ui.pill}`}>
                    ตู้กำลังผลิต:{' '}
                    <strong className="text-sky-600">
                      {data.productionSummary.activeCabinetsCount} ตู้
                    </strong>
                  </span>
                </div>

                {/* 5 Equal-Height Stage Columns */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 flex-1 items-stretch min-w-0">
                  {data.flowStages.map((st) => (
                    <div
                      key={st.id}
                      style={{ borderTopColor: st.colorHex }}
                      className={`min-w-0 overflow-hidden rounded-xl border border-t-4 p-3 flex flex-col justify-between gap-2.5 h-full ${ui.subCard}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-xs font-black truncate ${ui.heading}`}>
                            {st.label}
                          </span>
                          <span
                            style={{
                              backgroundColor: `${st.colorHex}18`,
                              color: st.colorHex,
                            }}
                            className="text-[10px] font-black font-mono px-1.5 py-0.5 rounded shrink-0"
                          >
                            {st.sharePercent}%
                          </span>
                        </div>
                        <div className={`text-[10px] truncate mt-0.5 ${ui.muted}`}>
                          {st.subLabel}
                        </div>
                      </div>

                      <div className="my-auto py-1 min-w-0">
                        <div className={`text-2xl font-black font-mono tabular-nums leading-none ${ui.heading}`}>
                          {st.count}
                          <span className={`text-xs font-bold ml-1 ${ui.muted}`}>งาน</span>
                        </div>
                        <div
                          style={{ color: st.colorHex }}
                          className="text-[11px] font-bold truncate mt-1.5"
                        >
                          {st.subMetricLabel}
                        </div>
                      </div>

                      <div className={`h-1.5 rounded-full overflow-hidden ${ui.trackBg}`}>
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(st.count > 0 ? 10 : 0, st.sharePercent)}%`,
                            backgroundColor: st.colorHex,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* BOTTOM ROW: 3 EQUAL 4-COLUMN CARDS (PRODUCTION & QC | REPAIR & CLAIMS | SCHEDULE & TEAM) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 items-stretch min-w-0">
              <ProductionQueueCard
                items={pagedProduction.items}
                page={pagedProduction.page}
                totalPages={pagedProduction.totalPages}
                prodSummary={data.productionSummary}
                qcSummary={data.qcFatSummary}
                hideMoney={hideMoney}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setProdPageIdx}
                ui={ui}
                className="lg:col-span-4"
              />

              <ServiceRepairQueueCard
                items={pagedService.items}
                page={pagedService.page}
                totalPages={pagedService.totalPages}
                summary={data.serviceSummary}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setServicePageIdx}
                ui={ui}
                className="lg:col-span-4"
              />

              <TechScheduleAndTeamCard
                scheduleItems={data.technicianScheduleItems}
                team={data.teamLeaderboard}
                scheduleSummary={data.scheduleSummary}
                rightTab={rightTab}
                onSelectTab={(tab) => {
                  setRightTab(tab);
                  setAutoFlipRightTab(false);
                  setRightPageIdx(0);
                }}
                pageIdx={safeRightPageIdx}
                totalPages={rightTotalPages}
                onSelectPage={setRightPageIdx}
                rowSlots={ROWS_PER_CARD_GRID}
                ui={ui}
                className="lg:col-span-4"
              />
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* SLIDE 2: FOCUS — CABINET PRODUCTION, QC/FAT & WORKSHOP TEAM         */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_PRODUCTION_QC' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 items-stretch min-w-0">
            <ProductionQueueCard
              items={data.productionItems.slice(0, ROWS_PER_CARD_FOCUS)}
              page={1}
              totalPages={1}
              prodSummary={data.productionSummary}
              qcSummary={data.qcFatSummary}
              hideMoney={hideMoney}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={() => {}}
              ui={ui}
              className="lg:col-span-7"
            />
            <TechScheduleAndTeamCard
              scheduleItems={data.technicianScheduleItems}
              team={data.teamLeaderboard}
              scheduleSummary={data.scheduleSummary}
              rightTab="TEAM"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              ui={ui}
              className="lg:col-span-5"
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* SLIDE 3: FOCUS — SERVICE REPAIRS (RO/CLAIMS) & TECH SCHEDULE        */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_REPAIR_SCHEDULE' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 items-stretch min-w-0">
            <ServiceRepairQueueCard
              items={data.serviceRepairItems.slice(0, ROWS_PER_CARD_FOCUS)}
              page={1}
              totalPages={1}
              summary={data.serviceSummary}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={() => {}}
              ui={ui}
              className="lg:col-span-6"
            />
            <TechScheduleAndTeamCard
              scheduleItems={data.technicianScheduleItems}
              team={data.teamLeaderboard}
              scheduleSummary={data.scheduleSummary}
              rightTab="SCHEDULE"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              ui={ui}
              className="lg:col-span-6"
            />
          </div>
        )}
      </main>

      {/* ── 3. BOTTOM LIVE ACTIVITY TICKER ── */}
      <footer className={`h-9 border-t px-4 lg:px-6 flex items-center gap-3 overflow-hidden shrink-0 ${ui.footer}`}>
        <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#ff2301] text-white text-[11px] font-black tracking-wide shrink-0">
          <Wrench size={12} />
          <span>อัปเดตผลิต•ช่างสด</span>
        </div>

        <div className="flex-1 overflow-hidden">
          <div className="flex items-center gap-6 whitespace-nowrap overflow-hidden text-xs">
            {data.tickerEvents.slice(0, 4).map((ev, idx) => {
              const badgeCls =
                ev.category === 'PRODUCTION'
                  ? ui.skyBadge
                  : ev.category === 'REPAIR'
                  ? ui.amberBadge
                  : ui.emeraldBadge;
              return (
                <div
                  key={`${ev.id}-${tickerIdx}-${idx}`}
                  className="inline-flex items-center gap-2 min-w-0"
                >
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold shrink-0 ${badgeCls}`}>
                    {ev.badge}
                  </span>
                  <span className={`font-semibold truncate max-w-[440px] ${ui.subHeading}`}>
                    {ev.text}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`text-[11px] hidden xl:flex items-center gap-2 shrink-0 ${ui.muted}`}>
          <span>รีเฟรชอัตโนมัติทุก 45 วินาที</span>
          <span>•</span>
          <span>กดปุ่มขยายมุมขวาบนหรือ F11 เพื่อเต็มจอทีวี</span>
        </div>
      </footer>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 1: CARD PAGER FOOTER                                         */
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
    <div className={`pt-2 border-t flex items-center justify-between text-[11px] shrink-0 ${ui.divider} ${ui.muted}`}>
      <span className="truncate">{rightHint}</span>
      {totalPages > 1 ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono font-bold">
            {page}/{totalPages}
          </span>
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectPage(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  page === idx + 1 ? `w-4 ${accentClass}` : 'w-1.5 bg-slate-400/40'
                }`}
              />
            ))}
          </div>
        </div>
      ) : (
        <span className="font-mono shrink-0">หน้า 1/1</span>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 2: PRODUCTION ORDERS & QC/FAT QUEUE CARD                     */
/* ────────────────────────────────────────────────────────────────────────── */
function ProductionQueueCard({
  items,
  page,
  totalPages,
  prodSummary,
  qcSummary,
  hideMoney,
  rowSlots,
  onSelectPage,
  ui,
  className = '',
}: {
  items: TvProductionOrderQueueItem[];
  page: number;
  totalPages: number;
  prodSummary: ProductionTechTvBoardData['productionSummary'];
  qcSummary: ProductionTechTvBoardData['qcFatSummary'];
  hideMoney: boolean;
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
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.skyBadge}`}>
            <Cpu size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              ฝ่ายผลิต: คิวสั่งผลิตตู้ • QC &amp; FAT
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              กำลังทำ {prodSummary.activeOrdersCount} ใบ ({prodSummary.activeCabinetsCount} ตู้) • รอตรวจ QC/FAT{' '}
              {qcSummary.waitingQcCount + qcSummary.waitingFatCount}
            </p>
          </div>
        </div>

        <span
          className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${
            prodSummary.overdueOrdersCount > 0 ? ui.roseBadge : ui.skyBadge
          }`}
        >
          <span>
            {prodSummary.overdueOrdersCount > 0
              ? `เลยนัด ${prodSummary.overdueOrdersCount}`
              : `เสร็จเดือนนี้ ${prodSummary.completedOrdersMonthCount}`}
          </span>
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
            <ClipboardCheck size={24} className="text-emerald-500" />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ไม่มีใบสั่งผลิตค้างในสายงานที่เลือก
            </p>
          </div>
        ) : (
          <>
            {items.map((item) => {
              const toneCls =
                item.statusTone === 'rose'
                  ? ui.roseBadge
                  : item.statusTone === 'violet'
                  ? ui.violetBadge
                  : item.statusTone === 'amber'
                  ? ui.amberBadge
                  : item.statusTone === 'emerald'
                  ? ui.emeraldBadge
                  : ui.skyBadge;

              return (
                <div
                  key={item.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.skyBadge}`}>
                        {item.orderNumber}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${ui.pill}`}>
                        {item.cabinetCount} ตู้
                      </span>
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {item.customerOrStockLabel}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="font-semibold shrink-0 max-w-[130px] truncate">
                        {item.technicianLabel}
                      </span>
                      <span className="shrink-0">•</span>
                      <span className="truncate min-w-0 flex-1">{item.jobOrItemSummary}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                      {item.statusLabel}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {item.amount > 0
                        ? `${formatCompactMoney(item.amount, hideMoney)} • ${formatShortDateBkk(item.deadlineIso)}`
                        : formatShortDateBkk(item.deadlineIso)}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-prod-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      <CardPagerFooter
        page={page}
        totalPages={totalPages}
        accentClass="bg-sky-500"
        onSelectPage={onSelectPage}
        rightHint={`คิวสั่งผลิตกำลังดำเนินการ ${prodSummary.activeOrdersCount} รายการ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 3: SERVICE REPAIR (RO), CLAIMS & SERVICE DESK CARD           */
/* ────────────────────────────────────────────────────────────────────────── */
function ServiceRepairQueueCard({
  items,
  page,
  totalPages,
  summary,
  rowSlots,
  onSelectPage,
  ui,
  className = '',
}: {
  items: TvServiceRepairQueueItem[];
  page: number;
  totalPages: number;
  summary: ProductionTechTvBoardData['serviceSummary'];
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
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.amberBadge}`}>
            <Wrench size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              งานซ่อมบริการ: ใบรับซ่อม RO • เคลม &amp; เคส
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              RO กำลังซ่อม {summary.activeRepairOrdersCount} • เคสแจ้งปัญหา {summary.openServiceCasesCount}
            </p>
          </div>
        </div>

        <span
          className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${
            summary.urgentClaimsCount > 0 ? ui.roseBadge : ui.emeraldBadge
          }`}
        >
          <span>
            {summary.urgentClaimsCount > 0
              ? `เคลมรอตรวจ ${summary.urgentClaimsCount}`
              : `ซ่อมจบเดือนนี้ ${summary.completedRepairsMonthCount}`}
          </span>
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
            <CheckCircle2 size={24} className="text-emerald-500" />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ไม่มีรายการซ่อม RO หรือเคลมค้างดำเนินการ
            </p>
          </div>
        ) : (
          <>
            {items.map((item) => {
              const toneCls =
                item.statusTone === 'rose'
                  ? ui.roseBadge
                  : item.statusTone === 'violet'
                  ? ui.violetBadge
                  : item.statusTone === 'amber'
                  ? ui.amberBadge
                  : item.statusTone === 'emerald'
                  ? ui.emeraldBadge
                  : ui.skyBadge;

              const typeBadgeCls =
                item.docType === 'CLAIM'
                  ? ui.roseBadge
                  : item.docType === 'RO'
                  ? ui.amberBadge
                  : ui.violetBadge;

              return (
                <div
                  key={item.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${typeBadgeCls}`}>
                        {item.docNumber}
                      </span>
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {item.customerName}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="font-semibold shrink-0 max-w-[130px] truncate">
                        {item.assigneeLabel}
                      </span>
                      <span className="shrink-0">•</span>
                      <span className="truncate min-w-0 flex-1">{item.modelOrSymptom}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                      {item.statusLabel}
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
                key={`empty-srv-${idx}`}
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
        rightHint={`คิวซ่อมและเซอร์วิสรวม ${
          summary.activeRepairOrdersCount + summary.urgentClaimsCount + summary.openServiceCasesCount
        } รายการ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 4: TECHNICIAN SCHEDULE & WORKSHOP TEAM CARD                  */
/* ────────────────────────────────────────────────────────────────────────── */
function TechScheduleAndTeamCard({
  scheduleItems,
  team,
  scheduleSummary,
  rightTab,
  onSelectTab,
  pageIdx,
  totalPages,
  onSelectPage,
  rowSlots,
  ui,
  className = '',
}: {
  scheduleItems: TvTechnicianScheduleItem[];
  team: TvWorkshopTeamEntry[];
  scheduleSummary: ProductionTechTvBoardData['scheduleSummary'];
  rightTab: 'SCHEDULE' | 'TEAM';
  onSelectTab: (tab: 'SCHEDULE' | 'TEAM') => void;
  pageIdx: number;
  totalPages: number;
  onSelectPage: (idx: number) => void;
  rowSlots: number;
  ui: ThemeTokens;
  className?: string;
}) {
  const slicedSchedule = scheduleItems.slice(pageIdx * rowSlots, (pageIdx + 1) * rowSlots);
  const slicedTeam = team.slice(pageIdx * rowSlots, (pageIdx + 1) * rowSlots);
  const activeCount = rightTab === 'SCHEDULE' ? slicedSchedule.length : slicedTeam.length;
  const emptyCount = Math.max(0, rowSlots - activeCount);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.emeraldBadge}`}>
            {rightTab === 'SCHEDULE' ? <CalendarDays size={17} /> : <Award size={17} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              ช่างเทคนิค: ตารางงาน &amp; ผลงานทีม
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              {rightTab === 'SCHEDULE'
                ? `วันนี้ ${scheduleSummary.tasksTodayCount} งาน • นัดล่วงหน้า ${scheduleSummary.upcomingTasksCount} งาน`
                : 'เฉพาะพนักงานช่างตู้ • ฝ่ายผลิต • ช่างเทคนิค'}
            </p>
          </div>
        </div>

        <div className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
          <button
            type="button"
            onClick={() => onSelectTab('SCHEDULE')}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
              rightTab === 'SCHEDULE'
                ? 'bg-[#ff2301] text-white shadow-2xs'
                : `${ui.muted} hover:opacity-90`
            }`}
          >
            ตารางช่าง
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('TEAM')}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
              rightTab === 'TEAM'
                ? 'bg-[#ff2301] text-white shadow-2xs'
                : `${ui.muted} hover:opacity-90`
            }`}
          >
            ผลงานทีม
          </button>
        </div>
      </div>

      <div
        className="grid gap-2 flex-1 min-w-0 w-full"
        style={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gridTemplateRows: `repeat(${rowSlots}, minmax(56px, 1fr))`,
        }}
      >
        {rightTab === 'SCHEDULE' ? (
          slicedSchedule.length === 0 ? (
            <div
              style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
              className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
            >
              <CalendarDays size={24} className={ui.muted} />
              <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
                ยังไม่มีคิวนัดหมายตารางงานช่างในช่วงนี้
              </p>
            </div>
          ) : (
            <>
              {slicedSchedule.map((tk) => {
                const toneCls =
                  tk.statusTone === 'emerald'
                    ? ui.emeraldBadge
                    : tk.statusTone === 'sky'
                    ? ui.skyBadge
                    : tk.statusTone === 'violet'
                    ? ui.violetBadge
                    : ui.amberBadge;

                return (
                  <div
                    key={tk.id}
                    className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                  >
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.emeraldBadge}`}>
                          {tk.taskCode}
                        </span>
                        <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                          {tk.title}
                        </span>
                      </div>
                      <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                        <span className="font-semibold shrink-0 max-w-[135px] truncate">
                          {tk.teamLabel}
                        </span>
                        <span className="shrink-0">•</span>
                        <span className="truncate min-w-0 flex-1">{tk.locationLabel}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 pl-1 space-y-0.5">
                      <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                        {tk.statusLabel}
                      </span>
                      <div className={`text-[10px] font-mono ${ui.muted}`}>
                        {tk.isToday ? tk.timeLabel : `${formatShortDateBkk(tk.scheduledDateIso)}`}
                      </div>
                    </div>
                  </div>
                );
              })}
              {Array.from({ length: emptyCount }).map((_, idx) => (
                <div
                  key={`empty-sch-${idx}`}
                  className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
                />
              ))}
            </>
          )
        ) : slicedTeam.length === 0 ? (
          <div
            style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
            className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
          >
            <Users size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ยังไม่มีข้อมูลบันทึกผลงานทีมช่างและฝ่ายผลิตในเดือนนี้
            </p>
          </div>
        ) : (
          <>
            {slicedTeam.map((person, idx) => {
              const rank = pageIdx * rowSlots + idx + 1;
              const rankStyle =
                rank === 1
                  ? 'bg-amber-400 text-slate-950'
                  : rank === 2
                  ? 'bg-slate-300 text-slate-900'
                  : rank === 3
                  ? 'bg-amber-700 text-white'
                  : `${ui.pill}`;

              const badgeCls =
                person.roleBadge === 'ช่างตู้/ผลิต'
                  ? ui.skyBadge
                  : person.roleBadge === 'ช่างเทคนิค'
                  ? ui.emeraldBadge
                  : ui.amberBadge;

              return (
                <div
                  key={person.key}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center gap-2.5 h-full ${ui.subCard}`}
                >
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono text-xs font-black shrink-0 ${rankStyle}`}
                  >
                    {rank}
                  </div>

                  <div className="w-7 h-7 rounded-full bg-[#ff2301]/10 border border-[#ff2301]/25 text-[#ff2301] flex items-center justify-center text-xs font-black shrink-0">
                    {getInitialChar(person.fullName)}
                  </div>

                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`text-xs font-black truncate ${ui.heading}`}>
                        {person.fullName}
                      </span>
                      {person.nickname && (
                        <span className={`px-1.5 py-0.2 rounded border text-[10px] font-bold shrink-0 ${ui.redBadge}`}>
                          {person.nickname}
                        </span>
                      )}
                      <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 ${badgeCls}`}>
                        {person.roleBadge}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 mt-1 min-w-0">
                      <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${ui.trackBg}`}>
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                          style={{ width: `${Math.min(100, person.scoreBarPercent)}%` }}
                        />
                      </div>
                      <span className={`text-[10px] font-mono shrink-0 truncate max-w-[140px] ${ui.muted}`}>
                        {person.secondaryMetricLabel}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1">
                    <div className="text-xs font-black font-mono tabular-nums text-emerald-600">
                      {person.primaryMetricLabel}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-wktm-${idx}`}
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
          rightTab === 'SCHEDULE'
            ? `ออกงานเสร็จเดือนนี้ ${scheduleSummary.completedTasksMonthCount} งาน`
            : `ทีมช่างและฝ่ายผลิต ${team.length} ท่าน`
        }
        ui={ui}
      />
    </section>
  );
}
