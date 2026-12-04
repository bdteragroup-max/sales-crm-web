import prisma from '@/app/lib/db';

/**
 * Default company-wide monthly sales target: 120 Million THB (120,000,000 บาท / เดือน)
 */
export const DEFAULT_COMPANY_MONTHLY_SALES_TARGET = 120_000_000;

const globalTargetSeedState = globalThis as typeof globalThis & {
  __seededCompanyMonthlyTargetYears?: Set<number>;
};

/**
 * Ensures `MonthlyTarget` (`userId: null`) rows exist for all 12 months (`1..12`) of `year`
 * with `DEFAULT_COMPANY_MONTHLY_SALES_TARGET` (`120,000,000` THB) whenever unset or zero.
 * Runs at most once per `year` per server process.
 */
export async function ensureDefaultCompanyMonthlyTargets(year: number): Promise<void> {
  if (!Number.isFinite(year) || year < 2020 || year > 2100) return;

  if (!globalTargetSeedState.__seededCompanyMonthlyTargetYears) {
    globalTargetSeedState.__seededCompanyMonthlyTargetYears = new Set<number>();
  }
  if (globalTargetSeedState.__seededCompanyMonthlyTargetYears.has(year)) {
    return;
  }

  try {
    const existingRows = await prisma.monthlyTarget.findMany({
      where: {
        year,
        userId: null,
      },
      select: {
        id: true,
        month: true,
        amount: true,
      },
    });

    const byMonth = new Map(existingRows.map((r) => [r.month, r]));
    const ops: Promise<unknown>[] = [];

    for (let m = 1; m <= 12; m++) {
      const row = byMonth.get(m);
      if (!row) {
        ops.push(
          prisma.monthlyTarget.create({
            data: {
              userId: null,
              month: m,
              year,
              amount: DEFAULT_COMPANY_MONTHLY_SALES_TARGET,
            },
          })
        );
      } else if (!row.amount || row.amount <= 0) {
        ops.push(
          prisma.monthlyTarget.update({
            where: { id: row.id },
            data: { amount: DEFAULT_COMPANY_MONTHLY_SALES_TARGET },
          })
        );
      }
    }

    if (ops.length > 0) {
      await Promise.allSettled(ops);
    }

    globalTargetSeedState.__seededCompanyMonthlyTargetYears.add(year);
  } catch (err) {
    console.warn('[ensureDefaultCompanyMonthlyTargets] skipped:', err);
  }
}

/**
 * Resolves the company-wide monthly target (`userId === null`) for `(month, year)`,
 * defaulting to `120,000,000` THB whenever no explicit non-zero override exists.
 */
export function resolveCompanyMonthlyTargetFromRows(
  rows: {
    userId?: string | null;
    month: number;
    year?: number;
    amount?: number | null;
  }[],
  month: number,
  year?: number
): number {
  const match = (rows || []).find(
    (r) =>
      (r.userId === null || r.userId === undefined) &&
      r.month === month &&
      (year === undefined || r.year === undefined || r.year === year)
  );
  return match && typeof match.amount === 'number' && match.amount > 0
    ? match.amount
    : DEFAULT_COMPANY_MONTHLY_SALES_TARGET;
}
