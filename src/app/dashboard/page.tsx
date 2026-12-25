import React from 'react';
import Link from 'next/link';
import { getUser, verifySession } from '@/app/lib/dal';
import prisma, { isTransientDbError, withDbRetry } from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import DashboardClientWrapper from '@/app/components/DashboardClientWrapper';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { isSuperUser, isReadOnlyExecutive, isMarketingManager as checkMarketingManager, isSalesOrMarketingManager, isSalesRepOrSalesManagerRole, isTransportStaff } from '@/app/lib/roleHelper';
import { getRecursiveSubordinateEmpIds } from '@/app/lib/subordinates';
import { buildThaiPersonNameVariants } from '@/app/lib/personName';
import { calculateQuotationExpiration } from '@/utils/quotation-expiration';
import {
  ensureDefaultCompanyMonthlyTargets,
  resolveCompanyMonthlyTargetFromRows,
} from '@/app/lib/companyTargets';

export const dynamic = 'force-dynamic';

const DASHBOARD_CONCURRENCY_LIMIT = 4;

async function runThrottledWithRetry<T extends readonly (() => Promise<unknown>)[]>(
  tasks: [...T],
  concurrency = DASHBOARD_CONCURRENCY_LIMIT
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const results = new Array(tasks.length) as unknown[];
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < tasks.length) {
      const idx = nextIdx++;
      results[idx] = await withDbRetry(() => tasks[idx]() as Promise<unknown>);
    }
  }

  const workerCount = Math.min(concurrency, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results as { [K in keyof T]: Awaited<ReturnType<T[K]>> };
}

function sumNullableNumbers<T>(
  rows: T[],
  getter: (row: T) => number | null | undefined
): number | null {
  let hasValue = false;
  let sum = 0;
  for (const row of rows) {
    const val = getter(row);
    if (val !== null && val !== undefined) {
      hasValue = true;
      sum += Number(val);
    }
  }
  return hasValue ? sum : null;
}

function groupQuotationsByKey<
  T extends {
    status?: string | null;
    productType?: string | null;
    actualClosingAmount?: number | null;
    totalAmountBeforeVat?: number | null;
  },
  K extends 'status' | 'productType',
>(
  rows: T[],
  key: K
): Array<Pick<T, K> & { _sum: { actualClosingAmount: number | null; totalAmountBeforeVat: number | null }; _count: { id: number } }> {
  const buckets = new Map<T[K], T[]>();
  for (const row of rows) {
    const k = row[key];
    const bucket = buckets.get(k);
    if (bucket) {
      bucket.push(row);
    } else {
      buckets.set(k, [row]);
    }
  }
  return Array.from(buckets.entries()).map(([k, group]) => ({
    ...({ [key]: k } as Pick<T, K>),
    _sum: {
      actualClosingAmount: sumNullableNumbers(group, (r) => r.actualClosingAmount),
      totalAmountBeforeVat: sumNullableNumbers(group, (r) => r.totalAmountBeforeVat),
    },
    _count: { id: group.length },
  }));
}

function isNextRedirectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const digest = (err as { digest?: unknown }).digest;
  return typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT');
}

function DashboardDbTemporaryFallback() {
  return (
    <main className="flex-1 overflow-y-auto bg-gray-50 flex items-center justify-center p-6">
      <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-md w-full text-center space-y-3 shadow-sm">
        <h1 className="text-lg font-extrabold text-slate-900">
          ไม่สามารถเชื่อมต่อฐานข้อมูลได้ชั่วคราว
        </h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          ขณะนี้มีคำขอเชื่อมต่อฐานข้อมูลพร้อมกันจำนวนมาก กรุณารอสักครู่แล้วกดโหลดหน้าใหม่อีกครั้ง
        </p>
        <Link
          href="/dashboard"
          className="inline-flex items-center justify-center h-10 px-5 rounded-xl bg-[#ff2301] hover:bg-red-600 text-white text-xs font-bold transition-colors"
        >
          โหลดหน้าใหม่อีกครั้ง
        </Link>
      </div>
    </main>
  );
}

const dashboardStaticCache = globalThis as typeof globalThis & {
  __crmDashboardExpireSweepAt?: number;
  __crmDashboardProductTypes?: { data: string[]; expiresAt: number };
  __crmDashboardActiveRepsCount?: { count: number; expiresAt: number };
  __crmDashboardCompanyProvinces?: {
    data: { province: string | null; _count: { id: number } }[];
    expiresAt: number;
  };
};
const EXPIRE_SWEEP_TTL_MS = 5 * 60 * 1000;
const STATIC_CACHE_TTL_MS = 60_000;

async function runAutoExpireSweepIfDue(now: Date): Promise<void> {
  const nowMs = Date.now();
  if (
    dashboardStaticCache.__crmDashboardExpireSweepAt &&
    nowMs - dashboardStaticCache.__crmDashboardExpireSweepAt <= EXPIRE_SWEEP_TTL_MS
  ) {
    return;
  }
  dashboardStaticCache.__crmDashboardExpireSweepAt = nowMs;
  try {
    const openQuotesToExpire = await prisma.quotation.findMany({
      where: { status: 'เสนอราคา' },
      select: {
        id: true,
        quotationDate: true,
        createdAt: true,
        productType: true,
        followUp1: true,
        followUp2: true,
        followUp3: true,
        followUp4: true,
      },
    });

    const newlyExpiredIds: string[] = [];
    for (const q of openQuotesToExpire) {
      if (calculateQuotationExpiration(q, now).isExpired) {
        newlyExpiredIds.push(q.id);
      }
    }

    if (newlyExpiredIds.length > 0) {
      await prisma.quotation.updateMany({
        where: { id: { in: newlyExpiredIds } },
        data: {
          status: 'หมดอายุ',
          statusChangedAt: now,
        },
      });
    }
  } catch (err) {
    console.error("Failed to auto-expire quotations on dashboard:", err);
  }
}

async function getCachedProductTypes(): Promise<string[]> {
  const cached = dashboardStaticCache.__crmDashboardProductTypes;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const rows = await prisma.quotation.findMany({
    select: { productType: true },
    distinct: ['productType'],
    where: { productType: { not: null } },
  });
  const types = rows.map((p) => p.productType).filter(Boolean) as string[];
  dashboardStaticCache.__crmDashboardProductTypes = {
    data: types,
    expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
  };
  return types;
}

async function getCachedActiveRepsCount(): Promise<number> {
  const cached = dashboardStaticCache.__crmDashboardActiveRepsCount;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.count;
  }
  const count = await prisma.user.count({ where: { isActive: true } });
  dashboardStaticCache.__crmDashboardActiveRepsCount = {
    count,
    expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
  };
  return count;
}

async function getCachedCompanyProvinces(): Promise<{ province: string | null; _count: { id: number } }[]> {
  const cached = dashboardStaticCache.__crmDashboardCompanyProvinces;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const rows = await prisma.company.groupBy({
    by: ['province'],
    _count: { id: true },
    where: { province: { not: null } },
  });
  dashboardStaticCache.__crmDashboardCompanyProvinces = {
    data: rows,
    expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
  };
  return rows;
}

export default async function Dashboard(props: { searchParams: Promise<{ [key: string]: string | string[] | undefined; }>; }) {
  const session = await verifySession();
  if (!session.isAuth) redirect('/');

  const user = await getUser();
  if (!user) {
    return <DashboardDbTemporaryFallback />;
  }

  if (isReadOnlyExecutive(user.role)) {
    redirect('/executive/kpi');
  }

  if (!isSuperUser(user.role) && !isSalesOrMarketingManager(user.role) && isTransportStaff(user.role)) {
    redirect('/logistics');
  }

  const userRoleStr = (user.role || '').toLowerCase();
  const isMarketingManager = checkMarketingManager(user.role);
  const isMarketing = ['marketing', 'การตลาด'].some((r) => userRoleStr.includes(r));

  if (!isSuperUser(user.role) && (user.role === 'อื่นๆ' || !(isMarketingManager || isMarketing) && ['accounting', 'บัญชี', 'purchasing', 'จัดซื้อ', 'warehouse', 'คลังสินค้า', 'admin', 'project', 'โครงการ'].some((r) => userRoleStr.includes(r)))) {
    redirect('/department');
  }

  const searchParams = await props.searchParams;
  const rawSalespersonId = typeof searchParams.salespersonId === 'string' ? searchParams.salespersonId : undefined;
  const salespersonIds = rawSalespersonId ? rawSalespersonId.split(',') : [];
  const province = typeof searchParams.province === 'string' ? searchParams.province : undefined;
  const equipmentType = typeof searchParams.equipmentType === 'string' ? searchParams.equipmentType : undefined;
  const PROVINCE_MAPPING: Record<string, string> = {
    'กรุงเทพ': 'กรุงเทพมหานคร',
    'กรุงเทพฯ': 'กรุงเทพมหานคร',
    'ลาดพร้าว': 'กรุงเทพมหานคร',
    'โคราช': 'นครราชสีมา',
    'จันทบุร': 'จันทบุรี',
    'ปทุมธานนี': 'ปทุมธานี',
    'สุพรณบุรี': 'สุพรรณบุรี',
    'เพชบูรณ์': 'เพชรบูรณ์',
    'เพชรบู รณ์': 'เพชรบูรณ์',
    'เพชบุรี': 'เพชรบุรี',
    'มหาสารคราม': 'มหาสารคาม',
    'ศรีษะเกษ': 'ศรีสะเกษ',
    'ประจวบขีรีขันธ์': 'ประจวบคีรีขันธ์',
    'ประจวบฯ': 'ประจวบคีรีขันธ์',
    'สุราษร์ธานี': 'สุราษฎร์ธานี',
    'สุราษฏร์ธานี': 'สุราษฎร์ธานี',
    'สกสนคร': 'สกลนคร',
    'หนองบัวลำพู': 'หนองบัวลำภู',
    'เเพร่': 'แพร่',
    'Banteay Meanchey , CAMBODIA': 'Banteay Meanchey',
    'พม่า': 'Myanmar',
    'ลาว': 'Laos',
    'นครชัยศรี': 'นครปฐม',
  };

  const cleanProvinceFilters = province ? (() => {
    const vars = [province];
    for (const [raw, clean] of Object.entries(PROVINCE_MAPPING)) {
      if (clean === province) vars.push(raw);
    }
    return vars;
  })() : undefined;

  const provinceCondition = cleanProvinceFilters ? { in: cleanProvinceFilters } : undefined;

  const atRiskDays = typeof searchParams.atRiskDays === 'string' ? parseInt(searchParams.atRiskDays) : 60;

  // Get today's date in Bangkok timezone (Asia/Bangkok) to avoid server-local timezone morning cuts
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));

  // Bangkok timezone offset helper (UTC+7)
  const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
  // Converts a YYYY-MM-DD string to Bangkok midnight in UTC
  const bkkStartOfDay = (dateStr: string) => new Date(`${dateStr}T00:00:00+07:00`);
  const bkkEndOfDay = (dateStr: string) => new Date(`${dateStr}T23:59:59.999+07:00`);
  // Converts a UTC Date to YYYY-MM-DD in Bangkok timezone (for display)
  const toBkkDateStr = (d: Date) => {
    const bkk = new Date(d.getTime() + BKK_OFFSET_MS);
    return bkk.toISOString().split('T')[0];
  };

  // Date Filtering Logic (Range or Month/Year)
  let filterStart: Date;
  let filterEnd: Date;
  let filterStartDateStr = '';
  let filterEndDateStr = '';

  if (typeof searchParams.startDate === 'string' && typeof searchParams.endDate === 'string') {
    filterStartDateStr = searchParams.startDate;
    filterEndDateStr = searchParams.endDate;
    filterStart = bkkStartOfDay(searchParams.startDate);
    filterEnd = bkkEndOfDay(searchParams.endDate);
  } else {
    const month = typeof searchParams.month === 'string' ? parseInt(searchParams.month) : today.getMonth() + 1;
    const year = typeof searchParams.year === 'string' ? parseInt(searchParams.year) : today.getFullYear();
    const pad = (n: number) => String(n).padStart(2, '0');

    // Default to Month-To-Date (MTD) if viewing current month/year
    const isCurrentMonth = month === today.getMonth() + 1 && year === today.getFullYear();
    const lastDay = isCurrentMonth ? today.getDate() : new Date(year, month, 0).getDate();

    filterStartDateStr = `${year}-${pad(month)}-01`;
    filterEndDateStr = `${year}-${pad(month)}-${pad(lastDay)}`;
    filterStart = bkkStartOfDay(filterStartDateStr);
    filterEnd = bkkEndOfDay(filterEndDateStr);
  }

  const isManager = isSalesOrMarketingManager(user.role);
  const isSuper = isSuperUser(user.role);

  const thirtyDaysAgoFilter = new Date(filterEnd.getTime() - 30 * 24 * 60 * 60 * 1000);

  // 1. Calculate relative date ranges
  const refDate = filterEnd;
  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth();

  // QTD
  const qStartMonth = Math.floor(refMonth / 3) * 3;
  const qtdStart = new Date(refYear, qStartMonth, 1);
  // YTD
  const ytdStart = new Date(refYear, 0, 1);

  // Previous Period (MoM or based on current filter duration)
  const durationMs = filterEnd.getTime() - filterStart.getTime();
  const prevPeriodStart = new Date(filterStart.getTime() - durationMs - 1);
  const prevPeriodEnd = new Date(filterEnd.getTime() - durationMs - 1);

  // Same Period Last Year (YoY)
  const yoyStart = new Date(filterStart); yoyStart.setFullYear(yoyStart.getFullYear() - 1);
  const yoyEnd = new Date(filterEnd); yoyEnd.setFullYear(yoyEnd.getFullYear() - 1);

  try {
  // 0. Fetch subordinates and the manager themselves to allow managers to view and select their own sales
  let salesReps: any[] = [];
  if (isManager || isSuper) {
    const isGlobalSalesViewer = isSuper || isMarketingManager || isMarketing;
    let subEmpIds: string[] = [];
    let allSubEmpIds: string[] = [];
    if (!isGlobalSalesViewer) {
      [subEmpIds, allSubEmpIds] = await Promise.all([
        getRecursiveSubordinateEmpIds(user.employeeId),
        getRecursiveSubordinateEmpIds(user.employeeId, { includeInactive: true }),
      ]);
    }

    const nonSalesExclusion = {
      OR: [
        { role: 'อื่นๆ' },
        { role: { contains: 'accounting' } },
        { role: { contains: 'บัญชี' } },
        { role: { contains: 'purchasing' } },
        { role: { contains: 'จัดซื้อ' } },
        { role: { contains: 'warehouse' } },
        { role: { contains: 'คลังสินค้า' } },
        { role: { contains: 'service' } },
        { role: { contains: 'บริการ' } },
        { role: { contains: 'project' } },
        { role: { contains: 'โครงการ' } }]
    };

    const mergedSubEmpIds = Array.from(new Set([...subEmpIds, ...allSubEmpIds]));
    const activeSubEmpIdSet = new Set(subEmpIds);
    const allSubEmpIdSet = new Set(allSubEmpIds);

    const teamUsersFetched = await withDbRetry(() =>
      prisma.user.findMany({
        select: {
          id: true,
          fullName: true,
          role: true,
          employeeId: true,
          isActive: true,
          employeeSale: {
            select: {
              fullName: true,
              branch: true,
              position: true,
              department: true,
            },
          },
        },
        where: isGlobalSalesViewer
          ? { NOT: nonSalesExclusion }
          : {
              OR: [
                { employeeId: { in: mergedSubEmpIds } },
                { id: user.id },
              ],
            },
      })
    );

    const activeSalesReps = teamUsersFetched
      .filter((u) => {
        if (!u.isActive) return false;
        if (isGlobalSalesViewer) return true;
        return u.id === user.id || (u.employeeId != null && activeSubEmpIdSet.has(u.employeeId));
      })
      .map(({ isActive: _isActive, ...rest }) => rest);

    const allTeamUsersRaw = teamUsersFetched
      .filter((u) => {
        if (isGlobalSalesViewer) return true;
        return u.id === user.id || (u.employeeId != null && allSubEmpIdSet.has(u.employeeId));
      })
      .map((u) => ({ id: u.id, fullName: u.fullName }));

    salesReps = activeSalesReps;
    (salesReps as any).__allTeamUsers = allTeamUsersRaw;
  }

  const allTeamUsersForLookup: { id: string; fullName: string }[] = (salesReps as any).__allTeamUsers || salesReps;
  const allTeamNameMap = new Map<string, string>(allTeamUsersForLookup.map((u) => [u.id, u.fullName]));

  // Fetch branch, department, and job position info from the HR system's employees table once
  const empIds = salesReps.map((r: any) => r.employeeId).filter(Boolean);
  let hrEmployees: any[] = [];
  if (empIds.length > 0) {
    try {
      hrEmployees = await teraDb.employees.findMany({
        where: { emp_id: { in: empIds }, is_active: true, resignation_date: null },
        select: {
          emp_id: true,
          branch_id: true,
          departments: true,
          job_positions: true,
        }
      });
    } catch (err) {
      console.warn("Failed to fetch hrEmployees branch info from HR database:", err);
    }
  }

  // Inject hrBranch into salesReps with fallback to branch or Head Office
  salesReps = salesReps.map((r: any) => {
    const hrEmp = hrEmployees.find((h) => h.emp_id === r.employeeId);
    return {
      ...r,
      hrBranch: hrEmp?.branch_id || r.employeeSale?.branch || 'Head Office'
    };
  });

  const subordinateIds = salesReps.map((r: { id: string; }) => r.id);
  const allTeamIds = Array.from(new Set([...subordinateIds, ...allTeamUsersForLookup.map((u) => u.id)]));
  const filterIds = (isManager || isSuper) ?
    salespersonIds.length > 0 ? salespersonIds : allTeamIds :
    [user.id];

  // Centralized Probabilities Configuration for Pipeline Stages
  const PIPELINE_PROBABILITIES = {
    target: 0.1, // ความสนใจ
    quotation: 0.2, // ใบเสนอราคา
    negotiation: 0.6, // เจรจาต่อรอง
    closing: 1.0 // ปิดการขาย
  };

  // TODO: Change to actual data when the accounting system is ready.
  const PRODUCT_MARGINS: Record<string, number> = {
    'Solar Roof': 15,
    'Solar Pump': 20,
    'Inverter Veichi': 38,
    'Inverter Other': 25,
    'Motor': 30,
    'Pump': 22,
    'Part': 30,
    'MDB/DB': 25,
    'Other': 25
  };

  // getQuotationWhereClause filters quotations by date using robust fallbacks for null billing/PO dates.
  // Note: Billed/PO transactions with null billing/PO dates fall back to quotationDate and createdAt.
  // This means that if a quotation was created in a previous month and recently updated to won/PO,
  // it is counted in its original period of creation/quotation (for data integrity and consistency).
  const getQuotationWhereClause = (start: Date, end: Date) => ({
    salespersonId: { in: filterIds },
    company: provinceCondition ? { province: provinceCondition } : undefined,
    productType: equipmentType ? equipmentType : undefined,
    OR: [
      {
        status: 'เปิดบิลแล้ว',
        OR: [
          { billingDate: { gte: start, lte: end } },
          { billingDate: null, poDate: { gte: start, lte: end } },
          { billingDate: null, poDate: null, quotationDate: { gte: start, lte: end } },
          { billingDate: null, poDate: null, quotationDate: null, updatedAt: { gte: start, lte: end } }]

      },
      {
        status: { startsWith: 'PO' },
        OR: [
          { poDate: { gte: start, lte: end } },
          { poDate: null, quotationDate: { gte: start, lte: end } },
          { poDate: null, quotationDate: null, updatedAt: { gte: start, lte: end } }]

      },
      {
        status: { notIn: ['เปิดบิลแล้ว'] },
        NOT: { status: { startsWith: 'PO' } },
        OR: [
          { quotationDate: { gte: start, lte: end } },
          { quotationDate: null, updatedAt: { gte: start, lte: end } }]

      }]

  });

  // ── Auto-expire open quotations whose validity has ended (throttled per 5 min) ──
  const now = new Date();
  await Promise.all([
    runAutoExpireSweepIfDue(now),
    ensureDefaultCompanyMonthlyTargets(refYear),
  ]);

  const targetYearsToFetch = Array.from(
    new Set([
      refYear,
      refYear - 1,
      filterStart.getFullYear(),
      filterStart.getFullYear() - 1,
      prevPeriodStart.getFullYear(),
    ])
  );

  const filteredSalesRepsForExpenses = salesReps.filter((r: any) => filterIds.includes(r.id));
  const hrBranchesForExpenses = Array.from(new Set(filteredSalesRepsForExpenses.map((r: any) => r.hrBranch || 'Head Office')));
  const expenseFilterStart = new Date(`${filterStartDateStr}T00:00:00.000Z`);
  const expenseFilterEnd = new Date(`${filterEndDateStr}T00:00:00.000Z`);

  const jobOwnerNames = buildThaiPersonNameVariants(
    user.fullName,
    user.employeeSale?.fullName,
    ...salesReps.flatMap(
      (r: { fullName?: string | null; employeeSale?: { fullName?: string | null } | null }) => [
        r.fullName,
        r.employeeSale?.fullName,
      ]
    )
  );
  const jobOwnerIds = isManager || isSuper
    ? Array.from(new Set([...subordinateIds, user.id]))
    : [user.id];

  // Throttled data fetching (max 4 concurrent queries + transient DB retry)
  const [
    analyticalData,
    pendingAgg,
    yoyPeriodAgg,
    qtdAgg,
    ytdAgg,
    nextM,
    monthlyTargetResult,
    historyTelesales,
    allProvincesRaw,
    prevPeriodQuotations,
    allTimeWonQuotations,
    teamTelesalesBenchmark,
    companyClosedQuotations,
    telesalesKPIsResult,
    jobsAgg,
    allActiveQuotations,
    branchExpensesRaw,
    allProductTypes,
    totalActiveRepsCount,
  ] = await runThrottledWithRetry([
    // 1. Filtered Quotations (single source for analyticalData, historyQuotations, recentQ, quotationSummary, productMix)
    () =>
      prisma.quotation.findMany({
        where: getQuotationWhereClause(filterStart, filterEnd),
        orderBy: { createdAt: 'desc' },
        include: {
          company: true,
        },
      }),

    // 2. Pending > 30 days
    () =>
      prisma.quotation.aggregate({
        _sum: { totalAmountBeforeVat: true },
        _count: { id: true },
        where: {
          salespersonId: { in: filterIds },
          status: { notIn: ['เปิดบิลแล้ว', 'ปฏิเสธ-ได้ที่อื่นแล้ว', 'ปฏิเสธ-ยกเลิกสินค้า', 'ปฏิเสธ-สินค้าไม่ตรงตามความต้องการ', 'ปฏิเสธ-อื่นๆ', 'ยกเลิก-Revise', 'หมดอายุ'] },
          OR: [
            { quotationDate: { lt: thirtyDaysAgoFilter } },
            { quotationDate: null, createdAt: { lt: thirtyDaysAgoFilter } },
          ],
          company: provinceCondition ? { province: provinceCondition } : undefined,
        },
      }),

    // 3. YoY Period aggregate
    () =>
      prisma.quotation.aggregate({
        _sum: { actualClosingAmount: true, totalAmountBeforeVat: true },
        _count: { id: true },
        where: getQuotationWhereClause(yoyStart, yoyEnd),
      }),

    // 4. QTD aggregate
    () =>
      prisma.quotation.aggregate({
        _sum: { actualClosingAmount: true, totalAmountBeforeVat: true },
        _count: { id: true },
        where: getQuotationWhereClause(qtdStart, filterEnd),
      }),

    // 5. YTD aggregate
    () =>
      prisma.quotation.aggregate({
        _sum: { actualClosingAmount: true, totalAmountBeforeVat: true },
        _count: { id: true },
        where: getQuotationWhereClause(ytdStart, filterEnd),
      }),

    // 6. Next meetings
    () =>
      prisma.telesale.findMany({
        where: {
          userId: { in: filterIds },
          lastMeetingDate: { gte: filterStart, lte: filterEnd },
          company: provinceCondition ? { province: provinceCondition } : undefined,
        },
        take: 4,
        orderBy: { lastMeetingDate: 'asc' },
        include: { company: true },
      }),

    // 7. Monthly Targets (covers QTD/YTD + 6-month Forecast Accuracy in 1 query)
    () =>
      (prisma as any)['monthlyTarget']
        ? (prisma as any)['monthlyTarget'].findMany({
            where: {
              year: { in: targetYearsToFetch },
              OR: [{ userId: { in: filterIds } }, { userId: null }],
            },
          })
        : Promise.resolve([]),

    // 8. History Telesales
    () =>
      prisma.telesale.findMany({
        where: {
          userId: { in: filterIds },
          OR: [
            { callDate: { gte: filterStart, lte: filterEnd } },
            { callDate: null, createdAt: { gte: filterStart, lte: filterEnd } },
          ],
          company: province ? { province } : undefined,
        },
        select: {
          id: true,
          createdAt: true,
          callDate: true,
          lastMeetingDate: true,
          userId: true,
          callStatus: true,
          callOutcome: true,
          forwardTo: true,
          companyId: true,
        },
      }),

    // 9. Count of companies grouped by province (cached 60s)
    () => getCachedCompanyProvinces(),

    // 10. Previous Period Quotations (shared for prevPeriodAgg + Sales Cycle & Flow Benchmarks + MoM overlay)
    () =>
      prisma.quotation.findMany({
        where: getQuotationWhereClause(prevPeriodStart, prevPeriodEnd),
        select: {
          createdAt: true,
          status: true,
          actualClosingAmount: true,
          totalAmountBeforeVat: true,
          billingDate: true,
          poDate: true,
          updatedAt: true,
          quotationDate: true,
        },
      }),

    // 11. All-time Won Quotations for Customer Lifetime Analytics (CLV, At-Risk, New vs Existing)
    () =>
      prisma.quotation.findMany({
        where: {
          salespersonId: { in: filterIds },
          OR: [{ status: 'เปิดบิลแล้ว' }, { status: { startsWith: 'PO' } }],
        },
        select: {
          id: true,
          companyId: true,
          actualClosingAmount: true,
          totalAmountBeforeVat: true,
          billingDate: true,
          createdAt: true,
          productType: true,
          salespersonId: true,
          company: { select: { companyName: true, province: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),

    // 12. Team-wide Telesales Benchmarks
    () =>
      prisma.telesale.findMany({
        where: {
          OR: [
            { callDate: { gte: filterStart, lte: filterEnd } },
            { callDate: null, createdAt: { gte: filterStart, lte: filterEnd } },
          ],
          company: provinceCondition ? { province: provinceCondition } : undefined,
        },
        select: {
          companyId: true,
          callStatus: true,
          callOutcome: true,
          forwardTo: true,
          createdAt: true,
          callDate: true,
        },
      }),

    // 13. Company-wide Closed Quotations (for sales cycle fallbacks & Win Rate benchmarks)
    () =>
      prisma.quotation.findMany({
        where: {
          OR: [
            {
              status: 'เปิดบิลแล้ว',
              OR: [
                { billingDate: { gte: filterStart, lte: filterEnd } },
                { billingDate: null, poDate: { gte: filterStart, lte: filterEnd } },
                { billingDate: null, poDate: null, quotationDate: { gte: filterStart, lte: filterEnd } },
                { billingDate: null, poDate: null, quotationDate: null, updatedAt: { gte: filterStart, lte: filterEnd } },
              ],
            },
            {
              status: { startsWith: 'PO' },
              OR: [
                { poDate: { gte: filterStart, lte: filterEnd } },
                { poDate: null, quotationDate: { gte: filterStart, lte: filterEnd } },
                { poDate: null, quotationDate: null, updatedAt: { gte: filterStart, lte: filterEnd } },
              ],
            },
            {
              status: { in: ['ปฏิเสธ-ได้ที่อื่นแล้ว', 'ปฏิเสธ-ยกเลิกสินค้า', 'ปฏิเสธ-สินค้าไม่ตรงตามความต้องการ', 'ปฏิเสธ-อื่นๆ', 'ยกเลิก-Revise'] },
              OR: [
                { quotationDate: { gte: filterStart, lte: filterEnd } },
                { quotationDate: null, updatedAt: { gte: filterStart, lte: filterEnd } },
              ],
            },
          ],
          company: provinceCondition ? { province: provinceCondition } : undefined,
        },
        select: {
          createdAt: true,
          status: true,
          billingDate: true,
          poDate: true,
          quotationDate: true,
          updatedAt: true,
          productType: true,
        },
      }),

    // 14. Telesales KPIs
    () =>
      prisma.telesalesKPI.findMany({
        where: {
          month: refMonth + 1,
          year: refYear,
          OR: [{ userId: { in: filterIds } }, { userId: null }],
        },
      }),

    // 15. Jobs tracking metrics
    () =>
      prisma.job.groupBy({
        by: ['currentStep'],
        _count: { id: true },
        where: {
          OR: [
            ...(jobOwnerNames.length > 0 ? [{ sellerName: { in: jobOwnerNames } }] : []),
            ...(jobOwnerIds.length > 0 ? [{ quotation: { salespersonId: { in: jobOwnerIds } } }] : []),
            { sellerName: null },
            { sellerName: '' },
          ],
        },
      }),

    // 16. All Active Quotations (for Aging Deals & Pending POs, independent of date filter)
    () =>
      prisma.quotation.findMany({
        where: {
          salespersonId: { in: filterIds },
          company: provinceCondition ? { province: provinceCondition } : undefined,
          status: { in: ['เสนอราคา', 'อยู่ระหว่างพิจารณา / รอการตัดสินใจ', 'รอใบประเมินราคา', 'รอจัดทำ PO', 'รอปิดการขาย (รอชำระเงิน/PO)', 'PO แล้วรอสินค้า', 'PO แล้วรอมัดจำ', 'PO แล้วรอเงินโอน'] },
        },
        include: {
          company: { select: { companyName: true } },
          salesperson: {
            select: {
              fullName: true,
              isActive: true,
              employeeSale: { select: { teamLeader: true } },
            },
          },
        },
      }),

    // 17. Branch Expenses for filtered reps/branches
    () =>
      prisma.branchExpense.findMany({
        where: {
          date: { gte: expenseFilterStart, lte: expenseFilterEnd },
          OR: [
            { salespersonId: { in: filterIds } },
            { branch: { in: hrBranchesForExpenses } },
          ],
        },
      }),

    // 18. All Product Types (cached 60s)
    () => getCachedProductTypes(),

    // 19. Active rep headcount (cached 60s)
    () => getCachedActiveRepsCount(),
  ]);

  // Derive previously separate duplicate queries directly in memory with identical SQL semantics
  const recentQ = analyticalData.slice(0, 5);
  const historyQuotations = analyticalData;
  const quotationSummary = groupQuotationsByKey(analyticalData, 'status');
  const productMix = groupQuotationsByKey(analyticalData, 'productType');
  const prevPeriodAgg = {
    _sum: {
      actualClosingAmount: sumNullableNumbers(prevPeriodQuotations, (q) => q.actualClosingAmount),
      totalAmountBeforeVat: sumNullableNumbers(prevPeriodQuotations, (q) => q.totalAmountBeforeVat),
    },
    _count: { id: prevPeriodQuotations.length },
  };
  const prevPeriodHistoryQuotations = prevPeriodQuotations;
  const sixMonthTargets = monthlyTargetResult;
  const ordersAgg: { status: string; _sum: { value: number | null }; _count: { id: number } }[] = [];

  const cleanProvincesSet = new Set<string>();
  const totalCompaniesMap: Record<string, number> = {};

  allProvincesRaw.forEach(p => {
    let clean = p.province?.trim() || '';
    if (PROVINCE_MAPPING[clean]) clean = PROVINCE_MAPPING[clean];
    if (clean) {
      cleanProvincesSet.add(clean);
      totalCompaniesMap[clean] = (totalCompaniesMap[clean] || 0) + p._count.id;
    }
  });
  const allProvinces = Array.from(cleanProvincesSet).map(p => ({ province: p })).sort((a, b) => a.province.localeCompare(b.province, 'th'));

  const activeUnexpiredQuotations = allActiveQuotations.filter((q) => {
    if (q.status === 'หมดอายุ') return false;
    if (q.status === 'เสนอราคา') {
      const exp = calculateQuotationExpiration(q, now);
      if (exp.isExpired) return false;
    }
    return true;
  });

  // --- Processing Logic ---

  const wonGroup = (quotationSummary as any[]).find((g) => g.status === 'เปิดบิลแล้ว');
  const wonVal = wonGroup?._sum.actualClosingAmount ?? wonGroup?._sum.totalAmountBeforeVat ?? 0;
  const wonCount = wonGroup?._count.id ?? 0;

  const pipelineGroups = (quotationSummary as any[]).filter((g) =>
    !['เปิดบิลแล้ว', 'ปฏิเสธ-ได้ที่อื่นแล้ว', 'ปฏิเสธ-ยกเลิกสินค้า', 'ปฏิเสธ-สินค้าไม่ตรงตามความต้องการ', 'ปฏิเสธ-อื่นๆ', 'ยกเลิก-Revise', 'หมดอายุ'].includes(g.status || '')
  );
  const pipelineVal = pipelineGroups.reduce((acc, g) => acc + (g._sum.totalAmountBeforeVat ?? 0), 0);
  const pipelineCount = pipelineGroups.reduce((acc, g) => acc + (g._count.id ?? 0), 0);

  const lostGroups = (quotationSummary as any[]).filter((g) => g.status?.startsWith('ปฏิเสธ') || g.status?.startsWith('ยกเลิก'));
  const lostVal = lostGroups.reduce((acc, g) => acc + (g._sum.totalAmountBeforeVat ?? 0), 0);
  const lostCount = lostGroups.reduce((acc, g) => acc + (g._count.id ?? 0), 0);

  // Growth Calculations
  const prevVal = prevPeriodAgg._sum.actualClosingAmount ?? prevPeriodAgg._sum.totalAmountBeforeVat ?? 0;
  const momGrowth = prevVal > 0 ? (wonVal - prevVal) / prevVal * 100 : 0;

  const yoyVal = yoyPeriodAgg._sum.actualClosingAmount ?? yoyPeriodAgg._sum.totalAmountBeforeVat ?? 0;
  const yoyGrowth = yoyVal > 0 ? (wonVal - yoyVal) / yoyVal * 100 : 0;

  // QTD/YTD Revenue
  const qtdRevenue = qtdAgg._sum.actualClosingAmount ?? qtdAgg._sum.totalAmountBeforeVat ?? 0;
  const ytdRevenue = ytdAgg._sum.actualClosingAmount ?? ytdAgg._sum.totalAmountBeforeVat ?? 0;

  // Target Achievement
  const currentMonth = refMonth + 1;
  const currentQuarterMonths = [qStartMonth + 1, qStartMonth + 2, qStartMonth + 3];

  let targetMTD = 0;
  let targetQTD = 0;

  const isUnfilteredCompanyView =
    (isSuper || isMarketingManager) &&
    salespersonIds.length === 0 &&
    !province &&
    !equipmentType;

  const getCompanyMonthTarget = (m: number, y: number) =>
    resolveCompanyMonthlyTargetFromRows(monthlyTargetResult as any[], m, y);

  if (isManager && salespersonIds.length === 0) {
    // Manager looking at whole team: sum the targets of active subordinates who have targets assigned
    const repMtdSum = (monthlyTargetResult as any[]).
      filter((t) => t.month === currentMonth && t.year === refYear && t.userId !== null && subordinateIds.includes(t.userId)).
      reduce((sum, t) => sum + (t.amount || 0), 0);

    const repQtdSum = (monthlyTargetResult as any[]).
      filter((t) => currentQuarterMonths.includes(t.month) && t.year === refYear && t.userId !== null && subordinateIds.includes(t.userId)).
      reduce((sum, t) => sum + (t.amount || 0), 0);

    targetMTD = isUnfilteredCompanyView
      ? Math.max(getCompanyMonthTarget(currentMonth, refYear), repMtdSum)
      : repMtdSum;

    targetQTD = isUnfilteredCompanyView
      ? Math.max(
          currentQuarterMonths.reduce((s, m) => s + getCompanyMonthTarget(m, refYear), 0),
          repQtdSum
        )
      : repQtdSum;
  } else {
    // Single salesperson or specific filtered salespeople: sum their individual targets
    targetMTD = (monthlyTargetResult as any[]).
      filter((t) => t.month === currentMonth && t.year === refYear && t.userId !== null && filterIds.includes(t.userId)).
      reduce((sum, t) => sum + (t.amount || 0), 0);

    targetQTD = (monthlyTargetResult as any[]).
      filter((t) => currentQuarterMonths.includes(t.month) && t.year === refYear && t.userId !== null && filterIds.includes(t.userId)).
      reduce((sum, t) => sum + (t.amount || 0), 0);
  }

  const achMTD = targetMTD > 0 ? wonVal / targetMTD * 100 : 0;
  const achQTD = targetQTD > 0 ? qtdRevenue / targetQTD * 100 : 0;

  // Funnel & Conversion Rates
  const totalLeads = historyTelesales.length;
  const conversionRate = totalLeads > 0 ? wonCount / totalLeads * 100 : 0;
  const avgTicketSize = wonCount > 0 ? wonVal / wonCount : 0;

  // Dynamic Telesales KPIs Calculation
  let weeklyCallGoal = 0;
  let monthlyCallGoal = 0;
  let appointmentGoal = 0;
  let connectionRateMinSum = 0;
  let repCountForKPI = 0;

  const teamKPI = (telesalesKPIsResult as any[]).find((k) => k.userId === null);

  filterIds.forEach((uId) => {
    const userKPI = (telesalesKPIsResult as any[]).find((k) => k.userId === uId);
    weeklyCallGoal += userKPI?.weeklyCallGoal ?? teamKPI?.weeklyCallGoal ?? 300;
    monthlyCallGoal += userKPI?.monthlyCallGoal ?? teamKPI?.monthlyCallGoal ?? 1200;
    appointmentGoal += userKPI?.appointmentGoal ?? teamKPI?.appointmentGoal ?? 20;
    connectionRateMinSum += userKPI?.connectionRateMin ?? teamKPI?.connectionRateMin ?? 0.6;
    repCountForKPI++;
  });

  const connectionRateMin = repCountForKPI > 0 ? connectionRateMinSum / repCountForKPI : 0.6;

  // Categorical Data Processing & Enriched Aggregations
  const lostReasonMap: Record<string, { name: string; value: number; lostValue: number; }> = {};
  const regionalMetrics: Record<string, { name: string; value: number; activeCompanies: Set<string>; }> = {};
  const bizTypePipelineMap: Record<string, number> = {};
  const bizTypeWonMap: Record<string, number> = {};
  const segmentMap: Record<string, number> = {};
  const accessChannelPipelineMap: Record<string, number> = {};
  const accessChannelWonMap: Record<string, number> = {};
  let lostDealsWithoutReasonCount = 0;

  // Loss Reason Breakdowns
  const lostReasonsByProduct: Record<string, Record<string, number>> = {};
  const lostReasonsBySalesperson: Record<string, Record<string, number>> = {};

  // Initialize all known provinces from allProvinces with 0 active customer stats
  allProvinces.forEach((p) => {
    if (p.province) {
      regionalMetrics[p.province] = { name: p.province, value: 0, activeCompanies: new Set() };
    }
  });

  analyticalData.forEach((q: any) => {
    const isLost = q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก');

    if (isLost) {
      const reasonCategory = q.winLossReason || 'ไม่ระบุเหตุผล';
      if (!q.winLossReason || !q.winLossReason.trim()) {
        lostDealsWithoutReasonCount += 1;
      }

      // Top Lost Reasons
      if (!lostReasonMap[reasonCategory]) {
        lostReasonMap[reasonCategory] = { name: reasonCategory, value: 0, lostValue: 0 };
      }
      lostReasonMap[reasonCategory].value += 1;
      lostReasonMap[reasonCategory].lostValue += q.totalAmountBeforeVat || 0;

      // By Product
      const pType = q.productType || 'อื่นๆ';
      if (!lostReasonsByProduct[pType]) lostReasonsByProduct[pType] = {};
      lostReasonsByProduct[pType][reasonCategory] = (lostReasonsByProduct[pType][reasonCategory] || 0) + 1;

      // By Salesperson
      const seller = salesReps.find((r) => r.id === q.salespersonId)?.fullName || allTeamNameMap.get(q.salespersonId || '') || user.fullName;
      if (!lostReasonsBySalesperson[seller]) lostReasonsBySalesperson[seller] = {};
      lostReasonsBySalesperson[seller][reasonCategory] = (lostReasonsBySalesperson[seller][reasonCategory] || 0) + 1;
    }

    const region = q.company?.province;
    if (region) {// Filter province !== null
      if (!regionalMetrics[region]) {
        regionalMetrics[region] = { name: region, value: 0, activeCompanies: new Set() };
      }

      if (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) {
        regionalMetrics[region].value += q.actualClosingAmount || q.totalAmountBeforeVat || 0;
        if (q.companyId) {
          regionalMetrics[region].activeCompanies.add(q.companyId);
        }
      }
    }

    const segment = q.company?.customerStatus || 'ลูกค้าใหม่';
    segmentMap[segment] = (segmentMap[segment] || 0) + 1;

    const isWon = q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO');
    const isExpired = q.status === 'หมดอายุ' || (q.status === 'เสนอราคา' && calculateQuotationExpiration(q, now).isExpired);

    const biz = q.company?.businessType || 'ไม่ระบุ';
    if (isWon) {
      bizTypeWonMap[biz] = (bizTypeWonMap[biz] || 0) + (q.actualClosingAmount || q.totalAmountBeforeVat || 0);
    } else if (!isLost && !isExpired) {
      bizTypePipelineMap[biz] = (bizTypePipelineMap[biz] || 0) + (q.totalAmountBeforeVat || 0);
    }

    const channel = q.company?.customerAccessChannel || 'ไม่ระบุ';
    if (isWon) {
      accessChannelWonMap[channel] = (accessChannelWonMap[channel] || 0) + (q.actualClosingAmount || q.totalAmountBeforeVat || 0);
    } else if (!isLost && !isExpired) {
      accessChannelPipelineMap[channel] = (accessChannelPipelineMap[channel] || 0) + (q.totalAmountBeforeVat || 0);
    }
  });

  // totalCompaniesMap is now computed earlier with raw province mapping

  const enrichedRegions = Object.entries(regionalMetrics).map(([name, data]) => {
    const activeCusts = data.activeCompanies.size;
    const totalCusts = totalCompaniesMap[name] || activeCusts;
    const penetrationRate = totalCusts > 0 ? activeCusts / totalCusts * 100 : 0;
    const salesPerCustomer = activeCusts > 0 ? data.value / activeCusts : 0;

    return {
      name,
      value: data.value, // Total Sales (Performance)
      activeCustomers: activeCusts,
      potentialCustomers: totalCusts,
      penetrationRate,
      salesPerCustomer
    };
  }).sort((a, b) => b.value - a.value).slice(0, 10);

  // Daily Trend & Activity Rate calculations + Previous Period Overlay
  const dailyTrend: any[] = [];
  const diffDays = Math.max(1, Math.ceil((filterEnd.getTime() - filterStart.getTime()) / (1000 * 60 * 60 * 24)));

  let cumSales = 0;
  let prevCumSales = 0;

  // Pre-calculate previous period monthly target
  const prevMonthIdx = refMonth === 0 ? 11 : refMonth - 1;
  const prevMonthYear = refMonth === 0 ? refYear - 1 : refYear;

  let prevTargetMTD = 0;
  if (isManager && salespersonIds.length === 0) {
    const prevSubSum = (monthlyTargetResult as any[]).
      filter((t) => t.month === prevMonthIdx + 1 && t.year === prevMonthYear && t.userId !== null && subordinateIds.includes(t.userId)).
      reduce((sum, t) => sum + (t.amount || 0), 0);
    prevTargetMTD = isUnfilteredCompanyView
      ? Math.max(getCompanyMonthTarget(prevMonthIdx + 1, prevMonthYear), prevSubSum)
      : prevSubSum;
  } else {
    prevTargetMTD = (monthlyTargetResult as any[]).
      filter((t) => t.month === prevMonthIdx + 1 && t.year === prevMonthYear && t.userId !== null && filterIds.includes(t.userId)).
      reduce((sum, t) => sum + (t.amount || 0), 0);
  }

  const getQuotationDateHelper = (q: any) => {
    if (q.status === 'เปิดบิลแล้ว') return q.billingDate || q.poDate || q.quotationDate || q.updatedAt || q.createdAt;
    if (q.status?.startsWith('PO')) return q.poDate || q.quotationDate || q.updatedAt || q.createdAt;
    return q.quotationDate || q.updatedAt || q.createdAt;
  };

  const nowBkk = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const todayStr = toBkkDateStr(nowBkk);
  let todayDailyTarget = 0;

  let cumTarget = 0;
  let prevCumTarget = 0;

  for (let i = 0; i < diffDays; i++) {
    const dDate = new Date(filterStart.getTime() + i * 24 * 60 * 60 * 1000);
    const dStr = toBkkDateStr(dDate);
    const dMonth = dDate.getMonth() + 1;
    const dYear = dDate.getFullYear();

    // Constant daily target based on the calendar month's total days
    const lastDay = new Date(dYear, dMonth, 0).getDate();

    let thisMonthTarget = 0;
    if (isManager && salespersonIds.length === 0) {
      const subMonthSum = (monthlyTargetResult as any[]).filter((t) => t.month === dMonth && t.year === dYear && t.userId !== null && subordinateIds.includes(t.userId)).reduce((sum, t) => sum + (t.amount || 0), 0);
      thisMonthTarget = isUnfilteredCompanyView
        ? Math.max(getCompanyMonthTarget(dMonth, dYear), subMonthSum)
        : subMonthSum;
    } else {
      thisMonthTarget = (monthlyTargetResult as any[]).filter((t) => t.month === dMonth && t.year === dYear && t.userId !== null && filterIds.includes(t.userId)).reduce((sum, t) => sum + (t.amount || 0), 0);
    }

    const rollingTarget = thisMonthTarget > 0 ? thisMonthTarget / lastDay : 0;
    cumTarget += rollingTarget;

    if (dStr === todayStr) {
      todayDailyTarget = rollingTarget;
    }

    const dayQuotes = (historyQuotations as any[]).filter((q) => toBkkDateStr(new Date(getQuotationDateHelper(q))) === dStr);
    const dayTelesales = (historyTelesales as any[]).filter((t) => toBkkDateStr(new Date(t.callDate || t.createdAt)) === dStr);
    const dayMeetings = (historyTelesales as any[]).filter((t) => t.lastMeetingDate && toBkkDateStr(new Date(t.lastMeetingDate)) === dStr);

    const daySales = dayQuotes.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).reduce((s, q) => s + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);
    cumSales += daySales;

    // Previous period overlay: map day i of previous period
    const prevDDate = new Date(prevPeriodStart.getTime() + i * 24 * 60 * 60 * 1000);
    const prevDStr = toBkkDateStr(prevDDate);
    const prevDMonth = prevDDate.getMonth() + 1;
    const prevDYear = prevDDate.getFullYear();

    // Calculate previous period constant daily target based on its own calendar month's total days
    const prevLastDay = new Date(prevDYear, prevDMonth, 0).getDate();
    let prevMonthTarget = 0;
    if (isManager && salespersonIds.length === 0) {
      const prevSubMonthSum = (monthlyTargetResult as any[]).filter((t) => t.month === prevDMonth && t.year === prevDYear && t.userId !== null && subordinateIds.includes(t.userId)).reduce((sum, t) => sum + (t.amount || 0), 0);
      prevMonthTarget = isUnfilteredCompanyView
        ? Math.max(getCompanyMonthTarget(prevDMonth, prevDYear), prevSubMonthSum)
        : prevSubMonthSum;
    } else {
      prevMonthTarget = (monthlyTargetResult as any[]).filter((t) => t.month === prevDMonth && t.year === prevDYear && t.userId !== null && filterIds.includes(t.userId)).reduce((sum, t) => sum + (t.amount || 0), 0);
    }
    const prevRollingTarget = prevMonthTarget > 0 ? prevMonthTarget / prevLastDay : 0;
    prevCumTarget += prevRollingTarget;

    const prevDayQuotes = (prevPeriodHistoryQuotations as any[]).filter((q) => toBkkDateStr(new Date(getQuotationDateHelper(q))) === prevDStr);
    const prevDaySales = prevDayQuotes.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).reduce((s, q) => s + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);
    prevCumSales += prevDaySales;

    dailyTrend.push({
      date: dStr,
      sales: daySales,
      cumulativeSales: cumSales,
      calls: dayTelesales.length,
      meetings: dayMeetings.length,
      quotes: dayQuotes.length,
      hitTarget: rollingTarget > 0 ? daySales >= rollingTarget : false,
      cumulativeTarget: cumTarget,
      prevCumulativeSales: prevCumSales,
      prevCumulativeTarget: prevCumTarget
    });
  }

  // Set headline dailyTarget
  const lastDayOfFilterRange = new Date(filterStart.getFullYear(), filterStart.getMonth() + 1, 0).getDate();
  const dailyTarget = todayDailyTarget > 0 ? todayDailyTarget : targetMTD > 0 ? targetMTD / lastDayOfFilterRange : 0;

  // --- Strict Win vs. Lose Cycle & dynamic thresholding ---

  const getDiffDaysHelper = (start: Date | null, end: Date | null) => {
    if (!start || !end) return null;
    const diffMs = end.getTime() - start.getTime();
    const days = diffMs / (1000 * 60 * 60 * 24);
    return days >= 0 ? days : 0;
  };

  // Safe Cycle Win Averages (Exclude updatedAt fallback entirely, supporting null billing/PO fallbacks)
  const wonDealsWithCycles = analyticalData.filter((q) =>
    (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) && (q.billingDate || q.poDate || q.quotationDate || q.createdAt)
  ).map((q) => {
    const closeDate = q.billingDate || q.poDate || q.quotationDate || q.createdAt;
    return {
      ...q,
      cycleDays: getDiffDaysHelper(q.quotationDate || q.createdAt, closeDate)
    };
  }).filter((q) => q.cycleDays !== null);

  const teamAvgTimeToWin = wonDealsWithCycles.length > 0 ?
    wonDealsWithCycles.reduce((sum, q) => sum + (q.cycleDays as number), 0) / wonDealsWithCycles.length :
    0;

  // Safe Cycle Lose Averages
  const lostDealsWithCycles = analyticalData.filter((q) =>
    q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')
  ).map((q) => ({
    ...q,
    cycleDays: getDiffDaysHelper(q.quotationDate || q.createdAt, q.updatedAt)
  })).filter((q) => q.cycleDays !== null);

  const teamAvgTimeToLose = lostDealsWithCycles.length > 0 ?
    lostDealsWithCycles.reduce((sum, q) => sum + (q.cycleDays as number), 0) / lostDealsWithCycles.length :
    0;

  // Company-wide Benchmarks (calculated from companyClosedQuotations, supporting null date fallbacks)
  const companyWonDealsWithCycles = companyClosedQuotations.filter((q: any) =>
    (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) && (q.billingDate || q.poDate || q.quotationDate || q.createdAt)
  ).map((q: any) => {
    const closeDate = q.billingDate || q.poDate || q.quotationDate || q.createdAt;
    return {
      ...q,
      cycleDays: getDiffDaysHelper(q.quotationDate || q.createdAt, closeDate)
    };
  }).filter((q: any) => q.cycleDays !== null);

  const companyAvgTimeToWin = companyWonDealsWithCycles.length > 0 ?
    companyWonDealsWithCycles.reduce((sum, q) => sum + (q.cycleDays as number), 0) / companyWonDealsWithCycles.length :
    14.5; // Premium company fallback default if no data at all

  const companyLostDealsWithCycles = companyClosedQuotations.filter((q: any) =>
    q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')
  ).map((q: any) => ({
    ...q,
    cycleDays: getDiffDaysHelper(q.quotationDate || q.createdAt, q.updatedAt)
  })).filter((q: any) => q.cycleDays !== null);

  const companyAvgTimeToLose = companyLostDealsWithCycles.length > 0 ?
    companyLostDealsWithCycles.reduce((sum, q) => sum + (q.cycleDays as number), 0) / companyLostDealsWithCycles.length :
    21.0; // Premium company fallback default if no data at all

  const finalAvgTimeToWin = teamAvgTimeToWin > 0 ? teamAvgTimeToWin : companyAvgTimeToWin;
  const finalAvgTimeToLose = teamAvgTimeToLose > 0 ? teamAvgTimeToLose : companyAvgTimeToLose;

  // Previous Period Benchmarks for Win/Lose Cycle (supporting null date fallbacks)
  const prevWonDeals = prevPeriodQuotations.filter((q) =>
    (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) && (q.billingDate || q.poDate || q.quotationDate || q.createdAt)
  ).map((q) => {
    const closeDate = q.billingDate || q.poDate || q.quotationDate || q.createdAt;
    return getDiffDaysHelper(q.quotationDate || q.createdAt, closeDate);
  }).filter((c) => c !== null) as number[];

  const prevAvgTimeToWin = prevWonDeals.length > 0 ?
    prevWonDeals.reduce((sum, c) => sum + c, 0) / prevWonDeals.length :
    0;

  const prevLostDeals = prevPeriodQuotations.filter((q) =>
    q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')
  ).map((q) => getDiffDaysHelper(q.quotationDate || q.createdAt, q.updatedAt)).
    filter((c) => c !== null) as number[];

  const prevAvgTimeToLose = prevLostDeals.length > 0 ?
    prevLostDeals.reduce((sum, c) => sum + c, 0) / prevLostDeals.length :
    0;

  // Product Type Cycle Breakdown & Dynamic Thresholding Setup
  const productTypes = Array.from(new Set(analyticalData.map((q) => q.productType || 'อื่นๆ')));
  const productCycleTimes = productTypes.map((pType) => {
    const pWonDeals = wonDealsWithCycles.filter((q) => (q.productType || 'อื่นๆ') === pType);
    let pAvgTimeToWin = pWonDeals.length > 0 ?
      pWonDeals.reduce((sum, q) => sum + (q.cycleDays as number), 0) / pWonDeals.length :
      0;

    const pLostDeals = lostDealsWithCycles.filter((q) => (q.productType || 'อื่นๆ') === pType);
    let pAvgTimeToLose = pLostDeals.length > 0 ?
      pLostDeals.reduce((sum, q) => sum + (q.cycleDays as number), 0) / pLostDeals.length :
      0;

    // Fall back to company-wide product average if salesperson has no data for this specific product
    if (pAvgTimeToWin === 0) {
      const companyProductWonDeals = companyWonDealsWithCycles.filter((q: any) => (q.productType || 'อื่นๆ') === pType);
      pAvgTimeToWin = companyProductWonDeals.length > 0 ?
        companyProductWonDeals.reduce((sum, q) => sum + (q.cycleDays as number), 0) / companyProductWonDeals.length :
        companyAvgTimeToWin;
    }
    if (pAvgTimeToLose === 0) {
      const companyProductLostDeals = companyLostDealsWithCycles.filter((q: any) => (q.productType || 'อื่นๆ') === pType);
      pAvgTimeToLose = companyProductLostDeals.length > 0 ?
        companyProductLostDeals.reduce((sum, q) => sum + (q.cycleDays as number), 0) / companyProductLostDeals.length :
        companyAvgTimeToLose;
    }

    return {
      productType: pType,
      avgTimeToWin: pAvgTimeToWin,
      avgTimeToLose: pAvgTimeToLose,
      wonCount: pWonDeals.length > 0 ? pWonDeals.length : companyWonDealsWithCycles.filter((q: any) => (q.productType || 'อื่นๆ') === pType).length
    };
  });

  // Stale Pipeline / Aging Deals Identification (Two-Layer Dynamic Thresholds + 30-Day Absolute Hard Cap)
  const agingDeals = activeUnexpiredQuotations.map((q) => {
    const pType = q.productType || 'อื่นๆ';
    const pStats = productCycleTimes.find((pct) => pct.productType === pType);

    // Calculate daysStuck based on poDate for PO statuses, otherwise quotationDate, avoiding updatedAt which resets on edit
    const referenceDateForStuck = q.status?.startsWith('PO') ? q.poDate || q.quotationDate || q.createdAt : q.quotationDate || q.createdAt;
    const daysStuck = getDiffDaysHelper(referenceDateForStuck, now) || 0;
    const daysSinceBidding = q.quotationDate ? getDiffDaysHelper(q.quotationDate, now) || 0 : getDiffDaysHelper(q.createdAt, now) || 0;
    const isHardCapExceeded = daysSinceBidding > 30;

    let threshold = 14; // Fallback default
    let isDynamic = false;

    if (pStats && pStats.wonCount >= 3 && pStats.avgTimeToWin > 0) {
      threshold = pStats.avgTimeToWin * 1.5;
      isDynamic = true;
    } else {
      // Stage specific fallback
      if (['เสนอราคา', 'รอใบประเมินราคา'].includes(q.status || '')) {
        threshold = 14;
      } else {
        threshold = 7;
      }
    }

    const finalDaysStuck = isHardCapExceeded ? Math.max(daysStuck, daysSinceBidding) : daysStuck;
    const finalThreshold = isHardCapExceeded ? 30 : threshold;
    const salespersonName = salesReps.find((r) => r.id === q.salespersonId)?.fullName || q.salesperson?.fullName || allTeamNameMap.get(q.salespersonId || '') || user.fullName;

    return {
      id: q.id,
      companyName: q.company?.companyName || 'ไม่ระบุ',
      productType: pType,
      status: q.status || 'ไม่ระบุ',
      value: q.totalAmountBeforeVat || 0,
      daysStuck: Math.round(finalDaysStuck * 10) / 10,
      threshold: Math.round(finalThreshold * 10) / 10,
      isDynamic: isHardCapExceeded ? false : isDynamic,
      isAbsoluteAging: isHardCapExceeded,
      salespersonName,
      salespersonStatus: q.salesperson?.isActive ? 'ใช้งานอยู่' : 'ปิดใช้งาน',
      managerStatus: q.salesperson?.employeeSale?.teamLeader || 'ไม่ระบุ'
    };
  }).filter((deal) => deal.daysStuck > deal.threshold || deal.isAbsoluteAging).
    sort((a, b) => b.value - a.value); // Sorted by Value (Impact) descending!

  // --- Funnel Counts, Values and Weighted Values ---

  const avgWonValue = wonCount > 0 ? wonVal / wonCount : 50000;

  // 1. Target (ความสนใจ) - Leads plus unexpired quotes enter pipeline as target leads
  const unexpiredHistoryQuotes = historyQuotations.filter((q) =>
    q.status !== 'หมดอายุ' && !(q.status === 'เสนอราคา' && calculateQuotationExpiration(q, now).isExpired)
  );
  const targetCount = historyTelesales.length + unexpiredHistoryQuotes.length;
  const targetValue = historyTelesales.length * avgWonValue + unexpiredHistoryQuotes.reduce((s, q) => s + (q.totalAmountBeforeVat || 0), 0);
  const targetWeighted = targetValue * PIPELINE_PROBABILITIES.target;

  // 2. Quotation (ใบเสนอราคา) - All active/won non-lost, non-expired quotes
  const activeQuotes = historyQuotations.filter((q) =>
    !['ปฏิเสธ-ได้ที่อื่นแล้ว', 'ปฏิเสธ-ยกเลิกสินค้า', 'ปฏิเสธ-สินค้าไม่ตรงตามความต้องการ', 'ปฏิเสธ-อื่นๆ', 'ยกเลิก-Revise', 'หมดอายุ'].includes(q.status || '') &&
    !(q.status === 'เสนอราคา' && calculateQuotationExpiration(q, now).isExpired)
  );
  const quotationCount = activeQuotes.length;
  const quotationValue = activeQuotes.reduce((s, q) => s + (q.totalAmountBeforeVat || 0), 0);
  const quotationWeighted = activeQuotes.reduce((s, q) => s + (q.totalAmountBeforeVat || 0) * PIPELINE_PROBABILITIES.quotation, 0);

  // 3. Negotiation (เจรจาต่อรอง) - Pending active pipeline (excluding expired)
  const negotiationQuotes = historyQuotations.filter((q) =>
    ['เสนอราคา', 'อยู่ระหว่างพิจารณา / รอการตัดสินใจ', 'รอใบประเมินราคา', 'รอจัดทำ PO', 'รอปิดการขาย (รอชำระเงิน/PO)', 'PO แล้วรอสินค้า', 'PO แล้วรอมัดจำ', 'PO แล้วรอเงินโอน'].includes(q.status || '') &&
    !(q.status === 'เสนอราคา' && calculateQuotationExpiration(q, now).isExpired)
  );
  const negotiationCount = negotiationQuotes.length;
  const negotiationValue = negotiationQuotes.reduce((s, q) => s + (q.totalAmountBeforeVat || 0), 0);
  const negotiationWeighted = negotiationQuotes.reduce((s, q) => s + (q.totalAmountBeforeVat || 0) * PIPELINE_PROBABILITIES.negotiation, 0);

  // 4. Closing (ปิดการขาย) - Won quotations
  const closingCount = wonCount;
  const closingValue = wonVal;
  const closingWeighted = closingValue * PIPELINE_PROBABILITIES.closing;

  const funnelStagesData = [
    { name: 'ความสนใจ', count: targetCount, value: targetValue, weighted: targetWeighted, conversionRate: 100 },
    { name: 'ใบเสนอราคา', count: quotationCount, value: quotationValue, weighted: quotationWeighted, conversionRate: targetCount > 0 ? quotationCount / targetCount * 100 : 0 },
    { name: 'เจรจาต่อรอง', count: negotiationCount, value: negotiationValue, weighted: negotiationWeighted, conversionRate: quotationCount > 0 ? negotiationCount / quotationCount * 100 : 0 },
    { name: 'ปิดการขาย', count: closingCount, value: closingValue, weighted: closingWeighted, conversionRate: negotiationCount > 0 ? closingCount / negotiationCount * 100 : 0 }];


  // --- Pipeline Flow / Movement (MoM & Net Change) ---

  const curNew = historyQuotations.length;
  const curWon = wonCount;
  const curLost = lostCount;
  const curNet = curNew - curWon - curLost;

  const prevNew = prevPeriodQuotations.length;
  const prevWon = prevPeriodQuotations.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).length;
  const prevLost = prevPeriodQuotations.filter((q) => q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')).length;
  const prevNet = prevNew - prevWon - prevLost;

  const momNewPct = prevNew > 0 ? (curNew - prevNew) / prevNew * 100 : 0;
  const momWonPct = prevWon > 0 ? (curWon - prevWon) / prevWon * 100 : 0;
  const momLostPct = prevLost > 0 ? (curLost - prevLost) / prevLost * 100 : 0;
  const momNetPct = prevNet !== 0 ? (curNet - prevNet) / Math.abs(prevNet) * 100 : 0;

  const pipelineFlow = {
    current: { newDeals: curNew, wonDeals: curWon, lostDeals: curLost, netChange: curNet },
    previous: { newDeals: prevNew, wonDeals: prevWon, lostDeals: prevLost, netChange: prevNet },
    mom: { newPct: momNewPct, wonPct: momWonPct, lostPct: momLostPct, netPct: momNetPct }
  };

  // --- Win Rate & Total Sample size (Invoiced or PO / All filtered items) ---
  const teamWonQuotesCount = historyQuotations.filter((q) =>
    q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')
  ).length;
  const teamLostQuotesCount = historyQuotations.filter((q) =>
    q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')
  ).length;
  const teamClosedCount = historyQuotations.length;
  const teamWinRate = teamClosedCount > 0 ? teamWonQuotesCount / teamClosedCount * 100 : 0;

  // Predicted Total Closings - Method 3 — Pipeline-Based (Most Accurate)
  // Win rate to use (fallback to 32.7% as requested if no closed deals in the filtered period)
  const activeWinRateForForecast = teamWinRate > 0 ? teamWinRate : 32.7;
  // Predicted Total = Cumulative Total (wonVal) + (Value of Open Quotations (pipelineVal) * Win Rate)
  const forecastValue = wonVal + pipelineVal * (activeWinRateForForecast / 100);

  // --- FORECAST ACCURACY: Last 6 months Target vs Actual ---
  const forecastAccuracyData: any[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    let mIdx = refMonth - offset;
    let mYear = refYear;
    if (mIdx < 0) { mIdx += 12; mYear -= 1; }
    const monthNum = mIdx + 1;
    const monthLabel = `${mYear}-${String(monthNum).padStart(2, '0')}`;

    let monthTarget = 0;
    if (isManager && salespersonIds.length === 0) {
      const teamMTarget = (sixMonthTargets as any[]).filter((t) => t.month === monthNum && t.year === mYear && t.userId === null).
        reduce((s, t) => s + (t.amount || 0), 0);
      if (teamMTarget > 0) {
        monthTarget = teamMTarget;
      } else {
        monthTarget = (sixMonthTargets as any[]).filter((t) => t.month === monthNum && t.year === mYear && t.userId !== null && subordinateIds.includes(t.userId)).
          reduce((s, t) => s + (t.amount || 0), 0);
      }
    } else {
      monthTarget = (sixMonthTargets as any[]).filter((t) => t.month === monthNum && t.year === mYear && t.userId !== null && filterIds.includes(t.userId)).
        reduce((s, t) => s + (t.amount || 0), 0);
    }

    const monthActual = (allTimeWonQuotations as any[]).filter((q) => {
      const d = q.billingDate || q.createdAt;
      return d && new Date(d).getMonth() === mIdx && new Date(d).getFullYear() === mYear;
    }).reduce((s, q) => s + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);

    let accuracy = 0;
    let direction: 'over' | 'under' | 'accurate' = 'accurate';
    if (monthTarget > 0) {
      if (monthActual >= monthTarget) {
        accuracy = monthTarget / monthActual * 100;
        direction = monthActual > monthTarget * 1.1 ? 'under' : 'accurate'; // under-forecast = sold more
      } else {
        accuracy = monthActual / monthTarget * 100;
        direction = monthActual < monthTarget * 0.9 ? 'over' : 'accurate'; // over-forecast = sold less
      }
    }

    forecastAccuracyData.push({
      month: monthLabel,
      forecast: monthTarget,
      actual: monthActual,
      accuracy: Math.round(accuracy * 10) / 10,
      direction
    });
  }

  // --- CUSTOMER LIFETIME ANALYTICS ---
  const companyLifetimeMap: Record<string, {
    companyId: string;
    companyName: string;
    province: string;
    totalValue: number;
    dealCount: number;
    firstWinDate: Date;
    lastWinDate: Date;
    lastProductType: string;
    lastDealValue: number;
    salespersonId: string;
  }> = {};

  (allTimeWonQuotations as any[]).forEach((q) => {
    const cid = q.companyId;
    const val = q.actualClosingAmount || q.totalAmountBeforeVat || 0;
    const closeDate = q.billingDate || q.createdAt;
    if (!companyLifetimeMap[cid]) {
      companyLifetimeMap[cid] = {
        companyId: cid,
        companyName: q.company?.companyName || 'ไม่ระบุ',
        province: q.company?.province || 'ไม่ระบุ',
        totalValue: 0,
        dealCount: 0,
        firstWinDate: closeDate,
        lastWinDate: closeDate,
        lastProductType: q.productType || 'อื่นๆ',
        lastDealValue: val,
        salespersonId: q.salespersonId || ''
      };
    }
    companyLifetimeMap[cid].totalValue += val;
    companyLifetimeMap[cid].dealCount += 1;
    if (new Date(closeDate) < new Date(companyLifetimeMap[cid].firstWinDate)) {
      companyLifetimeMap[cid].firstWinDate = closeDate;
    }
    if (new Date(closeDate) > new Date(companyLifetimeMap[cid].lastWinDate)) {
      companyLifetimeMap[cid].lastWinDate = closeDate;
      companyLifetimeMap[cid].lastProductType = q.productType || 'อื่นๆ';
      companyLifetimeMap[cid].lastDealValue = val;
      companyLifetimeMap[cid].salespersonId = q.salespersonId || '';
    }
  });

  const allCustomerData = Object.values(companyLifetimeMap);

  // Top Customers by Value
  const topCustomers = [...allCustomerData].sort((a, b) => b.totalValue - a.totalValue).slice(0, 10).map((c) => ({
    companyName: c.companyName,
    province: c.province,
    totalValue: c.totalValue,
    dealCount: c.dealCount,
    avgDealSize: c.dealCount > 0 ? c.totalValue / c.dealCount : 0,
    tier: c.totalValue >= 500000 ? 'Platinum' : c.totalValue >= 200000 ? 'Gold' : 'Silver'
  }));

  // CLV Tiers Summary
  const clvTiers = {
    platinum: { count: 0, totalValue: 0 },
    gold: { count: 0, totalValue: 0 },
    silver: { count: 0, totalValue: 0 }
  };
  allCustomerData.forEach((c) => {
    if (c.totalValue >= 500000) { clvTiers.platinum.count++; clvTiers.platinum.totalValue += c.totalValue; } else
      if (c.totalValue >= 200000) { clvTiers.gold.count++; clvTiers.gold.totalValue += c.totalValue; } else { clvTiers.silver.count++; clvTiers.silver.totalValue += c.totalValue; }
  });

  // New vs Existing Customer (based on first win date vs filter range)
  let newCustomerRevenue = 0;
  let existingCustomerRevenue = 0;
  let newCustomerCount = 0;
  let existingCustomerCount = 0;
  allCustomerData.forEach((c) => {
    // Check if this company has any revenue in the filtered period
    const companyFilteredRevenue = (allTimeWonQuotations as any[]).filter((q) =>
      q.companyId === c.companyId &&
      new Date(q.billingDate || q.createdAt) >= filterStart &&
      new Date(q.billingDate || q.createdAt) <= filterEnd
    ).reduce((s, q) => s + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);

    if (companyFilteredRevenue > 0) {
      if (new Date(c.firstWinDate) >= filterStart) {
        newCustomerRevenue += companyFilteredRevenue;
        newCustomerCount++;
      } else {
        existingCustomerRevenue += companyFilteredRevenue;
        existingCustomerCount++;
      }
    }
  });

  const newVsExisting = {
    newRevenue: newCustomerRevenue,
    existingRevenue: existingCustomerRevenue,
    newCount: newCustomerCount,
    existingCount: existingCustomerCount,
    totalRevenue: newCustomerRevenue + existingCustomerRevenue
  };

  // At-Risk Customers
  const atRiskCustomers = allCustomerData.filter((c) => {
    const daysSinceLastPurchase = getDiffDaysHelper(new Date(c.lastWinDate), now) || 0;
    return daysSinceLastPurchase > atRiskDays;
  }).map((c) => {
    const daysSinceLastPurchase = Math.round(getDiffDaysHelper(new Date(c.lastWinDate), now) || 0);
    const ownerName = salesReps.find((r) => r.id === c.salespersonId)?.fullName || allTeamNameMap.get(c.salespersonId || '') || user.fullName;
    return {
      companyName: c.companyName,
      province: c.province,
      lifetimeValue: c.totalValue,
      daysSinceLastPurchase,
      lastProductType: c.lastProductType,
      lastDealValue: c.lastDealValue,
      ownerName
    };
  }).sort((a, b) => b.lifetimeValue - a.lifetimeValue).slice(0, 15);

  // --- PRIORITIZED ALERTS ---
  type AlertItem = {
    id: string;
    type: 'deal_stuck' | 'low_activity' | 'below_target' | 'forecast_shift';
    priority: 'critical' | 'warning';
    title: string;
    detail: string;
    value: number;
  };
  const alerts: AlertItem[] = [];

  // 1. Stuck Deals (from agingDeals)
  agingDeals.forEach((deal) => {
    alerts.push({
      id: `deal-${deal.id}`,
      type: 'deal_stuck',
      priority: deal.value > 500000 ? 'critical' : 'warning',
      title: `ดีลค้าง: ${deal.companyName}`,
      detail: `${deal.productType} • ค้าง ${deal.daysStuck} วัน (เกณฑ์ ${deal.threshold}) • ${deal.salespersonName}`,
      value: deal.value
    });
  });

  // 2. Employee Low Activity — will be populated after employeePerformance is computed below

  // 3. Below Weekly Target Sales
  const weeklyTarget = targetMTD > 0 ? targetMTD / 4.3 : 0; // ~4.3 weeks per month
  if (weeklyTarget > 0) {
    const last7Days = dailyTrend.slice(-7);
    const thisWeekSales = last7Days.reduce((s, d) => s + (d.sales || 0), 0);
    if (thisWeekSales < weeklyTarget * 0.5) {
      alerts.push({
        id: 'below-weekly-target',
        type: 'below_target',
        priority: 'critical' as const,
        title: 'ยอดขายสัปดาห์นี้ต่ำกว่าเป้า > 50%',
        detail: `ยอดสัปดาห์นี้: ฿${thisWeekSales.toLocaleString()} / เป้า: ฿${Math.round(weeklyTarget).toLocaleString()}`,
        value: weeklyTarget - thisWeekSales
      });
    }
  }

  // 4. Forecast Shift (compare current vs previous period forecast value)
  const prevForecast = prevPeriodQuotations.reduce((sum, q) => {
    if (q.status === '\u0e40\u0e1b\u0e34\u0e14\u0e1a\u0e34\u0e25\u0e41\u0e25\u0e49\u0e27') return sum;
    if (q.status === 'หมดอายุ' || q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')) return sum;
    let prob = 0.1;
    if (['\u0e40\u0e2a\u0e19\u0e2d\u0e23\u0e32\u0e04\u0e32', '\u0e23\u0e2d\u0e43\u0e1a\u0e1b\u0e23\u0e30\u0e40\u0e21\u0e34\u0e19\u0e23\u0e32\u0e04\u0e32'].includes(q.status || '')) prob = PIPELINE_PROBABILITIES.quotation; else
      if (['\u0e23\u0e2d\u0e08\u0e31\u0e14\u0e17\u0e33 PO', 'PO \u0e41\u0e25\u0e49\u0e27\u0e23\u0e2d\u0e2a\u0e34\u0e19\u0e04\u0e49\u0e32', 'PO \u0e41\u0e25\u0e49\u0e27\u0e23\u0e2d\u0e21\u0e31\u0e14\u0e08\u0e33', 'PO \u0e41\u0e25\u0e49\u0e27\u0e23\u0e2d\u0e40\u0e07\u0e34\u0e19\u0e42\u0e2d\u0e19'].includes(q.status || '')) prob = PIPELINE_PROBABILITIES.negotiation;
    return sum + (q.totalAmountBeforeVat || 0) * prob;
  }, 0) + prevVal;

  if (prevForecast > 0) {
    const forecastShift = Math.abs(forecastValue - prevForecast) / prevForecast;
    if (forecastShift > 0.15) {
      alerts.push({
        id: 'forecast-shift',
        type: 'forecast_shift' as const,
        priority: 'warning' as const,
        title: `\u0e04\u0e32\u0e14\u0e01\u0e32\u0e23\u0e13\u0e4c\u0e40\u0e1b\u0e25\u0e35\u0e48\u0e22\u0e19\u0e41\u0e1b\u0e25\u0e07\u0e21\u0e32\u0e01 (${forecastValue > prevForecast ? '+' : '-'}${(forecastShift * 100).toFixed(0)}%)`,
        detail: `\u0e1b\u0e31\u0e08\u0e08\u0e38\u0e1a\u0e31\u0e19: \u0e3f${Math.round(forecastValue).toLocaleString()} / \u0e23\u0e2d\u0e1a\u0e01\u0e48\u0e2d\u0e19: \u0e3f${Math.round(prevForecast).toLocaleString()}`,
        value: Math.abs(forecastValue - prevForecast)
      });
    }
  }

  // Sort: Critical first, then by value desc
  alerts.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === 'critical' ? -1 : 1;
    return b.value - a.value;
  });

  // --- Activity Metrics Division Safeguard (Min 7 days) ---
  const weeks = Math.max(1, diffDays / 7);

  // Employee Performance Mapping (Enriched with win rates, sample sizes, and weekly activity trends)
  const todayBkkStr = toBkkDateStr(new Date());

  // Reuse HR employees data fetched earlier (departments & job_positions already selected)
  const teraEmployees = hrEmployees;

  const employeePerformance = isManager ? salesReps.filter((r: any) => filterIds.includes(r.id)).map((rep: any) => {
    const repQuotes = (historyQuotations as any[]).filter((q) => q.salespersonId === rep.id);
    const repWon = repQuotes.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).reduce((s, q) => s + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);
    const repTarget = (monthlyTargetResult as any[]).find((t) => t.userId === rep.id && t.month === currentMonth)?.amount || 0;

    // Won count and Total count for Win Rate calculation (Invoiced or PO / All filtered items)
    const repWinningCount = repQuotes.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).length;
    const repLostCount = repQuotes.filter((q) => q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')).length;
    const repClosedCount = repQuotes.length;
    const repWinRate = repClosedCount > 0 ? repWinningCount / repClosedCount * 100 : 0;

    // Weekly Activity rates
    const repTelesales = (historyTelesales as any[]).filter((t) => t.userId === rep.id);
    const weeklyCalls = repTelesales.length / weeks;
    const weeklyMeetings = repTelesales.filter((t) => t.lastMeetingDate).length / weeks;

    // Individual Sales Win cycle
    const repWonDeals = wonDealsWithCycles.filter((q) => q.salespersonId === rep.id);
    const repAvgTimeToWin = repWonDeals.length > 0 ?
      repWonDeals.reduce((sum, q) => sum + (q.cycleDays as number), 0) / repWonDeals.length :
      0;

    const tEmp = teraEmployees.find((t: any) => t.emp_id === rep.employeeId);

    return {
      id: rep.id,
      fullName: rep.fullName,
      won: repWon,
      target: repTarget,
      achievementPct: repTarget > 0 ? repWon / repTarget * 100 : 0,
      branch: tEmp?.departments?.name || rep.employeeSale?.branch || 'ไม่ระบุ',
      position: tEmp?.job_positions?.title || rep.employeeSale?.position || rep.role || 'ไม่ระบุ',
      wonCount: repWinningCount,
      lostCount: repLostCount,
      winRate: repWinRate,
      resolvedSample: `${repWinningCount}/${repClosedCount}`,
      weeklyCalls,
      weeklyMeetings,
      avgTimeToWin: repAvgTimeToWin
    };
  }).sort((a, b) => b.won - a.won) : [];

  // 2. Employee Low Activity Alerts (now that employeePerformance is available)
  if (isManager && employeePerformance.length > 0) {
    const teamAvgCalls = employeePerformance.reduce((s, e) => s + (e.weeklyCalls || 0), 0) / employeePerformance.length;
    employeePerformance.forEach((emp) => {
      if (teamAvgCalls > 0 && emp.weeklyCalls < teamAvgCalls * 0.7) {
        alerts.push({
          id: `activity-${emp.id}`,
          type: 'low_activity' as const,
          priority: 'warning' as const,
          title: `กิจกรรมต่ำ: ${emp.fullName}`,
          detail: `โทร ${emp.weeklyCalls.toFixed(1)}/สัปดาห์ (ค่าเฉลี่ยทีม: ${teamAvgCalls.toFixed(1)})`,
          value: emp.won || 0
        });
      }
    });
    // Re-sort after adding employee alerts
    alerts.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === 'critical' ? -1 : 1;
      return b.value - a.value;
    });
  } // end if (isManager && employeePerformance.length > 0)

  // NEW ENHANCEMENTS: Branch/Individual Expenses and Product Group Targets (fetched in Wave 2B)
  const branchExpenses = branchExpensesRaw.map(e => ({
    ...e,
    amount: Number(e.amount || 0),
    odometer: e.odometer ? Number(e.odometer) : null
  }));

  const isViewingAll = isManager && salespersonIds.length === 0;
  const headcountProportion = isViewingAll ? 1 : (Math.max(1, filterIds.length) / Math.max(1, totalActiveRepsCount));

  const filterDurationDays = Math.max(1, Math.ceil((filterEnd.getTime() - filterStart.getTime()) / (1000 * 60 * 60 * 24)));
  const monthFraction = filterDurationDays / 30.4375;

  const productGroupTargets: Record<string, number> = {
    'Inverter Veichi': 22000000 * headcountProportion * monthFraction,
    'Solar Roof': 15000000 * headcountProportion * monthFraction,
    'Solar Pump': 12000000 * headcountProportion * monthFraction,
    'Overall': (22000000 + 15000000 + 12000000) * headcountProportion * monthFraction
  };

  const branchPerformanceMap: Record<string, { branch: string; sales: number; expenses: number }> = {};
  const individualPerformanceMap: Record<string, { salespersonId: string; name: string; branch: string; sales: number; expenses: number }> = {};
  const salesRepBranchMap = new Map<string, string>();

  salesReps.forEach((r: any) => {
    const b = r.hrBranch || 'Head Office';
    salesRepBranchMap.set(r.id, b);
    if (!branchPerformanceMap[b]) branchPerformanceMap[b] = { branch: b, sales: 0, expenses: 0 };
    if (filterIds.includes(r.id) && isSalesRepOrSalesManagerRole(r.role)) {
      individualPerformanceMap[r.id] = { salespersonId: r.id, name: r.fullName, branch: b, sales: 0, expenses: 0 };
    }
  });

  analyticalData.forEach((q: any) => {
    if (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) {
      const amt = q.actualClosingAmount || q.totalAmountBeforeVat || 0;
      const sellerId = q.salespersonId;
      if (sellerId) {
        if (individualPerformanceMap[sellerId]) {
          individualPerformanceMap[sellerId].sales += amt;
        }
        const b = salesRepBranchMap.get(sellerId);
        if (b && branchPerformanceMap[b]) {
          branchPerformanceMap[b].sales += amt;
        }
      }
    }
  });

  branchExpenses.forEach((exp) => {
    const b = exp.branch;
    if (!branchPerformanceMap[b]) {
      branchPerformanceMap[b] = { branch: b, sales: 0, expenses: 0 };
    }
    branchPerformanceMap[b].expenses += exp.amount;

    if (exp.salespersonId && individualPerformanceMap[exp.salespersonId]) {
      individualPerformanceMap[exp.salespersonId].expenses += exp.amount;
    }
  });

  const branchPerformance = Object.values(branchPerformanceMap).sort((a, b) => b.sales - a.sales);
  const individualPerformance = Object.values(individualPerformanceMap).sort((a, b) => b.sales - a.sales);

  const groupSales: Record<string, number> = {
    'Inverter Veichi': 0,
    'Inverter Other': 0,
    'Motor': 0,
    'Pump': 0,
    'Part': 0,
    'MDB/DB': 0,
    'Solar Roof': 0,
    'Solar Pump': 0,
    'Other': 0
  };
  analyticalData.forEach((q: any) => {
    if (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) {
      const amt = q.actualClosingAmount || q.totalAmountBeforeVat || 0;
      const pType = q.productType || 'Other';
      if (groupSales[pType] !== undefined) {
        groupSales[pType] += amt;
      } else {
        groupSales['Other'] += amt;
      }
    }
  });

  const productGroupSales = groupSales;

  return (
    <main className="flex-1 overflow-y-auto bg-gray-50 pb-20 md:pb-10 relative">
      <Suspense fallback={null}>
        <DashboardClientWrapper
          userFullName={user.fullName}
          userRole={user.role}
          metrics={{
            actualSales: { value: wonVal, target: targetMTD, pct: achMTD, short: Math.max(targetMTD - wonVal, 0) },
            revenue: { mtd: wonVal, qtd: qtdRevenue, ytd: ytdRevenue },
            targetAch: { mtd: achMTD, qtd: achQTD },
            growth: { mom: momGrowth, yoy: yoyGrowth },
            avgTicketSize: { value: avgTicketSize },
            pipeline: { value: pipelineVal, count: pipelineCount },
            won: { value: wonVal, count: teamWonQuotesCount },
            lost: { value: lostVal, count: teamLostQuotesCount },
            conversionRate: { pct: conversionRate },
            forecast: { value: forecastValue },
            provinces: allProvinces.map((p) => p.province),

            // Enhanced enterprise metrics
            teamWinRate,
            teamResolvedCount: teamClosedCount,
            funnelStages: funnelStagesData,
            salesCycle: {
              avgTimeToWin: finalAvgTimeToWin,
              avgTimeToLose: finalAvgTimeToLose,
              prevAvgTimeToWin,
              prevAvgTimeToLose,
              productBreakdown: productCycleTimes
            },
            agingDeals,
            pipelineFlow,
            telesalesKPIs: {
              weeklyCallGoal,
              monthlyCallGoal,
              appointmentGoal,
              connectionRateMin
            },
            orderMetrics: ordersAgg,
            jobMetrics: jobsAgg,
            productGroupTargets,
            productGroupSales,
            branchPerformance,
            individualPerformance
          } as any}
          recentActivities={recentQ}
          nextMeetings={nextM}
          dailyTrend={dailyTrend}
          salesReps={salesReps}
          salespersonIds={salespersonIds}
          filterMonth={currentMonth}
          filterYear={refYear}
          filterStartDate={toBkkDateStr(filterStart)}
          filterEndDate={toBkkDateStr(filterEnd)}
          productPerformance={(() => {
            const allTypes = ['Inverter Veichi', 'Inverter Other', 'Motor', 'Pump', 'Part', 'MDB/DB', 'Solar Roof', 'Solar Pump', 'Other'];

            return allTypes.map((groupName) => {
              const groupQuotes = (analyticalData as any[]).filter((q: any) => (q.productType || 'Other') === groupName);
              // Pending PO (ใช้ activeUnexpiredQuotations เพื่อให้ข้อมูลตรงกับหน้า Pipeline ที่กรองตามเดือนและไม่รวมใบเสนอราคาหมดอายุ)
              const groupPendingQuotes = (activeUnexpiredQuotations as any[]).filter((q: any) => (q.productType || 'Other') === groupName);
              const pendingPoQuotes = groupPendingQuotes.filter((q: any) => {
                const status = q.status || '';
                return status.includes('รอจัดทำ PO') || status.includes('รอปิดการขาย') || status.includes('PO แล้วรอมัดจำ') || status.includes('PO แล้วรอสินค้า') || status.includes('PO แล้วรอเงินโอน');
              });

              // Filter by the selected date range (using updatedAt to match Pipeline behavior)
              const currentMonthPendingPoQuotes = pendingPoQuotes.filter((q: any) => {
                const updatedTime = new Date(q.updatedAt).getTime();
                return updatedTime >= filterStart.getTime() && updatedTime <= filterEnd.getTime();
              });

              const pendingPoAmount = currentMonthPendingPoQuotes.reduce((sum: number, q: any) => sum + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);

              // Sales Closed this Month
              const closedQuotes = groupQuotes.filter((q: any) => q.status === 'เปิดบิลแล้ว');
              const closedAmount = closedQuotes.reduce((sum: number, q: any) => sum + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);

              // Target Comparison Pct
              let productTarget = productGroupTargets[groupName] || 0;

              const targetComparisonPct = productTarget > 0 ? closedAmount / productTarget * 100 : 0;

              return {
                category: groupName,
                pendingPoAmount,
                closedAmount,
                targetAmount: productTarget,
                targetComparisonPct
              };
            });
          })()}
          branchPerformance={(() => {
            const filteredSalesRepsForBranches = salesReps.filter((r: any) => filterIds.includes(r.id));
            const hrBranches = filteredSalesRepsForBranches.map((r: any) => r.hrBranch || 'Head Office');
            const expenseBranches = branchExpenses.map((e: any) => {
              const rep = salesReps.find((r: any) => r.id === e.salespersonId);
              return (rep ? rep.hrBranch : e.branch) || 'Head Office';
            });
            const branches = Array.from(new Set([...hrBranches, ...expenseBranches]));
            return branches.map((branch: any) => {
              const branchUsers = filteredSalesRepsForBranches.filter((r: any) => (r.hrBranch || 'Head Office') === branch);
              const branchUserIds = branchUsers.map((u: any) => u.id);

              const target = (monthlyTargetResult as any[]).
                filter((t) => t.month === currentMonth && t.userId !== null && branchUserIds.includes(t.userId)).
                reduce((sum, t) => sum + (t.amount || 0), 0);

              const branchClosedQuotes = (analyticalData as any[]).filter((q: any) =>
                branchUserIds.includes(q.salespersonId) && q.status === 'เปิดบิลแล้ว'
              );
              let closedAmount = 0;
              const productSales: Record<string, number> = {};

              branchClosedQuotes.forEach((q: any) => {
                const amt = q.actualClosingAmount || q.totalAmountBeforeVat || 0;
                closedAmount += amt;
                if (branch === 'Head Office') {
                  const pType = q.productType || 'อื่นๆ';
                  productSales[pType] = (productSales[pType] || 0) + amt;
                }
              });

              const branchPendingQuotes = (activeUnexpiredQuotations as any[]).filter((q: any) => {
                const isBranchMatch = branchUserIds.includes(q.salespersonId);
                const status = q.status || '';
                const isPendingPo = status.includes('รอจัดทำ PO') || status.includes('รอปิดการขาย') || status.includes('PO แล้วรอมัดจำ') || status.includes('PO แล้วรอสินค้า') || status.includes('PO แล้วรอเงินโอน');
                const updatedTime = new Date(q.updatedAt).getTime();
                const isCurrentMonth = updatedTime >= filterStart.getTime() && updatedTime <= filterEnd.getTime();
                return isBranchMatch && isPendingPo && isCurrentMonth;
              });
              const pendingPoAmount = branchPendingQuotes.reduce((sum: number, q: any) => sum + (q.actualClosingAmount || q.totalAmountBeforeVat || 0), 0);

              return {
                branch,
                target,
                closedAmount,
                pendingPoAmount,
                products: branch === 'Head Office' ? productSales : undefined
              };
            }).sort((a: any, b: any) => b.closedAmount - a.closedAmount);
          })()}
          productMix={productMix.map((p) => {
            const name = p.productType || 'อื่นๆ';
            const val = p._sum.actualClosingAmount || p._sum.totalAmountBeforeVat || 0;
            const marginPct = PRODUCT_MARGINS[name] || PRODUCT_MARGINS['อื่นๆ'];
            const grossProfit = val * (marginPct / 100);
            return {
              name,
              value: val,
              volume: p._count.id,
              marginPct,
              grossProfit
            };
          })}
          productMixWon={(() => {
            const wonData: Record<string, number> = {};
            (analyticalData as any[]).forEach(q => {
              if (q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')) {
                const name = q.productType || 'อื่นๆ';
                wonData[name] = (wonData[name] || 0) + (q.actualClosingAmount || q.totalAmountBeforeVat || 0);
              }
            });
            return Object.entries(wonData).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
          })()}
          productMixLost={(() => {
            const lostData: Record<string, number> = {};
            (analyticalData as any[]).forEach(q => {
              if (q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')) {
                const name = q.productType || 'อื่นๆ';
                lostData[name] = (lostData[name] || 0) + (q.totalAmountBeforeVat || 0);
              }
            });
            return Object.entries(lostData).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
          })()}
          productWinRates={productTypes.map((pType) => {
            const pQuotes = (analyticalData as any[]).filter((q) => (q.productType || 'อื่นๆ') === pType);
            const pWinningCount = pQuotes.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).length;
            const pLostCount = pQuotes.filter((q) => q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก')).length;
            const pClosedCount = pWinningCount + pLostCount;
            const pWinRate = pClosedCount > 0 ? pWinningCount / pClosedCount * 100 : 0;

            // Company-wide product win rate
            const cQuotes = (companyClosedQuotations as any[]).filter((q) => (q.productType || 'อื่นๆ') === pType);
            const cWinningCount = cQuotes.filter((q) => q.status === 'เปิดบิลแล้ว' || q.status?.startsWith('PO')).length;
            const cClosedCount = cQuotes.length;
            const cWinRate = cClosedCount > 0 ? cWinningCount / cClosedCount * 100 : 0;

            return {
              productType: pType,
              wonCount: pWinningCount,
              closedCount: pClosedCount,
              winRate: pWinRate,
              companyWinRate: cWinRate,
              companyClosedCount: cClosedCount
            };
          }).sort((a, b) => {
            const aRate = a.closedCount > 0 ? a.winRate : a.companyWinRate;
            const bRate = b.closedCount > 0 ? b.winRate : b.companyWinRate;
            return bRate - aRate;
          })}
          lostReasons={Object.values(lostReasonMap).sort((a, b) => b.lostValue - a.lostValue)}
          lostReasonsAnalysis={{
            byProduct: lostReasonsByProduct,
            bySalesperson: lostReasonsBySalesperson
          }}
          regions={enrichedRegions}
          customerSegments={Object.entries(segmentMap).map(([name, value]) => ({ name, value }))}
          bizTypePipeline={Object.entries(bizTypePipelineMap).map(([name, value]) => ({ name, value }))}
          bizTypeWon={Object.entries(bizTypeWonMap).map(([name, value]) => ({ name, value }))}
          accessChannelPipeline={Object.entries(accessChannelPipelineMap).map(([name, value]) => ({ name, value }))}
          accessChannelWon={Object.entries(accessChannelWonMap).map(([name, value]) => ({ name, value }))}
          employeePerformance={employeePerformance}
          dailyTarget={dailyTarget}
          lostDealsWithoutReasonCount={lostDealsWithoutReasonCount}
          forecastAccuracy={forecastAccuracyData}
          topCustomers={topCustomers}
          clvTiers={clvTiers}
          newVsExisting={newVsExisting}
          atRiskCustomers={atRiskCustomers}
          atRiskDays={atRiskDays}
          alerts={alerts}
          telesalesRecords={historyTelesales}
          telesalesBenchmark={teamTelesalesBenchmark}
          branchExpenses={branchExpenses}
          monthlyTargets={monthlyTargetResult}
          allProductTypes={allProductTypes} />

      </Suspense>
    </main>);
  } catch (err) {
    if (isNextRedirectError(err)) {
      throw err;
    }
    console.error('[Dashboard] Failed to load dashboard metrics:', err);
    if (isTransientDbError(err)) {
      return <DashboardDbTemporaryFallback />;
    }
    return <DashboardDbTemporaryFallback />;
  }
}