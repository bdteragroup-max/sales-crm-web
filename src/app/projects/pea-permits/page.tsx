import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { decrypt } from '@/app/lib/session';
import prisma from '@/app/lib/db';
import Sidebar from '@/app/components/Sidebar';
import { getPeaPermitsDashboardData } from '@/app/actions/peaPermits';
import PeaPermitsDashboardClient from './PeaPermitsDashboardClient';

export const dynamic = 'force-dynamic';

export default async function PeaPermitsDashboardPage() {
  const session = (await cookies()).get('session')?.value;
  const payload = await decrypt(session);
  if (!payload?.userId) redirect('/');

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
  });
  if (!user || !user.isActive) redirect('/');

  const dashboardRes = await getPeaPermitsDashboardData();

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <Sidebar
        activeRoute="/projects/pea-permits"
        userFullName={user.fullName}
        userId={user.employeeId || user.id}
        userRole={user.role}
      />
      <main className="flex-1 overflow-hidden relative flex flex-col h-full bg-gray-50/50 pt-16 md:pt-0">
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          <PeaPermitsDashboardClient
            initialItems={dashboardRes.items || []}
            unstartedProjects={dashboardRes.unstartedProjects || []}
            canReviewAsAdmin={Boolean(dashboardRes.canReviewAsAdmin)}
            canViewAll={Boolean(dashboardRes.canViewAll)}
            currentUser={{
              id: user.id,
              fullName: user.fullName,
              role: user.role,
            }}
          />
        </div>
      </main>
    </div>
  );
}
