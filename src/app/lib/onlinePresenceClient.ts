'use client';

import { useEffect, useState } from 'react';
import { createClient as createSupabaseClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { getMyPresenceProfile } from '@/app/actions/presence';
import {
  DEPARTMENT_DISPLAY_ORDER,
  resolvePresenceDepartment,
  type PresenceDepartmentKey,
  type PresenceUserProfile,
} from '@/app/lib/presenceDepartments';

export { DEPARTMENT_DISPLAY_ORDER };
export type { PresenceDepartmentKey, PresenceUserProfile };

export type OnlineActivityStatus = 'active' | 'idle';

export interface OnlineUserEntry extends PresenceUserProfile {
  status: OnlineActivityStatus;
  lastActiveAt: number;
  onlineAt: number;
}

export interface OnlinePresenceSnapshot {
  users: OnlineUserEntry[];
  activeCount: number;
  idleCount: number;
  totalCount: number;
  connected: boolean;
}

const CHANNEL_NAME = 'crm:company-online-v1';
const IDLE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes without interaction -> Idle
const IDLE_CHECK_INTERVAL_MS = 20 * 1000; // Check idle transition every 20s
const ACTIVITY_THROTTLE_MS = 10 * 1000; // Throttle DOM activity timestamps to 10s
const HEARTBEAT_TRACK_MS = 3 * 60 * 1000; // Refresh lastActiveAt on channel every 3m while active
const PROFILE_STORAGE_TTL_MS = 30 * 60 * 1000; // Cache profile in sessionStorage for 30m
const PROFILE_STORAGE_PREFIX = 'crm_presence_profile_v2:';

type PresencePayload = PresenceUserProfile & {
  status: OnlineActivityStatus;
  lastActiveAt: number;
  onlineAt: number;
  tabId: string;
};

class OnlinePresenceStore {
  private supabase: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private currentUserId: string | null = null;
  private profile: PresenceUserProfile | null = null;
  private profilePromise: Promise<PresenceUserProfile | null> | null = null;
  private tabId: string = Math.random().toString(36).slice(2, 10);

  private localStatus: OnlineActivityStatus = 'active';
  private lastActiveAt: number = Date.now();
  private lastTrackedAt: number = 0;
  private onlineAt: number = Date.now();
  private subscribed: boolean = false;
  private idleTimer: ReturnType<typeof setInterval> | null = null;
  private listenersAttached: boolean = false;

  private snapshot: OnlinePresenceSnapshot = {
    users: [],
    activeCount: 0,
    idleCount: 0,
    totalCount: 0,
    connected: false,
  };

  private subscribers = new Set<(snap: OnlinePresenceSnapshot) => void>();

  public getSnapshot(): OnlinePresenceSnapshot {
    return this.snapshot;
  }

  public subscribe(cb: (snap: OnlinePresenceSnapshot) => void): () => void {
    this.subscribers.add(cb);
    cb(this.snapshot);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  private emit(next: OnlinePresenceSnapshot) {
    this.snapshot = next;
    this.subscribers.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  private readCachedProfile(userId: string): PresenceUserProfile | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = sessionStorage.getItem(`${PROFILE_STORAGE_PREFIX}${userId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed?.data &&
        typeof parsed.ts === 'number' &&
        Date.now() - parsed.ts < PROFILE_STORAGE_TTL_MS
      ) {
        return parsed.data as PresenceUserProfile;
      }
    } catch {
      // Ignore storage error
    }
    return null;
  }

  private writeCachedProfile(userId: string, data: PresenceUserProfile) {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(
        `${PROFILE_STORAGE_PREFIX}${userId}`,
        JSON.stringify({ data, ts: Date.now() })
      );
    } catch {
      // Ignore storage error
    }
  }

  public async initForUser(fallback: {
    userId?: string;
    userFullName?: string;
    userRole?: string;
  }) {
    if (typeof window === 'undefined' || !fallback.userId) return;

    // Already initialized for this exact user
    if (this.currentUserId === fallback.userId && (this.channel || this.profilePromise)) {
      return;
    }

    // Switching user in same tab
    if (this.currentUserId && this.currentUserId !== fallback.userId) {
      await this.teardown();
    }

    this.currentUserId = fallback.userId;
    this.onlineAt = Date.now();
    this.lastActiveAt = Date.now();
    this.localStatus = 'active';

    // Provide instant optimistic self entry while connecting
    const cachedProfile = this.readCachedProfile(fallback.userId);
    const initialProfile: PresenceUserProfile = cachedProfile || {
      userId: fallback.userId,
      employeeId: '',
      fullName: fallback.userFullName || 'ผู้ใช้งาน',
      nickname: null,
      role: fallback.userRole || 'พนักงาน',
      positionLabel: fallback.userRole || 'พนักงาน',
      branch: null,
      deptKey: 'OTHER',
      deptLabel: 'กำลังโหลดข้อมูล...',
    };
    this.profile = initialProfile;
    this.recomputeFromChannelState();

    this.attachActivityListeners();

    if (!cachedProfile) {
      this.profilePromise = getMyPresenceProfile()
        .then((resolved) => {
          if (resolved) {
            const needChannelRekey = this.currentUserId !== resolved.userId;
            this.currentUserId = resolved.userId;
            this.profile = resolved;
            this.writeCachedProfile(resolved.userId, resolved);
            if (needChannelRekey) {
              this.connectChannel();
            } else if (this.subscribed) {
              void this.pushTrackState(true);
            } else {
              this.recomputeFromChannelState();
            }
          }
          return resolved;
        })
        .catch(() => null)
        .finally(() => {
          this.profilePromise = null;
        });
    }

    this.connectChannel();
  }

  private connectChannel() {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey || !this.currentUserId) return;

    if (!this.supabase) {
      this.supabase = createSupabaseClient(supabaseUrl, supabaseKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        realtime: {
          params: {
            eventsPerSecond: 5,
          },
        },
      });
    }

    if (this.channel) {
      void this.supabase.removeChannel(this.channel);
      this.channel = null;
    }

    const channel = this.supabase.channel(CHANNEL_NAME, {
      config: {
        presence: {
          key: this.currentUserId,
        },
      },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        this.recomputeFromChannelState();
      })
      .on('presence', { event: 'join' }, () => {
        this.recomputeFromChannelState();
      })
      .on('presence', { event: 'leave' }, () => {
        this.recomputeFromChannelState();
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          this.subscribed = true;
          await this.pushTrackState(true);
          this.recomputeFromChannelState();
        } else if (
          status === 'CLOSED' ||
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT'
        ) {
          this.subscribed = false;
          this.recomputeFromChannelState();
        }
      });

    this.channel = channel;
  }

  private async pushTrackState(force = false) {
    if (!this.channel || !this.subscribed || !this.profile) return;
    const now = Date.now();
    if (!force && now - this.lastTrackedAt < 5000) return;
    this.lastTrackedAt = now;

    const payload: PresencePayload = {
      ...this.profile,
      status: this.localStatus,
      lastActiveAt: this.lastActiveAt,
      onlineAt: this.onlineAt,
      tabId: this.tabId,
    };

    try {
      await this.channel.track(payload);
    } catch {
      // Ignore transient track errors
    }
  }

  private recomputeFromChannelState() {
    const mergedByUser = new Map<string, OnlineUserEntry>();
    const now = Date.now();

    if (this.channel && this.subscribed) {
      const rawState = this.channel.presenceState<PresencePayload>();
      for (const [key, metas] of Object.entries(rawState)) {
        if (!Array.isArray(metas) || metas.length === 0) continue;

        let bestMeta: PresencePayload | null = null;
        let hasActiveTab = false;
        let latestActiveAt = 0;
        let earliestOnlineAt = now;

        for (const m of metas) {
          if (!m || !m.userId) continue;
          const mLastActive = typeof m.lastActiveAt === 'number' ? m.lastActiveAt : now;
          const mOnlineAt = typeof m.onlineAt === 'number' ? m.onlineAt : now;
          const mEffectiveActive =
            m.status === 'active' && now - mLastActive < IDLE_THRESHOLD_MS + 60_000;

          if (mEffectiveActive) hasActiveTab = true;
          if (mLastActive >= latestActiveAt) {
            latestActiveAt = mLastActive;
            bestMeta = m;
          }
          if (mOnlineAt < earliestOnlineAt) {
            earliestOnlineAt = mOnlineAt;
          }
        }

        const chosen = bestMeta || metas[0];
        if (!chosen || !chosen.fullName) continue;

        // Re-classify on the client so even remote tabs still broadcasting v1 payloads
        // (where compound hrDept="ขายและการตลาด" mislabeled Sales as Marketing)
        // are immediately placed into the right department without waiting for tab reload.
        const normalizedDept = resolvePresenceDepartment({
          role: chosen.role || '',
          hrTitle: chosen.positionLabel || '',
          hrDept:
            chosen.deptKey === 'MARKETING' ||
            chosen.deptLabel === 'กำลังโหลดข้อมูล...'
              ? ''
              : chosen.deptLabel || '',
        });

        mergedByUser.set(chosen.userId || key, {
          userId: chosen.userId || key,
          employeeId: chosen.employeeId || '',
          fullName: chosen.fullName,
          nickname: chosen.nickname === '-' ? null : chosen.nickname || null,
          role: chosen.role || 'พนักงาน',
          positionLabel: chosen.positionLabel || chosen.role || 'พนักงาน',
          branch: chosen.branch || null,
          deptKey: normalizedDept.deptKey,
          deptLabel: normalizedDept.deptLabel,
          status: hasActiveTab ? 'active' : 'idle',
          lastActiveAt: latestActiveAt || now,
          onlineAt: earliestOnlineAt,
        });
      }
    }

    // Always include current user locally so count is never 0 while logged in
    if (this.profile && !mergedByUser.has(this.profile.userId)) {
      mergedByUser.set(this.profile.userId, {
        ...this.profile,
        status: this.localStatus,
        lastActiveAt: this.lastActiveAt,
        onlineAt: this.onlineAt,
      });
    } else if (this.profile && mergedByUser.has(this.profile.userId)) {
      // Ensure latest resolved profile fields (nickname/dept) reflect immediately
      const existing = mergedByUser.get(this.profile.userId)!;
      mergedByUser.set(this.profile.userId, {
        ...existing,
        ...this.profile,
        status: this.localStatus === 'active' ? 'active' : existing.status,
        lastActiveAt: Math.max(existing.lastActiveAt, this.lastActiveAt),
      });
    }

    const users = Array.from(mergedByUser.values()).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return a.fullName.localeCompare(b.fullName, 'th');
    });

    let activeCount = 0;
    let idleCount = 0;
    for (const u of users) {
      if (u.status === 'active') activeCount++;
      else idleCount++;
    }

    this.emit({
      users,
      activeCount,
      idleCount,
      totalCount: users.length,
      connected: this.subscribed,
    });
  }

  private handleUserActivity = () => {
    const now = Date.now();
    const wasIdle = this.localStatus === 'idle';
    if (!wasIdle && now - this.lastActiveAt < ACTIVITY_THROTTLE_MS) {
      return;
    }

    this.lastActiveAt = now;
    if (wasIdle) {
      this.localStatus = 'active';
      this.recomputeFromChannelState();
      void this.pushTrackState(true);
    }
  };

  private handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.handleUserActivity();
    }
  };

  private handlePageHide = () => {
    if (this.channel && this.subscribed) {
      try {
        void this.channel.untrack();
      } catch {
        // Ignore unload errors
      }
    }
  };

  private attachActivityListeners() {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'focus',
    ];

    events.forEach((evt) =>
      window.addEventListener(evt, this.handleUserActivity, { passive: true })
    );
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('pagehide', this.handlePageHide);

    this.idleTimer = setInterval(() => {
      const now = Date.now();
      const shouldBeIdle = now - this.lastActiveAt >= IDLE_THRESHOLD_MS;

      if (shouldBeIdle && this.localStatus !== 'idle') {
        this.localStatus = 'idle';
        this.recomputeFromChannelState();
        void this.pushTrackState(true);
      } else if (!shouldBeIdle && this.localStatus === 'active') {
        // Periodic heartbeat while active so remote tabs see fresh lastActiveAt
        if (now - this.lastTrackedAt >= HEARTBEAT_TRACK_MS) {
          void this.pushTrackState(true);
        }
      }
    }, IDLE_CHECK_INTERVAL_MS);
  }

  public async teardown() {
    this.subscribed = false;
    this.currentUserId = null;
    this.profile = null;
    if (this.channel && this.supabase) {
      try {
        await this.channel.untrack();
        await this.supabase.removeChannel(this.channel);
      } catch {
        // Ignore cleanup errors
      }
      this.channel = null;
    }
  }
}

const globalForPresenceStore = globalThis as typeof globalThis & {
  __crmOnlinePresenceStore?: OnlinePresenceStore;
};

function getPresenceStore(): OnlinePresenceStore {
  if (!globalForPresenceStore.__crmOnlinePresenceStore) {
    globalForPresenceStore.__crmOnlinePresenceStore = new OnlinePresenceStore();
  }
  return globalForPresenceStore.__crmOnlinePresenceStore;
}

export function teardownOnlinePresence(): void {
  if (globalForPresenceStore.__crmOnlinePresenceStore) {
    void globalForPresenceStore.__crmOnlinePresenceStore.teardown();
  }
}

export function useOnlinePresence(params: {
  userId?: string;
  userFullName?: string;
  userRole?: string;
}): OnlinePresenceSnapshot {
  const store = getPresenceStore();
  const [snapshot, setSnapshot] = useState<OnlinePresenceSnapshot>(() =>
    store.getSnapshot()
  );

  useEffect(() => {
    const unsubscribe = store.subscribe(setSnapshot);
    if (params.userId) {
      void store.initForUser({
        userId: params.userId,
        userFullName: params.userFullName,
        userRole: params.userRole,
      });
    }
    return unsubscribe;
  }, [params.userId, params.userFullName, params.userRole, store]);

  return snapshot;
}

function normalizeLookupName(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/\([^)]*\)/g, '')
    .replace(/^(นาย|นางสาว|นาง|น\.ส\.|ดร\.|ว่าที่\s*ร\.ต\.|คุณ)\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function useOnlineLookup() {
  const store = getPresenceStore();
  const [snapshot, setSnapshot] = useState<OnlinePresenceSnapshot>(() =>
    store.getSnapshot()
  );

  useEffect(() => {
    return store.subscribe(setSnapshot);
  }, [store]);

  const byUserId = new Map<string, OnlineActivityStatus>();
  const byCleanName = new Map<string, OnlineActivityStatus>();

  for (const u of snapshot.users) {
    byUserId.set(u.userId, u.status);
    if (u.employeeId) byUserId.set(u.employeeId.toUpperCase(), u.status);
    const clean = normalizeLookupName(u.fullName);
    if (clean) {
      const prev = byCleanName.get(clean);
      if (!prev || u.status === 'active') {
        byCleanName.set(clean, u.status);
      }
    }
  }

  return {
    getStatusByUserId: (id?: string | null): OnlineActivityStatus | null => {
      if (!id) return null;
      return byUserId.get(id) || byUserId.get(id.toUpperCase()) || null;
    },
    getStatusByName: (name?: string | null): OnlineActivityStatus | null => {
      const clean = normalizeLookupName(name);
      if (!clean) return null;
      return byCleanName.get(clean) || null;
    },
  };
}
