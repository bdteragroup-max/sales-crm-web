"use server";

import prisma from "@/app/lib/db";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { decrypt } from "@/app/lib/session";
import { getTaskOverdueDays, isScheduleTaskSettled } from "@/app/lib/accounting-schedule";
import {
  evaluateCreditEnforcement,
  type CreditControlStage,
  type CreditEnforcementEvaluation,
  type CustomerCreditCheckSnapshot,
  type CustomerCreditStatusCode,
} from "@/app/lib/creditEnforcement";

export interface CustomerCreditSettingDTO {
  id: string;
  customerName: string;
  taxId: string;
  companyId?: string | null;
  creditLimit: number;
  creditTermsDays: number;
  creditStatus: "ACTIVE" | "WATCHLIST" | "SUSPENDED" | "BLOCKED" | string;
  billingCycleRule?: string | null;
  notes?: string | null;
  riskGrade?: string | null;
  reviewedBy?: string | null;
  createdAt: string;
  updatedAt: string;
  // Live exposure metrics
  tgExposure: number;
  teExposure: number;
  tpExposure: number;
  totalExposure: number;
  remainingLimit: number;
  utilizationPercent: number;
  maxOverdueDays: number;
  jobCount: number;
  isConfigured: boolean;
}

export interface CreditSettingsSummary {
  totalApprovedLimit: number;
  totalConfiguredExposure: number;
  totalAllExposure: number;
  totalRemainingLimit: number;
  configuredCount: number;
  unconfiguredCount: number;
  exceededCount: number;
  watchlistCount: number;
  suspendedCount: number;
}

export interface SaveCreditSettingInput {
  id?: string;
  customerName: string;
  taxId?: string;
  companyId?: string;
  creditLimit: number;
  creditTermsDays: number;
  creditStatus?: string;
  billingCycleRule?: string;
  notes?: string;
  riskGrade?: string;
}

async function getCurrentUserName(): Promise<string> {
  try {
    const cookieStore = await cookies();
    const session = cookieStore.get("session")?.value;
    if (!session) return "เจ้าหน้าที่ฝ่ายบัญชี";
    const payload = await decrypt(session);
    if (!payload?.userId) return "เจ้าหน้าที่ฝ่ายบัญชี";
    const user = await prisma.user.findUnique({
      where: { id: payload.userId as string },
      select: { fullName: true }
    });
    return user?.fullName || "เจ้าหน้าที่ฝ่ายบัญชี";
  } catch {
    return "เจ้าหน้าที่ฝ่ายบัญชี";
  }
}

export async function getAccountingCreditSettings(search?: string, statusFilter?: string) {
  // 1. Fetch all configured credit settings
  let settings: any[] = [];
  try {
    if ((prisma as any).customerCreditSetting?.findMany) {
      settings = await (prisma as any).customerCreditSetting.findMany({
        orderBy: { updatedAt: "desc" }
      });
    } else {
      settings = (await prisma.$queryRawUnsafe<any[]>(`
        SELECT 
          id, 
          customer_name as "customerName", 
          tax_id as "taxId", 
          company_id as "companyId", 
          credit_limit as "creditLimit", 
          credit_terms_days as "creditTermsDays", 
          credit_status as "creditStatus", 
          billing_cycle_rule as "billingCycleRule", 
          notes, 
          risk_grade as "riskGrade", 
          reviewed_by as "reviewedBy", 
          created_at as "createdAt", 
          updated_at as "updatedAt"
        FROM customer_credit_settings
        ORDER BY updated_at DESC
      `)) || [];
    }
  } catch (err) {
    console.error("Error fetching credit settings:", err);
    settings = [];
  }

  const settingsMap = new Map<string, typeof settings[0]>();
  for (const s of settings) {
    settingsMap.set(s.customerName.trim().toLowerCase(), s);
  }

  // 2. Fetch all active payment tasks to compute live exposure per customer
  const activeTasks = await prisma.paymentTask.findMany({
    where: {
      status: { not: "ตรวจสอบและบันทึกแล้ว" }
    },
    include: {
      job: {
        select: {
          id: true,
          jobNumber: true,
          customerName: true,
          companyCode: true,
          quotation: {
            select: {
              actualClosingAmount: true,
              totalAmountBeforeVat: true,
              company: {
                select: {
                  taxId: true
                }
              }
            }
          },
          project: {
            select: {
              projectValue: true
            }
          }
        }
      }
    }
  });

  const now = new Date();
  interface CustomerExposure {
    customerName: string;
    taxId: string;
    tg: number;
    te: number;
    tp: number;
    totalExposure: number;
    maxOverdueDays: number;
    jobCount: number;
  }

  const exposureMap = new Map<string, CustomerExposure>();

  for (const pt of activeTasks) {
    if (!pt.job?.customerName || isScheduleTaskSettled(pt)) continue;
    const cName = pt.job.customerName.trim();
    const key = cName.toLowerCase();

    if (!exposureMap.has(key)) {
      const taxId = pt.job.quotation?.company?.taxId || "";
      exposureMap.set(key, {
        customerName: cName,
        taxId,
        tg: 0,
        te: 0,
        tp: 0,
        totalExposure: 0,
        maxOverdueDays: 0,
        jobCount: 0
      });
    }

    const exp = exposureMap.get(key)!;
    const amount = Number(pt.installmentAmount) ||
      Number(pt.job.project?.projectValue) ||
      Number(pt.job.quotation?.actualClosingAmount) ||
      Number(pt.job.quotation?.totalAmountBeforeVat) ||
      0;
    const paid = Number(pt.paidAmount) || 0;
    const outstanding = Math.max(0, amount - paid);

    exp.totalExposure += outstanding;
    exp.jobCount++;

    const code = (pt.job.companyCode || "").toUpperCase();
    if (code.includes("TG") || code.includes("GROUP")) exp.tg += outstanding;
    else if (code.includes("TE") || code.includes("ELECTRIC")) exp.te += outstanding;
    else if (code.includes("TP") || code.includes("POWER")) exp.tp += outstanding;
    else exp.tg += outstanding;

    const diffDays = getTaskOverdueDays(pt, now);
    if (diffDays > exp.maxOverdueDays) exp.maxOverdueDays = diffDays;
  }

  // 3. Merge configured settings with live exposure
  const configuredList: CustomerCreditSettingDTO[] = [];
  const configuredKeys = new Set<string>();

  for (const s of settings) {
    const key = s.customerName.trim().toLowerCase();
    configuredKeys.add(key);

    const exp = exposureMap.get(key) || {
      tg: 0,
      te: 0,
      tp: 0,
      totalExposure: 0,
      maxOverdueDays: 0,
      jobCount: 0
    };

    const remaining = s.creditLimit - exp.totalExposure;
    const utilization = s.creditLimit > 0 ? (exp.totalExposure / s.creditLimit) * 100 : 0;

    configuredList.push({
      id: s.id,
      customerName: s.customerName,
      taxId: s.taxId || "",
      companyId: s.companyId,
      creditLimit: s.creditLimit,
      creditTermsDays: s.creditTermsDays,
      creditStatus: s.creditStatus,
      billingCycleRule: s.billingCycleRule,
      notes: s.notes,
      riskGrade: s.riskGrade,
      reviewedBy: s.reviewedBy,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      tgExposure: exp.tg,
      teExposure: exp.te,
      tpExposure: exp.tp,
      totalExposure: exp.totalExposure,
      remainingLimit: remaining,
      utilizationPercent: Number(utilization.toFixed(1)),
      maxOverdueDays: exp.maxOverdueDays,
      jobCount: exp.jobCount,
      isConfigured: true
    });
  }

  // 4. Identify unconfigured debtors who have active debt in system
  const unconfiguredList: CustomerCreditSettingDTO[] = [];
  for (const [key, exp] of exposureMap.entries()) {
    if (!configuredKeys.has(key)) {
      unconfiguredList.push({
        id: `unconf-${key}`,
        customerName: exp.customerName,
        taxId: exp.taxId,
        companyId: null,
        creditLimit: 0,
        creditTermsDays: 30, // Default 30 days
        creditStatus: "PENDING_SETUP",
        billingCycleRule: null,
        notes: null,
        riskGrade: exp.maxOverdueDays > 60 ? "HIGH" : exp.maxOverdueDays > 30 ? "MEDIUM" : "LOW",
        reviewedBy: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        tgExposure: exp.tg,
        teExposure: exp.te,
        tpExposure: exp.tp,
        totalExposure: exp.totalExposure,
        remainingLimit: -exp.totalExposure,
        utilizationPercent: 100,
        maxOverdueDays: exp.maxOverdueDays,
        jobCount: exp.jobCount,
        isConfigured: false
      });
    }
  }

  // Sort unconfigured by debt amount descending
  unconfiguredList.sort((a, b) => b.totalExposure - a.totalExposure);

  // Combine for search/filter
  let allCombined = [...configuredList, ...unconfiguredList];

  // Apply Search
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    allCombined = allCombined.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) ||
        c.taxId.toLowerCase().includes(q) ||
        (c.notes && c.notes.toLowerCase().includes(q))
    );
  }

  // Apply Status Filter
  if (statusFilter && statusFilter !== "ALL") {
    if (statusFilter === "CONFIGURED") {
      allCombined = allCombined.filter((c) => c.isConfigured);
    } else if (statusFilter === "UNCONFIGURED") {
      allCombined = allCombined.filter((c) => !c.isConfigured);
    } else if (statusFilter === "EXCEEDED") {
      allCombined = allCombined.filter((c) => c.isConfigured && c.remainingLimit < 0);
    } else {
      allCombined = allCombined.filter((c) => c.creditStatus === statusFilter);
    }
  }

  // Calculate Summary Statistics
  const totalApprovedLimit = configuredList.reduce((sum, c) => sum + c.creditLimit, 0);
  const totalConfiguredExposure = configuredList.reduce((sum, c) => sum + c.totalExposure, 0);
  const totalAllExposure = Array.from(exposureMap.values()).reduce((sum, c) => sum + c.totalExposure, 0);
  const totalRemainingLimit = totalApprovedLimit - totalConfiguredExposure;
  const exceededCount = configuredList.filter((c) => c.remainingLimit < 0).length;
  const watchlistCount = configuredList.filter((c) => c.creditStatus === "WATCHLIST").length;
  const suspendedCount = configuredList.filter((c) => c.creditStatus === "SUSPENDED" || c.creditStatus === "BLOCKED").length;

  const summary: CreditSettingsSummary = {
    totalApprovedLimit,
    totalConfiguredExposure,
    totalAllExposure,
    totalRemainingLimit,
    configuredCount: configuredList.length,
    unconfiguredCount: unconfiguredList.length,
    exceededCount,
    watchlistCount,
    suspendedCount
  };

  return {
    items: allCombined,
    configuredCount: configuredList.length,
    unconfiguredCount: unconfiguredList.length,
    summary
  };
}

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Ignore when running outside of Next.js HTTP request lifecycle
  }
}

export async function saveCustomerCreditSetting(input: SaveCreditSettingInput) {
  if (!input.customerName || !input.customerName.trim()) {
    return { success: false, error: "กรุณาระบุชื่อลูกค้า" };
  }

  const trimmedName = input.customerName.trim();
  const reviewer = await getCurrentUserName();

  try {
    let savedItem;
    if ((prisma as any).customerCreditSetting) {
      const existing = await (prisma as any).customerCreditSetting.findUnique({
        where: { customerName: trimmedName }
      });

      if (existing) {
        savedItem = await (prisma as any).customerCreditSetting.update({
          where: { id: existing.id },
          data: {
            taxId: input.taxId?.trim() || existing.taxId,
            companyId: input.companyId || existing.companyId,
            creditLimit: Number(input.creditLimit) || 0,
            creditTermsDays: Number(input.creditTermsDays) || 30,
            creditStatus: input.creditStatus || existing.creditStatus,
            billingCycleRule: input.billingCycleRule !== undefined ? input.billingCycleRule : existing.billingCycleRule,
            notes: input.notes !== undefined ? input.notes : existing.notes,
            riskGrade: input.riskGrade || existing.riskGrade,
            reviewedBy: reviewer,
            updatedAt: new Date()
          }
        });
      } else {
        savedItem = await (prisma as any).customerCreditSetting.create({
          data: {
            customerName: trimmedName,
            taxId: input.taxId?.trim() || null,
            companyId: input.companyId || null,
            creditLimit: Number(input.creditLimit) || 0,
            creditTermsDays: Number(input.creditTermsDays) || 30,
            creditStatus: input.creditStatus || "ACTIVE",
            billingCycleRule: input.billingCycleRule || null,
            notes: input.notes || null,
            riskGrade: input.riskGrade || "LOW",
            reviewedBy: reviewer
          }
        });
      }
    } else {
      const id = input.id || "cs_" + Date.now();
      await prisma.$executeRawUnsafe(
        `
        INSERT INTO customer_credit_settings (
          id, customer_name, tax_id, company_id, credit_limit, credit_terms_days,
          credit_status, billing_cycle_rule, notes, risk_grade, reviewed_by, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
        ON CONFLICT (customer_name) DO UPDATE SET
          tax_id = EXCLUDED.tax_id,
          credit_limit = EXCLUDED.credit_limit,
          credit_terms_days = EXCLUDED.credit_terms_days,
          credit_status = EXCLUDED.credit_status,
          billing_cycle_rule = EXCLUDED.billing_cycle_rule,
          notes = EXCLUDED.notes,
          risk_grade = EXCLUDED.risk_grade,
          reviewed_by = EXCLUDED.reviewed_by,
          updated_at = CURRENT_TIMESTAMP
      `,
        id,
        trimmedName,
        input.taxId?.trim() || null,
        input.companyId || null,
        Number(input.creditLimit) || 0,
        Number(input.creditTermsDays) || 30,
        input.creditStatus || "ACTIVE",
        input.billingCycleRule || null,
        input.notes || null,
        input.riskGrade || "LOW",
        reviewer
      );
      savedItem = { id, customerName: trimmedName };
    }

    safeRevalidate("/accounting/credit-settings");
    safeRevalidate("/accounting/dashboard");

    return { success: true, item: savedItem };
  } catch (error: any) {
    console.error("Error saving credit setting:", error);
    return { success: false, error: error.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล" };
  }
}

export async function deleteCustomerCreditSetting(id: string) {
  try {
    if ((prisma as any).customerCreditSetting) {
      await (prisma as any).customerCreditSetting.delete({
        where: { id }
      });
    } else {
      await prisma.$executeRawUnsafe(`DELETE FROM customer_credit_settings WHERE id = $1`, id);
    }

    safeRevalidate("/accounting/credit-settings");
    safeRevalidate("/accounting/dashboard");

    return { success: true };
  } catch (error: any) {
    console.error("Error deleting credit setting:", error);
    return { success: false, error: error.message || "เกิดข้อผิดพลาดในการลบข้อมูล" };
  }
}

export async function searchCustomerAutocomplete(query: string) {
  if (!query || query.trim().length < 2) return [];

  const q = query.trim().toLowerCase();

  // Search jobs
  const jobs = await prisma.job.findMany({
    where: {
      customerName: {
        contains: q,
        mode: "insensitive"
      }
    },
    select: {
      customerName: true,
      quotation: {
        select: {
          company: {
            select: {
              taxId: true,
              companyName: true
            }
          }
        }
      }
    },
    take: 15
  });

  // Search companies
  const companies = await prisma.company.findMany({
    where: {
      OR: [
        { companyName: { contains: q, mode: "insensitive" } },
        { taxId: { contains: q, mode: "insensitive" } }
      ]
    },
    select: {
      companyName: true,
      taxId: true
    },
    take: 10
  });

  const resultList = new Map<string, { name: string; taxId: string }>();

  for (const j of jobs) {
    if (j.customerName) {
      const name = j.customerName.trim();
      const taxId = j.quotation?.company?.taxId || "";
      if (!resultList.has(name.toLowerCase())) {
        resultList.set(name.toLowerCase(), { name, taxId });
      }
    }
  }

  for (const c of companies) {
    if (c.companyName) {
      const name = c.companyName.trim();
      const taxId = c.taxId || "";
      if (!resultList.has(name.toLowerCase())) {
        resultList.set(name.toLowerCase(), { name, taxId });
      }
    }
  }

  return Array.from(resultList.values());
}

function normalizeCompanyCompareKey(raw?: string | null): string {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return "";
  return s
    .replace(/^บริษัท\s+/i, "")
    .replace(/^บจก\.?\s*/i, "")
    .replace(/^บมจ\.?\s*/i, "")
    .replace(/\s*จำกัด\s*(\(มหาชน\))?$/i, "")
    .replace(/\s+/g, "");
}

export async function checkCustomerCreditStatus(input: {
  customerName?: string | null;
  companyId?: string | null;
  taxId?: string | null;
  excludeQuotationId?: string | null;
  excludeJobId?: string | null;
}): Promise<CustomerCreditCheckSnapshot | null> {
  let cleanName = (input.customerName || "").trim();
  let cleanTaxId = (input.taxId || "").replace(/[^0-9]/g, "");
  const cleanCompanyId = (input.companyId || "").trim() || null;

  // Hydrate missing name/taxId from Company if companyId is supplied
  if (cleanCompanyId && (!cleanName || cleanTaxId.length < 10)) {
    const comp = await prisma.company
      .findUnique({
        where: { id: cleanCompanyId },
        select: { companyName: true, taxId: true },
      })
      .catch(() => null);
    if (comp) {
      if (!cleanName && comp.companyName) cleanName = comp.companyName.trim();
      if (cleanTaxId.length < 10 && comp.taxId) {
        cleanTaxId = comp.taxId.replace(/[^0-9]/g, "");
      }
    }
  }

  if (!cleanName && cleanTaxId.length < 10 && !cleanCompanyId) {
    return null;
  }

  // 1. Load configured credit setting rows
  let allSettings: Array<{
    id: string;
    customerName: string;
    taxId: string | null;
    companyId: string | null;
    creditLimit: number;
    creditTermsDays: number;
    creditStatus: string;
    billingCycleRule: string | null;
    notes: string | null;
  }> = [];

  try {
    if ((prisma as any).customerCreditSetting?.findMany) {
      allSettings = await (prisma as any).customerCreditSetting.findMany({
        select: {
          id: true,
          customerName: true,
          taxId: true,
          companyId: true,
          creditLimit: true,
          creditTermsDays: true,
          creditStatus: true,
          billingCycleRule: true,
          notes: true,
        },
      });
    } else {
      allSettings =
        (await prisma.$queryRawUnsafe<typeof allSettings>(`
          SELECT
            id,
            customer_name as "customerName",
            tax_id as "taxId",
            company_id as "companyId",
            credit_limit as "creditLimit",
            credit_terms_days as "creditTermsDays",
            credit_status as "creditStatus",
            billing_cycle_rule as "billingCycleRule",
            notes
          FROM customer_credit_settings
        `)) || [];
    }
  } catch (err) {
    console.error("[checkCustomerCreditStatus] Failed to read credit settings:", err);
  }

  const lowerName = cleanName.toLowerCase();
  const normKey = normalizeCompanyCompareKey(cleanName);

  const matchedSetting =
    // Priority 1: exact companyId match
    (cleanCompanyId
      ? allSettings.find((s) => s.companyId && s.companyId === cleanCompanyId)
      : undefined) ||
    // Priority 2: exact case-insensitive customerName match
    (lowerName
      ? allSettings.find((s) => (s.customerName || "").trim().toLowerCase() === lowerName)
      : undefined) ||
    // Priority 3: 10-13 digit taxId match
    (cleanTaxId.length >= 10
      ? allSettings.find(
          (s) => (s.taxId || "").replace(/[^0-9]/g, "") === cleanTaxId
        )
      : undefined) ||
    // Priority 4: normalized legal-prefix-stripped company name match
    (normKey.length >= 3
      ? allSettings.find(
          (s) => normalizeCompanyCompareKey(s.customerName) === normKey
        )
      : undefined);

  const resolvedCustomerName =
    matchedSetting?.customerName?.trim() || cleanName || "ลูกค้า";
  const resolvedTaxId = matchedSetting?.taxId || cleanTaxId || "";
  const candidateNames = Array.from(
    new Set(
      [cleanName, matchedSetting?.customerName?.trim() || ""]
        .map((n) => n.trim())
        .filter(Boolean)
    )
  );

  // 2. Compute live current exposure for this customer (excluding current deal being edited)
  const jobOrFilters: any[] = candidateNames.map((n) => ({
    customerName: { equals: n, mode: "insensitive" },
  }));
  if (cleanCompanyId) {
    jobOrFilters.push({ quotation: { companyId: cleanCompanyId } });
  }
  if (cleanTaxId.length >= 10) {
    jobOrFilters.push({ quotation: { company: { taxId: cleanTaxId } } });
  }

  let currentExposure = 0;
  let maxOverdueDays = 0;
  const seenJobIds = new Set<string>();

  if (jobOrFilters.length > 0) {
    const jobAndFilters: any[] = [{ OR: jobOrFilters }];
    if (input.excludeJobId) {
      jobAndFilters.push({ id: { not: input.excludeJobId } });
    }
    if (input.excludeQuotationId) {
      jobAndFilters.push({
        OR: [
          { quotationId: null },
          { quotationId: { not: input.excludeQuotationId } },
        ],
      });
    }

    const tasks = await prisma.paymentTask.findMany({
      where: {
        status: { not: "ตรวจสอบและบันทึกแล้ว" },
        job: {
          AND: jobAndFilters,
        },
      },
      include: {
        job: {
          select: {
            id: true,
            quotationId: true,
            quotation: {
              select: {
                actualClosingAmount: true,
                totalAmountBeforeVat: true,
              },
            },
            project: {
              select: {
                projectValue: true,
              },
            },
          },
        },
      },
    });

    const now = new Date();
    for (const pt of tasks) {
      if (!pt.job || isScheduleTaskSettled(pt)) continue;
      if (input.excludeJobId && pt.job.id === input.excludeJobId) continue;
      if (input.excludeQuotationId && pt.job.quotationId === input.excludeQuotationId) continue;

      const amount =
        Number(pt.installmentAmount) ||
        Number(pt.job.project?.projectValue) ||
        Number(pt.job.quotation?.actualClosingAmount) ||
        Number(pt.job.quotation?.totalAmountBeforeVat) ||
        0;
      const paid = Number(pt.paidAmount) || 0;
      const outstanding = Math.max(0, amount - paid);

      currentExposure += outstanding;
      if (outstanding > 0) {
        seenJobIds.add(pt.job.id);
      }

      const diffDays = getTaskOverdueDays(pt, now);
      if (diffDays > maxOverdueDays) maxOverdueDays = diffDays;
    }
  }

  if (!matchedSetting) {
    return {
      foundCustomerName: resolvedCustomerName,
      taxId: resolvedTaxId,
      isConfigured: false,
      creditStatus: "PENDING_SETUP",
      creditLimit: 0,
      creditTermsDays: 30,
      currentExposure,
      remainingLimit: -currentExposure,
      utilizationPercent: currentExposure > 0 ? 100 : 0,
      maxOverdueDays,
      activeJobCount: seenJobIds.size,
      billingCycleRule: null,
      notes: null,
    };
  }

  const creditLimit = Number(matchedSetting.creditLimit) || 0;
  const remainingLimit = creditLimit - currentExposure;
  const utilizationPercent =
    creditLimit > 0
      ? Number(((currentExposure / creditLimit) * 100).toFixed(1))
      : currentExposure > 0
      ? 100
      : 0;

  return {
    foundCustomerName: resolvedCustomerName,
    taxId: resolvedTaxId,
    isConfigured: true,
    creditStatus: (matchedSetting.creditStatus || "ACTIVE") as CustomerCreditStatusCode,
    creditLimit,
    creditTermsDays: Number(matchedSetting.creditTermsDays) || 30,
    currentExposure,
    remainingLimit,
    utilizationPercent,
    maxOverdueDays,
    activeJobCount: seenJobIds.size,
    billingCycleRule: matchedSetting.billingCycleRule || null,
    notes: matchedSetting.notes || null,
  };
}

export async function verifyCustomerCreditForTransaction(params: {
  customerName?: string | null;
  companyId?: string | null;
  taxId?: string | null;
  stage: CreditControlStage;
  dealAmount?: number | null;
  paymentMethod?: string | null;
  excludeQuotationId?: string | null;
  excludeJobId?: string | null;
}): Promise<{
  allowed: boolean;
  error?: string;
  warning?: string;
  evaluation: CreditEnforcementEvaluation | null;
  snapshot: CustomerCreditCheckSnapshot | null;
}> {
  const snapshot = await checkCustomerCreditStatus({
    customerName: params.customerName,
    companyId: params.companyId,
    taxId: params.taxId,
    excludeQuotationId: params.excludeQuotationId,
    excludeJobId: params.excludeJobId,
  });

  const evaluation = evaluateCreditEnforcement({
    snapshot,
    stage: params.stage,
    dealAmount: params.dealAmount,
    paymentMethod: params.paymentMethod,
  });

  if (!evaluation) {
    return { allowed: true, evaluation: null, snapshot: null };
  }

  if (!evaluation.allowed) {
    return {
      allowed: false,
      error: `${evaluation.headline} — ${evaluation.message}`,
      evaluation,
      snapshot,
    };
  }

  const warning =
    evaluation.level === "danger_warning" || evaluation.level === "caution_warning"
      ? `${evaluation.headline} (${evaluation.message})`
      : undefined;

  return {
    allowed: true,
    warning,
    evaluation,
    snapshot,
  };
}
