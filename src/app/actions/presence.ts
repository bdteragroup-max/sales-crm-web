'use server';

import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { getUser } from '@/app/lib/dal';
import {
  isSuperUser,
  isReadOnlyExecutive,
  isHeadOfSalesAndMarketing,
  isTransportStaff,
} from '@/app/lib/roleHelper';

export type PresenceDepartmentKey =
  | 'EXEC_ADMIN'
  | 'SALES'
  | 'MARKETING'
  | 'PROJECT'
  | 'SERVICE_TECH'
  | 'PRODUCTION'
  | 'SUPPLY_LOGISTICS'
  | 'ACCOUNTING'
  | 'BD'
  | 'OTHER';

export interface PresenceUserProfile {
  userId: string;
  employeeId: string;
  fullName: string;
  nickname: string | null;
  role: string;
  positionLabel: string;
  branch: string | null;
  deptKey: PresenceDepartmentKey;
  deptLabel: string;
}

const PROFILE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DIRECTORY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const globalPresenceProfileCache = globalThis as typeof globalThis & {
  __crmPresenceProfileMap?: Map<string, { data: PresenceUserProfile; expiresAt: number }>;
  __crmPresenceDirectoryCache?: { data: PresenceUserProfile[]; expiresAt: number };
};

function resolveDepartmentCategory(params: {
  role: string;
  hrDept: string;
  hrTitle: string;
  crmDept: string;
}): { deptKey: PresenceDepartmentKey; deptLabel: string } {
  const { role, hrDept, hrTitle, crmDept } = params;
  const combined = `${role} ${hrDept} ${hrTitle} ${crmDept}`.toLowerCase();

  if (
    isSuperUser(role) ||
    isReadOnlyExecutive(role) ||
    isHeadOfSalesAndMarketing(role)
  ) {
    return { deptKey: 'EXEC_ADMIN', deptLabel: 'ผู้บริหาร & แอดมิน' };
  }

  if (['marketing', 'การตลาด'].some((k) => combined.includes(k))) {
    return { deptKey: 'MARKETING', deptLabel: 'การตลาด (Marketing)' };
  }

  if (
    ['business development', 'พัฒนาธุรกิจ', 'bd intern'].some((k) =>
      combined.includes(k)
    ) ||
    /\bbd\b/i.test(combined)
  ) {
    return { deptKey: 'BD', deptLabel: 'พัฒนาธุรกิจ (BD)' };
  }

  if (
    ['accounting', 'บัญชี', 'finance', 'การเงิน'].some((k) =>
      combined.includes(k)
    )
  ) {
    return { deptKey: 'ACCOUNTING', deptLabel: 'บัญชี & การเงิน' };
  }

  if (
    isTransportStaff(role) ||
    [
      'warehouse',
      'คลังสินค้า',
      'store',
      'สโตร์',
      'purchasing',
      'purchase',
      'procurement',
      'จัดซื้อ',
      'logistics',
      'ขนส่ง',
      'จัดส่ง',
      'driver',
    ].some((k) => combined.includes(k))
  ) {
    return {
      deptKey: 'SUPPLY_LOGISTICS',
      deptLabel: 'สโตร์ / จัดซื้อ / ขนส่ง',
    };
  }

  if (
    ['production', 'ฝ่ายผลิต', 'ช่างประกอบ', 'ช่างตู้'].some((k) =>
      combined.includes(k)
    ) ||
    hrDept.includes('ผลิต')
  ) {
    return { deptKey: 'PRODUCTION', deptLabel: 'ฝ่ายผลิต (Production)' };
  }

  if (
    ['project', 'โครงการ', 'โปรเจค', 'โปรเจกต์', 'engineering'].some((k) =>
      combined.includes(k)
    )
  ) {
    return { deptKey: 'PROJECT', deptLabel: 'โครงการ & วิศวกรรม' };
  }

  if (
    [
      'service',
      'บริการ',
      'ซ่อม',
      'เซอร์วิส',
      'technician',
      'ช่าง',
    ].some((k) => combined.includes(k))
  ) {
    return { deptKey: 'SERVICE_TECH', deptLabel: 'บริการ & ช่างเทคนิค' };
  }

  if (
    [
      'sales',
      'sale',
      'ขาย',
      'เซลส์',
      'เซลล์',
      'telesales',
      'เทเลเซลส์',
      'solar',
      'automation',
    ].some((k) => combined.includes(k))
  ) {
    return { deptKey: 'SALES', deptLabel: 'ฝ่ายขาย (Sales)' };
  }

  if (role.toLowerCase() === 'admin' || role === 'แอดมิน') {
    return { deptKey: 'EXEC_ADMIN', deptLabel: 'ผู้บริหาร & แอดมิน' };
  }

  return { deptKey: 'OTHER', deptLabel: hrDept || crmDept || 'แผนกอื่นๆ' };
}

export async function getMyPresenceProfile(): Promise<PresenceUserProfile | null> {
  try {
    const sessionUser = await getUser();
    if (!sessionUser || !sessionUser.isActive) return null;

    if (!globalPresenceProfileCache.__crmPresenceProfileMap) {
      globalPresenceProfileCache.__crmPresenceProfileMap = new Map();
    }

    const now = Date.now();
    const cached = globalPresenceProfileCache.__crmPresenceProfileMap.get(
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
    const nickname =
      hrEmp?.nickname?.trim() || crmUser.employeeSale?.nickname?.trim() || null;
    const branch =
      crmUser.employeeSale?.branch?.trim() || hrEmp?.branch_id?.trim() || null;

    const { deptKey, deptLabel } = resolveDepartmentCategory({
      role: crmUser.role || '',
      hrDept,
      hrTitle,
      crmDept,
    });

    const positionLabel =
      hrTitle ||
      crmUser.position?.trim() ||
      crmUser.employeeSale?.position?.trim() ||
      crmUser.role ||
      'พนักงาน';

    const profile: PresenceUserProfile = {
      userId: crmUser.id,
      employeeId: crmUser.employeeId || '',
      fullName: crmUser.fullName,
      nickname,
      role: crmUser.role,
      positionLabel,
      branch,
      deptKey,
      deptLabel,
    };

    globalPresenceProfileCache.__crmPresenceProfileMap.set(sessionUser.id, {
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
    const cached = globalPresenceProfileCache.__crmPresenceDirectoryCache;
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

    const hrByEmpId = new Map<
      string,
      (typeof hrEmployees)[number]
    >();
    for (const h of hrEmployees) {
      if (h.emp_id) {
        hrByEmpId.set(h.emp_id.trim().toUpperCase(), h);
      }
    }

    const directory: PresenceUserProfile[] = [];
    const seenEmpIds = new Set<string>();

    for (const u of crmUsers) {
      const empKey = (u.employeeId || '').trim().toUpperCase();
      // If HR DB loaded and employee exists in HR DB as resigned (missing from active hrByEmpId), skip only if they had an emp_id that isn't a system account
      const hrEmp = empKey ? hrByEmpId.get(empKey) : undefined;
      if (empKey) seenEmpIds.add(empKey);

      const hrDept = hrEmp?.departments?.name?.trim() || '';
      const hrTitle = hrEmp?.job_positions?.title?.trim() || '';
      const crmDept = u.employeeSale?.department?.trim() || '';
      const nickname =
        hrEmp?.nickname?.trim() || u.employeeSale?.nickname?.trim() || null;
      const branch =
        u.employeeSale?.branch?.trim() || hrEmp?.branch_id?.trim() || null;

      const { deptKey, deptLabel } = resolveDepartmentCategory({
        role: u.role || '',
        hrDept,
        hrTitle,
        crmDept,
      });

      const positionLabel =
        hrTitle ||
        u.position?.trim() ||
        u.employeeSale?.position?.trim() ||
        u.role ||
        'พนักงาน';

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
    for (const h of hrEmployees) {
      const empKey = (h.emp_id || '').trim().toUpperCase();
      if (!empKey || seenEmpIds.has(empKey)) continue;

      const hrDept = h.departments?.name?.trim() || '';
      const hrTitle = h.job_positions?.title?.trim() || '';
      const { deptKey, deptLabel } = resolveDepartmentCategory({
        role: hrTitle || hrDept,
        hrDept,
        hrTitle,
        crmDept: '',
      });

      directory.push({
        userId: `hr:${empKey}`,
        employeeId: h.emp_id.trim(),
        fullName: h.name,
        nickname: h.nickname?.trim() || null,
        role: hrTitle || hrDept || 'พนักงาน',
        positionLabel: hrTitle || hrDept || 'พนักงาน',
        branch: h.branch_id?.trim() || null,
        deptKey,
        deptLabel,
      });
    }

    directory.sort((a, b) => a.fullName.localeCompare(b.fullName, 'th'));

    globalPresenceProfileCache.__crmPresenceDirectoryCache = {
      data: directory,
      expiresAt: now + DIRECTORY_CACHE_TTL_MS,
    };

    return directory;
  } catch (err) {
    console.warn('[presence] Failed to load company directory:', err);
    return [];
  }
}
