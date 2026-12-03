/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

import prisma from '@/app/lib/db'
import { teraDb } from '@/app/lib/teraDb'
import { decrypt } from '@/app/lib/session'
import { cookies } from 'next/headers'
import { isSuperUser, isMarketingManager } from '@/app/lib/roleHelper'

export async function getStaffSchedules(preFetchedUser?: any) {
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) {
    return { success: false, error: 'Unauthorized' }
  }

  try {
    const user = preFetchedUser || await prisma.user.findUnique({
      where: { id: payload.userId }
    })

    if (!user) {
      return { success: false, error: 'User not found' }
    }

    let whereClause: any = { userId: user.id }
    const roleLower = (user.role || '').toLowerCase();
    const isSuperAdmin = isSuperUser(user.role);
    const isMarketingMgr = isMarketingManager(user.role);

    if (isSuperAdmin) {
      whereClause = {};
    } else if (isMarketingMgr) {
      // ผู้จัดการการตลาด: เห็นตารางนัดของเซลล์ทุกคนในบริษัท (รวมรายการเดิม/งานค้างของพนักงานที่พ้นสภาพแล้ว) และของตนเอง
      const salesUsers = await prisma.user.findMany({
        where: {
          OR: [
            { employeeSale: { isNot: null } },
            { role: { in: ['Sales Representative', 'Sales Manager', 'Business Development', 'BD Intern', 'ตัวแทนฝ่ายขาย', 'ผู้จัดการ', 'Marketing Manager', 'หัวหน้าฝ่ายขายและการตลาด'] } },
            { role: { contains: 'sale', mode: 'insensitive' } },
            { role: { contains: 'ขาย', mode: 'insensitive' } },
            { role: { contains: 'เซลส์', mode: 'insensitive' } },
            { role: { contains: 'เซลล์', mode: 'insensitive' } },
            { schedules: { some: {} } },
            { id: user.id },
          ],
          NOT: {
            OR: [
              { role: 'อื่นๆ' },
              { role: { contains: 'accounting', mode: 'insensitive' } },
              { role: { contains: 'บัญชี', mode: 'insensitive' } },
              { role: { contains: 'purchasing', mode: 'insensitive' } },
              { role: { contains: 'จัดซื้อ', mode: 'insensitive' } },
              { role: { contains: 'warehouse', mode: 'insensitive' } },
              { role: { contains: 'คลังสินค้า', mode: 'insensitive' } },
              { role: { contains: 'service', mode: 'insensitive' } },
              { role: { contains: 'บริการ', mode: 'insensitive' } },
            ]
          }
        },
        select: { id: true }
      });
      const targetUserIds = salesUsers.map(u => u.id);
      if (!targetUserIds.includes(user.id)) {
        targetUserIds.push(user.id);
      }
      whereClause = { userId: { in: targetUserIds } };
    } else if (['ผู้จัดการ', 'manager', 'sales manager'].includes(roleLower) || roleLower.includes('manager')) {
      const subordinates = await teraDb.employees.findMany({
        where: { supervisor_id: user.employeeId },
        select: { emp_id: true }
      });
      const subEmpIds = subordinates.map(s => s.emp_id);
      
      const targetUsers = await prisma.user.findMany({
        where: {
          employeeId: { in: subEmpIds },
        },
        select: { id: true }
      });
      const targetUserIds = targetUsers.map(u => u.id);
      targetUserIds.push(user.id);

      whereClause = { userId: { in: targetUserIds } }
    }

    const schedules = await prisma.schedule.findMany({
      where: whereClause,
      include: {
        user: {
          select: {
            fullName: true
          }
        },
        company: {
          select: {
            companyName: true,
            businessType: true
          }
        }
      },
      orderBy: {
        date: 'asc'
      }
    })

    return { success: true, data: schedules }
  } catch (error: any) {
    console.error('Error fetching schedules:', error)
    return { success: false, error: 'Failed to fetch schedules' }
  }
}

export async function createSchedule(data: { userId: string, title: string, description?: string, date: string, time?: string, status?: string }) {
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) {
    return { success: false, error: 'Unauthorized' }
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId }
    })

    if (!user) {
      return { success: false, error: 'User not found' }
    }

    const targetUserId = data.userId || user.id

    // If user is not manager, they can only create for themselves.
    // If user is manager, they can create for themselves or their subordinates.
    const roleLower = (user.role || '').toLowerCase();
    const isSuperAdmin = isSuperUser(user.role);
    const isMarketingMgr = isMarketingManager(user.role);
    const isManager = isSuperAdmin || isMarketingMgr || ['ผู้จัดการ', 'manager', 'sales manager', 'marketing manager', 'ผู้จัดการฝ่ายการตลาด', 'ผู้จัดการการตลาด', 'ผู้การจัดการตลาด'].includes(roleLower) || roleLower.includes('manager') || roleLower.includes('ผู้จัดการ');

    if (!isManager) {
      if (targetUserId !== user.id) {
        return { success: false, error: 'Access Denied. You can only create your own schedule.' }
      }
    } else if (!isSuperAdmin) {
      // Manager check: is targetUserId a subordinate, sales staff, or self?
      if (targetUserId !== user.id) {
        if (isMarketingMgr) {
          // Marketing Manager can assign schedule to any sales member or self
          const isValidTarget = await prisma.user.findFirst({
            where: {
              id: targetUserId,
              isActive: true,
              OR: [
                { employeeSale: { isNot: null } },
                { role: { in: ['Sales Representative', 'Sales Manager', 'Business Development', 'BD Intern', 'ตัวแทนฝ่ายขาย', 'ผู้จัดการ', 'Marketing Manager', 'หัวหน้าฝ่ายขายและการตลาด'] } },
                { role: { contains: 'sale', mode: 'insensitive' } },
                { role: { contains: 'ขาย', mode: 'insensitive' } },
                { id: user.id }
              ]
            }
          });
          if (!isValidTarget) {
            return { success: false, error: 'Access Denied. You can only create schedules for sales staff.' }
          }
        } else {
          // Fetch subordinates from TERA_db to verify
          const subordinates = await teraDb.employees.findMany({
            where: { supervisor_id: user.employeeId, is_active: true, resignation_date: null },
            select: { emp_id: true }
          });
          const subEmpIds = subordinates.map(s => s.emp_id);
          
          const subordinate = await prisma.user.findFirst({
            where: {
              id: targetUserId,
              employeeId: { in: subEmpIds },
              isActive: true,
            }
          })
          if (!subordinate) {
            return { success: false, error: 'Access Denied. You can only create schedules for your subordinates.' }
          }
        }
      }
    }

    // Combine date and time
    let scheduleDate = new Date(data.date)
    if (data.time) {
      scheduleDate = new Date(`${data.date}T${data.time}:00+07:00`)
    }

    // Find or create company if companyName is provided
    let companyId = null
    const companyName = (data as any).companyName
    if (companyName) {
      let company = await prisma.company.findFirst({
        where: { companyName }
      })

      if (!company) {
        // Create basic company info
        company = await prisma.company.create({
          data: {
            companyName,
            taxId: (data as any).taxId,
            address: (data as any).address,
            subDistrict: (data as any).subDistrict,
            district: (data as any).district,
            province: (data as any).province,
            postalCode: (data as any).postalCode,
            businessType: (data as any).businessType,
            assignedUserId: targetUserId,
          }
        })
      }
      companyId = company.id
    }

    const schedule = await prisma.schedule.create({
      data: {
        userId: targetUserId,
        companyId,
        title: data.title,
        description: data.description,
        date: scheduleDate,
        status: data.status || 'Planned'
      },
      include: {
        company: true
      }
    })

    return { success: true, data: schedule }
  } catch (error: any) {
    console.error('Error creating schedule:', error)
    return { success: false, error: 'Failed to create schedule' }
  }
}
export async function updateSchedule(id: string, data: { 
  title?: string, 
  description?: string, 
  date?: string, 
  time?: string, 
  status?: string,
  presentationStatus?: string,
  quotationNumber?: string,
  poNumber?: string,
  invoiceNumber?: string,
  notes?: string,
  visitReport?: string
}) {
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) {
    return { success: false, error: 'Unauthorized' }
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId }
    })

    if (!user) {
      return { success: false, error: 'User not found' }
    }

    const schedule = await prisma.schedule.findUnique({
      where: { id }
    })

    if (!schedule) {
      return { success: false, error: 'Schedule not found' }
    }

    // Access check: self, manager, or marketing manager
    const roleLower = (user.role || '').toLowerCase();
    const isSuperAdmin = isSuperUser(user.role);
    const isMarketingMgr = isMarketingManager(user.role);
    const isManager = isSuperAdmin || isMarketingMgr || ['ผู้จัดการ', 'manager', 'sales manager', 'marketing manager', 'ผู้จัดการฝ่ายการตลาด', 'ผู้จัดการการตลาด', 'ผู้การจัดการตลาด'].includes(roleLower) || roleLower.includes('manager') || roleLower.includes('ผู้จัดการ');

    if (!isManager && schedule.userId !== user.id) {
      return { success: false, error: 'Access Denied.' }
    }

    // Combine date and time if provided
    let scheduleDate = schedule.date
    if (data.date) {
      if (data.time) {
        scheduleDate = new Date(`${data.date}T${data.time}:00+07:00`)
      } else {
        // Keep old time but change date
        const oldTimeStr = schedule.date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
        scheduleDate = new Date(`${data.date}T${oldTimeStr}:00+07:00`)
      }
    } else if (data.time) {
      // Keep old date but change time
      const oldDateStr = schedule.date.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
      scheduleDate = new Date(`${oldDateStr}T${data.time}:00+07:00`)
    }

    // Find or create company if companyName is provided
    let companyId = schedule.companyId
    const companyName = (data as any).companyName
    if (companyName) {
      let company = await prisma.company.findFirst({
        where: { companyName }
      })

      if (!company) {
        company = await prisma.company.create({
          data: {
            companyName,
            taxId: (data as any).taxId,
            address: (data as any).address,
            subDistrict: (data as any).subDistrict,
            district: (data as any).district,
            province: (data as any).province,
            postalCode: (data as any).postalCode,
            businessType: (data as any).businessType,
            assignedUserId: schedule.userId,
          }
        })
      }
      companyId = company.id
    }

    const updated = await prisma.schedule.update({
      where: { id },
      data: {
        ...(data.title !== undefined        ? { title: data.title }                        : {}),
        ...(data.description !== undefined  ? { description: data.description }            : {}),
        ...(scheduleDate !== schedule.date  ? { date: scheduleDate }                       : {}),
        ...(data.status !== undefined       ? { status: data.status }                      : {}),
        ...(companyId !== undefined         ? { companyId }                                : {}),
        ...(data.presentationStatus !== undefined ? { presentationStatus: data.presentationStatus } : {}),
        ...(data.quotationNumber !== undefined    ? { quotationNumber: data.quotationNumber }       : {}),
        ...(data.poNumber !== undefined           ? { poNumber: data.poNumber }                     : {}),
        ...(data.invoiceNumber !== undefined      ? { invoiceNumber: data.invoiceNumber }           : {}),
        ...(data.notes !== undefined              ? { notes: data.notes }                           : {}),
        ...(data.visitReport !== undefined        ? { visitReport: data.visitReport }               : {}),
      },
      include: {
        company: true
      }
    })


    return { success: true, data: updated }
  } catch (error: any) {
    console.error('Error updating schedule:', error)
    return { success: false, error: 'Failed to update schedule' }
  }
}

export async function deleteSchedule(id: string) {
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) {
    return { success: false, error: 'Unauthorized' }
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId }
    })

    if (!user) {
      return { success: false, error: 'User not found' }
    }

    const schedule = await prisma.schedule.findUnique({
      where: { id }
    })

    if (!schedule) {
      return { success: false, error: 'Schedule not found' }
    }

    const roleLower = (user.role || '').toLowerCase();
    const isSuperAdmin = isSuperUser(user.role);
    const isMarketingMgr = isMarketingManager(user.role);
    const isManager = isSuperAdmin || isMarketingMgr || ['ผู้จัดการ', 'manager', 'sales manager', 'marketing manager', 'ผู้จัดการฝ่ายการตลาด', 'ผู้จัดการการตลาด', 'ผู้การจัดการตลาด'].includes(roleLower) || roleLower.includes('manager') || roleLower.includes('ผู้จัดการ');

    if (!isManager && schedule.userId !== user.id) {
      return { success: false, error: 'Access Denied.' }
    }

    await prisma.schedule.delete({
      where: { id }
    })

    return { success: true }
  } catch (error: any) {
    console.error('Error deleting schedule:', error)
    return { success: false, error: 'Failed to delete schedule' }
  }
}
