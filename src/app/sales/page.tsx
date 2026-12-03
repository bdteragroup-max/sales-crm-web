import React from 'react';
import SalesClientPage from './SalesClientPage';
import { getUser } from '@/app/lib/dal';
import prisma from '@/app/lib/db';
import { teraDb } from '@/app/lib/teraDb';
import { redirect } from 'next/navigation';
import { isSuperUser, isMarketingManager as checkMarketingManager, isSalesOrMarketingManager } from '@/app/lib/roleHelper';
import { getRecursiveSubordinateEmpIds } from '@/app/lib/subordinates';
import { calculateQuotationExpiration } from '@/utils/quotation-expiration';
import { getServiceCallLogById, getPendingServiceCallsForSales } from '@/app/actions/service-calls';
import { canClaimServiceHandoverForQuotation } from '@/app/lib/serviceHandoverPermissions';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{
    prefill?: string;
    companyId?: string;
    contactId?: string;
    editId?: string;
    reqId?: string;
    serviceCallId?: string;
  }>;
}

export default async function SalesPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const user = await getUser();
  if (!user) redirect('/login');

  const roleStr = (user.role || '').toLowerCase();
  const isMarketingManager = checkMarketingManager(user.role);
  const isSalesManager = isSalesOrMarketingManager(user.role);
  const isServiceManager = roleStr.includes('service engineer mgr');
  const isManager = isSalesManager || isServiceManager;

  const deptTeraEmployee = await teraDb.employees.findUnique({
    where: { emp_id: user.employeeId },
    include: { departments: true }
  });
  
  const resolvedDept = user.employeeSale?.department || deptTeraEmployee?.departments?.name || "sales";
  const isSalesDept = resolvedDept.toLowerCase().includes('sale') || resolvedDept.toLowerCase().includes('ขาย') || resolvedDept.includes('เซลส์') || resolvedDept.includes('เซลล์');
  const isSalesRole = roleStr.includes('sale') || roleStr.includes('ขาย') || roleStr.includes('เซลส์') || roleStr.includes('เซลล์');
  const isSales = isSalesDept || isSalesRole;
  const isSuperAdmin = isSuperUser(user.role);

  let teamMembers: { id: string; fullName: string }[] = [];
  let allVisibleTeamIds: string[] = [user.id];
  if (isSuperAdmin) {
    teamMembers = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' }
    });
  } else if (isSalesManager) {
    const [subEmpIds, allSubEmpIds] = await Promise.all([
      getRecursiveSubordinateEmpIds(user.employeeId),
      getRecursiveSubordinateEmpIds(user.employeeId, { includeInactive: true }),
    ]);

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
        { role: { contains: 'บริการ' } }
      ]
    };

    const [activeTeam, allTeamForQuotes] = await Promise.all([
      prisma.user.findMany({
        where: isMarketingManager ? {
          isActive: true,
          NOT: nonSalesExclusion
        } : {
          isActive: true,
          OR: [
            { employeeId: { in: subEmpIds } },
            { employeeSale: { teamLeader: user.fullName } },
            { id: user.id }
          ]
        },
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' }
      }),
      prisma.user.findMany({
        where: isMarketingManager ? {
          NOT: nonSalesExclusion
        } : {
          OR: [
            { employeeId: { in: allSubEmpIds } },
            { employeeSale: { teamLeader: user.fullName } },
            { id: user.id }
          ]
        },
        select: { id: true }
      }),
    ]);
    teamMembers = activeTeam;
    allVisibleTeamIds = Array.from(new Set([user.id, ...activeTeam.map(t => t.id), ...allTeamForQuotes.map(t => t.id)]));
  } else {
    teamMembers = [{ id: user.id, fullName: user.fullName }];
  }

  // Managers see their team's records (including remaining work of resigned subordinates) + unassigned; Reps see their own + any unassigned
  let whereClause: any = {};
  if (isSuperAdmin) {
    whereClause = {};
  } else if (isSalesManager) {
    whereClause = { OR: [{ salespersonId: { in: allVisibleTeamIds } }, { salespersonId: null }] };
  } else if (isSales && !isServiceManager) {
    whereClause = { OR: [{ salespersonId: user.id }, { salespersonId: null }] };
  }

  // ── Handle editId: load a specific quotation for editing (from pipeline click) ──
  let editingData: any = null;
  if (params.editId) {
    const quotationToEdit = await prisma.quotation.findUnique({
      where: { id: params.editId },
      include: {
        company: true,
        contact: true,
        salesperson: { include: { employeeSale: true } },
        jobs: { include: { paymentTasks: true } },
      },
    });
    // Only allow edit if the user owns it or is a manager
    if (
      quotationToEdit &&
      (isSuperAdmin || isManager || quotationToEdit.salespersonId === user.id || quotationToEdit.salespersonId === null)
    ) {
      editingData = JSON.parse(JSON.stringify(quotationToEdit));
    }
  }

  // ── Handle prefill: load company/contact for a fresh new quotation ──
  let prefillData: any = null;
  if (!editingData && params.prefill === 'true' && params.companyId) {
    const company = await prisma.company.findUnique({
      where: { id: params.companyId },
      include: {
        contacts: {
          orderBy: { createdAt: 'asc' }
        }
      }
    });
    if (company) {
      let contact = null;
      if (params.contactId) {
        contact = company.contacts.find(c => c.id === params.contactId) || null;
      }
      if (!contact && company.contacts.length > 0) {
        contact = company.contacts[0];
      }
      prefillData = {
        company: JSON.parse(JSON.stringify(company)),
        contact: contact ? JSON.parse(JSON.stringify(contact)) : null
      };
    }
  }


  // ── Handle reqId: load requirement for a fresh new quotation ──
  if (!editingData && params.reqId) {
    const requirement = await prisma.customerRequirement.findUnique({
      where: { id: params.reqId }
    });
    
    if (requirement) {
      const company = await prisma.company.findFirst({
        where: { companyName: requirement.companyName },
        include: {
          contacts: {
            where: { contactName: requirement.contactName }
          }
        }
      });
      
      let inferredProductType = 'Other';
      let inferredProductInterest = '';

      if (requirement.formData) {
        const fd = requirement.formData as any;
        let brand = '';
        let kw = '';
        let hp = '';
        let inputs: string[] = [];

        if (fd["สินค้า_INVERTER"]) {
          inferredProductType = 'Inverter Veichi';
          brand = fd["INVERTER_ยี่ห้อ"] || '';
          kw = fd["INVERTER_ขนาดเครื่อง_kW"] || '';
          hp = fd["INVERTER_ขนาดเครื่อง_HP"] || '';
          if (fd["INVERTER_Input_220V_1P"]) inputs.push('220V 1 Phase');
          if (fd["INVERTER_Input_220V_3P"]) inputs.push('220V 3 Phase');
          if (fd["INVERTER_Input_380V_3P"]) inputs.push('380V 3 Phase');
          if (fd["INVERTER_Input_อื่นๆ"]) inputs.push(fd["INVERTER_Input_อื่นๆ_ระบุ"] || 'อื่นๆ');
        } else if (fd["สินค้า_MOTOR"]) {
          inferredProductType = 'Motor';
          brand = fd["MOTOR_ยี่ห้อ"] || '';
          kw = fd["MOTOR_ขนาด_kW"] || '';
          hp = fd["MOTOR_ขนาด_HP"] || '';
        } else if (fd["สินค้า_PUMP"]) {
          inferredProductType = 'Pump';
          brand = fd["PUMP_ยี่ห้อ"] || '';
        } else if (fd["สินค้า_SOLAR_ROOF"]) {
          inferredProductType = 'Solar Roof';
        }

        const details = [];
        if (brand) details.push(`Brand: ${brand}`);
        if (kw || hp) details.push(`Size: ${kw ? kw + ' kW' : ''}${kw && hp ? ' / ' : ''}${hp ? hp + ' HP' : ''}`);
        if (inputs.length > 0) details.push(`Input: ${inputs.join(', ')}`);

        inferredProductInterest = details.join('\n');
      }

      prefillData = {
        isPrefilled: true,
        requirementNumber: requirement.requirementNumber,
        requirementDate: requirement.date,
        productType: inferredProductType,
        productInterest: inferredProductInterest,
        company: company ? JSON.parse(JSON.stringify(company)) : { companyName: requirement.companyName },
        contact: (company && company.contacts.length > 0) ? JSON.parse(JSON.stringify(company.contacts[0])) : { contactName: requirement.contactName },
      };
    }
  }

  // ── Handle serviceCallId: load ServiceCallLog for a fresh quotation linked to RepairDelivery ──
  let serviceCallAccessError: string | null = null;
  if (!editingData && params.serviceCallId) {
    try {
      const sc: any = await getServiceCallLogById(params.serviceCallId);
      if (sc && !canClaimServiceHandoverForQuotation(sc.assignedSalesId, user.id)) {
        serviceCallAccessError = `เคสเซอร์วิส ${sc.caseNumber} ถูกส่งต่อให้ "${sc.assignedSalesName || 'เซลล์ผู้รับเรื่อง'}" แล้ว ระบบสงวนสิทธิ์เปิดใบเสนอราคาให้เฉพาะเซลล์ที่ได้รับมอบหมายเท่านั้น`;
      } else if (sc) {
        const company = sc.companyName
          ? await prisma.company.findFirst({
              where: { companyName: { equals: sc.companyName, mode: 'insensitive' } },
              include: { contacts: true },
            })
          : null;

        const matchedContact =
          company?.contacts?.find(
            (c) => c.contactName?.toLowerCase() === (sc.contactName || '').toLowerCase()
          ) ||
          company?.contacts?.[0] ||
          null;

        const partsArr = Array.isArray(sc.partsUsed) ? sc.partsUsed : [];
        const partsStr =
          partsArr.length > 0
            ? partsArr.map((p: any) => `${p.name} (${p.qty} ${p.unit || 'ชิ้น'})`).join(', ')
            : '';

        const interestLines = [
          `งานบริการ/ซ่อม Inverter รุ่น ${sc.inverterModel || '-'}${
            sc.serialNumber ? ` (S/N: ${sc.serialNumber})` : ''
          } [อ้างอิงเคส ${sc.caseNumber}]`,
        ];
        if (sc.reportedIssue) interestLines.push(`อาการ: ${sc.reportedIssue}`);
        if (sc.recommendedSolution) interestLines.push(`การแก้ไข: ${sc.recommendedSolution}`);
        if (partsStr) interestLines.push(`อะไหล่ที่ใช้: ${partsStr}`);

        const photosBeforeCount = Array.isArray(sc.photosBefore) ? sc.photosBefore.length : 0;
        const photosAfterCount = Array.isArray(sc.photosAfter) ? sc.photosAfter.length : 0;

        prefillData = {
          isPrefilled: true,
          serviceCallId: sc.id,
          serviceCallCaseNumber: sc.caseNumber,
          companyCode: sc.internalCompany || 'TG',
          productType: 'Inverter Veichi',
          productInterest: interestLines.join('\n'),
          remarks: `อ้างอิงใบแจ้งปัญหาเซอร์วิส: ${sc.caseNumber}${
            sc.onsiteResultNote ? ` • ${sc.onsiteResultNote}` : ''
          }`,
          company: company
            ? JSON.parse(JSON.stringify(company))
            : {
                companyName: sc.companyName || '',
                address: sc.siteAddress || '',
              },
          contact: matchedContact
            ? JSON.parse(JSON.stringify(matchedContact))
            : {
                contactName: sc.contactName || '',
                mobilePhone: sc.contactPhone || '',
                position: sc.customerPosition || '',
              },
          serviceCallSummary: {
            id: sc.id,
            caseNumber: sc.caseNumber,
            inverterModel: sc.inverterModel,
            serialNumber: sc.serialNumber || '',
            technicianName:
              sc.nameTechnician || sc.responsible?.fullName || sc.responsibleName || '-',
            photosCount: photosBeforeCount + photosAfterCount,
            hasSignatures: Boolean(sc.sigTechnicianUrl || sc.sigCustomerUrl),
          },
        };
      }
    } catch (scErr) {
      console.warn('Failed to prefill from serviceCallId:', scErr);
    }
  }

  const [quotations, currentUserWithSale, businessTypesData, teraEmployee, pendingServiceCalls] = await Promise.all([
    prisma.quotation.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        company: true,
        contact: true,
        salesperson: { include: { employeeSale: true } },
        jobs: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: user.id },
      include: { employeeSale: true },
    }),
    prisma.businessType.findMany({ orderBy: { name: 'asc' } }),
    user.employeeId ? teraDb.employees.findUnique({
      where: { emp_id: user.employeeId },
      include: { supervisor: true },
    }) : Promise.resolve(null),
    getPendingServiceCallsForSales(),
  ]);

  const businessTypes = businessTypesData.map(bt => bt.name);

  // ── Auto-expire open quotations whose validity has ended ──
  const now = new Date();
  const newlyExpiredIds: string[] = [];

  for (const q of quotations) {
    if (q.status === 'เสนอราคา') {
      const exp = calculateQuotationExpiration(q, now);
      if (exp.isExpired) {
        newlyExpiredIds.push(q.id);
        q.status = 'หมดอายุ';
        q.statusChangedAt = now;
      }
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


  return (
    <main className="flex-1 md:overflow-hidden overflow-y-auto p-4 md:p-6 bg-slate-50/70 pb-24 md:pb-6">
      <SalesClientPage
        initialQuotations={JSON.parse(JSON.stringify(quotations))}
        businessTypes={businessTypes}
        currentUserSale={{
          branch: teraEmployee?.branch_id || currentUserWithSale?.employeeSale?.branch || '',
          teamLeader: teraEmployee?.supervisor?.name || currentUserWithSale?.employeeSale?.teamLeader || '',
        }}
        prefillData={prefillData}
        editingQuotation={editingData}
        pendingServiceCalls={JSON.parse(JSON.stringify(pendingServiceCalls || []))}
        serviceCallAccessError={serviceCallAccessError}
      />
    </main>
  );
}
