import { decrypt } from '@/app/lib/session'
import { cookies } from 'next/headers'
import prisma from '@/app/lib/db'
import { getCompanyWhereClause } from '@/app/lib/visibility';
import {
  isMarketingManager as checkMarketingManager,
  isReadOnlyExecutive,
  isSalesOrMarketingManager,
  isSuperUser,
} from '@/app/lib/roleHelper';
import { getRecursiveSubordinateEmpIds } from '@/app/lib/subordinates';
import { teraDb } from '@/app/lib/teraDb';
import { redirect } from 'next/navigation'
import PipelineClientPage from './PipelineClientPage'

export const dynamic = 'force-dynamic';

export default async function PipelinePage({
  searchParams
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const resolvedParams = await searchParams;
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) {
    redirect('/')
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    include: { employeeSale: true }
  })

  if (!user || !user.isActive) {
    redirect('/')
  }

  const roleStr = (user.role || '').toLowerCase();
  const isMarketingManager = checkMarketingManager(user.role);
  const isSalesManager = isSalesOrMarketingManager(user.role);
  const isServiceManager = roleStr.includes('service engineer mgr');

  const teraEmployee = await teraDb.employees.findUnique({
    where: { emp_id: user.employeeId },
    include: { departments: true }
  });
  
  const resolvedDept = user.employeeSale?.department || teraEmployee?.departments?.name || "sales";
  const isSalesDept = resolvedDept.toLowerCase().includes('sale') || resolvedDept.toLowerCase().includes('ขาย') || resolvedDept.includes('เซลส์') || resolvedDept.includes('เซลล์');
  const isSalesRole = roleStr.includes('sale') || roleStr.includes('ขาย') || roleStr.includes('เซลส์') || roleStr.includes('เซลล์');
  const isSales = isSalesDept || isSalesRole;

  let teamMembers: { id: string; fullName: string }[] = []
  if (isSalesManager) {
    if (isMarketingManager) {
      // Marketing Managers see everyone
      teamMembers = await prisma.user.findMany({
        where: {
          isActive: true,
          NOT: {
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
          }
        },
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' }
      })
    } else {
      // Fetch manager's subordinates from HR database + teamLeader mapping (consistent with /sales)
      const subEmpIds = await getRecursiveSubordinateEmpIds(user.employeeId);

      teamMembers = await prisma.user.findMany({
        where: {
          isActive: true,
          OR: [
            { employeeId: { in: subEmpIds } },
            { employeeSale: { teamLeader: user.fullName } },
            { id: user.id }
          ]
        },
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' }
      })
    }
  } else {
    teamMembers = [{ id: user.id, fullName: user.fullName }]
  }

  // Managers see their subordinates' records + their own; Reps always see deals where they are salespersonId
  // (even when the Company record was originally assigned to Telesales / another rep), plus unassigned deals on visible companies.
  const isFullAccess = isSuperUser(user.role) || isReadOnlyExecutive(user.role);
  let whereClause: any = {};
  if (isFullAccess) {
    whereClause = {};
  } else if (isSalesManager) {
    if (isMarketingManager) {
      // Marketing Manager can see everything (like SUPER_ADMIN), and UI handles branch filtering
      whereClause = {};
    } else {
      const allSubEmpIds = await getRecursiveSubordinateEmpIds(user.employeeId, { includeInactive: true });
      const allTeamUsers = await prisma.user.findMany({
        where: {
          OR: [
            ...(allSubEmpIds.length > 0 ? [{ employeeId: { in: allSubEmpIds } }] : []),
            { employeeSale: { teamLeader: user.fullName } },
            { id: user.id },
          ],
        },
        select: { id: true },
      });
      const allTeamIds = Array.from(new Set([...teamMembers.map(t => t.id), ...allTeamUsers.map(u => u.id), user.id]));
      const userBranch = user.employeeSale?.branch;
      if (userBranch) {
        // strictly lock to their subordinates (including remaining deals of resigned subordinates)
        whereClause = {
          OR: [
            { salespersonId: { in: allTeamIds } },
            {
              AND: [
                { salespersonId: null },
                {
                  OR: [
                    { company: { assignedUserId: { in: allTeamIds } } },
                    { company: { assignedUserId: null } },
                  ]
                }
              ]
            }
          ]
        };
      } else {
        whereClause = { OR: [{ salespersonId: { in: allTeamIds } }, { salespersonId: null }] };
      }
    }
  } else if (isSales && !isServiceManager) {
    whereClause = {
      OR: [
        { salespersonId: user.id },
        {
          AND: [
            { salespersonId: null },
            { company: getCompanyWhereClause(user as any) },
          ],
        },
      ],
    };
  } else if (!isServiceManager) {
    whereClause = {
      OR: [
        { salespersonId: user.id },
        { company: getCompanyWhereClause(user as any) },
      ],
    };
  }

  // Parse Date Filters (aligned to Asia/Bangkok timezone UTC+7)
  const dateField = (resolvedParams.dateField as string) || 'statusChangedAt'
  const preset = resolvedParams.preset as string | undefined
  const dateFromParam = resolvedParams.dateFrom as string | undefined
  const dateToParam = resolvedParams.dateTo as string | undefined
  const searchParam = resolvedParams.search as string | undefined

  let from: Date | undefined
  let to: Date | undefined

  const pad2 = (n: number) => String(n).padStart(2, '0')
  const bkkNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }))
  const curYear = bkkNow.getFullYear()
  const curMonth = bkkNow.getMonth() + 1
  const curMonthLastDay = new Date(curYear, curMonth, 0).getDate()

  if (preset === 'thisMonth') {
    from = new Date(`${curYear}-${pad2(curMonth)}-01T00:00:00+07:00`)
    to = new Date(`${curYear}-${pad2(curMonth)}-${pad2(curMonthLastDay)}T23:59:59.999+07:00`)
  } else if (preset === '3months') {
    const start3 = new Date(curYear, bkkNow.getMonth() - 3, 1)
    from = new Date(`${start3.getFullYear()}-${pad2(start3.getMonth() + 1)}-01T00:00:00+07:00`)
    to = new Date(`${curYear}-${pad2(curMonth)}-${pad2(curMonthLastDay)}T23:59:59.999+07:00`)
  } else if (preset === 'custom' && dateFromParam && dateToParam) {
    from = new Date(`${dateFromParam}T00:00:00+07:00`)
    to = new Date(`${dateToParam}T23:59:59.999+07:00`)
  }

  const dateFilter =
    from && to
      ? dateField === 'statusChangedAt'
        ? {
            OR: [
              { statusChangedAt: { gte: from, lte: to } },
              { statusChangedAt: null, updatedAt: { gte: from, lte: to } },
            ],
          }
        : {
            [dateField]: { gte: from, lte: to },
          }
      : {}

  const andConditions: any[] = []
  if (Object.keys(whereClause).length > 0) andConditions.push(whereClause)
  if (Object.keys(dateFilter).length > 0) andConditions.push(dateFilter)
  const finalWhereClause =
    andConditions.length === 0
      ? {}
      : andConditions.length === 1
        ? andConditions[0]
        : { AND: andConditions }

  console.log("PIPELINE PAGE FILTER:", JSON.stringify(finalWhereClause, null, 2))

  const quotations = await prisma.quotation.findMany({
    where: finalWhereClause,
    orderBy: { updatedAt: 'desc' },
    include: {
      salesperson: {
        select: {
          id: true,
          fullName: true,
          role: true,
          isActive: true,
          employeeSale: {
            select: { branch: true }
          }
        }
      },
      company: {
        select: {
          id: true,
          companyName: true,
          businessType: true,
          assignedUser: {
            select: {
              employeeSale: {
                select: { branch: true }
              }
            }
          }
        }
      },
      jobs: {
        include: {
          paymentTasks: true
        }
      }
    }
  })

  // Sanitize bad salesperson names from legacy data
  quotations.forEach(q => {
    if (q.salesperson?.fullName) {
      q.salesperson.fullName = q.salesperson.fullName.replace(/u?undefined/ig, '').trim()
    }
  })

  return (
    <main className="flex-1 md:overflow-hidden overflow-y-auto p-4 md:p-6 bg-white pb-24 md:pb-6">
      <PipelineClientPage
        initialQuotations={JSON.parse(JSON.stringify(quotations))}
        teamMembers={JSON.parse(JSON.stringify(teamMembers))}
        userRole={user.role}
        currentUserId={user.id}
        initialDateField={dateField}
        initialPreset={preset || ''}
        initialDateFrom={dateFromParam || ''}
        initialDateTo={dateToParam || ''}
        initialSearchTerm={searchParam || ''}
      />
    </main>
  )
}
