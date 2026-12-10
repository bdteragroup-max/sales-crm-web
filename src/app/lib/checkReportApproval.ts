import {
  isHeadOfSalesAndMarketing,
  isReadOnlyExecutive,
  isSuperUser,
  isSupervisorOrManager,
  normalizePersonName,
} from '@/app/lib/roleHelper';

export interface CheckReportUserContext {
  id?: string | null;
  fullName?: string | null;
  role?: string | null;
  position?: string | null;
}

export interface CheckReportApprovalTarget {
  approvedByName?: string | null;
  reportBy?: string | null;
  inspectorName?: string | null;
  approverId?: string | null;
  diodeMeasurement?: Record<string, unknown> | null;
}

/**
 * Strips any trailing role suffix in parentheses such as:
 * "นาย กันตภณ หินบุตร (Service Engineer MGR.)" -> "นาย กันตภณ หินบุตร"
 */
export function stripRoleSuffixFromSignerName(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSameSignerPerson(
  nameA?: string | null,
  nameB?: string | null
): boolean {
  const cleanA = normalizePersonName(stripRoleSuffixFromSignerName(nameA));
  const cleanB = normalizePersonName(stripRoleSuffixFromSignerName(nameB));
  if (!cleanA || !cleanB) return false;
  return cleanA === cleanB;
}

export function extractCheckReportApprovalMeta(report: any): {
  approvedByName: string | null;
  approvedDate: string | null;
  inspectorSignature: string | null;
  approverSignature: string | null;
  approverId: string | null;
} {
  const dm = (report?.diodeMeasurement as Record<string, any>) || {};
  return {
    approvedByName:
      report?.approvedByName || dm?.approvedByName || report?.reportBy || null,
    approvedDate: report?.approvedDate || dm?.approvedDate || null,
    inspectorSignature:
      report?.inspectorSignature || dm?.inspectorSignature || null,
    approverSignature:
      report?.approverSignature || dm?.approverSignature || null,
    approverId: report?.approverId || dm?.approverId || null,
  };
}

/**
 * Checks whether the current logged-in user is authorized to approve & sign
 * the Supervisor / Approver box (`ผู้ตรวจสอบ / หัวหน้างาน`) of a Check Report (CR),
 * matching the internal requisition (`/requisitions`) approval model:
 * - Designated approver selected on the CR (`approverId` or `approvedByName`)
 * - Service / Department Supervisor or Manager (`Service Engineer MGR.`, `ผู้จัดการ`, `หัวหน้า`, `Manager`, etc.)
 * - Super Admin, Executive, Head of Sales & Marketing
 *
 * Regular technicians who are NOT supervisors and NOT the designated approver cannot sign the supervisor slot.
 */
export function canUserApproveCheckReport(
  user?: CheckReportUserContext | null,
  report?: CheckReportApprovalTarget | null
): boolean {
  if (!user) return false;

  if (
    isSuperUser(user.role) ||
    isReadOnlyExecutive(user.role) ||
    isHeadOfSalesAndMarketing(user.role) ||
    isSupervisorOrManager(user.role, user.position)
  ) {
    return true;
  }

  // Also check service manager shorthand roles like "Service MGR" / "MGR."
  const roleLower = (user.role || '').toLowerCase();
  if (
    roleLower.includes('mgr') ||
    roleLower.includes('หัวหน้า') ||
    roleLower.includes('ผู้จัดการ') ||
    roleLower.includes('lead') ||
    roleLower.includes('supervisor')
  ) {
    return true;
  }

  if (!report) return false;

  const meta = extractCheckReportApprovalMeta(report);

  if (user.id && meta.approverId && user.id === meta.approverId) {
    return true;
  }

  // If the user was explicitly selected as the designated approver (and is not merely the fallback inspector)
  const designatedName =
    report.approvedByName ||
    (report.diodeMeasurement as Record<string, any> | null)?.approvedByName ||
    null;

  if (designatedName && isSameSignerPerson(user.fullName, designatedName)) {
    return true;
  }

  return false;
}
