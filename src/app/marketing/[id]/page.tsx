import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { decrypt } from '@/app/lib/session'
import prisma from '@/app/lib/db'
import { getMarketingLeadById } from '@/app/actions/marketing'
import LeadDetailClient from './LeadDetailClient'

export const metadata = {
  title: 'รายละเอียด Lead | Marketing Leads CRM',
  description: 'หน้ารายละเอียดและติดตามสถานะลูกค้ามุ่งหวัง การส่งต่องานฝ่ายขาย และช่องทางโฆษณา'
}

export default async function MarketingLeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = await params;
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) {
    redirect('/')
  }

  const result = await getMarketingLeadById(resolvedParams.id)
  if (!result.success || !result.data) {
    redirect('/marketing')
  }

  const lead = result.data

  const dbUsers = await prisma.user.findMany({
    where: { 
      isActive: true,
    },
    select: { 
      id: true, 
      fullName: true,
      employeeId: true
    },
    orderBy: { fullName: 'asc' }
  })

  let salesReps: any[] = []
  if (dbUsers.length > 0) {
    const { teraDb } = await import('@/app/lib/teraDb')
    const employeeIds = dbUsers.map(u => u.employeeId).filter(Boolean) as string[]
    let hrEmployeeMap = new Map<string, string>()
    
    if (employeeIds.length > 0) {
      const hrEmployees = await teraDb.employees.findMany({
        where: { emp_id: { in: employeeIds }, is_active: true, resignation_date: null },
        select: { emp_id: true, nickname: true }
      })
      hrEmployeeMap = new Map(hrEmployees.map(e => [e.emp_id, e.nickname || '']))
    }

    salesReps = dbUsers.map(u => ({
      id: u.id,
      fullName: u.fullName,
      nickname: u.employeeId ? hrEmployeeMap.get(u.employeeId) || null : null
    }))
  }

  return (
    <main className="min-h-screen bg-[#F9FAFB]">
      <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full">
        <LeadDetailClient lead={lead} salesReps={salesReps} />
      </div>
    </main>
  )
}
