'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Award,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  Filter,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  PackageCheck,
  Pause,
  Play,
  RefreshCw,
  ShoppingCart,
  Sun,
  Truck,
  Tv,
  Users,
} from 'lucide-react';
import { getSupplyChainTvBoardData } from '@/app/actions/tvSupplyChainBoard';
import type {
  SupplyChainTvBoardData,
  TvLogisticsTripItem,
  TvProcurementQueueItem,
  TvSupplyTeamMemberEntry,
  TvWarehouseReqItem,
} from '@/app/lib/tvSupplyChainTypes';

type TvSupplySlide = 'GRID_ALL' | 'FOCUS_PROCUREMENT_STORE' | 'FOCUS_LOGISTICS_TEAM';

const SLIDE_ORDER: TvSupplySlide[] = [
  'GRID_ALL',
  'FOCUS_PROCUREMENT_STORE',
  'FOCUS_LOGISTICS_TEAM',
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

function formatCompactMoney(amount: number | null, hideMoney: boolean): string {
  if (amount === null || amount <= 0) return 'รอระบุราคา';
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
  if (!isoStr) return 'ไม่ระบุวัน';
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
  return cleaned.charAt(0) || 'พ';
}

export default function SupplyChainTvClient({
  initialData,
}: {
  initialData: SupplyChainTvBoardData;
}) {
  const [data, setData] = useState<SupplyChainTvBoardData>(initialData);
  const [selectedBranch, setSelectedBranch] = useState<string>(initialData.selectedBranch);
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [hideMoney, setHideMoney] = useState<boolean>(false);
  const [activeSlide, setActiveSlide] = useState<TvSupplySlide>('GRID_ALL');
  const [autoCycleSlides, setAutoCycleSlides] = useState<boolean>(false);
  const [slideProgress, setSlideProgress] = useState<number>(0);

  const [rightTab, setRightTab] = useState<'TRIPS' | 'TEAM'>('TRIPS');
  const [autoFlipRightTab, setAutoFlipRightTab] = useState<boolean>(true);

  const [procPageIdx, setProcPageIdx] = useState<number>(0);
  const [whPageIdx, setWhPageIdx] = useState<number>(0);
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
    async (branchOverride?: string) => {
      setIsRefreshing(true);
      try {
        const targetBranch = branchOverride ?? selectedBranch;
        const res = await getSupplyChainTvBoardData({ branch: targetBranch });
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
      setProcPageIdx((prev) => {
        const pages = Math.max(1, Math.ceil(data.procurementItems.length / ROWS_PER_CARD_GRID));
        return (prev + 1) % pages;
      });
      setWhPageIdx((prev) => {
        const pages = Math.max(1, Math.ceil(data.warehouseItems.length / ROWS_PER_CARD_GRID));
        return (prev + 1) % pages;
      });
      if (autoFlipRightTab && data.teamLeaderboard.length > 0 && data.logisticsTrips.length > 0) {
        setRightTab((prev) => (prev === 'TRIPS' ? 'TEAM' : 'TRIPS'));
        setRightPageIdx(0);
      }
      setTickerIdx((prev) =>
        data.tickerEvents.length > 0 ? (prev + 1) % data.tickerEvents.length : 0
      );
    }, 11_000);
    return () => clearInterval(pager);
  }, [
    autoFlipRightTab,
    data.procurementItems.length,
    data.warehouseItems.length,
    data.logisticsTrips.length,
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

  const handleBranchChange = async (nextBranch: string) => {
    setSelectedBranch(nextBranch);
    setProcPageIdx(0);
    setWhPageIdx(0);
    setRightPageIdx(0);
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

  const pagedProcurement = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(data.procurementItems.length / ROWS_PER_CARD_GRID));
    const safeIdx = procPageIdx % totalPages;
    return {
      items: data.procurementItems.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.procurementItems, procPageIdx]);

  const pagedWarehouse = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(data.warehouseItems.length / ROWS_PER_CARD_GRID));
    const safeIdx = whPageIdx % totalPages;
    return {
      items: data.warehouseItems.slice(
        safeIdx * ROWS_PER_CARD_GRID,
        (safeIdx + 1) * ROWS_PER_CARD_GRID
      ),
      page: safeIdx + 1,
      totalPages,
    };
  }, [data.warehouseItems, whPageIdx]);

  const activeRightLen =
    rightTab === 'TRIPS' ? data.logisticsTrips.length : data.teamLeaderboard.length;
  const rightTotalPages = Math.max(1, Math.ceil(activeRightLen / ROWS_PER_CARD_GRID));
  const safeRightPageIdx = rightPageIdx % rightTotalPages;

  // Ring Gauge math
  const fulfillRateClamped = Math.min(100, Math.max(0, data.fulfillmentHealth.fulfillmentRatePct));
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringStrokeOffset =
    ringCircumference - (fulfillRateClamped / 100) * ringCircumference;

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
                  บอร์ดคลังสินค้า • จัดซื้อ &amp; ขนส่ง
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

          {/* Center (5 cols): Branch Selector + Slide Switcher + Auto-Cycle */}
          <div className="xl:col-span-5 flex flex-wrap xl:flex-nowrap items-center xl:justify-center gap-1.5 min-w-0">
            {data.availableBranches.length > 0 && (
              <div className="flex items-center gap-1 shrink-0">
                <Filter size={13} className="text-[#ff2301] shrink-0" />
                <select
                  value={selectedBranch}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  className={`h-8 max-w-[150px] px-2 rounded-xl border text-xs font-bold truncate outline-none cursor-pointer ${ui.pill}`}
                >
                  <option value="ALL">ทุกสาขา / คลัง</option>
                  {data.availableBranches.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
              {(
                [
                  { id: 'GRID_ALL', label: 'ครบ 3 แผนก' },
                  { id: 'FOCUS_PROCUREMENT_STORE', label: 'จัดซื้อ & คลัง' },
                  { id: 'FOCUS_LOGISTICS_TEAM', label: 'ขนส่ง & ทีม' },
                ] as { id: TvSupplySlide; label: string }[]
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
              title="ซ่อนหรือแสดงยอดมูลค่า PO บนจอทีวี"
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
          {/* Tile 1: Procurement PR & Inbound PO */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                จัดซื้อ: PO รอรับเข้าคลัง (PR รอออก PO {data.procurementSummary.openPrCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.procurementSummary.pendingPoCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ใบ PO</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.procurementSummary.overduePoCount > 0 ? ui.roseBadge : ui.skyBadge
              }`}
            >
              {data.procurementSummary.overduePoCount > 0
                ? `เลยนัด ${data.procurementSummary.overduePoCount}`
                : formatCompactMoney(data.procurementSummary.pendingPoAmount, hideMoney)}
            </span>
          </div>

          {/* Tile 2: Warehouse Pick & Pack Queue */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                คลังสินค้า: ใบเบิกรอจ่ายของ (จ่ายเดือนนี้ {data.warehouseSummary.dispensedMonthCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.warehouseSummary.waitingPickCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ใบเบิกพร้อมจัด</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.warehouseSummary.waitingTransportSignCount > 0 ? ui.violetBadge : ui.amberBadge
              }`}
            >
              {data.warehouseSummary.waitingTransportSignCount > 0
                ? `รอขนส่งรับ ${data.warehouseSummary.waitingTransportSignCount}`
                : `รออนุมัติ ${data.warehouseSummary.pendingApprovalCount}`}
            </span>
          </div>

          {/* Tile 3: Logistics Active Fleet & Today's Stops */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                ขนส่ง: เที่ยวรถวันนี้ (กำลังวิ่งส่ง {data.logisticsSummary.activeInTransitCount} คัน)
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.logisticsSummary.tripsTodayCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>ทริปวันนี้</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${ui.emeraldBadge}`}>
              ส่งวันนี้ {data.logisticsSummary.stopsTodayDelivered}/{data.logisticsSummary.stopsTodayTotal} จุด
            </span>
          </div>

          {/* Tile 4: Inbound Receipts & Equipment Returns */}
          <div
            className={`min-w-0 overflow-hidden rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 h-[74px] ${ui.card}`}
          >
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-bold truncate ${ui.muted}`}>
                รับ PO เข้าคลังเดือนนี้ (ใบรับคืนสินค้า {data.warehouseSummary.goodsReturnsMonthCount})
              </div>
              <div className={`text-lg lg:text-xl font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                {data.procurementSummary.receivedPoMonthCount}{' '}
                <span className={`text-xs font-bold ${ui.muted}`}>PO รับแล้ว</span>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-xs font-black font-mono shrink-0 ${
                data.warehouseSummary.returnPendingCount > 0 ? ui.violetBadge : ui.emeraldBadge
              }`}
            >
              รอคืนของ {data.warehouseSummary.returnPendingCount}
            </span>
          </div>
        </div>

        {/* =================================================================== */}
        {/* SLIDE 1: ALL 3 DEPARTMENTS IN SYMMETRICAL 12-COL BENTO GRID         */}
        {/* =================================================================== */}
        {activeSlide === 'GRID_ALL' && (
          <div className="flex-1 min-w-0 flex flex-col gap-3.5">
            {/* MIDDLE ROW: [4 cols Fulfillment Health Gauge] + [8 cols 5-Stage End-to-End Flow] */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch min-w-0">
              {/* 1. อัตราสำเร็จคลัง • จัดซื้อ • ขนส่ง */}
              <section
                className={`lg:col-span-4 min-w-0 overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3.5 h-full ${ui.card}`}
              >
                <div className="flex items-center justify-between gap-2 min-h-[40px]">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.redBadge}`}>
                      <PackageCheck size={17} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className={`text-sm font-black truncate ${ui.heading}`}>
                        อัตราสำเร็จคลัง • จัดซื้อ • ขนส่ง
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        ภาพรวมการรับของ จ่ายใบเบิก และจัดส่งถึงปลายทางเดือนนี้
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-black shrink-0 ${
                      data.fulfillmentHealth.urgentAttentionCount === 0
                        ? ui.emeraldBadge
                        : ui.amberBadge
                    }`}
                  >
                    {data.fulfillmentHealth.urgentAttentionCount === 0
                      ? 'คล่องตัวปกติ'
                      : `เร่งด่วน ${data.fulfillmentHealth.urgentAttentionCount}`}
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
                          stroke={fulfillRateClamped >= 75 ? '#10b981' : '#ff2301'}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringStrokeOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className={`text-xl font-black font-mono tabular-nums leading-none ${ui.heading}`}>
                          {fulfillRateClamped}%
                        </span>
                        <span className={`text-[10px] font-bold mt-1 ${ui.muted}`}>สำเร็จตามคิว</span>
                      </div>
                    </div>
                  </div>

                  <div className="col-span-7 flex flex-col gap-2 min-w-0">
                    <div className={`rounded-xl border px-3 py-2 min-w-0 overflow-hidden ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={ui.muted}>สำเร็จเดือนนี้</span>
                        <span className="font-bold text-emerald-600">
                          {data.fulfillmentHealth.completedOpsMonthCount} รายการ
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        ส่งสำเร็จ {data.logisticsSummary.stopsMonthDelivered} จุด • จ่ายเบิก{' '}
                        {data.warehouseSummary.dispensedMonthCount}
                      </div>
                    </div>

                    <div className={`rounded-xl border px-3 py-2 min-w-0 overflow-hidden ${ui.subCard}`}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={ui.muted}>รายการต้องเร่งติดตาม</span>
                        <span className="font-bold text-[#ff2301]">
                          PO เลยนัด {data.procurementSummary.overduePoCount}
                        </span>
                      </div>
                      <div className={`text-sm font-black font-mono tabular-nums truncate mt-0.5 ${ui.heading}`}>
                        รอจ่าย {data.warehouseSummary.waitingPickCount} • ตกค้าง{' '}
                        {data.logisticsSummary.failedOrRescheduledStopsCount} จุด
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom PO Inbound Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className={ui.muted}>
                      อัตรารับสินค้า PO เข้าคลัง ({data.procurementSummary.receivedPoMonthCount}/
                      {data.procurementSummary.receivedPoMonthCount +
                        data.procurementSummary.pendingPoCount}
                      )
                    </span>
                    <span className={`font-mono font-bold ${ui.heading}`}>
                      {data.fulfillmentHealth.poInboundCompletionPct}% รับเข้าแล้ว
                    </span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${ui.trackBg}`}>
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${Math.min(100, data.fulfillmentHealth.poInboundCompletionPct)}%` }}
                    />
                  </div>
                </div>
              </section>

              {/* 2. สายพานงานต้นน้ำถึงปลายน้ำ 5 ขั้นตอน */}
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
                        สายพานงานต้นน้ำถึงปลายน้ำ (Supply Chain Flow)
                      </h2>
                      <p className={`text-[11px] truncate ${ui.muted}`}>
                        เชื่อมสถานะต่อเนื่องตั้งแต่ขอซื้อ PR • สั่งซื้อ PO • จัดของคลังสินค้า • จนถึงรถขนส่งส่งมอบหน้างาน
                      </p>
                    </div>
                  </div>

                  <span className={`px-3 py-1 rounded-xl border text-[11px] font-bold shrink-0 ${ui.pill}`}>
                    วางแผนทริปล่วงหน้า:{' '}
                    <strong className="text-sky-600">
                      {data.logisticsSummary.plannedUpcomingCount} ทริป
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
                          <span className={`text-xs font-bold ml-1 ${ui.muted}`}>รายการ</span>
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

            {/* BOTTOM ROW: 3 EQUAL 4-COLUMN DEPARTMENT CARDS (PROCUREMENT | WAREHOUSE | LOGISTICS) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 items-stretch min-w-0">
              <ProcurementFeedCard
                items={pagedProcurement.items}
                page={pagedProcurement.page}
                totalPages={pagedProcurement.totalPages}
                summary={data.procurementSummary}
                hideMoney={hideMoney}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setProcPageIdx}
                ui={ui}
                className="lg:col-span-4"
              />

              <WarehouseQueueCard
                items={pagedWarehouse.items}
                page={pagedWarehouse.page}
                totalPages={pagedWarehouse.totalPages}
                summary={data.warehouseSummary}
                rowSlots={ROWS_PER_CARD_GRID}
                onSelectPage={setWhPageIdx}
                ui={ui}
                className="lg:col-span-4"
              />

              <LogisticsAndTeamCard
                trips={data.logisticsTrips}
                team={data.teamLeaderboard}
                logisticsSummary={data.logisticsSummary}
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
        {/* SLIDE 2: FOCUS — PROCUREMENT (PR/PO) & WAREHOUSE REQUISITIONS       */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_PROCUREMENT_STORE' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 items-stretch min-w-0">
            <ProcurementFeedCard
              items={data.procurementItems.slice(0, ROWS_PER_CARD_FOCUS)}
              page={1}
              totalPages={1}
              summary={data.procurementSummary}
              hideMoney={hideMoney}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={() => {}}
              ui={ui}
              className="lg:col-span-6"
            />
            <WarehouseQueueCard
              items={data.warehouseItems.slice(0, ROWS_PER_CARD_FOCUS)}
              page={1}
              totalPages={1}
              summary={data.warehouseSummary}
              rowSlots={ROWS_PER_CARD_FOCUS}
              onSelectPage={() => {}}
              ui={ui}
              className="lg:col-span-6"
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* SLIDE 3: FOCUS — LOGISTICS FLEET TRIPS & TEAM LEADERBOARD           */}
        {/* =================================================================== */}
        {activeSlide === 'FOCUS_LOGISTICS_TEAM' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 items-stretch min-w-0">
            <LogisticsAndTeamCard
              trips={data.logisticsTrips}
              team={data.teamLeaderboard}
              logisticsSummary={data.logisticsSummary}
              rightTab="TRIPS"
              onSelectTab={() => {}}
              pageIdx={0}
              totalPages={1}
              onSelectPage={() => {}}
              rowSlots={ROWS_PER_CARD_FOCUS}
              ui={ui}
              className="lg:col-span-7"
            />
            <LogisticsAndTeamCard
              trips={data.logisticsTrips}
              team={data.teamLeaderboard}
              logisticsSummary={data.logisticsSummary}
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
      </main>

      {/* ── 3. BOTTOM LIVE ACTIVITY TICKER ── */}
      <footer className={`h-9 border-t px-4 lg:px-6 flex items-center gap-3 overflow-hidden shrink-0 ${ui.footer}`}>
        <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#ff2301] text-white text-[11px] font-black tracking-wide shrink-0">
          <Truck size={12} />
          <span>อัปเดตคลัง•จัดซื้อ•ขนส่ง</span>
        </div>

        <div className="flex-1 overflow-hidden">
          <div className="flex items-center gap-6 whitespace-nowrap overflow-hidden text-xs">
            {data.tickerEvents.slice(0, 4).map((ev, idx) => {
              const badgeCls =
                ev.category === 'LOGISTICS'
                  ? ui.emeraldBadge
                  : ev.category === 'WAREHOUSE'
                  ? ui.violetBadge
                  : ui.skyBadge;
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
/* SUB-COMPONENT 2: PROCUREMENT PR & INBOUND PO CARD                          */
/* ────────────────────────────────────────────────────────────────────────── */
function ProcurementFeedCard({
  items,
  page,
  totalPages,
  summary,
  hideMoney,
  rowSlots,
  onSelectPage,
  ui,
  className = '',
}: {
  items: TvProcurementQueueItem[];
  page: number;
  totalPages: number;
  summary: SupplyChainTvBoardData['procurementSummary'];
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
            <ShoppingCart size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              จัดซื้อ: PR รอสั่งซื้อ &amp; PO รอรับของ
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              PR รอออก PO {summary.openPrCount} • PO รอเข้าคลัง {summary.pendingPoCount}
            </p>
          </div>
        </div>

        <span
          className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${
            summary.overduePoCount > 0 ? ui.roseBadge : ui.skyBadge
          }`}
        >
          <span>
            {summary.overduePoCount > 0
              ? `เลยนัด ${summary.overduePoCount}`
              : `รับเดือนนี้ ${summary.receivedPoMonthCount}`}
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
              ไม่มีรายการ PR ค้างออก PO หรือ PO ค้างรับเข้าคลัง
            </p>
          </div>
        ) : (
          <>
            {items.map((item) => {
              const toneCls =
                item.statusTone === 'rose'
                  ? ui.roseBadge
                  : item.statusTone === 'amber'
                  ? ui.amberBadge
                  : item.statusTone === 'violet'
                  ? ui.violetBadge
                  : item.statusTone === 'emerald'
                  ? ui.emeraldBadge
                  : ui.skyBadge;

              const docPillCls = item.docType === 'PR' ? ui.amberBadge : ui.skyBadge;

              return (
                <div
                  key={item.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${docPillCls}`}>
                        {item.docNumber}
                      </span>
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {item.vendorOrRequester}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="font-semibold shrink-0 max-w-[130px] truncate">
                        {item.projectOrJobName}
                      </span>
                      <span className="shrink-0">•</span>
                      <span className="truncate min-w-0 flex-1">{item.itemSummary}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                      {item.statusLabel}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {item.docType === 'PO' && item.amount
                        ? `${formatCompactMoney(item.amount, hideMoney)} • ${formatShortDateBkk(item.dueDateIso)}`
                        : `วันที่ ${formatShortDateBkk(item.dueDateIso)}`}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-proc-${idx}`}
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
        rightHint={`คิวจัดซื้อรวม ${summary.openPrCount + summary.pendingPoCount} รายการ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 3: WAREHOUSE REQUISITION & RETURN QUEUE CARD                 */
/* ────────────────────────────────────────────────────────────────────────── */
function WarehouseQueueCard({
  items,
  page,
  totalPages,
  summary,
  rowSlots,
  onSelectPage,
  ui,
  className = '',
}: {
  items: TvWarehouseReqItem[];
  page: number;
  totalPages: number;
  summary: SupplyChainTvBoardData['warehouseSummary'];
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
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.violetBadge}`}>
            <Boxes size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              คลังสินค้า: คิวใบเบิกวัสดุ &amp; รับคืนของ
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              จ่ายเดือนนี้ {summary.dispensedMonthCount} • รอคืนอุปกรณ์ {summary.returnPendingCount}
            </p>
          </div>
        </div>

        <span
          className={`h-8 px-3 rounded-xl border inline-flex items-center gap-1 font-mono text-xs font-black shrink-0 ${
            summary.waitingPickCount > 0 ? ui.redBadge : ui.emeraldBadge
          }`}
        >
          <span>รอจ่าย {summary.waitingPickCount}</span>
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
            <ClipboardList size={24} className={ui.muted} />
            <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
              ไม่มีคิวใบเบิกค้างจ่ายหรือค้างรับคืนในสาขาที่เลือก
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
                  : item.statusTone === 'sky'
                  ? ui.skyBadge
                  : item.statusTone === 'emerald'
                  ? ui.emeraldBadge
                  : ui.amberBadge;

              const reqWho = item.requesterNickname
                ? `${item.requesterName} (${item.requesterNickname})`
                : item.requesterName;

              return (
                <div
                  key={item.id}
                  className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                >
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.violetBadge}`}>
                        {item.requisitionNumber}
                      </span>
                      <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                        {item.projectOrSite}
                      </span>
                    </div>
                    <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                      <span className="truncate min-w-0 flex-1">{item.itemSummary}</span>
                      <span className="shrink-0">•</span>
                      <span className="font-semibold shrink-0 max-w-[125px] truncate">{reqWho}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-1 space-y-0.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                      {item.statusLabel}
                    </span>
                    <div className={`text-[10px] font-mono ${ui.muted}`}>
                      {item.itemCount > 0 ? `${item.itemCount} รายการ • ` : ''}
                      {formatShortDateBkk(item.updatedAtIso)}
                    </div>
                  </div>
                </div>
              );
            })}
            {Array.from({ length: emptyCount }).map((_, idx) => (
              <div
                key={`empty-wh-${idx}`}
                className={`min-w-0 overflow-hidden rounded-xl border border-dashed ${ui.emptySlot}`}
              />
            ))}
          </>
        )}
      </div>

      <CardPagerFooter
        page={page}
        totalPages={totalPages}
        accentClass="bg-violet-500"
        onSelectPage={onSelectPage}
        rightHint={`คิวคลังสินค้า ${
          summary.waitingPickCount + summary.waitingTransportSignCount + summary.returnPendingCount
        } รายการ`}
        ui={ui}
      />
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* SUB-COMPONENT 4: LOGISTICS FLEET TRIPS & TEAM LEADERBOARD CARD             */
/* ────────────────────────────────────────────────────────────────────────── */
function LogisticsAndTeamCard({
  trips,
  team,
  logisticsSummary,
  rightTab,
  onSelectTab,
  pageIdx,
  totalPages,
  onSelectPage,
  rowSlots,
  ui,
  className = '',
}: {
  trips: TvLogisticsTripItem[];
  team: TvSupplyTeamMemberEntry[];
  logisticsSummary: SupplyChainTvBoardData['logisticsSummary'];
  rightTab: 'TRIPS' | 'TEAM';
  onSelectTab: (tab: 'TRIPS' | 'TEAM') => void;
  pageIdx: number;
  totalPages: number;
  onSelectPage: (idx: number) => void;
  rowSlots: number;
  ui: ThemeTokens;
  className?: string;
}) {
  const slicedTrips = trips.slice(pageIdx * rowSlots, (pageIdx + 1) * rowSlots);
  const slicedTeam = team.slice(pageIdx * rowSlots, (pageIdx + 1) * rowSlots);
  const activeCount = rightTab === 'TRIPS' ? slicedTrips.length : slicedTeam.length;
  const emptyCount = Math.max(0, rowSlots - activeCount);

  return (
    <section
      className={`min-w-0 w-full overflow-hidden rounded-2xl border p-4 flex flex-col justify-between gap-3 h-full ${ui.card} ${className}`}
    >
      <div className="flex items-center justify-between gap-2 min-h-[40px] min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${ui.emeraldBadge}`}>
            {rightTab === 'TRIPS' ? <Truck size={17} /> : <Award size={17} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`text-sm font-black truncate ${ui.heading}`}>
              ขนส่ง: ตารางเที่ยวรถ &amp; ผลงานทีม
            </h2>
            <p className={`text-[11px] truncate ${ui.muted}`}>
              {rightTab === 'TRIPS'
                ? `วันนี้ ${logisticsSummary.tripsTodayCount} ทริป • กำลังวิ่ง ${logisticsSummary.activeInTransitCount} คัน`
                : 'เฉพาะพนักงานคลัง • จัดซื้อ • ขนส่ง'}
            </p>
          </div>
        </div>

        <div className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${ui.segmentedWrap}`}>
          <button
            type="button"
            onClick={() => onSelectTab('TRIPS')}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
              rightTab === 'TRIPS'
                ? 'bg-[#ff2301] text-white shadow-2xs'
                : `${ui.muted} hover:opacity-90`
            }`}
          >
            เที่ยวรถ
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
        {rightTab === 'TRIPS' ? (
          slicedTrips.length === 0 ? (
            <div
              style={{ gridRow: `span ${rowSlots} / span ${rowSlots}` }}
              className={`min-w-0 overflow-hidden rounded-xl border border-dashed flex flex-col items-center justify-center p-5 text-center ${ui.subCard}`}
            >
              <Truck size={24} className={ui.muted} />
              <p className={`text-xs font-bold mt-2 ${ui.muted}`}>
                ยังไม่มีทริปรถจัดส่งในสาขาที่เลือก
              </p>
            </div>
          ) : (
            <>
              {slicedTrips.map((trip) => {
                const toneCls =
                  trip.statusTone === 'emerald'
                    ? ui.emeraldBadge
                    : trip.statusTone === 'sky'
                    ? ui.skyBadge
                    : trip.statusTone === 'violet'
                    ? ui.violetBadge
                    : ui.amberBadge;

                const driverLabel = trip.driverNickname
                  ? `${trip.driverName} (${trip.driverNickname})`
                  : trip.driverName;

                return (
                  <div
                    key={trip.id}
                    className={`min-w-0 w-full overflow-hidden px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 h-full ${ui.subCard}`}
                  >
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-black shrink-0 ${ui.emeraldBadge}`}>
                          {trip.tripNumber}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${ui.pill}`}>
                          {trip.vehicleLabel}
                        </span>
                        <span className={`text-xs font-black truncate min-w-0 flex-1 ${ui.heading}`}>
                          {trip.routeZone}
                        </span>
                      </div>
                      <div className={`text-[11px] flex items-center gap-1.5 min-w-0 overflow-hidden mt-0.5 ${ui.muted}`}>
                        <span className="font-mono font-semibold shrink-0">
                          ส่ง {trip.deliveredStops}/{trip.totalStops} จุด
                        </span>
                        <span className="shrink-0">•</span>
                        <span className="font-semibold shrink-0 max-w-[140px] truncate">{driverLabel}</span>
                        <span className="shrink-0">•</span>
                        <span className="truncate min-w-0 flex-1">{trip.originBranch}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 pl-1 space-y-0.5">
                      <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${toneCls}`}>
                        {trip.statusLabel}
                      </span>
                      <div className={`text-[10px] font-mono ${ui.muted}`}>
                        {trip.isToday
                          ? trip.departureTime
                            ? `วันนี้ ${trip.departureTime} น.`
                            : 'ออกรถวันนี้'
                          : formatShortDateBkk(trip.tripDateIso)}
                      </div>
                    </div>
                  </div>
                );
              })}
              {Array.from({ length: emptyCount }).map((_, idx) => (
                <div
                  key={`empty-trip-${idx}`}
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
              ยังไม่มีข้อมูลปฏิบัติงานทีมคลัง จัดซื้อ และขนส่งในเดือนนี้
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

              const deptCls =
                person.departmentBadge === 'ขนส่ง'
                  ? ui.emeraldBadge
                  : person.departmentBadge === 'คลังสินค้า'
                  ? ui.violetBadge
                  : ui.skyBadge;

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
                      <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 ${deptCls}`}>
                        {person.departmentBadge}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 mt-1 min-w-0">
                      <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${ui.trackBg}`}>
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                          style={{ width: `${Math.min(100, person.scoreBarPercent)}%` }}
                        />
                      </div>
                      <span className={`text-[10px] font-mono shrink-0 truncate max-w-[135px] ${ui.muted}`}>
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
                key={`empty-tm-${idx}`}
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
          rightTab === 'TRIPS'
            ? `ส่งสำเร็จเดือนนี้ ${logisticsSummary.stopsMonthDelivered} จุด`
            : `ทีมปฏิบัติงานเดือนนี้ ${team.length} ท่าน`
        }
        ui={ui}
      />
    </section>
  );
}
