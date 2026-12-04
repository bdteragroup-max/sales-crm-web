"use server";

import prisma from "@/app/lib/db";
import { getUser } from "@/app/lib/dal";
import { getCompanyWhereClause } from "@/app/lib/visibility";
import { revalidatePath, unstable_noStore as noStore } from "next/cache";
import { getCycleDateRange, getQuotationCycleWhere, resolveInstallationStatusBatch } from "@/app/lib/satisfactionServerHelper";
import { isClosedQuotationStatus } from "@/app/lib/job-utils";
import {
  createJobFromQuotation,
  ensureQuotationOrder,
  handleQuotationExitFromClosedStatus,
} from "@/app/actions/jobs";
import { canClaimServiceHandoverForQuotation } from "@/app/lib/serviceHandoverPermissions";
import { evaluateAccountingAmountReconciliation } from "@/app/lib/accounting-reconciliation";

async function findCompanyByNormalizedName(companyName: string) {
  const normalizedName = companyName.trim();
  const exact = await prisma.company.findFirst({
    where: { companyName: normalizedName },
  });
  if (exact) return { company: exact, normalizedName };

  const insensitive = await prisma.company.findFirst({
    where: { companyName: { equals: normalizedName, mode: "insensitive" } },
  });
  return { company: insensitive, normalizedName };
}

async function syncClosedQuotationEntities(params: {
  quotationId: string;
  quotationNumber?: string | null;
  companyId: string;
  salespersonId: string;
  value: number;
  jobType?: string | null;
  poNumber?: string | null;
  closedDate: Date;
  paymentMethod?: string | null;
  installments?: { installmentNo: number; amount: number; dueDate: Date }[];
  salesOrderDate?: Date | null;
  deliveryDate?: Date | null;
  creditTerms?: string | null;
  creditDocsUrl?: string | null;
  billingRegulations?: string | null;
  billingDocsUrl?: string | null;
  percentageTerms?: string | null;
  paymentDate?: Date | null;
  workName?: string | null;
  companyCode?: string | null;
  jobDocumentsRaw?: string | null;
}) {
  await ensureQuotationOrder({
    quotationId: params.quotationId,
    quotationNumber: params.quotationNumber,
    companyId: params.companyId,
    jobType: params.jobType,
    salespersonId: params.salespersonId,
    value: params.value,
    requireCabinetJob: true,
  });

  let jobDocuments;
  if (params.jobDocumentsRaw) {
    try {
      jobDocuments = JSON.parse(params.jobDocumentsRaw);
    } catch (e) {
      console.error("Error parsing jobDocuments", e);
    }
  }

  const jobSync = await createJobFromQuotation({
    quotationId: params.quotationId,
    poNumber: params.poNumber || undefined,
    companyCode: params.companyCode || undefined,
    jobType: params.jobType || undefined,
    closedDate: params.closedDate,
    paymentMethod: params.paymentMethod || undefined,
    installments: params.installments,
    salesOrderDate: params.salesOrderDate || undefined,
    deliveryDate: params.deliveryDate || undefined,
    creditTerms: params.creditTerms || undefined,
    creditDocsUrl: params.creditDocsUrl || undefined,
    billingRegulations: params.billingRegulations || undefined,
    billingDocsUrl: params.billingDocsUrl || undefined,
    percentageTerms: params.percentageTerms || undefined,
    paymentDate: params.paymentDate || undefined,
    workName: params.workName || undefined,
    jobDocuments,
  });

  return {
    job: jobSync.job,
    accountingWarning:
      jobSync.accountingWarnings.length > 0
        ? jobSync.accountingWarnings.join(" | ")
        : undefined,
  };
}

const VALID_WIN_LOSS_REASONS = [
  "ราคาแพงกว่าคู่แข่ง",
  "ลูกค้าเลื่อนการดำเนินโครงการ",
  "สเปกสินค้าไม่ตรงตามความต้องการ",
  "แพ้ให้คู่แข่ง (โปรดระบุรายละเอียด)",
  "งบประมาณไม่ได้รับการอนุมัติ",
  "อื่นๆ (โปรดระบุ)"
];

export async function generateNextQuotationNumber(companyAbbr: string) {
  const user = await getUser();
  if (!user) return null;

  try {
    const now = new Date();
    // Use Buddhist Era (BE) Year - 2 digits (e.g., 2569 -> 69)
    const beYear = (now.getFullYear() + 543).toString().slice(-2);
    
    // Date format MMDD
    const month = (now.getMonth() + 1).toString().padStart(2, '0');
    const day = now.getDate().toString().padStart(2, '0');
    const datePart = `${month}${day}`;

    // Find sequence for today and this company abbr
    // In a real app, you might want to query by prefix
    const startOfDay = new Date(now.setHours(0, 0, 0, 0));
    const endOfDay = new Date(now.setHours(23, 59, 59, 999));

    const count = await prisma.quotation.count({
      where: {
        createdAt: {
          gte: startOfDay,
          lte: endOfDay,
        },
        quotationNumber: {
          contains: `-${companyAbbr}`
        }
      }
    });

    const sequence = count + 1;
    return `QT${beYear}-${companyAbbr}${datePart}-${sequence}`;
  } catch (error) {
    console.error("Error generating quotation number:", error);
    return null;
  }
}

export async function searchCompanies(
  query: string, 
  surveyExcludeFilter?: { round: string, year: string, method: string, onlyClosedSales?: boolean }
) {
  if (!query || query.length < 2) return [];
  
  try {
    const user = await getUser();
    const cleanDigits = query.replace(/\D/g, '');
    const isPhoneQuery = cleanDigits.length >= 3;

    const searchConditions: any[] = [
      {
        companyName: {
          contains: query,
          mode: 'insensitive'
        }
      },
      {
        contacts: {
          some: {
            OR: [
              {
                contactName: {
                  contains: query,
                  mode: 'insensitive'
                }
              },
              {
                mobilePhone: {
                  contains: query,
                  mode: 'insensitive'
                }
              },
              ...(isPhoneQuery ? [{
                mobilePhone: {
                  contains: cleanDigits,
                  mode: 'insensitive'
                }
              }] : [])
            ]
          }
        }
      }
    ];

    const whereClause: any = {
      OR: searchConditions
    };
    
    if (user && !surveyExcludeFilter) {
      if (!whereClause.AND) whereClause.AND = [];
      whereClause.AND.push(getCompanyWhereClause(user as any));
    }

    if (surveyExcludeFilter) {
      const { round, year } = surveyExcludeFilter;
      const evaluated = await prisma.customerSatisfaction.findMany({
        where: {
          surveyRound: parseInt(round),
          surveyYear: parseInt(year)
        },
        select: { companyId: true }
      });
      const evaluatedIds = Array.from(new Set(evaluated.map(s => s.companyId).filter(Boolean)));
      if (evaluatedIds.length > 0) {
        if (!whereClause.AND) whereClause.AND = [];
        whereClause.AND.push({
          id: { notIn: evaluatedIds }
        });
      }
    }

    const companies = await prisma.company.findMany({
      where: whereClause,
      include: {
        assignedUser: { select: { fullName: true } },
        contacts: {
          select: {
            id: true,
            contactName: true,
            position: true,
            mobilePhone: true
          }
        }
      },
      take: surveyExcludeFilter ? 15 : 5
    });

    if (surveyExcludeFilter) {
      const closedStatuses = ["เปิดบิลแล้ว", "PO แล้วรอเงินโอน", "PO แล้วรอสินค้า"];
      const companyIds = companies.map(c => c.id);
      const { startDate, endDate } = getCycleDateRange(surveyExcludeFilter.year, surveyExcludeFilter.round);

      const quotations = await prisma.quotation.findMany({
        where: {
          companyId: { in: companyIds },
          salespersonId: { not: 'cmq7iv42y000004l496tyrofk' },
          NOT: {
            OR: [
              { status: { startsWith: 'ปฏิเสธ' } },
              { status: { startsWith: 'ยกเลิก' } },
              { status: { in: ['Lost', 'Rejected', 'Cancelled', 'Pending', 'ไม่ผ่าน'] } }
            ]
          },
          ...getQuotationCycleWhere(startDate, endDate)
        },
        select: {
          companyId: true,
          quotationNumber: true,
          status: true,
          poNumber: true,
          invoiceNumber: true,
          poDate: true,
          billingDate: true,
          quotationDate: true,
          actualClosingAmount: true,
          totalAmountBeforeVat: true,
          createdAt: true,
          contact: {
            select: {
              id: true,
              contactName: true,
              position: true,
              mobilePhone: true
            }
          }
        },
        orderBy: [
          { billingDate: 'desc' },
          { poDate: 'desc' },
          { createdAt: 'desc' }
        ]
      });

      const companyQuotesMap = new Map<string, string[]>();

      const enrichedCompanies = companies.map(comp => {
        const compQuotes = quotations.filter(q => {
          if (q.companyId !== comp.id) return false;
          const effDate = q.billingDate || q.poDate || q.quotationDate;
          if (!effDate) return false;
          const d = new Date(effDate);
          return d >= startDate && d <= endDate;
        });

        const closedQ = compQuotes.find(q => {
          const isRejected = q.status?.startsWith('ปฏิเสธ') || q.status?.startsWith('ยกเลิก') || ['Lost', 'Rejected', 'Cancelled', 'Pending', 'ไม่ผ่าน'].includes(q.status);
          return !isRejected && (closedStatuses.includes(q.status) || !!q.poNumber?.trim() || !!q.billingDate);
        });
        const anyQ = compQuotes[0];

        const isClosedSale = !!closedQ;
        const cleanPo = closedQ?.poNumber?.trim() || null;
        const cleanInvoice = closedQ?.invoiceNumber?.trim() || null;
        const closedStatus = closedQ?.status || (anyQ?.status ?? 'ไม่มีประวัติการขาย');
        const latestPoNumber = cleanPo;
        const latestInvoiceNumber = cleanInvoice;
        const latestQuotationNumber = closedQ?.quotationNumber || anyQ?.quotationNumber || null;
        const latestClosedDate = closedQ?.billingDate || closedQ?.poDate || closedQ?.quotationDate || null;
        const actualClosingAmount = closedQ?.actualClosingAmount ?? closedQ?.totalAmountBeforeVat ?? null;

        const primaryContactName = closedQ?.contact?.contactName || comp.contacts?.[0]?.contactName || null;
        const primaryContactPhone = closedQ?.contact?.mobilePhone || comp.contacts?.[0]?.mobilePhone || null;

        companyQuotesMap.set(comp.id, compQuotes.map(q => q.quotationNumber).filter((n): n is string => Boolean(n)));

        return {
          ...comp,
          primaryContactName,
          primaryContactPhone,
          isClosedSale,
          closedStatus,
          latestPoNumber,
          latestInvoiceNumber,
          latestQuotationNumber,
          latestClosedDate,
          actualClosingAmount
        };
      });

      const batchItems = enrichedCompanies.map(c => ({
        companyId: c.id,
        companyName: c.companyName,
        quotationNumbers: companyQuotesMap.get(c.id) || []
      }));

      const installStatusMap = await resolveInstallationStatusBatch(batchItems);

      for (const c of enrichedCompanies as any[]) {
        c.installationStatus = installStatusMap.get(c.id) || {
          status: 'UNKNOWN',
          label: 'ไม่มีข้อมูลงานติดตั้ง',
          badgeText: 'ไม่มีงานติดตั้ง',
          color: 'gray'
        };
      }

      if (surveyExcludeFilter.onlyClosedSales) {
        return enrichedCompanies.filter(c => c.isClosedSale).slice(0, 8);
      }

      return enrichedCompanies.slice(0, 8);
    }

    return companies;
  } catch (error) {
    console.error("Error searching companies:", error);
    return [];
  }
}

export async function searchContacts(query: string, companyId?: string) {
  if (!query || query.length < 1) return [];
  
  try {
    const user = await getUser();
    const whereClause: any = {
      contactName: {
        contains: query,
        mode: 'insensitive'
      },
      ...(companyId ? { companyId } : {})
    };
    
    if (user) {
      whereClause.company = getCompanyWhereClause(user as any);
    }

    const contacts = await prisma.contact.findMany({
      where: whereClause,
      include: {
        company: true
      },
      take: 5
    });
    return contacts;
  } catch (error) {
    console.error("Error searching contacts:", error);
    return [];
  }
}

export async function searchCompetitors(query: string) {
  if (!query || query.length < 1) return [];
  
  try {
    const competitors = await prisma.competitor.findMany({
      where: {
        name: {
          contains: query,
          mode: 'insensitive'
        }
      },
      take: 5
    });
    return competitors;
  } catch (error) {
    console.error("Error searching competitors:", error);
    return [];
  }
}

export async function getPostalInfo(postalCode: string) {
  if (!postalCode || postalCode.length < 5) return [];
  
  try {
    const data = await prisma.postalData.findMany({
      where: { postalCode }
    });
    return data;
  } catch (error) {
    console.error("Error fetching postal info:", error);
    return [];
  }
}

export async function saveSalesData(formData: FormData) {
  const user = await getUser();
  if (!user) {
    return { success: false, error: "Unauthorized" };
  }

  try {
    const companyName = formData.get("companyName") as string;
    if (!companyName) {
      return { success: false, error: "ชื่อบริษัทเป็นสิ่งจำเป็น (Company Name is required)" };
    }

    const requirementNumber = formData.get("requirementNumber") as string;
    const requirementDateRaw = formData.get("requirementDate") as string;
    const quotationNumber = formData.get("quotationNumber") as string;
    const quotationDateRaw = formData.get("quotationDate") as string;
    const status = formData.get("status") as string;
    
    if (quotationNumber && quotationNumber.trim() !== '') {
      const existing = await prisma.quotation.findFirst({
        where: { quotationNumber: quotationNumber.trim() }
      });
      if (existing) {
        return { success: false, error: `เลขที่ใบเสนอราคา ${quotationNumber} มีอยู่ในระบบแล้ว (Quotation number already exists)` };
      }
    }
    const rejectReason = formData.get("rejectReason") as string;
    const jobType = formData.get("jobType") as string;
    const paymentMethod = formData.get("paymentMethod") as string;
    const installmentsRaw = formData.get("installments") as string;
    let installments = undefined;
    try {
      if (installmentsRaw) installments = JSON.parse(installmentsRaw).map((i: any) => ({ ...i, amount: Number(i.amount) || 0, dueDate: new Date(i.dueDate || new Date()) }));
    } catch(e) {}
    
    const salesBeforeVat = parseFloat(formData.get("salesBeforeVat") as string) || 0;
    const transportationFee = parseFloat(formData.get("transportationFee") as string) || 0;
    const installationFee = parseFloat(formData.get("installationFee") as string) || 0;
    const totalAmountBeforeVat = salesBeforeVat + transportationFee + installationFee;

    const actualClosingAmount = parseFloat(formData.get("actualClosingAmount") as string) || null;
    const poDateRaw = formData.get("poDate") as string;
    const poNumber = formData.get("poNumber") as string;
    const billingDateRaw = formData.get("billingDate") as string;
    const invoiceNumber = formData.get("invoiceNumber") as string;
    const winLossReason = formData.get("winLossReason") as string;

    const taxId = formData.get("taxId") as string;
    const branchOrHeadOffice = formData.get("branchOrHeadOffice") as string;
    const postalCode = formData.get("postalCode") as string;
    const province = formData.get("province") as string;
    const district = formData.get("district") as string;
    const subDistrict = formData.get("subDistrict") as string;
    const address = formData.get("address") as string;
    const contactName = formData.get("contactName") as string;
    const position = formData.get("position") as string;
    const mobilePhone = formData.get("mobilePhone") as string;
    const businessType = formData.get("businessType") as string;
    const customerAccessChannel = formData.get("customerAccessChannel") as string;
    const customerType = formData.get("customerType") as string;
    const customerStatus = formData.get("customerStatus") as string;
    const productInterest = formData.get("productInterest") as string;
    const productType = formData.get("productType") as string;

    const followUp1Raw = formData.get("followUp1") as string;
    const followUp2Raw = formData.get("followUp2") as string;
    const followUp3Raw = formData.get("followUp3") as string;
    const followUp4Raw = formData.get("followUp4") as string;

    const remarks = formData.get("remarks") as string;
    const salesBranch = formData.get("salesBranch") as string;
    const salesTeamLeader = formData.get("salesTeamLeader") as string;

    const salesOrderDateRaw = formData.get("salesOrderDate") as string;
    const deliveryDateRaw = formData.get("deliveryDate") as string;
    const creditTerms = formData.get("creditTerms") as string;
    const creditDocsUrl = formData.get("creditDocsUrl") as string;
    const billingRegulations = formData.get("billingRegulations") as string;
    const billingDocsUrl = formData.get("billingDocsUrl") as string;
    const percentageTerms = formData.get("percentageTerms") as string;
    const paymentDateRaw = formData.get("paymentDate") as string;
    const workName = formData.get("workName") as string;

    const isLostStatus = status && (status.startsWith('ปฏิเสธ') || status.startsWith('ยกเลิก'));
    if (isLostStatus) {
      if (!winLossReason || !winLossReason.trim()) {
        return { success: false, error: "กรุณาระบุกลุ่มสาเหตุการพลาดดีล (Please select a loss reason category)" };
      }
      if (!VALID_WIN_LOSS_REASONS.includes(winLossReason)) {
        return { success: false, error: "กลุ่มสาเหตุการพลาดดีลไม่ถูกต้องตามที่กำหนด (Invalid loss reason category)" };
      }
      if (!rejectReason || !rejectReason.trim()) {
        return { success: false, error: "กรุณาระบุรายละเอียดการพลาดดีลเพิ่มเติม (Please provide additional loss details)" };
      }
    }

    const parseDate = (d: string) => d ? new Date(d) : null;

    // Find or create company
    const { company: existingCompany, normalizedName } = await findCompanyByNormalizedName(companyName);
    let company = existingCompany;

    if (!company) {
      company = await prisma.company.create({
        data: {
          companyName: normalizedName,
          taxId,
          branchOrHeadOffice,
          businessType,
          customerType,
          customerStatus,
          customerAccessChannel,
          address,
          subDistrict,
          district,
          province,
          postalCode,
          area: province,
        }
      });
    } else {
      // Update existing company with new details
      company = await prisma.company.update({
        where: { id: company.id },
        data: {
          taxId: taxId || company.taxId,
          branchOrHeadOffice: branchOrHeadOffice || company.branchOrHeadOffice,
          businessType: businessType || company.businessType,
          customerType: customerType || company.customerType,
          customerStatus: customerStatus || company.customerStatus,
          customerAccessChannel: customerAccessChannel || company.customerAccessChannel,
          address: address || company.address,
          subDistrict: subDistrict || company.subDistrict,
          district: district || company.district,
          province: province || company.province,
          postalCode: postalCode || company.postalCode,
          area: province || company.area,
        }
      });
    }

    let contact = null;
    if (contactName) {
      contact = await prisma.contact.findFirst({
        where: { companyId: company.id, contactName }
      });
      if (!contact) {
        contact = await prisma.contact.create({
          data: {
            companyId: company.id,
            contactName,
            position,
            mobilePhone
          }
        });
      }
    }

    let finalBillingDate = parseDate(billingDateRaw);
    if (status === 'เปิดบิลแล้ว' && !finalBillingDate) {
      return { success: false, error: "กรุณาระบุวันเปิดบิลขาย (Please enter Billing Date)" };
    }
    let finalPoDate = parseDate(poDateRaw);
    if (status?.startsWith('PO') && !finalPoDate) {
      return { success: false, error: "กรุณาระบุวันเปิด P/O (Please enter PO Date)" };
    }

    let creditWarningMessage: string | undefined = undefined;
    if (!isLostStatus) {
      const { verifyCustomerCreditForTransaction } = await import(
        "@/app/actions/accountingCredit"
      );
      const creditCheck = await verifyCustomerCreditForTransaction({
        customerName: normalizedName,
        companyId: company.id,
        taxId: company.taxId,
        stage: isClosedQuotationStatus(status) ? "JOB_OPEN" : "QUOTATION",
        dealAmount: actualClosingAmount || totalAmountBeforeVat || 0,
        paymentMethod,
      });
      if (!creditCheck.allowed) {
        return {
          success: false,
          error: creditCheck.error || "ไม่สามารถบันทึกได้เนื่องจากติดเงื่อนไขวงเงินเครดิตลูกค้า",
        };
      }
      creditWarningMessage = creditCheck.warning;
    }

    const serviceCallIdRaw = (formData.get("serviceCallId") as string)?.trim() || "";
    if (serviceCallIdRaw) {
      const { ensureServiceCallExtendedSchema } = await import("@/app/actions/service-calls");
      await ensureServiceCallExtendedSchema();
      const scRows: Array<{ caseNumber: string; assignedSalesId: string | null; assignedSalesName: string | null }> =
        await prisma.$queryRawUnsafe(
          `SELECT "caseNumber", "assignedSalesId", "assignedSalesName" FROM "ServiceCallLog" WHERE "id" = $1 LIMIT 1`,
          serviceCallIdRaw
        );
      const sc = scRows[0];
      if (sc && !canClaimServiceHandoverForQuotation(sc.assignedSalesId, user.id)) {
        return {
          success: false,
          error: `ไม่สามารถสร้างใบเสนอราคาจากเคส ${sc.caseNumber} ได้ เนื่องจากงานนี้ส่งต่อให้ "${sc.assignedSalesName || 'เซลล์ท่านอื่น'}" แล้ว`,
        };
      }
    }

    const newQuotation = await prisma.quotation.create({
      data: {
        companyId: company.id,
        contactId: contact?.id,
        salespersonId: user.id,
        requirementNumber,
        requirementDate: parseDate(requirementDateRaw),
        quotationNumber,
        quotationDate: parseDate(quotationDateRaw),
        status: status === 'หมดอายุ' ? 'เสนอราคา' : status,
        statusChangedAt: new Date(),
        rejectReason,
        subject: productInterest,
        productType,
        salesBeforeVat,
        transportationFee,
        installationFee,
        totalAmountBeforeVat,
        actualClosingAmount,
        poDate: finalPoDate,
        poNumber: poNumber || null,
        billingDate: finalBillingDate,
        invoiceNumber,
        winLossReason,
        remarks,
        salesBranch,
        salesTeamLeader,
        followUp1: parseDate(followUp1Raw),
        followUp2: parseDate(followUp2Raw),
        followUp3: parseDate(followUp3Raw),
        followUp4: parseDate(followUp4Raw),
      }
    });

    try {
      await prisma.companyInteraction.create({
        data: {
          companyId: company.id,
          userId: user.id,
          type: 'quotation',
          title: `สร้างใบเสนอราคา ${quotationNumber || ''}`,
          description: `สถานะ: ${status}\nหัวข้อ: ${productInterest || '-'}\nมูลค่า(ก่อน VAT): ${salesBeforeVat || 0}`,
          occurredAt: new Date()
        }
      });
    } catch (e) {
      console.error('Failed to log quotation interaction', e);
    }

    // Auto-create an Order & Job if status is closed (เปิดบิลแล้ว / PO...)
    let awardedGold = 0;
    let awardMessage = '';
    let accountingWarning: string | undefined = creditWarningMessage;
    if (isClosedQuotationStatus(status)) {
      const syncResult = await syncClosedQuotationEntities({
        quotationId: newQuotation.id,
        quotationNumber: newQuotation.quotationNumber,
        companyId: company.id,
        salespersonId: user.id,
        value: actualClosingAmount || totalAmountBeforeVat || 0,
        jobType,
        poNumber,
        closedDate: finalBillingDate || finalPoDate || new Date(),
        paymentMethod,
        installments,
        salesOrderDate: parseDate(salesOrderDateRaw),
        deliveryDate: parseDate(deliveryDateRaw),
        creditTerms,
        creditDocsUrl,
        billingRegulations,
        billingDocsUrl,
        percentageTerms,
        paymentDate: parseDate(paymentDateRaw),
        workName,
        companyCode: formData.get("companyCode") as string,
        jobDocumentsRaw: formData.get("jobDocuments") as string,
      });
      accountingWarning =
        [creditWarningMessage, syncResult?.accountingWarning]
          .filter(Boolean)
          .join(" | ") || undefined;
    }

    // If this Quotation was opened from a ServiceCallLog, automatically create/update RepairDelivery (ใบส่งมอบงาน) with photos & signatures
    let repairDeliveryId: string | undefined = undefined;
    let deliveryNumber: string | undefined = undefined;
    if (serviceCallIdRaw) {
      try {
        const { syncRepairDeliveryFromServiceCall } = await import("@/app/actions/service-calls");
        const syncRes = await syncRepairDeliveryFromServiceCall(serviceCallIdRaw, newQuotation.id);
        if (syncRes.success) {
          repairDeliveryId = syncRes.repairDeliveryId;
          deliveryNumber = syncRes.deliveryNumber;
        }
      } catch (scSyncErr) {
        console.warn("[saveSalesData] Failed to sync RepairDelivery from ServiceCallLog:", scSyncErr);
      }
    }

    revalidatePath("/sales");
    revalidatePath("/dashboard");
    return { success: true, awardedGold, awardMessage, accountingWarning, repairDeliveryId, deliveryNumber };

  } catch (error) {
    console.error("Error saving sales data:", error);
    return { success: false, error: "เกิดข้อผิดพลาดในการบันทึกข้อมูล (Failed to save data): " + ((error as Error)?.message || String(error)) };
  }
}
export async function updateSalesData(quotationId: string, formData: FormData) {
  const user = await getUser();
  if (!user) {
    return { success: false, error: "Unauthorized" };
  }

  try {
    const companyName = formData.get("companyName") as string;
    if (!companyName) {
      return { success: false, error: "ชื่อบริษัทเป็นสิ่งจำเป็น (Company Name is required)" };
    }

    const requirementNumber = formData.get("requirementNumber") as string;
    const requirementDateRaw = formData.get("requirementDate") as string;
    const quotationNumber = formData.get("quotationNumber") as string;
    const quotationDateRaw = formData.get("quotationDate") as string;
    const status = formData.get("status") as string;

    if (quotationNumber && quotationNumber.trim() !== '') {
      const existing = await prisma.quotation.findFirst({
        where: { quotationNumber: quotationNumber.trim() }
      });
      if (existing && existing.id !== quotationId) {
        return { success: false, error: `เลขที่ใบเสนอราคา ${quotationNumber} มีอยู่ในระบบแล้ว (Quotation number already exists)` };
      }
    }
    const rejectReason = formData.get("rejectReason") as string;
    const jobType = formData.get("jobType") as string;
    const paymentMethod = formData.get("paymentMethod") as string;
    const installmentsRaw = formData.get("installments") as string;
    let installments = undefined;
    try {
      if (installmentsRaw) installments = JSON.parse(installmentsRaw).map((i: any) => ({ ...i, amount: Number(i.amount) || 0, dueDate: new Date(i.dueDate || new Date()) }));
    } catch(e) {}
    
    const salesBeforeVat = parseFloat(formData.get("salesBeforeVat") as string) || 0;
    const transportationFee = parseFloat(formData.get("transportationFee") as string) || 0;
    const installationFee = parseFloat(formData.get("installationFee") as string) || 0;
    const totalAmountBeforeVat = salesBeforeVat + transportationFee + installationFee;

    const actualClosingAmount = parseFloat(formData.get("actualClosingAmount") as string) || null;
    const poDateRaw = formData.get("poDate") as string;
    const poNumber = formData.get("poNumber") as string;
    const billingDateRaw = formData.get("billingDate") as string;
    const invoiceNumber = formData.get("invoiceNumber") as string;
    const winLossReason = formData.get("winLossReason") as string;

    const taxId = formData.get("taxId") as string;
    const branchOrHeadOffice = formData.get("branchOrHeadOffice") as string;
    const postalCode = formData.get("postalCode") as string;
    const province = formData.get("province") as string;
    const district = formData.get("district") as string;
    const subDistrict = formData.get("subDistrict") as string;
    const address = formData.get("address") as string;
    const contactName = formData.get("contactName") as string;
    const position = formData.get("position") as string;
    const mobilePhone = formData.get("mobilePhone") as string;
    const businessType = formData.get("businessType") as string;
    const customerAccessChannel = formData.get("customerAccessChannel") as string;
    const customerType = formData.get("customerType") as string;
    const customerStatus = formData.get("customerStatus") as string;
    const productInterest = formData.get("productInterest") as string;
    const productType = formData.get("productType") as string;

    const followUp1Raw = formData.get("followUp1") as string;
    const followUp2Raw = formData.get("followUp2") as string;
    const followUp3Raw = formData.get("followUp3") as string;
    const followUp4Raw = formData.get("followUp4") as string;

    const remarks = formData.get("remarks") as string;
    const salesBranch = formData.get("salesBranch") as string;
    const salesTeamLeader = formData.get("salesTeamLeader") as string;

    const salesOrderDateRaw = formData.get("salesOrderDate") as string;
    const deliveryDateRaw = formData.get("deliveryDate") as string;
    const creditTerms = formData.get("creditTerms") as string;
    const creditDocsUrl = formData.get("creditDocsUrl") as string;
    const billingRegulations = formData.get("billingRegulations") as string;
    const billingDocsUrl = formData.get("billingDocsUrl") as string;
    const percentageTerms = formData.get("percentageTerms") as string;
    const paymentDateRaw = formData.get("paymentDate") as string;
    const workName = formData.get("workName") as string;

    const isLostStatus = status && (status.startsWith('ปฏิเสธ') || status.startsWith('ยกเลิก'));
    if (isLostStatus) {
      if (!winLossReason || !winLossReason.trim()) {
        return { success: false, error: "กรุณาระบุกลุ่มสาเหตุการพลาดดีล (Please select a loss reason category)" };
      }
      if (!VALID_WIN_LOSS_REASONS.includes(winLossReason)) {
        return { success: false, error: "กลุ่มสาเหตุการพลาดดีลไม่ถูกต้องตามที่กำหนด (Invalid loss reason category)" };
      }
      if (!rejectReason || !rejectReason.trim()) {
        return { success: false, error: "กรุณาระบุรายละเอียดการพลาดดีลเพิ่มเติม (Please provide additional loss details)" };
      }
    }

    const parseDate = (d: string) => d ? new Date(d) : null;

    // Find or create company (same as create)
    const { company: existingCompany, normalizedName } = await findCompanyByNormalizedName(companyName);
    let company = existingCompany;

    if (!company) {
      company = await prisma.company.create({
        data: {
          companyName: normalizedName,
          taxId,
          branchOrHeadOffice,
          businessType,
          customerType,
          customerStatus,
          customerAccessChannel,
          address,
          subDistrict,
          district,
          province,
          postalCode,
          area: province,
        }
      });
    } else {
      company = await prisma.company.update({
        where: { id: company.id },
        data: {
          taxId: taxId || company.taxId,
          branchOrHeadOffice: branchOrHeadOffice || company.branchOrHeadOffice,
          businessType: businessType || company.businessType,
          customerType: customerType || company.customerType,
          customerStatus: customerStatus || company.customerStatus,
          customerAccessChannel: customerAccessChannel || company.customerAccessChannel,
          address: address || company.address,
          subDistrict: subDistrict || company.subDistrict,
          district: district || company.district,
          province: province || company.province,
          postalCode: postalCode || company.postalCode,
          area: province || company.area,
        }
      });
    }

    let contact = null;
    if (contactName) {
      contact = await prisma.contact.findFirst({
        where: { companyId: company.id, contactName }
      });
      if (!contact) {
        contact = await prisma.contact.create({
          data: {
            companyId: company.id,
            contactName,
            position,
            mobilePhone
          }
        });
      }
    }

    let finalBillingDate = parseDate(billingDateRaw);
    if (status === 'เปิดบิลแล้ว' && !finalBillingDate) {
      return { success: false, error: "กรุณาระบุวันเปิดบิลขาย (Please enter Billing Date)" };
    }
    let finalPoDate = parseDate(poDateRaw);
    if (status?.startsWith('PO') && !finalPoDate) {
      return { success: false, error: "กรุณาระบุวันเปิด P/O (Please enter PO Date)" };
    }

    let creditWarningMessage: string | undefined = undefined;
    if (!isLostStatus) {
      const { verifyCustomerCreditForTransaction } = await import(
        "@/app/actions/accountingCredit"
      );
      const creditCheck = await verifyCustomerCreditForTransaction({
        customerName: normalizedName,
        companyId: company.id,
        taxId: company.taxId,
        stage: isClosedQuotationStatus(status) ? "JOB_OPEN" : "QUOTATION",
        dealAmount: actualClosingAmount || totalAmountBeforeVat || 0,
        paymentMethod,
      });
      if (!creditCheck.allowed) {
        return {
          success: false,
          error: creditCheck.error || "ไม่สามารถบันทึกได้เนื่องจากติดเงื่อนไขวงเงินเครดิตลูกค้า",
        };
      }
      creditWarningMessage = creditCheck.warning;
    }

    // Detect if status actually changed
    const existingQuotation = await prisma.quotation.findUnique({
      where: { id: quotationId },
      select: {
        status: true,
        companyId: true,
        actualClosingAmount: true,
        totalAmountBeforeVat: true,
      },
    });
    const safeStatus = (existingQuotation?.status !== 'หมดอายุ' && status === 'หมดอายุ') ? (existingQuotation?.status || 'เสนอราคา') : status;
    const statusActuallyChanged = existingQuotation?.status !== safeStatus;

    if (
      isClosedQuotationStatus(existingQuotation?.status) &&
      !isClosedQuotationStatus(safeStatus)
    ) {
      const exitCheck = await handleQuotationExitFromClosedStatus(quotationId);
      if (!exitCheck.allowed) {
        return { success: false, error: exitCheck.error };
      }
    }

    let updateCreditWarning: string | undefined = undefined;
    if (!isLostStatus) {
      const wasAlreadyClosed = isClosedQuotationStatus(existingQuotation?.status);
      const isNowClosed = isClosedQuotationStatus(safeStatus);
      const newDealAmt = actualClosingAmount || totalAmountBeforeVat || 0;
      const oldDealAmt =
        Number(existingQuotation?.actualClosingAmount) ||
        Number(existingQuotation?.totalAmountBeforeVat) ||
        0;
      const companyChanged =
        existingQuotation?.companyId && existingQuotation.companyId !== company.id;

      const shouldEnforceStrictJobOpen =
        isNowClosed &&
        (!wasAlreadyClosed || Boolean(companyChanged) || newDealAmt > oldDealAmt + 1);

      const { verifyCustomerCreditForTransaction } = await import(
        "@/app/actions/accountingCredit"
      );
      const creditCheck = await verifyCustomerCreditForTransaction({
        customerName: normalizedName,
        companyId: company.id,
        taxId: company.taxId,
        stage: shouldEnforceStrictJobOpen ? "JOB_OPEN" : "QUOTATION",
        dealAmount: newDealAmt,
        paymentMethod,
        excludeQuotationId: quotationId,
      });
      if (!creditCheck.allowed) {
        return {
          success: false,
          error: creditCheck.error || "ไม่สามารถบันทึกได้เนื่องจากติดเงื่อนไขวงเงินเครดิตลูกค้า",
        };
      }
      updateCreditWarning = creditCheck.warning;
    }

    const updatedQuotation = await prisma.quotation.update({
      where: { id: quotationId },
      data: {
        companyId: company.id,
        contactId: contact?.id,
        salespersonId: user.id,
        requirementNumber,
        requirementDate: parseDate(requirementDateRaw),
        quotationNumber,
        quotationDate: parseDate(quotationDateRaw),
        status: safeStatus,
        ...(statusActuallyChanged ? { statusChangedAt: new Date() } : {}),
        rejectReason,
        subject: productInterest,
        productType,
        salesBeforeVat,
        transportationFee,
        installationFee,
        totalAmountBeforeVat,
        actualClosingAmount,
        poDate: finalPoDate,
        poNumber: poNumber || null,
        billingDate: finalBillingDate,
        invoiceNumber,
        winLossReason,
        remarks,
        salesBranch,
        salesTeamLeader,
        followUp1: parseDate(followUp1Raw),
        followUp2: parseDate(followUp2Raw),
        followUp3: parseDate(followUp3Raw),
        followUp4: parseDate(followUp4Raw),
      }
    });

    // Auto-create an Order & Job if status is closed (เปิดบิลแล้ว / PO...)
    let awardedGold = 0;
    let awardMessage = '';
    let accountingWarning: string | undefined = updateCreditWarning;
    if (isClosedQuotationStatus(safeStatus)) {
      const syncResult = await syncClosedQuotationEntities({
        quotationId: updatedQuotation.id,
        quotationNumber: updatedQuotation.quotationNumber,
        companyId: company.id,
        salespersonId: user.id,
        value: actualClosingAmount || totalAmountBeforeVat || 0,
        jobType,
        poNumber,
        closedDate: finalBillingDate || finalPoDate || new Date(),
        paymentMethod,
        installments,
        salesOrderDate: parseDate(salesOrderDateRaw),
        deliveryDate: parseDate(deliveryDateRaw),
        creditTerms,
        creditDocsUrl,
        billingRegulations,
        billingDocsUrl,
        percentageTerms,
        paymentDate: parseDate(paymentDateRaw),
        workName,
        companyCode: formData.get("companyCode") as string,
        jobDocumentsRaw: formData.get("jobDocuments") as string,
      });
      accountingWarning =
        [updateCreditWarning, syncResult?.accountingWarning]
          .filter(Boolean)
          .join(" | ") || undefined;
    }

    // Check linked Jobs for Accounting Pre-VAT Amount Verification reconciliation
    let reconciledMatchMessage: string | undefined = undefined;
    const linkedJobsForRecon = await prisma.job.findMany({
      where: { quotationId: updatedQuotation.id },
      select: {
        id: true,
        jobNumber: true,
        accountingVerifiedBeforeVat: true,
        accountingClosedAt: true,
      },
    });
    const mismatchNotes: string[] = [];
    const matchedJobNumbers: string[] = [];
    const fmtThb = (n: number) =>
      n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    for (const linkedJob of linkedJobsForRecon) {
      const recon = evaluateAccountingAmountReconciliation({
        accountingVerifiedBeforeVat: linkedJob.accountingVerifiedBeforeVat,
        accountingClosedAt: linkedJob.accountingClosedAt,
        quotation: updatedQuotation,
      });
      if (recon.hasMismatch) {
        mismatchNotes.push(
          `งาน ${linkedJob.jobNumber}: ยอดก่อน VAT ในใบเสนอราคา (${fmtThb(
            recon.quotationBeforeVat ?? 0
          )} บาท) ยังไม่ตรงกับยอดที่ฝ่ายบัญชีตรวจสอบ (${fmtThb(
            recon.accountingBeforeVat ?? 0
          )} บาท) — สถานะ Job และสิทธิ์ขอค่าคอมมิชชั่นจะยังถูกล็อกจนกว่าจะแก้ไขยอดให้ตรงกัน`
        );
      } else if (recon.hasAccountingVerifiedAmount && recon.isMatched) {
        matchedJobNumbers.push(linkedJob.jobNumber);
      }
    }
    if (mismatchNotes.length > 0) {
      accountingWarning = [accountingWarning, ...mismatchNotes].filter(Boolean).join(" | ");
    } else if (matchedJobNumbers.length > 0) {
      reconciledMatchMessage = `ยอดก่อน VAT ตรงกับข้อมูลฝ่ายบัญชีสำหรับงาน ${matchedJobNumbers.join(
        ", "
      )} แล้ว (ปลดล็อกการปิด Job และยื่นขอค่าคอมมิชชั่นเรียบร้อย)`;
    }

    // If this Quotation is linked to a ServiceCallLog, automatically create/update RepairDelivery (ใบส่งมอบงาน) with photos & signatures
    let repairDeliveryId: string | undefined = undefined;
    let deliveryNumber: string | undefined = undefined;
    try {
      const { ensureServiceCallExtendedSchema, syncRepairDeliveryFromServiceCall } = await import(
        "@/app/actions/service-calls"
      );
      await ensureServiceCallExtendedSchema();
      let targetServiceCallId = (formData.get("serviceCallId") as string)?.trim() || "";
      if (!targetServiceCallId) {
        const linkedRows: any[] = await prisma.$queryRawUnsafe(
          `SELECT "id" FROM "ServiceCallLog" WHERE "linkedQuotationId" = $1 LIMIT 1`,
          updatedQuotation.id
        );
        if (linkedRows?.[0]?.id) {
          targetServiceCallId = linkedRows[0].id;
        }
      }
      if (targetServiceCallId) {
        const scRows: Array<{
          caseNumber: string;
          assignedSalesId: string | null;
          assignedSalesName: string | null;
          linkedQuotationId: string | null;
        }> = await prisma.$queryRawUnsafe(
          `SELECT "caseNumber", "assignedSalesId", "assignedSalesName", "linkedQuotationId" FROM "ServiceCallLog" WHERE "id" = $1 LIMIT 1`,
          targetServiceCallId
        );
        const sc = scRows[0];
        const isAlreadyLinkedToThisQuotation = sc?.linkedQuotationId === updatedQuotation.id;
        if (
          sc &&
          !isAlreadyLinkedToThisQuotation &&
          !canClaimServiceHandoverForQuotation(sc.assignedSalesId, user.id)
        ) {
          return {
            success: false,
            error: `ไม่สามารถเชื่อมโยงเคสเซอร์วิส ${sc.caseNumber} ได้ เนื่องจากงานนี้ส่งต่อให้ "${sc.assignedSalesName || 'เซลล์ท่านอื่น'}" แล้ว`,
          };
        }

        const syncRes = await syncRepairDeliveryFromServiceCall(
          targetServiceCallId,
          updatedQuotation.id
        );
        if (syncRes.success) {
          repairDeliveryId = syncRes.repairDeliveryId;
          deliveryNumber = syncRes.deliveryNumber;
        }
      }
    } catch (scSyncErr) {
      console.warn("[updateSalesData] Failed to sync RepairDelivery from ServiceCallLog:", scSyncErr);
    }

    revalidatePath("/sales");
    revalidatePath("/dashboard");
    revalidatePath("/jobs");
    revalidatePath("/accounting");
    revalidatePath("/sales/commissions");
    revalidatePath("/pipeline");
    return { success: true, id: updatedQuotation.id, awardedGold, awardMessage, accountingWarning, reconciledMatchMessage, repairDeliveryId, deliveryNumber };

  } catch (error) {
    console.error("Error updating sales data:", error);
    return { success: false, error: "เกิดข้อผิดพลาดในการแก้ไขข้อมูล (Failed to update data): " + ((error as Error)?.message || String(error)) };
  }
}

export async function deleteQuotation(id: string) {
  const user = await getUser();
  if (!user) return { success: false, error: "Unauthorized" };
  
  try {
    // First, find and delete all related jobs (this will cascade to installation orders, repair orders, etc.)
    const jobs = await prisma.job.findMany({ where: { quotationId: id } });
    const jobIds = jobs.map(j => j.id);
    
    if (jobIds.length > 0) {
      await prisma.job.deleteMany({
        where: { id: { in: jobIds } }
      });
    }

    // Delete any orders linked to this quotation
    await prisma.order.deleteMany({
      where: { quotationId: id }
    });

    // Finally, delete the quotation itself
    await prisma.quotation.delete({
      where: { id }
    });
    
    revalidatePath("/sales");
    revalidatePath("/dashboard");
    revalidatePath("/pipeline");
    return { success: true };
  } catch (error) {
    console.error("Error deleting quotation:", error);
    return { success: false, error: "เกิดข้อผิดพลาดในการลบข้อมูล (Failed to delete data)" };
  }
}
