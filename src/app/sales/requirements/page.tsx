export const dynamic = 'force-dynamic';
import React, { Suspense } from 'react';
import CustomerRequirementClient from './CustomerRequirementClient';
import { getUser } from '@/app/lib/dal';
import { redirect } from 'next/navigation';
import prisma from '@/app/lib/db';
import { isSuperUser, isMarketingManager as checkMarketingManager, isSalesOrMarketingManager } from '@/app/lib/roleHelper';
import { getRecursiveSubordinateEmpIds } from '@/app/lib/subordinates';

export default async function CustomerRequirementPage() {
  const user = await getUser();
  if (!user) redirect('/');

  const isSuperAdmin = isSuperUser(user.role);
  const isMarketingManager = checkMarketingManager(user.role);
  const isManager = isSalesOrMarketingManager(user.role);

  let teamMembers: { id: string; fullName: string }[] = [];
  if (!isSuperAdmin) {
    if (isManager) {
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

      const [activeMembers, allTeamUsers] = await Promise.all([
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
      teamMembers = activeMembers;
      (teamMembers as any).__allTeamIds = Array.from(new Set([user.id, ...activeMembers.map(t => t.id), ...allTeamUsers.map(t => t.id)]));
    } else {
      teamMembers = [{ id: user.id, fullName: user.fullName }];
    }
  }

  const allManagerTeamIds: string[] = (teamMembers as any).__allTeamIds || teamMembers.map(t => t.id);
  const whereClause = isSuperAdmin
    ? {}
    : isManager
      ? { OR: [{ userId: { in: allManagerTeamIds } }, { userId: null }] }
      : { OR: [{ userId: user.id }, { userId: null }] };

  // Fetch history for this user or team
  const rawHistory = await prisma.customerRequirement.findMany({
    where: whereClause,
    orderBy: { date: 'desc' },
  });

  const reqNumbers = rawHistory.map(h => h.requirementNumber).filter(Boolean) as string[];
  const relatedQuotations = await prisma.quotation.findMany({
    where: { requirementNumber: { in: reqNumbers } },
    select: { requirementNumber: true, status: true, quotationNumber: true }
  });
  
  const quotationMap = new Map(relatedQuotations.map(q => [q.requirementNumber, q]));

  const history = rawHistory.map(h => ({
    ...h,
    hasQuotation: h.requirementNumber ? quotationMap.has(h.requirementNumber) : false,
    quotationStatus: h.requirementNumber ? quotationMap.get(h.requirementNumber)?.status || null : null,
    quotationDocNumber: h.requirementNumber ? quotationMap.get(h.requirementNumber)?.quotationNumber || null : null,
  }));

  return (
    <main className="flex-1 md:overflow-hidden overflow-y-auto p-4 md:p-6 bg-white pb-24 md:pb-6">
      <Suspense fallback={<div>Loading...</div>}>
        <CustomerRequirementClient currentUser={user} history={history} />
      </Suspense>
    </main>
  );
}
