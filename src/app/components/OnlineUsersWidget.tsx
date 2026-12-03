'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Users,
  Search,
  X,
  ChevronDown,
  ChevronRight,
  Building2,
  MapPin,
  Loader2,
} from 'lucide-react';
import {
  DEPARTMENT_DISPLAY_ORDER,
  useOnlinePresence,
  type OnlineActivityStatus,
  type OnlineUserEntry,
} from '@/app/lib/onlinePresenceClient';
import { getActiveCompanyDirectory } from '@/app/actions/presence';
import {
  getPersonInitial,
  type PresenceDepartmentKey,
  type PresenceUserProfile,
} from '@/app/lib/presenceDepartments';

type OnlineUsersWidgetProps = {
  userId?: string;
  userFullName?: string;
  userRole?: string;
  isMobile?: boolean;
  isExpanded?: boolean;
  onMouseEnter?: (e: React.MouseEvent) => void;
  onMouseLeave?: () => void;
};

type StatusFilter = 'ONLINE_ALL' | OnlineActivityStatus | 'offline';

type DisplayPersonEntry = PresenceUserProfile & {
  displayStatus: OnlineActivityStatus | 'offline';
  lastActiveAt?: number;
};

const DIRECTORY_SESSION_CACHE_KEY = 'crm_company_directory_v2';
const DIRECTORY_SESSION_TTL_MS = 5 * 60 * 1000;

function formatIdleDuration(lastActiveAt: number, nowMs: number): string {
  const diffMins = Math.max(1, Math.floor((nowMs - lastActiveAt) / 60000));
  if (diffMins < 60) return `${diffMins} นาที`;
  const hrs = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return mins > 0 ? `${hrs} ชม. ${mins} น.` : `${hrs} ชม.`;
}

export default function OnlineUsersWidget({
  userId,
  userFullName,
  userRole,
  isMobile = false,
  isExpanded = false,
  onMouseEnter,
  onMouseLeave,
}: OnlineUsersWidgetProps) {
  const { users: onlineUsers, activeCount, idleCount, totalCount, connected } =
    useOnlinePresence({
      userId,
      userFullName,
      userRole,
    });

  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ONLINE_ALL');
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>(
    {}
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [directory, setDirectory] = useState<PresenceUserProfile[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Lazily load company active directory when popover opens (cached 5m in sessionStorage)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const loadDirectory = async () => {
      try {
        const raw = sessionStorage.getItem(DIRECTORY_SESSION_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (
            Array.isArray(parsed?.data) &&
            typeof parsed?.ts === 'number' &&
            Date.now() - parsed.ts < DIRECTORY_SESSION_TTL_MS
          ) {
            setDirectory(parsed.data);
            return;
          }
        }
      } catch {
        // Ignore storage error
      }

      setLoadingDirectory(true);
      try {
        const rows = await getActiveCompanyDirectory();
        if (!cancelled && Array.isArray(rows)) {
          setDirectory(rows);
          try {
            sessionStorage.setItem(
              DIRECTORY_SESSION_CACHE_KEY,
              JSON.stringify({ data: rows, ts: Date.now() })
            );
          } catch {
            // Ignore storage error
          }
        }
      } finally {
        if (!cancelled) setLoadingDirectory(false);
      }
    };

    void loadDirectory();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Refresh relative idle minutes while panel is open
  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const focusTimer = setTimeout(() => {
      if (!isMobile) searchInputRef.current?.focus();
    }, 60);
    const tick = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      clearTimeout(focusTimer);
      clearInterval(tick);
    };
  }, [isOpen, isMobile]);

  // Close on Escape or outside click
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    }

    function handlePointerDown(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, {
      passive: true,
    });
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  const directoryLookup = useMemo(() => {
    const byUserId = new Map<string, PresenceUserProfile>();
    const byEmpId = new Map<string, PresenceUserProfile>();
    for (const d of directory) {
      byUserId.set(d.userId, d);
      const empKey = (d.employeeId || '').trim().toUpperCase();
      if (empKey) byEmpId.set(empKey, d);
    }
    return { byUserId, byEmpId };
  }, [directory]);

  const enrichedOnlineUsers = useMemo<OnlineUserEntry[]>(() => {
    if (directory.length === 0) return onlineUsers;
    return onlineUsers.map((u) => {
      const empKey = (u.employeeId || '').trim().toUpperCase();
      const dirMatch =
        directoryLookup.byUserId.get(u.userId) ||
        (empKey ? directoryLookup.byEmpId.get(empKey) : undefined);
      if (!dirMatch) return u;
      return {
        ...u,
        nickname: dirMatch.nickname ?? u.nickname,
        positionLabel: dirMatch.positionLabel || u.positionLabel,
        branch: dirMatch.branch ?? u.branch,
        deptKey: dirMatch.deptKey,
        deptLabel: dirMatch.deptLabel,
      };
    });
  }, [onlineUsers, directory.length, directoryLookup]);

  const offlineUsers = useMemo<DisplayPersonEntry[]>(() => {
    if (directory.length === 0) return [];
    const onlineUserIds = new Set<string>();
    const onlineEmpIds = new Set<string>();
    for (const u of enrichedOnlineUsers) {
      onlineUserIds.add(u.userId);
      if (u.employeeId) onlineEmpIds.add(u.employeeId.trim().toUpperCase());
    }

    return directory
      .filter((d) => {
        if (onlineUserIds.has(d.userId)) return false;
        const empKey = (d.employeeId || '').trim().toUpperCase();
        if (empKey && onlineEmpIds.has(empKey)) return false;
        return true;
      })
      .map((d) => ({
        ...d,
        displayStatus: 'offline' as const,
      }));
  }, [directory, enrichedOnlineUsers]);

  const matchesQuery = (u: PresenceUserProfile, q: string) => {
    if (!q) return true;
    return (
      u.fullName.toLowerCase().includes(q) ||
      Boolean(u.nickname && u.nickname.toLowerCase().includes(q)) ||
      Boolean(u.employeeId && u.employeeId.toLowerCase().includes(q)) ||
      u.deptLabel.toLowerCase().includes(q) ||
      u.positionLabel.toLowerCase().includes(q) ||
      Boolean(u.branch && u.branch.toLowerCase().includes(q))
    );
  };

  const filteredEntries = useMemo<DisplayPersonEntry[]>(() => {
    const q = searchQuery.trim().toLowerCase();

    if (statusFilter === 'offline') {
      return offlineUsers.filter((u) => matchesQuery(u, q));
    }

    return enrichedOnlineUsers
      .filter((u) => {
        if (statusFilter !== 'ONLINE_ALL' && u.status !== statusFilter) {
          return false;
        }
        return matchesQuery(u, q);
      })
      .map((u: OnlineUserEntry) => ({
        ...u,
        displayStatus: u.status,
      }));
  }, [enrichedOnlineUsers, offlineUsers, searchQuery, statusFilter]);

  const offlineSearchMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || statusFilter === 'offline') return 0;
    return offlineUsers.filter((u) => matchesQuery(u, q)).length;
  }, [offlineUsers, searchQuery, statusFilter]);

  const groupedByDepartment = useMemo(() => {
    const map = new Map<
      PresenceDepartmentKey,
      {
        deptKey: PresenceDepartmentKey;
        deptLabel: string;
        items: DisplayPersonEntry[];
      }
    >();

    for (const u of filteredEntries) {
      const key = u.deptKey || 'OTHER';
      const existing = map.get(key);
      if (existing) {
        existing.items.push(u);
      } else {
        map.set(key, {
          deptKey: key,
          deptLabel: u.deptLabel || 'แผนกอื่นๆ',
          items: [u],
        });
      }
    }

    for (const group of map.values()) {
      group.items.sort((a, b) => {
        const rank = (s: DisplayPersonEntry['displayStatus']) =>
          s === 'active' ? 0 : s === 'idle' ? 1 : 2;
        if (rank(a.displayStatus) !== rank(b.displayStatus)) {
          return rank(a.displayStatus) - rank(b.displayStatus);
        }
        return a.fullName.localeCompare(b.fullName, 'th');
      });
    }

    return DEPARTMENT_DISPLAY_ORDER.filter((k) => map.has(k)).map(
      (k) => map.get(k)!
    );
  }, [filteredEntries]);

  const toggleDeptCollapse = (deptKey: string) => {
    setCollapsedDepts((prev) => ({
      ...prev,
      [deptKey]: !prev[deptKey],
    }));
  };

  if (!userId) return null;

  const popoverPanel =
    isOpen && mounted
      ? createPortal(
          <>
            {isMobile && (
              <div
                className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-[75] animate-in fade-in duration-150"
                onClick={() => setIsOpen(false)}
              />
            )}
            <div
              ref={panelRef}
              className={`fixed z-[80] bg-white rounded-2xl shadow-2xl border border-slate-200/90 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
                isMobile
                  ? 'inset-x-3 bottom-4 max-h-[82vh]'
                  : isExpanded
                    ? 'left-[274px] bottom-4 w-[390px] max-h-[min(660px,calc(100vh-32px))]'
                    : 'left-[86px] bottom-4 w-[390px] max-h-[min(660px,calc(100vh-32px))]'
              }`}
            >
              {/* Header */}
              <div className="px-4 pt-4 pb-3 border-b border-slate-100 bg-gradient-to-r from-emerald-50/70 via-white to-white shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-xs shrink-0 relative">
                      <Users size={16} strokeWidth={2.5} />
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white animate-ping" />
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-black text-slate-900 truncate">
                          ผู้ใช้งานออนไลน์
                        </h3>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-black">
                          {totalCount} คน
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 font-medium truncate">
                        {connected
                          ? 'อัปเดตสถานะสดแบบเรียลไทม์ทั้งบริษัท'
                          : 'กำลังเชื่อมต่อสัญญาณเรียลไทม์...'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
                    title="ปิดหน้าต่าง"
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Status Filter Pills (4 Tabs: Online All / Active / Idle / Offline) */}
                <div className="grid grid-cols-4 gap-1 mt-3">
                  <button
                    type="button"
                    onClick={() => setStatusFilter('ONLINE_ALL')}
                    className={`py-1.5 px-1.5 rounded-xl text-[10px] font-bold transition-all border truncate ${
                      statusFilter === 'ONLINE_ALL'
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    ออนไลน์ ({totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('active')}
                    className={`py-1.5 px-1.5 rounded-xl text-[10px] font-bold transition-all border flex items-center justify-center gap-1 truncate ${
                      statusFilter === 'active'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50/50'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate">ใช้งาน ({activeCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('idle')}
                    className={`py-1.5 px-1.5 rounded-xl text-[10px] font-bold transition-all border flex items-center justify-center gap-1 truncate ${
                      statusFilter === 'idle'
                        ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50/50'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span className="truncate">ค้างจอ ({idleCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('offline')}
                    className={`py-1.5 px-1.5 rounded-xl text-[10px] font-bold transition-all border flex items-center justify-center gap-1 truncate ${
                      statusFilter === 'offline'
                        ? 'bg-slate-600 text-white border-slate-600 shadow-2xs'
                        : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                    <span className="truncate">
                      ออฟไลน์ ({loadingDirectory && directory.length === 0 ? '...' : offlineUsers.length})
                    </span>
                  </button>
                </div>

                {/* Search Input */}
                <div className="relative mt-2.5">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อ, ชื่อเล่น, แผนก หรือสาขา..."
                    className="w-full pl-8 pr-8 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 text-slate-800 placeholder:text-slate-400 transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              {/* Department Grouped List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar bg-slate-50/40">
                {statusFilter === 'offline' &&
                loadingDirectory &&
                directory.length === 0 ? (
                  <div className="py-12 text-center flex flex-col items-center gap-2">
                    <Loader2 size={22} className="animate-spin text-slate-400" />
                    <p className="text-xs font-bold text-slate-500">
                      กำลังโหลดรายชื่อพนักงาน...
                    </p>
                  </div>
                ) : groupedByDepartment.length === 0 ? (
                  <div className="py-10 text-center space-y-2.5">
                    <Users
                      size={28}
                      className="mx-auto text-slate-300"
                      strokeWidth={1.8}
                    />
                    <p className="text-xs font-bold text-slate-500">
                      ไม่พบรายชื่อที่ตรงกับตัวกรอง
                    </p>
                    {offlineSearchMatchCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter('offline')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 text-white text-[11px] font-bold hover:bg-slate-900 transition-colors"
                      >
                        พบ {offlineSearchMatchCount} คนในแท็บออฟไลน์ — กดดูรายชื่อ
                      </button>
                    )}
                  </div>
                ) : (
                  groupedByDepartment.map((group) => {
                    const isCollapsed = Boolean(collapsedDepts[group.deptKey]);
                    const groupActiveCount = group.items.filter(
                      (i) => i.displayStatus === 'active'
                    ).length;

                    return (
                      <div
                        key={group.deptKey}
                        className="bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-2xs"
                      >
                        <button
                          type="button"
                          onClick={() => toggleDeptCollapse(group.deptKey)}
                          className="w-full px-3 py-2 bg-slate-50/80 hover:bg-slate-100/80 flex items-center justify-between text-left transition-colors"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isCollapsed ? (
                              <ChevronRight
                                size={14}
                                className="text-slate-400 shrink-0"
                              />
                            ) : (
                              <ChevronDown
                                size={14}
                                className="text-slate-500 shrink-0"
                              />
                            )}
                            <Building2
                              size={13}
                              className="text-slate-500 shrink-0"
                            />
                            <span className="text-xs font-extrabold text-slate-800 truncate">
                              {group.deptLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {groupActiveCount > 0 && (
                              <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded-md">
                                ใช้งาน {groupActiveCount}
                              </span>
                            )}
                            <span className="text-[10px] font-black text-slate-600 bg-white border border-slate-200 px-1.5 py-0.5 rounded-md">
                              {group.items.length} คน
                            </span>
                          </div>
                        </button>

                        {!isCollapsed && (
                          <div className="divide-y divide-slate-100">
                            {group.items.map((person) => {
                              const isSelf = person.userId === userId;
                              const isPersonActive =
                                person.displayStatus === 'active';
                              const isPersonIdle =
                                person.displayStatus === 'idle';

                              return (
                                <div
                                  key={person.userId}
                                  className="px-3 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50/60 transition-colors"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className="relative shrink-0">
                                      <div
                                        className={`w-8 h-8 rounded-xl font-black text-xs flex items-center justify-center border ${
                                          isPersonActive
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : isPersonIdle
                                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                                              : 'bg-slate-100 text-slate-500 border-slate-200'
                                        }`}
                                      >
                                        {getPersonInitial(
                                          person.fullName,
                                          person.nickname
                                        )}
                                      </div>
                                      <span
                                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${
                                          isPersonActive
                                            ? 'bg-emerald-500'
                                            : isPersonIdle
                                              ? 'bg-amber-400'
                                              : 'bg-slate-300'
                                        }`}
                                      />
                                    </div>

                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                          className={`text-xs font-bold truncate ${
                                            person.displayStatus === 'offline'
                                              ? 'text-slate-600'
                                              : 'text-slate-900'
                                          }`}
                                        >
                                          {person.fullName}
                                          {person.nickname
                                            ? ` (${person.nickname})`
                                            : ''}
                                        </span>
                                        {isSelf && (
                                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-900 text-white shrink-0">
                                            คุณ
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-medium truncate mt-0.5">
                                        <span className="truncate">
                                          {person.positionLabel}
                                        </span>
                                        {person.branch && (
                                          <>
                                            <span className="text-slate-300">
                                              •
                                            </span>
                                            <span className="inline-flex items-center gap-0.5 text-slate-500 shrink-0">
                                              <MapPin size={9} />
                                              {person.branch}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Status Badge */}
                                  <div className="shrink-0">
                                    {isPersonActive ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                        กำลังใช้งาน
                                      </span>
                                    ) : isPersonIdle ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                        ค้างจอ{' '}
                                        {formatIdleDuration(
                                          person.lastActiveAt || nowMs,
                                          nowMs
                                        )}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-semibold">
                                        <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                                        ออฟไลน์
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>,
          document.body
        )
      : null;

  if (isMobile || isExpanded) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className={`w-full p-2.5 rounded-xl flex items-center justify-between transition-all duration-200 border text-left ${
            isOpen
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
              : 'bg-gradient-to-r from-emerald-50/60 to-white hover:from-emerald-50 hover:to-emerald-50/30 border-emerald-100/90 text-slate-800'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-inner flex items-center justify-center shrink-0 relative">
              <Users size={17} strokeWidth={2.5} />
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white animate-ping" />
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-sans font-bold text-slate-900 leading-tight truncate">
                ออนไลน์ตอนนี้
              </span>
              <span className="text-[10px] font-sans font-semibold text-emerald-700 mt-0.5 truncate">
                ใช้งาน {activeCount}
                {idleCount > 0 ? ` • ค้างจอ ${idleCount}` : ' คน'}
              </span>
            </div>
          </div>

          <div className="shrink-0 pl-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-black shadow-2xs">
              {totalCount} คน
            </span>
          </div>
        </button>
        {popoverPanel}
      </>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        onMouseEnter={(e) => !isOpen && onMouseEnter?.(e)}
        onMouseLeave={onMouseLeave}
        className={`w-11 h-11 rounded-2xl mx-auto flex items-center justify-center transition-all duration-200 relative group border ${
          isOpen
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-xs'
            : 'bg-emerald-50/60 hover:bg-emerald-50 text-emerald-600 border-emerald-100'
        }`}
      >
        <Users
          size={19}
          strokeWidth={2.3}
          className="transition-transform duration-200 group-hover:scale-105"
        />
        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-emerald-600 text-white text-[9px] font-black rounded-full flex items-center justify-center border-2 border-white shadow-xs">
          {totalCount > 99 ? '99+' : totalCount}
        </span>
      </button>
      {popoverPanel}
    </>
  );
}
