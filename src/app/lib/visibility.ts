import { Prisma } from '@/generated/client';
import { isHeadOfSalesAndMarketing, isMarketingManager } from '@/app/lib/roleHelper';

export type UserContext = {
  id: string;
  role: string;
  departmentId?: string;
  employeeId?: string;
  employeeSale?: {
    department?: string | null;
    branch?: string | null;
  } | null;
};

/**
 * Returns the Prisma `where` clause for the Company model based on the user's role.
 * 
 * Rules:
 * - Admin / MD: See all companies
 * - Manager / Team Leader: See companies assigned to anyone in their department or branch
 * - Salesperson (or others): See only companies assigned to themselves or unassigned
 */
export function getCompanyWhereClause(user: UserContext): Prisma.CompanyWhereInput {
  if (!user || !user.role) {
    // Fallback for unauthenticated or malformed users
    return { assignedUserId: 'none' };
  }

  const roleStr = user.role.toLowerCase();

  // 1. Admins, MDs, Executives, and Head of Sales & Marketing / Marketing Managers see everything
  const isAdminOrMD =
    roleStr.includes('admin') ||
    roleStr.includes('md') ||
    roleStr.includes('managing director') ||
    roleStr === 'executive' ||
    roleStr === 'ผู้บริหาร' ||
    isHeadOfSalesAndMarketing(user.role) ||
    isMarketingManager(user.role);
  if (isAdminOrMD) {
    return {};
  }

  // 2. Managers see everything in their department and branch
  const isManager = roleStr.includes('manager') || roleStr.includes('ผู้จัดการ') || roleStr === 'md' || roleStr.includes('หัวหน้า');
  if (isManager) {
    const userDept = user.employeeSale?.department || '';
    const userBranch = user.employeeSale?.branch || '';
    
    if (userDept || userBranch) {
      const orConditions: any[] = [
        { assignedUserId: user.id }, // Directly assigned to them
        { assignedUserId: null } // Unassigned companies are visible to everyone
      ];

      if (userDept) {
        orConditions.push({
          assignedUser: {
            employeeSale: {
              department: userDept
            }
          }
        });
      }

      if (userBranch) {
        orConditions.push({
          assignedUser: {
            employeeSale: {
              branch: userBranch
            }
          }
        });
        orConditions.push({
          quotations: {
            some: {
              salesperson: {
                employeeSale: {
                  branch: userBranch
                }
              }
            }
          }
        });
      }

      return { OR: orConditions };
    } else {
       // HQ / Central managers without branch/dept restriction see all companies
       return {};
    }
  }

  // 3. Everyone else sees companies assigned to them, unassigned companies,
  // or companies where they are the responsible salesperson on a quotation/deal
  return {
    OR: [
      { assignedUserId: user.id },
      { assignedUserId: null },
      { quotations: { some: { salespersonId: user.id } } },
    ]
  };
}
