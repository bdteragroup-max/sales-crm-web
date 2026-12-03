import { getUser } from '@/app/lib/dal';
import prisma from '@/app/lib/db';
import { getCompanyWhereClause } from '@/app/lib/visibility';
import { teraDb } from '@/app/lib/teraDb';
import ClientsClientPage from '@/app/clients/ClientsClientPage';
import { unstable_cache } from 'next/cache';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

async function getProvincesFromDb() {
  const result = await teraDb.$queryRaw<{ province: string | null }[]>`
    SELECT DISTINCT "province" 
    FROM "PostalData" 
    WHERE "province" IS NOT NULL 
    ORDER BY "province" ASC
  `;
  return result.filter(r => r.province).map(r => ({ province: r.province as string }));
}

// Resilient caching wrapper for provinces
export async function getProvinces() {
  try {
    const cached = await unstable_cache(
      async () => {
        const res = await getProvincesFromDb();
        return res.map((p: { province: string }) => p.province);
      },
      ['thai-provinces-list'],
      { revalidate: 3600, tags: ['thai-provinces-list'] }
    )();

    if (cached && Array.isArray(cached)) {
      return cached;
    }
    throw new Error("Invalid cache structure returned");
  } catch (e) {
    console.error("Next.js unstable_cache failed, falling back to direct DB query:", e);
    const res = await getProvincesFromDb();
    return res.map((p: { province: string }) => p.province);
  }
}

interface PageProps {
  searchParams: Promise<{ page?: string; search?: string; tab?: string; handler?: string; province?: string; status?: string; segment?: string; tag?: string }>;
}

export default async function ClientsPage({ searchParams }: PageProps) {
  const user = await getUser();
  const params = await searchParams;

  const page = parseInt(params.page || '1', 10);
  const search = (params.search || '').trim();
  const handler = (params.handler || '').trim();
  const province = (params.province || '').trim();
  const status = (params.status || '').trim();
  const segment = (params.segment || '').trim();
  const tag = (params.tag || '').trim();
  
  const limit = 10;
  const skip = (page - 1) * limit;

  const roleStr = (user?.role || '').toLowerCase();
  const isAdmin = roleStr.includes('admin') || roleStr.includes('md') || roleStr.includes('managing director') || roleStr === 'executive' || roleStr === 'ผู้บริหาร';
  const isManager = roleStr.includes('manager') || roleStr.includes('ผู้จัดการ') || roleStr.includes('หัวหน้า');
  const isManagerOrAdmin = isAdmin || isManager;

  let roleWhere = getCompanyWhereClause(user as any);

  // If a manager or admin explicitly selects a salesperson/handler in the dropdown,
  // allow viewing that handler's companies without restricting by the manager's branch
  if (isManagerOrAdmin && handler && handler !== 'unassigned') {
    roleWhere = {};
  }
  // If a manager or admin performs a search, allow finding companies and handlers across branches
  if (isManagerOrAdmin && search) {
    roleWhere = {};
  }

  // Build database search filters
  const companySearchFilter: any = {
    AND: [
      roleWhere,
      ...(province ? [{ province }] : []),
      ...(status ? [{ customerStatus: status }] : []),
      ...(search ? [{
        OR: [
          { companyName: { contains: search, mode: 'insensitive' as const } },
          { taxId: { contains: search, mode: 'insensitive' as const } },
          { businessType: { contains: search, mode: 'insensitive' as const } },
          { province: { contains: search, mode: 'insensitive' as const } },
          { assignedUser: { fullName: { contains: search, mode: 'insensitive' as const } } },
          { quotations: { some: { salesperson: { fullName: { contains: search, mode: 'insensitive' as const } } } } },
          { telesales: { some: { user: { fullName: { contains: search, mode: 'insensitive' as const } } } } },
        ],
      }] : []),
      ...(segment ? [{ segment }] : []),
      ...(tag ? [{ tags: { has: tag } }] : []),
      ...(handler === 'unassigned' 
        ? [{
            assignedUserId: null,
            quotations: { none: { salesperson: { isActive: true } } },
            telesales: { none: { user: { isActive: true } } }
          }] 
        : handler 
          ? [{
              OR: [
                { assignedUserId: handler },
                { quotations: { some: { salespersonId: handler, salesperson: { isActive: true } } } },
                { telesales: { some: { userId: handler } } }
              ]
            }] 
          : [])
    ]
  };

  const contactSearchFilter = search
    ? {
        OR: [
          { contactName: { contains: search, mode: 'insensitive' as const } },
          { mobilePhone: { contains: search, mode: 'insensitive' as const } },
          { position: { contains: search, mode: 'insensitive' as const } },
          { company: { companyName: { contains: search, mode: 'insensitive' as const } } },
          { company: { assignedUser: { fullName: { contains: search, mode: 'insensitive' as const } } } },
        ],
      }
    : {};

  // Parallel database execution (wrapped in try/catch to surface DB errors and fallback)
  const tStartQueries = performance.now();
  let companies: { companyName?: string }[] = [];
  let companiesCount = 0;
  let contacts: unknown[] = [];
  let contactsCount = 0;
  let salesReps: unknown[] = [];
  let businessTypes: unknown[] = [];
  let provinces: string[] = [];
  let allCompaniesMinimal: unknown[] = [];

  let salesRepsWhere: any = {
    OR: [
      { role: { in: ['ตัวแทนฝ่ายขาย', 'ผู้จัดการ', 'sales manager', 'Sales Manager', 'Sales Representative', 'Business Development'] } },
      { role: { contains: 'ผู้จัดการ', mode: 'insensitive' as const } },
      { role: { contains: 'หัวหน้า', mode: 'insensitive' as const } },
      { role: { contains: 'manager', mode: 'insensitive' as const } },
      { assignedCompanies: { some: {} } },
    ],
    isActive: true,
  };
  if (!isManagerOrAdmin && user?.role === 'ตัวแทนฝ่ายขาย') {
    salesRepsWhere = { id: user.id, isActive: true };
  }

  try {
    // -1. Sync active status from HR database
    try {
      const resignedInHr = await teraDb.employees.findMany({
        where: { is_active: false },
        select: { emp_id: true }
      });
      const resignedEmpIds = resignedInHr.map((e: any) => e.emp_id).filter(Boolean);
      if (resignedEmpIds.length > 0) {
        await prisma.user.updateMany({
          where: { employeeId: { in: resignedEmpIds }, isActive: true },
          data: { isActive: false }
        });
      }
    } catch (e) {
      console.warn('Failed to sync inactive users from HR DB', e);
    }

    // 0. Auto-unassign resigned/inactive administrators from companies
    const inactiveUsers = await prisma.user.findMany({
      where: { isActive: false },
      select: { id: true }
    });
    const inactiveUserIds = inactiveUsers.map((u: { id: string }) => u.id);
    if (inactiveUserIds.length > 0) {
      const hasInactiveAssignment = await prisma.company.findFirst({
        where: {
          assignedUserId: { in: inactiveUserIds }
        },
        select: { id: true }
      });
      if (hasInactiveAssignment) {
        await prisma.company.updateMany({
          where: {
            assignedUserId: { in: inactiveUserIds }
          },
          data: {
            assignedUserId: null
          }
        });
        console.log(`[clients] Auto-unassigned inactive users: ${inactiveUserIds.join(', ')}`);
      }
    }

    // Use Promise.all to fetch all independent data concurrently for significantly faster load times
    [
      companies,
      companiesCount,
      contacts,
      contactsCount,
      salesReps,
      businessTypes,
      provinces,
      allCompaniesMinimal
    ] = await Promise.all([
      // 1. Paginated Companies
      prisma.company.findMany({
        where: companySearchFilter,
        orderBy: { updatedAt: 'desc' as const },
        take: limit,
        skip: skip,
        include: {
          contacts: true,
          assignedUser: {
            include: { employeeSale: true }
          },
          telesales: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { 
              createdAt: true, 
              callDate: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                  isActive: true,
                  employeeSale: { select: { position: true } }
                }
              }
            }
          },
          quotations: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              createdAt: true,
              quotationDate: true,
              followUp1: true,
              followUp2: true,
              followUp3: true,
              followUp4: true,
              status: true,
              salesperson: {
                select: {
                  id: true,
                  fullName: true,
                  role: true,
                  isActive: true,
                  employeeSale: { select: { position: true } }
                }
              }
            }
          },
          _count: { select: { quotations: true, telesales: true } },
        },
      }) as any, // Cast to any to avoid complex TS inferences that can sometimes fail in Promise.all tuples
      
      // 2. Count for Companies
      prisma.company.count({ where: companySearchFilter }),
      
      // 3. Paginated Contacts
      prisma.contact.findMany({
        where: contactSearchFilter,
        orderBy: { updatedAt: 'desc' as const },
        take: limit,
        skip: skip,
        include: { company: true },
      }) as any,
      
      // 4. Count for Contacts
      prisma.contact.count({ where: contactSearchFilter }),
      
      // 5. Active Sales Representatives & Managers for dropdown
      prisma.user.findMany({
        where: salesRepsWhere,
        select: { id: true, fullName: true, role: true, employeeSale: { select: { position: true } } },
        orderBy: { fullName: 'asc' }
      }),
      
      // 6. Business Types
      prisma.businessType.findMany({ orderBy: { name: 'asc' } }),
      
      // 7. Provinces list
      getProvinces(),
      
      // 8. Lightweight minimal companies list
      prisma.company.findMany({
        select: { id: true, companyName: true },
        orderBy: { updatedAt: 'desc' },
        take: 500
      })
    ]);

    try {
      console.log('[clients] query results', {
        companiesCount: companies.length,
        companiesCountFromCount: companiesCount,
        contactsCount: contacts.length,
        contactsCountFromCount: contactsCount,
        firstCompany: companies[0]?.companyName
      });
    } catch {}

    const tEndQueries = performance.now();
    const dbTime = tEndQueries - tStartQueries;
    console.log(`[PERF] ClientsPage Initial DB Queries Promise.all took: ${dbTime.toFixed(2)}ms`);
  } catch (err) {
    console.error('[clients] DB query error in ClientsPage:', err);
    // Leave fallback empty data so the page renders and the client can see an empty state.
  }

  return (
    <main className="flex-1 flex flex-col overflow-y-auto bg-gray-50 p-4 md:p-10 pb-24 md:pb-10">
      <Suspense fallback={null}>
        <ClientsClientPage
          initialCompanies={JSON.parse(JSON.stringify(companies))}
          initialContacts={JSON.parse(JSON.stringify(contacts))}
          companiesCount={companiesCount}
          contactsCount={contactsCount}
          allCompanies={JSON.parse(JSON.stringify(allCompaniesMinimal))}
          salesReps={JSON.parse(JSON.stringify(salesReps))}
          businessTypes={JSON.parse(JSON.stringify(businessTypes))}
          provinces={provinces}
          currentPage={page}
          limit={limit}
          currentUser={user ? { id: user.id, fullName: user.fullName, role: user.role } : null}
        />
      </Suspense>
    </main>
  );
}
