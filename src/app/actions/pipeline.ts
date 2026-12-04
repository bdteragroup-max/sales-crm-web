'use server'

import prisma from "@/app/lib/db";
import { getUser } from "@/app/lib/dal";
import { isSalesOrMarketingManager } from "@/app/lib/roleHelper";
import { revalidatePath } from "next/cache";
import { isClosedQuotationStatus } from "@/app/lib/job-utils";
import {
  createJobFromQuotation,
  ensureQuotationOrder,
  handleQuotationExitFromClosedStatus,
} from "@/app/actions/jobs";

/**
 * Updates a quotation's status during Kanban board drag-and-drop operations.
 * Implements strict authorization:
 * - Managers can update any quotation.
 * - Sales representatives can only update their own.
 */
export async function updateQuotationStatus(
  id: string, 
  newStatus: string, 
  extra?: { 
    quotationNumber?: string, 
    poNumber?: string, 
    poDate?: string,
    appointmentDate?: string,
    appointmentNote?: string,
    jobType?: string,
    paymentMethod?: string,
    installments?: any[],
    salesOrderDate?: string,
    creditTerms?: string,
    creditDocsUrl?: string,
    billingRegulations?: string,
    billingDocsUrl?: string,
    percentageTerms?: string,
    workName?: string,
    deliveryDate?: string,
    paymentDate?: string,
    companyId?: string,
    companyCode?: string,
    additionalInformation?: string,
    jobDocuments?: {
      type: string;
      fileUrl: string;
      fileName: string;
      fileSize: number;
    }[];
  }
) {
  const user = await getUser();
  if (!user) {
    return { success: false, error: "Unauthorized" };
  }

  try {
    const quotation = await prisma.quotation.findUnique({
      where: { id },
      include: {
        company: true,
        jobs: { select: { id: true, paymentMethod: true } },
      },
    });

    if (!quotation) {
      return { success: false, error: "ไม่พบใบเสนอราคา (Quotation not found)" };
    }

    // Authorization validation: only owner or a manager can edit
    if (!isSalesOrMarketingManager(user.role) && quotation.salespersonId !== user.id) {
      return { success: false, error: "ปฏิเสธการเข้าถึง: คุณสามารถแก้ไขเฉพาะดีลของคุณเองเท่านั้น" };
    }

    if (newStatus === 'หมดอายุ') {
      return { success: false, error: "สถานะ 'หมดอายุ' เป็นสถานะที่ระบบคำนวณและปรับเปลี่ยนอัตโนมัติ ไม่สามารถเลือกด้วยตนเองได้" };
    }

    const statusChanged = quotation.status !== newStatus;

    if (
      isClosedQuotationStatus(quotation.status) &&
      !isClosedQuotationStatus(newStatus)
    ) {
      const exitCheck = await handleQuotationExitFromClosedStatus(id);
      if (!exitCheck.allowed) {
        return { success: false, error: exitCheck.error };
      }
    }

    const isLostTarget =
      Boolean(newStatus) &&
      (newStatus.startsWith('ปฏิเสธ') || newStatus.startsWith('ยกเลิก'));
    const isNowClosed = isClosedQuotationStatus(newStatus);
    const wasAlreadyClosed = isClosedQuotationStatus(quotation.status);
    let pipelineCreditWarning: string | undefined = undefined;

    if (!isLostTarget && (isNowClosed || newStatus === 'เสนอราคา' || newStatus.includes('พิจารณา'))) {
      const { verifyCustomerCreditForTransaction } = await import(
        "@/app/actions/accountingCredit"
      );
      const effectivePaymentMethod =
        extra?.paymentMethod || quotation.jobs?.[0]?.paymentMethod || undefined;
      const shouldEnforceJobOpen =
        isNowClosed &&
        (!wasAlreadyClosed ||
          Boolean(extra?.companyId && extra.companyId !== quotation.companyId));

      const creditCheck = await verifyCustomerCreditForTransaction({
        customerName: quotation.company?.companyName,
        companyId: extra?.companyId || quotation.companyId,
        taxId: quotation.company?.taxId,
        stage: shouldEnforceJobOpen ? "JOB_OPEN" : "QUOTATION",
        dealAmount:
          Number(quotation.actualClosingAmount) ||
          Number(quotation.totalAmountBeforeVat) ||
          0,
        paymentMethod: effectivePaymentMethod,
        excludeQuotationId: quotation.id,
      });

      if (!creditCheck.allowed) {
        return {
          success: false,
          error:
            creditCheck.error ||
            "ไม่สามารถเปลี่ยนสถานะดีลได้เนื่องจากติดเงื่อนไขวงเงินเครดิตลูกค้า",
        };
      }
      pipelineCreditWarning = creditCheck.warning;
    }

    const updateData: any = { 
      status: newStatus,
      updatedAt: new Date(),
      ...(statusChanged ? { statusChangedAt: new Date() } : {}),
    };

    // Auto-update dates based on pipeline stage
    if (newStatus === 'เสนอราคา') {
      updateData.quotationDate = new Date();
    } else if (newStatus === 'เปิดบิลแล้ว') {
      updateData.billingDate = new Date();
    } else if (newStatus.startsWith('PO')) {
      updateData.poDate = new Date();
    }

    if (extra?.quotationNumber) updateData.quotationNumber = extra.quotationNumber;
    if (extra?.poNumber) updateData.poNumber = extra.poNumber;
    if (extra?.poDate) updateData.poDate = new Date(extra.poDate);
    if (extra?.appointmentDate) updateData.appointmentDate = new Date(extra.appointmentDate);
    if (extra?.appointmentNote) updateData.appointmentNote = extra.appointmentNote;
    if (extra?.companyId) updateData.companyId = extra.companyId;

    const updated = await prisma.quotation.update({
      where: { id },
      data: updateData,
      include: {
        company: true
      }
    });

    // ถ้ามี appointmentDate → สร้าง Schedule อัตโนมัติ
    if (extra?.appointmentDate && quotation.companyId) {
      await prisma.schedule.create({
        data: {
          userId: quotation.salespersonId || user.id,
          companyId: quotation.companyId,
          title: `นัดหมายเข้าพบลูกค้า: ${quotation.company?.companyName || ''}`,
          description: `วัตถุประสงค์: ${extra.appointmentNote || ''}\nดีล/ใบเสนอราคา: ${quotation.quotationNumber || id}`,
          date: new Date(extra.appointmentDate),
          status: 'Planned',
        }
      });
    }

    let awardedGold = 0;
    let awardMessage = '';
    let accountingWarning: string | undefined = pipelineCreditWarning;
    // Auto-create an Order if status is closed (เปิดบิลแล้ว / PO...)
    if (isClosedQuotationStatus(newStatus)) {
      await ensureQuotationOrder({
        quotationId: quotation.id,
        quotationNumber: updated.quotationNumber,
        companyId: updated.companyId,
        jobType: extra?.jobType || updated.productType,
        salespersonId: quotation.salespersonId || user.id,
        value: quotation.actualClosingAmount || quotation.totalAmountBeforeVat || 0,
        requireCabinetJob: false,
      });

      // Auto-create Job
      const jobSync = await createJobFromQuotation({
        quotationId: quotation.id,
        poNumber: updateData.poNumber,
        companyCode: extra?.companyCode,
        jobType: extra?.jobType,
        closedDate: updated.billingDate || updated.poDate || new Date(),
        paymentMethod: extra?.paymentMethod,
        installments: extra?.installments,
        salesOrderDate: extra?.salesOrderDate ? new Date(extra.salesOrderDate) : undefined,
        creditTerms: extra?.creditTerms,
        creditDocsUrl: extra?.creditDocsUrl,
        billingRegulations: extra?.billingRegulations,
        billingDocsUrl: extra?.billingDocsUrl,
        percentageTerms: extra?.percentageTerms,
        workName: extra?.workName,
        deliveryDate: extra?.deliveryDate ? new Date(extra.deliveryDate) : undefined,
        paymentDate: extra?.paymentDate ? new Date(extra.paymentDate) : undefined,
        additionalInformation: extra?.additionalInformation,
        jobDocuments: extra?.jobDocuments,
      });
      if (jobSync.accountingWarnings.length > 0) {
        accountingWarning = [pipelineCreditWarning, ...jobSync.accountingWarnings]
          .filter(Boolean)
          .join(" | ");
      }
    }

    // If this Quotation is linked to a ServiceCallLog, keep RepairDelivery synced (including quotationNo, jobId, photos & signatures)
    try {
      const { ensureServiceCallExtendedSchema, syncRepairDeliveryFromServiceCall } = await import(
        "@/app/actions/service-calls"
      );
      await ensureServiceCallExtendedSchema();
      const linkedRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT "id" FROM "ServiceCallLog" WHERE "linkedQuotationId" = $1 LIMIT 1`,
        quotation.id
      );
      if (linkedRows?.[0]?.id) {
        await syncRepairDeliveryFromServiceCall(linkedRows[0].id, quotation.id);
      }
    } catch (scSyncErr) {
      console.warn("[updateQuotationStatus] Failed to sync RepairDelivery from ServiceCallLog:", scSyncErr);
    }

    // Revalidate affected pages to refresh cache
    revalidatePath("/pipeline");
    revalidatePath("/schedule");
    revalidatePath("/sales");
    revalidatePath("/dashboard");
    revalidatePath("/jobs");
    revalidatePath("/accounting");
    revalidatePath("/accounting/dashboard");
    
    // Notification for Salesperson when quotation status changes
    if (statusChanged && updated.salespersonId && updated.salespersonId !== user.id) {
      try {
        const { sendPushToUser } = await import('@/app/lib/pushNotification');
        await sendPushToUser(updated.salespersonId, {
          title: `สถานะใบเสนอราคาเปลี่ยนแปลง`,
          body: `ใบเสนอราคา ${updated.quotationNumber || 'ไม่ระบุเลขที่'} เปลี่ยนสถานะเป็น: ${newStatus}`,
          url: `/pipeline`,
          category: `QUOTATION_STATUS`,
        });
      } catch (e) {
        console.error("Failed to send push notification for quotation status:", e);
      }
    }

    return { success: true, data: updated, awardedGold, awardMessage, accountingWarning };
  } catch (error: any) {
    console.error("Error updating quotation status:", error);
    return { success: false, error: "เกิดข้อผิดพลาดในการอัปเดตสถานะดีล" };
  }
}
