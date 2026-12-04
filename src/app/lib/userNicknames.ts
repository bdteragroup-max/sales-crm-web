import { teraDb } from '@/app/lib/teraDb';

export interface UserForNicknameEnrichment {
  id: string;
  employeeId?: string | null;
  fullName: string;
  role?: string | null;
  isActive?: boolean;
  employeeSale?: {
    nickname?: string | null;
    department?: string | null;
  } | null;
}

export interface EnrichedProjectUserOption {
  id: string;
  employeeId?: string | null;
  fullName: string;
  nickname: string | null;
  role: string;
  department?: string | null;
  isActive: boolean;
}

function normalizeNameKey(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/\([^)]*\)/g, '')
    .replace(/^(นาย|นางสาว|นาง|น\.ส\.|ว่าที่\s*ร\.ต\.|ว่าที่ร้อยตรี|ดร\.|คุณ)\s*/i, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

function extractParenNickname(fullName?: string | null): string | null {
  if (!fullName) return null;
  const match = fullName.match(/\(([^()]{1,24})\)\s*$/);
  if (!match) return null;
  const inner = match[1].trim();
  // Skip role-like suffixes such as "(พ้นสภาพ)" or "(Service Engineer MGR.)"
  if (!inner || /mgr|manager|engineer|admin|พ้นสภาพ|ลาออก/i.test(inner)) {
    return null;
  }
  return inner;
}

/**
 * Enriches CRM User records with `nickname` resolved from:
 * 1. `teraDb.employees.nickname` (matched by `emp_id` or normalized Thai name)
 * 2. `User.employeeSale.nickname`
 * 3. Any `(ชื่อเล่น)` already present inside `User.fullName`
 */
export async function enrichUsersWithNicknames(
  users: UserForNicknameEnrichment[]
): Promise<EnrichedProjectUserOption[]> {
  let hrEmployees: {
    emp_id: string | null;
    name: string | null;
    nickname: string | null;
    departments?: { name: string | null } | null;
  }[] = [];

  try {
    hrEmployees = await teraDb.employees.findMany({
      select: {
        emp_id: true,
        name: true,
        nickname: true,
        departments: { select: { name: true } },
      },
    });
  } catch {
    // Graceful fallback if secondary HR database is unavailable
    hrEmployees = [];
  }

  const byEmpId = new Map<string, (typeof hrEmployees)[number]>();
  const byNormName = new Map<string, (typeof hrEmployees)[number]>();

  for (const emp of hrEmployees) {
    if (emp.emp_id) {
      byEmpId.set(emp.emp_id.trim().toUpperCase(), emp);
    }
    const nk = normalizeNameKey(emp.name);
    if (nk && !byNormName.has(nk)) {
      byNormName.set(nk, emp);
    }
  }

  return users.map((u) => {
    const empKey = (u.employeeId || '').trim().toUpperCase();
    const nameKey = normalizeNameKey(u.fullName);
    const hrMatch =
      (empKey ? byEmpId.get(empKey) : undefined) ||
      (nameKey ? byNormName.get(nameKey) : undefined);

    const rawNick =
      hrMatch?.nickname?.trim() ||
      u.employeeSale?.nickname?.trim() ||
      extractParenNickname(u.fullName) ||
      null;

    const cleanNick = rawNick && rawNick !== '-' ? rawNick : null;
    const dept =
      hrMatch?.departments?.name?.trim() ||
      u.employeeSale?.department?.trim() ||
      null;

    return {
      id: u.id,
      employeeId: u.employeeId || null,
      fullName: u.fullName,
      nickname: cleanNick,
      role: u.role || 'สมาชิก',
      department: dept,
      isActive: u.isActive !== false,
    };
  });
}
