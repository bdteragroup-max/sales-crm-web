export const dynamic = 'force-dynamic';

import { getUser } from '@/app/lib/dal';
import ReportsClientPage from './ReportsClientPage';
import { redirect } from 'next/navigation';

export const metadata = {
  title: 'BD Analytics Dashboard - แดชบอร์ดรายงานและสถิติแผนกพัฒนาธุรกิจ',
};

export default async function BDReportsPage() {
  const user = await getUser();
  if (!user) {
    redirect('/api/auth/logout');
  }

  return (
    <ReportsClientPage
      currentUserId={user.id}
      canViewTeam={true}
    />
  );
}
