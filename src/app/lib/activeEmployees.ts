import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';

export const ACTIVE_HR_EMPLOYEE_WHERE = {
  is_active: true,
  resignation_date: null,
} as const;

type SyncState = {
  inactiveEmpIds: Set<string>;
  inactiveUserIds: Set<string>;
  syncedAt: number;
  inFlight?: Promise<{ inactiveEmpIds: Set<string>; inactiveUserIds: Set<string> }>;
};

const SYNC_TTL_MS = 2 * 60 * 1000; // 2 minutes

const globalForActiveSync = globalThis as typeof globalThis & {
  __crmHrResignedSyncState?: SyncState;
};

/**
 * Synchronizes resigned / inactive employees from TERA HR DB (`is_active: false` or `resignation_date != null`)
 * into CRM `User.isActive = false` and local `employees.is_active = false`, cached in-memory for 2 minutes.
 */
export async function ensureHrResignedSynced(force = false): Promise<{
  inactiveEmpIds: Set<string>;
  inactiveUserIds: Set<string>;
}> {
  const now = Date.now();
  const current = globalForActiveSync.__crmHrResignedSyncState;

  if (!force && current && now - current.syncedAt < SYNC_TTL_MS) {
    return {
      inactiveEmpIds: current.inactiveEmpIds,
      inactiveUserIds: current.inactiveUserIds,
    };
  }

  if (!force && current?.inFlight) {
    return current.inFlight;
  }

  const runSync = async () => {
    const inactiveEmpIds = new Set<string>();
    const inactiveUserIds = new Set<string>();

    let hrResignedEmpIds: string[] = [];
    try {
      const hrResigned = await teraDb.employees.findMany({
        where: {
          OR: [{ is_active: false }, { resignation_date: { not: null } }],
        },
        select: { emp_id: true },
      });
      hrResignedEmpIds = hrResigned
        .map((e) => (e.emp_id || '').trim())
        .filter(Boolean);
      for (const id of hrResignedEmpIds) {
        inactiveEmpIds.add(id);
        inactiveEmpIds.add(id.toUpperCase());
      }
    } catch (err) {
      console.warn('[activeEmployees] Failed to query HR resigned employees:', err);
    }

    try {
      if (hrResignedEmpIds.length > 0) {
        await prisma.user.updateMany({
          where: {
            employeeId: { in: hrResignedEmpIds },
            isActive: true,
          },
          data: { isActive: false },
        });
      }

      const crmInactive = await prisma.user.findMany({
        where: { isActive: false },
        select: { id: true, employeeId: true },
      });

      const allInactiveEmpList = new Set<string>(hrResignedEmpIds);
      for (const u of crmInactive) {
        inactiveUserIds.add(u.id);
        if (u.employeeId) {
          const trimmed = u.employeeId.trim();
          if (trimmed) {
            allInactiveEmpList.add(trimmed);
            inactiveEmpIds.add(trimmed);
            inactiveEmpIds.add(trimmed.toUpperCase());
          }
        }
      }

      if (allInactiveEmpList.size > 0) {
        await prisma.employees
          .updateMany({
            where: {
              emp_id: { in: Array.from(allInactiveEmpList) },
              is_active: true,
            },
            data: { is_active: false },
          })
          .catch(() => null);
      }
    } catch (err) {
      console.warn('[activeEmployees] Failed to sync CRM inactive users:', err);
    }

    globalForActiveSync.__crmHrResignedSyncState = {
      inactiveEmpIds,
      inactiveUserIds,
      syncedAt: Date.now(),
    };

    return { inactiveEmpIds, inactiveUserIds };
  };

  const inFlight = runSync().finally(() => {
    if (globalForActiveSync.__crmHrResignedSyncState) {
      delete globalForActiveSync.__crmHrResignedSyncState.inFlight;
    }
  });

  globalForActiveSync.__crmHrResignedSyncState = {
    inactiveEmpIds: current?.inactiveEmpIds ?? new Set<string>(),
    inactiveUserIds: current?.inactiveUserIds ?? new Set<string>(),
    syncedAt: current?.syncedAt ?? 0,
    inFlight,
  };

  return inFlight;
}

export function invalidateHrResignedSyncCache(): void {
  delete globalForActiveSync.__crmHrResignedSyncState;
}
