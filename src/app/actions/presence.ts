'use server';

import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { getUser } from '@/app/lib/dal';
import {
  resolvePresenceDepartment,
  type PresenceUserProfile,
} from '@/app/lib/presenceDepartments';

const PROFILE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DIRECTORY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const globalPresenceProfileCache = globalThis as typeof globalThis & {
  __crmPresenceProfileMapV2?: Map<
    string,
    { data: PresenceUserProfile; expiresAt: number }
  >;
  __crmPresenceDirectoryCacheV2?: {
    data: PresenceUserProfile[];
    expiresAt: number;
  };
};

function normalizePersonNameKey(name: string | null | undefined): string {
  return (name || '').replace(/\s+/g, '').trim().toLowerCase();
}

export async function getMyPresenceProfile(): Promise<PresenceUserProfile | null> {
  try {
    const sessionUser = await getUser();
    if (!sessionUser || !sessionUser.isActive) return null;

    if (!globalPresenceProfileCache.__crmPresenceProfileMapV2) {
      globalPresenceProfileCache.__crmPresenceProfileMapV2 = new Map();
    }

    const now = Date.now();
    const cached = globalPresenceProfileCache.__crmPresenceProfileMapV2.get(
      sessionUser.id
    );
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const [crmUser, hrEmp] = await Promise.all([
      prisma.user.findUnique({
        where: { id: sessionUser.id },
        select: {
          id: true,
          employeeId: true,
          fullName: true,
          role: true,
          position: true,
          isActive: true,
          employeeSale: {
            select: {
              nickname: true,
              department: true,
              branch: true,
              position: true,
            },
          },
        },
      }),
      sessionUser.employeeId
        ? teraDb.employees
            .findUnique({
              where: { emp_id: sessionUser.employeeId },
              select: {
                nickname: true,
                branch_id: true,
                is_active: true,
                resignation_date: true,
                departments: { select: { name: true } },
                job_positions: { select: { title: true } },
              },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!crmUser || !crmUser.isActive) return null;
    if (hrEmp && (hrEmp.is_active === false || hrEmp.resignation_date !== null)) {
      return null;
    }

    const hrDept = hrEmp?.departments?.name?.trim() || '';
    const hrTitle = hrEmp?.job_positions?.title?.trim() || '';
    const crmDept = crmUser.employeeSale?.department?.trim() || '';
    const crmPos = crmUser.position?.trim() || '';
    const salePos = crmUser.employeeSale?.position?.trim() || '';
    const nickname =
      hrEmp?.nickname?.trim() || crmUser.employeeSale?.nickname?.trim() || null;
    const branch =
      crmUser.employeeSale?.branch?.trim() || hrEmp?.branch_id?.trim() || null;

    const { deptKey, deptLabel } = resolvePresenceDepartment({
      role: crmUser.role || '',
      crmPos,
      salePos,
      hrTitle,
      hrDept,
      crmDept,
    });

    const positionLabel =
      hrTitle || salePos || crmPos || crmUser.role || 'พนักงาน';

    const profile: PresenceUserProfile = {
      userId: crmUser.id,
      employeeId: crmUser.employeeId || '',
      fullName: crmUser.fullName,
      nickname: nickname === '-' ? null : nickname,
      role: crmUser.role,
      positionLabel,
      branch,
      deptKey,
      deptLabel,
    };

    globalPresenceProfileCache.__crmPresenceProfileMapV2.set(sessionUser.id, {
      data: profile,
      expiresAt: now + PROFILE_CACHE_TTL_MS,
    });

    return profile;
  } catch (err) {
    console.warn('[presence] Failed to resolve presence profile:', err);
    return null;
  }
}

export async function getActiveCompanyDirectory(): Promise<PresenceUserProfile[]> {
  try {
    const sessionUser = await getUser();
    if (!sessionUser || !sessionUser.isActive) return [];

    const now = Date.now();
    const cached = globalPresenceProfileCache.__crmPresenceDirectoryCacheV2;
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const [crmUsers, hrEmployees] = await Promise.all([
      prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          employeeId: true,
          fullName: true,
          role: true,
          position: true,
          employeeSale: {
            select: {
              nickname: true,
              department: true,
              branch: true,
              position: true,
            },
          },
        },
        orderBy: { fullName: 'asc' },
      }),
      teraDb.employees
        .findMany({
          where: { is_active: true, resignation_date: null },
          select: {
            emp_id: true,
            name: true,
            nickname: true,
            branch_id: true,
            departments: { select: { name: true } },
            job_positions: { select: { title: true } },
          },
        })
        .catch(() => []),
    ]);

    const hrByEmpId = new Map<string, (typeof hrEmployees)[number]>();
    for (const h of hrEmployees) {
      if (h.emp_id) {
        hrByEmpId.set(h.emp_id.trim().toUpperCase(), h);
      }
    }

    const directory: PresenceUserProfile[] = [];
    const seenEmpIds = new Set<string>();
    const seenNormalizedNames = new Set<string>();

    for (const u of crmUsers) {
      if (u.fullName.trim() === 'ระบบ ทดสอบ') continue;

      const empKey = (u.employeeId || '').trim().toUpperCase();
      const hrEmp = empKey ? hrByEmpId.get(empKey) : undefined;
      if (empKey) seenEmpIds.add(empKey);

      const normName = normalizePersonNameKey(u.fullName);
      if (normName) seenNormalizedNames.add(normName);

      const hrDept = hrEmp?.departments?.name?.trim() || '';
      const hrTitle = hrEmp?.job_positions?.title?.trim() || '';
      const crmDept = u.employeeSale?.department?.trim() || '';
      const crmPos = u.position?.trim() || '';
      const salePos = u.employeeSale?.position?.trim() || '';
      const rawNick =
        hrEmp?.nickname?.trim() || u.employeeSale?.nickname?.trim() || null;
      const nickname = rawNick === '-' ? null : rawNick;
      const branch =
        u.employeeSale?.branch?.trim() || hrEmp?.branch_id?.trim() || null;

      const { deptKey, deptLabel } = resolvePresenceDepartment({
        role: u.role || '',
        crmPos,
        salePos,
        hrTitle,
        hrDept,
        crmDept,
      });

      const positionLabel =
        hrTitle || salePos || crmPos || u.role || 'พนักงาน';

      directory.push({
        userId: u.id,
        employeeId: u.employeeId || '',
        fullName: u.fullName,
        nickname,
        role: u.role,
        positionLabel,
        branch,
        deptKey,
        deptLabel,
      });
    }

    // Also include active HR employees who have never logged into CRM yet
    // (skipping multi-entity payroll duplicates of the same person)
    for (const h of hrEmployees) {
      const empKey = (h.emp_id || '').trim().toUpperCase();
      if (!empKey || seenEmpIds.has(empKey)) continue;

      const normName = normalizePersonNameKey(h.name);
      if (normName && seenNormalizedNames.has(normName)) continue;

      seenEmpIds.add(empKey);
      if (normName) seenNormalizedNames.add(normName);

      const hrDept = h.departments?.name?.trim() || '';
      const hrTitle = h.job_positions?.title?.trim() || '';
      const rawNick = h.nickname?.trim() || null;
      const { deptKey, deptLabel } = resolvePresenceDepartment({
        role: hrTitle || hrDept,
        hrTitle,
        hrDept,
      });

      directory.push({
        userId: `hr:${empKey}`,
        employeeId: h.emp_id.trim(),
        fullName: h.name,
        nickname: rawNick === '-' ? null : rawNick,
        role: hrTitle || hrDept || 'พนักงาน',
        positionLabel: hrTitle || hrDept || 'พนักงาน',
        branch: h.branch_id?.trim() || null,
        deptKey,
        deptLabel,
      });
    }

    directory.sort((a, b) => a.fullName.localeCompare(b.fullName, 'th'));

    globalPresenceProfileCache.__crmPresenceDirectoryCacheV2 = {
      data: directory,
      expiresAt: now + DIRECTORY_CACHE_TTL_MS,
    };

    return directory;
  } catch (err) {
    console.warn('[presence] Failed to load company directory:', err);
    return [];
  }
}
