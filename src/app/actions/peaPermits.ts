'use server';

import prisma from '@/app/lib/db';
import { getUser } from '@/app/lib/dal';
import { revalidatePath } from 'next/cache';
import {
  UTILITY_AUTHORITY_META,
  WORKFLOW_STATUS_OPTIONS,
  canReviewPeaPermitAsAdmin,
  canViewAllPeaPermitsRole,
  computePeaPermitProgress,
  isProjectAdminUserRole,
  isWorkflowStatusRequiringEngineerDocs,
  normalizeDocChecklist,
  normalizePoaData,
  normalizeSelfCertData,
  validateEngineerLicenseAttachments,
  type CustomerDocChecklistItem,
  type PeaPermitPresetRecord,
  type PeaPermitWorkflowStatus,
  type PermitApplicantType,
  type PermitSubmissionLogEntry,
  type PowerOfAttorneyData,
  type ProjectContextForPermit,
  type ProjectPeaPermitRecord,
  type SelfCertificationData,
  type SignaturePrintMode,
  type UtilityAuthority,
} from '@/app/lib/peaPermitConfig';
import {
  buildUnsavedDefaultPermitRecord,
  dbCountPendingAdminPeaPermits,
  dbDeletePeaPermitPreset,
  dbGetPeaPermitByProjectId,
  dbListAllPeaPermits,
  dbListPeaPermitPresets,
  dbSavePeaPermitPreset,
  dbUpsertPeaPermit,
  mapRawPeaPermitRow,
} from '@/app/lib/peaPermitDb';

export interface SavePeaPermitInput {
  companyCode?: string;
  authority: UtilityAuthority;
  applicantType: PermitApplicantType;
  workflowStatus: PeaPermitWorkflowStatus;
  signatureMode: SignaturePrintMode;
  ppimRequestNo?: string;
  caNumber?: string;
  pvCapacityKwp?: string;
  inverterCapacityKw?: string;
  submissionDate?: string | null;
  approvalDate?: string | null;
  internalRemark?: string;
  docChecklist: CustomerDocChecklistItem[];
  poaData: PowerOfAttorneyData;
  selfCertData: SelfCertificationData;
}

export interface PeaPermitDashboardItem {
  permit: ProjectPeaPermitRecord;
  isSavedInDb: boolean;
  project: {
    id: string;
    projectNumber: string;
    name: string;
    clientName: string;
    siteAddress: string;
    province: string;
    projectCategory: string;
    status: string;
    jobNumber: string;
    sellerName: string;
    managerName: string;
  };
  progress: ReturnType<typeof computePeaPermitProgress>;
}

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Ignore outside request context
  }
}

function parseOptionalDate(val?: string | null): Date | null {
  const clean = (val || '').trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const d = new Date(`${clean}T09:00:00+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(clean);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function fetchProjectContext(projectId: string): Promise<
  (ProjectContextForPermit & {
    members?: { userId: string; role: string }[];
  }) | null
> {
  const proj = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      projectNumber: true,
      name: true,
      clientName: true,
      siteAddress: true,
      province: true,
      district: true,
      jbNumber: true,
      contractSignatory: true,
      startDate: true,
      deliveryDate: true,
      checklistImages: true,
      customerSignUrl: true,
      supervisorSignUrl: true,
      members: {
        select: {
          userId: true,
          role: true,
        },
      },
      job: {
        select: {
          jobNumber: true,
          companyCode: true,
          customerName: true,
          quotation: {
            select: {
              contact: {
                select: {
                  mobilePhone: true,
                  email: true,
                },
              },
              company: {
                select: {
                  companyName: true,
                  taxId: true,
                  address: true,
                  subDistrict: true,
                  district: true,
                  province: true,
                  postalCode: true,
                },
              },
              siteSurvey: {
                select: {
                  latitude: true,
                  longitude: true,
                  coordinatorPhone: true,
                  projectLocation: true,
                },
              },
            },
          },
        },
      },
    },
  });

  return proj;
}

export async function getProjectPeaPermitBundle(projectId: string): Promise<{
  success: boolean;
  error?: string;
  record?: ProjectPeaPermitRecord;
  isSavedInDb?: boolean;
  presets?: PeaPermitPresetRecord[];
  canReviewAsAdmin?: boolean;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' };

    const project = await fetchProjectContext(projectId);
    if (!project) return { success: false, error: 'ไม่พบข้อมูลโครงการ' };

    const [existing, presets] = await Promise.all([
      dbGetPeaPermitByProjectId(projectId, project),
      dbListPeaPermitPresets(),
    ]);

    const isProjectMemberAdmin = Boolean(
      project.members?.some((m) => m.userId === user.id && m.role === 'admin')
    );

    const record = existing || buildUnsavedDefaultPermitRecord(project);

    return {
      success: true,
      record,
      isSavedInDb: Boolean(existing),
      presets,
      canReviewAsAdmin: canReviewPeaPermitAsAdmin(user.role, isProjectMemberAdmin),
    };
  } catch (err: unknown) {
    console.error('[getProjectPeaPermitBundle] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลขออนุญาตการไฟฟ้าได้',
    };
  }
}

export async function saveProjectPeaPermit(
  projectId: string,
  input: SavePeaPermitInput
): Promise<{
  success: boolean;
  error?: string;
  record?: ProjectPeaPermitRecord;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบก่อนบันทึก' };

    const project = await fetchProjectContext(projectId);
    if (!project) return { success: false, error: 'ไม่พบข้อมูลโครงการ' };

    const existing = await dbGetPeaPermitByProjectId(projectId, project);

    const authority: UtilityAuthority = input.authority === 'MEA' ? 'MEA' : 'PEA';
    const applicantType: PermitApplicantType =
      input.applicantType === 'GOVERNMENT' ||
      input.applicantType === 'COMPANY' ||
      input.applicantType === 'INDIVIDUAL'
        ? input.applicantType
        : 'COMPANY';

    const docChecklist = normalizeDocChecklist(input.docChecklist, applicantType, authority);
    const poaData = normalizePoaData(input.poaData, project);
    const selfCertData = normalizeSelfCertData(input.selfCertData, project);

    const nextWorkflowStatus = input.workflowStatus || 'COLLECTING_DOCS';
    if (isWorkflowStatusRequiringEngineerDocs(nextWorkflowStatus)) {
      const engCheck = validateEngineerLicenseAttachments(selfCertData);
      if (!engCheck.isComplete) {
        return {
          success: false,
          error:
            engCheck.errorMessage ||
            'กรุณาแนบสำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองสภาวิศวกรให้ครบทั้ง 2 รายการก่อนเปลี่ยนสถานะ',
        };
      }
    }

    const ppimRequestNo = (input.ppimRequestNo ?? selfCertData.ppimRequestNo ?? '').trim();
    const caNumber = (input.caNumber ?? selfCertData.caNumber ?? '').trim();
    const pvCapacityKwp = (input.pvCapacityKwp ?? selfCertData.pvCapacityKwp ?? '').trim();
    const inverterCapacityKw = (
      input.inverterCapacityKw ??
      selfCertData.inverterCapacityKw ??
      ''
    ).trim();

    selfCertData.ppimRequestNo = ppimRequestNo;
    selfCertData.caNumber = caNumber;
    selfCertData.pvCapacityKwp = pvCapacityKwp;
    selfCertData.inverterCapacityKw = inverterCapacityKw;

    const saved = await dbUpsertPeaPermit(
      {
        projectId,
        companyCode: input.companyCode || project.job?.companyCode || existing?.companyCode || 'TE',
        authority,
        applicantType,
        workflowStatus: input.workflowStatus || 'COLLECTING_DOCS',
        signatureMode: input.signatureMode || 'EMBED_ALL',
        ppimRequestNo,
        caNumber,
        pvCapacityKwp,
        inverterCapacityKw,
        submissionDate: parseOptionalDate(input.submissionDate),
        approvalDate: parseOptionalDate(input.approvalDate),
        internalRemark: (input.internalRemark || '').trim(),
        docChecklist,
        poaData,
        selfCertData,
        pendingAdminReview: existing?.pendingAdminReview ?? false,
        lastSubmittedById: existing?.lastSubmittedById ?? null,
        lastSubmittedByName: existing?.lastSubmittedByName ?? null,
        lastSubmittedByRole: existing?.lastSubmittedByRole ?? null,
        lastSubmittedAt: parseOptionalDate(existing?.lastSubmittedAt),
        lastSubmissionNote: existing?.lastSubmissionNote ?? null,
        adminReviewedByName: existing?.adminReviewedByName ?? null,
        adminReviewedAt: parseOptionalDate(existing?.adminReviewedAt),
        submissionHistory: existing?.submissionHistory ?? [],
        updatedById: user.id,
        updatedByName: user.fullName,
      },
      project
    );

    safeRevalidate(`/projects/${projectId}`);
    safeRevalidate('/projects/pea-permits');

    return { success: true, record: saved };
  } catch (err: unknown) {
    console.error('[saveProjectPeaPermit] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'บันทึกข้อมูลไม่สำเร็จ',
    };
  }
}

export async function submitPeaPermitSummaryToProjectAdmin(
  projectId: string,
  input: SavePeaPermitInput,
  submissionNote?: string
): Promise<{
  success: boolean;
  error?: string;
  record?: ProjectPeaPermitRecord;
  notifiedCount?: number;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบก่อนส่งสรุป' };

    const project = await fetchProjectContext(projectId);
    if (!project) return { success: false, error: 'ไม่พบข้อมูลโครงการ' };

    const existing = await dbGetPeaPermitByProjectId(projectId, project);

    const authority: UtilityAuthority = input.authority === 'MEA' ? 'MEA' : 'PEA';
    const applicantType: PermitApplicantType =
      input.applicantType === 'GOVERNMENT' ||
      input.applicantType === 'COMPANY' ||
      input.applicantType === 'INDIVIDUAL'
        ? input.applicantType
        : 'COMPANY';

    const docChecklist = normalizeDocChecklist(input.docChecklist, applicantType, authority);
    const poaData = normalizePoaData(input.poaData, project);
    const selfCertData = normalizeSelfCertData(input.selfCertData, project);

    const engCheck = validateEngineerLicenseAttachments(selfCertData);
    if (!engCheck.isComplete) {
      return {
        success: false,
        error:
          engCheck.errorMessage ||
          'กรุณาแนบสำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองสภาวิศวกรให้ครบทั้ง 2 รายการก่อนส่งสรุปให้แอดมินโปรเจค',
      };
    }

    const ppimRequestNo = (input.ppimRequestNo ?? selfCertData.ppimRequestNo ?? '').trim();
    const caNumber = (input.caNumber ?? selfCertData.caNumber ?? '').trim();
    const pvCapacityKwp = (input.pvCapacityKwp ?? selfCertData.pvCapacityKwp ?? '').trim();
    const inverterCapacityKw = (
      input.inverterCapacityKw ??
      selfCertData.inverterCapacityKw ??
      ''
    ).trim();

    selfCertData.ppimRequestNo = ppimRequestNo;
    selfCertData.caNumber = caNumber;
    selfCertData.pvCapacityKwp = pvCapacityKwp;
    selfCertData.inverterCapacityKw = inverterCapacityKw;

    const progress = computePeaPermitProgress(
      { docChecklist, selfCertData },
      project.checklistImages
    );

    const cleanNote = (submissionNote || '').trim();
    const now = new Date();
    const logEntry: PermitSubmissionLogEntry = {
      submittedAt: now.toISOString(),
      submittedById: user.id,
      submittedByName: user.fullName,
      submittedByRole: user.role || '-',
      note: cleanNote,
      workflowStatus: input.workflowStatus || 'COLLECTING_DOCS',
      docsReceivedCount: progress.docsReceivedCount,
      docsTotalCount: progress.docsTotalCount,
      photoSectionsReady: progress.photoSectionsReady,
    };

    const nextHistory = [logEntry, ...(existing?.submissionHistory || [])].slice(0, 30);

    const saved = await dbUpsertPeaPermit(
      {
        projectId,
        companyCode: input.companyCode || project.job?.companyCode || existing?.companyCode || 'TE',
        authority,
        applicantType,
        workflowStatus: input.workflowStatus || 'COLLECTING_DOCS',
        signatureMode: input.signatureMode || 'EMBED_ALL',
        ppimRequestNo,
        caNumber,
        pvCapacityKwp,
        inverterCapacityKw,
        submissionDate: parseOptionalDate(input.submissionDate),
        approvalDate: parseOptionalDate(input.approvalDate),
        internalRemark: (input.internalRemark || '').trim(),
        docChecklist,
        poaData,
        selfCertData,
        pendingAdminReview: true,
        lastSubmittedById: user.id,
        lastSubmittedByName: user.fullName,
        lastSubmittedByRole: user.role || '-',
        lastSubmittedAt: now,
        lastSubmissionNote: cleanNote || null,
        adminReviewedByName: null,
        adminReviewedAt: null,
        submissionHistory: nextHistory,
        updatedById: user.id,
        updatedByName: user.fullName,
      },
      project
    );

    // Notify all active Project Admin users (+ project members with role === 'admin')
    let notifiedCount = 0;
    try {
      const activeUsers = await prisma.user.findMany({
        where: { isActive: true },
        select: { id: true, role: true },
      });

      const projectMemberAdminIds = new Set(
        (project.members || [])
          .filter((m) => m.role === 'admin')
          .map((m) => m.userId)
      );

      let recipientIds = activeUsers
        .filter((u) => isProjectAdminUserRole(u.role) || projectMemberAdminIds.has(u.id))
        .map((u) => u.id);

      // Fallback to project department staff if no explicit Project Admin role exists
      if (recipientIds.length === 0) {
        recipientIds = activeUsers
          .filter((u) => {
            const r = (u.role || '').toLowerCase();
            return r.includes('project') || r.includes('โปรเจค') || r.includes('โครงการ');
          })
          .map((u) => u.id);
      }

      // Deduplicate and avoid self-notification unless they are testing alone
      const uniqueTargets = Array.from(new Set(recipientIds)).filter((id) => id !== user.id);
      const finalRecipientIds = uniqueTargets.length > 0 ? uniqueTargets : Array.from(new Set(recipientIds));

      if (finalRecipientIds.length > 0) {
        const authMeta = UTILITY_AUTHORITY_META[authority];
        const statusMeta = WORKFLOW_STATUS_OPTIONS.find(
          (s) => s.value === saved.workflowStatus
        );
        const custLabel =
          project.clientName || project.job?.customerName || selfCertData.electricityUserName || '-';

        const summaryMsg = [
          `${user.fullName} (${user.role || 'ผู้ใช้งาน'}) ส่งอัปเดตเอกสารขออนุญาต ${authMeta.shortNameTh}`,
          `ลูกค้า: ${custLabel}`,
          `เอกสารลูกค้า: ${progress.docsReceivedCount}/${progress.docsTotalCount}`,
          `รูปถ่ายแนบ: ${progress.photoSectionsReady}/${progress.photoSectionsTotal} หมวด`,
          `ใบ กว. + สภาวิศวกร: ${progress.engineerDocsAttachedCount}/${progress.engineerDocsRequiredCount} ฉบับ`,
          statusMeta ? `สถานะ: ${statusMeta.shortLabel}` : '',
          ppimRequestNo ? `${authMeta.portalName}: ${ppimRequestNo}` : '',
          cleanNote ? `หมายเหตุ: ${cleanNote}` : '',
        ]
          .filter(Boolean)
          .join(' • ');

        await prisma.notification.createMany({
          data: finalRecipientIds.map((targetUserId) => ({
            userId: targetUserId,
            type: 'PEA_PERMIT_SUMMARY',
            title: `แจ้งสรุปขออนุญาตการไฟฟ้า (${authMeta.shortNameTh}) — ${
              project.projectNumber || project.name || 'โครงการ'
            }`,
            message: summaryMsg,
            linkUrl: `/projects/${projectId}?tab=pea_permit`,
          })),
        });
        notifiedCount = finalRecipientIds.length;
      }
    } catch (notifyErr) {
      console.warn('[submitPeaPermitSummaryToProjectAdmin] Notification error:', notifyErr);
    }

    safeRevalidate(`/projects/${projectId}`);
    safeRevalidate('/projects/pea-permits');

    return { success: true, record: saved, notifiedCount };
  } catch (err: unknown) {
    console.error('[submitPeaPermitSummaryToProjectAdmin] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ส่งสรุปไปยังแอดมินโปรเจคไม่สำเร็จ',
    };
  }
}

export async function acknowledgePeaPermitAdminReview(projectId: string): Promise<{
  success: boolean;
  error?: string;
  record?: ProjectPeaPermitRecord;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบ' };

    const project = await fetchProjectContext(projectId);
    if (!project) return { success: false, error: 'ไม่พบข้อมูลโครงการ' };

    const isProjectMemberAdmin = Boolean(
      project.members?.some((m) => m.userId === user.id && m.role === 'admin')
    );

    if (!canReviewPeaPermitAsAdmin(user.role, isProjectMemberAdmin)) {
      return {
        success: false,
        error: 'เฉพาะแอดมินโปรเจค หรือผู้จัดการโครงการเท่านั้นที่กดตรวจรับสรุปได้',
      };
    }

    const existing = await dbGetPeaPermitByProjectId(projectId, project);
    if (!existing) {
      return { success: false, error: 'ยังไม่มีข้อมูลการยื่นขออนุญาตของโครงการนี้' };
    }

    const saved = await dbUpsertPeaPermit(
      {
        projectId,
        companyCode: existing.companyCode,
        authority: existing.authority,
        applicantType: existing.applicantType,
        workflowStatus: existing.workflowStatus,
        signatureMode: existing.signatureMode,
        ppimRequestNo: existing.ppimRequestNo,
        caNumber: existing.caNumber,
        pvCapacityKwp: existing.pvCapacityKwp,
        inverterCapacityKw: existing.inverterCapacityKw,
        submissionDate: parseOptionalDate(existing.submissionDate),
        approvalDate: parseOptionalDate(existing.approvalDate),
        internalRemark: existing.internalRemark,
        docChecklist: existing.docChecklist,
        poaData: existing.poaData,
        selfCertData: existing.selfCertData,
        pendingAdminReview: false,
        lastSubmittedById: existing.lastSubmittedById,
        lastSubmittedByName: existing.lastSubmittedByName,
        lastSubmittedByRole: existing.lastSubmittedByRole,
        lastSubmittedAt: parseOptionalDate(existing.lastSubmittedAt),
        lastSubmissionNote: existing.lastSubmissionNote,
        adminReviewedByName: user.fullName,
        adminReviewedAt: new Date(),
        submissionHistory: existing.submissionHistory,
        updatedById: user.id,
        updatedByName: user.fullName,
      },
      project
    );

    // Notify submitter that Project Admin acknowledged their summary
    if (existing.lastSubmittedById && existing.lastSubmittedById !== user.id) {
      try {
        await prisma.notification.create({
          data: {
            userId: existing.lastSubmittedById,
            type: 'PEA_PERMIT_REVIEWED',
            title: `แอดมินโปรเจครับทราบข้อมูลขออนุญาตการไฟฟ้า (${
              project.projectNumber || 'โครงการ'
            })`,
            message: `${user.fullName} ตรวจรับสรุปเอกสารขออนุญาตของโครงการ "${
              project.name || '-'
            }" เรียบร้อยแล้ว`,
            linkUrl: `/projects/${projectId}?tab=pea_permit`,
          },
        });
      } catch {
        // Ignore non-fatal notification error
      }
    }

    safeRevalidate(`/projects/${projectId}`);
    safeRevalidate('/projects/pea-permits');

    return { success: true, record: saved };
  } catch (err: unknown) {
    console.error('[acknowledgePeaPermitAdminReview] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสถานะตรวจรับได้',
    };
  }
}

export async function savePeaPermitPresetAction(input: {
  id?: string;
  presetType: 'ATTORNEY' | 'ENGINEER';
  label: string;
  payload: Record<string, unknown>;
}): Promise<{
  success: boolean;
  error?: string;
  preset?: PeaPermitPresetRecord;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบ' };
    if (!input.label || !input.label.trim()) {
      return { success: false, error: 'กรุณาระบุชื่อโปรไฟล์ที่ต้องการบันทึก' };
    }
    const preset = await dbSavePeaPermitPreset(input);
    return { success: true, preset };
  } catch (err: unknown) {
    console.error('[savePeaPermitPresetAction] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'บันทึกโปรไฟล์ไม่สำเร็จ',
    };
  }
}

export async function deletePeaPermitPresetAction(id: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบ' };
    await dbDeletePeaPermitPreset(id);
    return { success: true };
  } catch (err: unknown) {
    console.error('[deletePeaPermitPresetAction] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ลบโปรไฟล์ไม่สำเร็จ',
    };
  }
}

export async function getPendingPeaPermitAdminCountAction(): Promise<number> {
  try {
    const user = await getUser();
    if (!user) return 0;
    if (!canReviewPeaPermitAsAdmin(user.role, false)) return 0;
    return await dbCountPendingAdminPeaPermits();
  } catch {
    return 0;
  }
}

export async function getPeaPermitsDashboardData(): Promise<{
  success: boolean;
  error?: string;
  items?: PeaPermitDashboardItem[];
  unstartedProjects?: {
    id: string;
    projectNumber: string;
    name: string;
    clientName: string;
    province: string;
    projectCategory: string;
    jobNumber: string;
  }[];
  canReviewAsAdmin?: boolean;
  canViewAll?: boolean;
}> {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบ' };

    const canViewAll = canViewAllPeaPermitsRole(user.role);

    const [rawPermits, allProjects] = await Promise.all([
      dbListAllPeaPermits(),
      prisma.project.findMany({
        select: {
          id: true,
          projectNumber: true,
          name: true,
          clientName: true,
          siteAddress: true,
          province: true,
          district: true,
          projectCategory: true,
          status: true,
          jbNumber: true,
          managerId: true,
          contractSignatory: true,
          startDate: true,
          deliveryDate: true,
          checklistImages: true,
          customerSignUrl: true,
          supervisorSignUrl: true,
          manager: {
            select: { fullName: true },
          },
          members: {
            select: { userId: true },
          },
          technicianTasks: {
            select: { technicianIds: true },
          },
          job: {
            select: {
              jobNumber: true,
              companyCode: true,
              customerName: true,
              sellerName: true,
              quotation: {
                select: {
                  salespersonId: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const isUserAssignedToProject = (proj: (typeof allProjects)[number]): boolean => {
      if (proj.managerId === user.id) return true;
      if (proj.members?.some((m) => m.userId === user.id)) return true;
      if (proj.technicianTasks?.some((t) => Array.isArray(t.technicianIds) && t.technicianIds.includes(user.id))) return true;
      if (proj.job?.quotation?.salespersonId === user.id) return true;
      return false;
    };

    const projectMap = new Map(allProjects.map((p) => [p.id, p]));
    const startedProjectIds = new Set<string>();
    const items: PeaPermitDashboardItem[] = [];

    // 1. Saved permit records first
    for (const raw of rawPermits) {
      const proj = projectMap.get(raw.project_id);
      if (!proj) continue;
      startedProjectIds.add(proj.id);

      const permit = mapRawPeaPermitRow(raw, proj);
      const isUserContributor =
        permit.lastSubmittedById === user.id ||
        permit.updatedById === user.id ||
        permit.submissionHistory.some((h) => h.submittedById === user.id);

      // Non-Project-Admin roles ONLY see records they contributed to or projects assigned to them
      if (!canViewAll && !isUserContributor && !isUserAssignedToProject(proj)) {
        continue;
      }

      const progress = computePeaPermitProgress(permit, proj.checklistImages);

      items.push({
        permit,
        isSavedInDb: true,
        project: {
          id: proj.id,
          projectNumber: proj.projectNumber,
          name: proj.name,
          clientName:
            proj.clientName ||
            proj.job?.customerName ||
            permit.selfCertData.electricityUserName ||
            '-',
          siteAddress: proj.siteAddress || permit.selfCertData.installationAddress || '-',
          province: proj.province || '-',
          projectCategory: proj.projectCategory || '-',
          status: proj.status || 'Planning',
          jobNumber: proj.job?.jobNumber || proj.jbNumber || '-',
          sellerName: proj.job?.sellerName || '-',
          managerName: proj.manager?.fullName || '-',
        },
        progress,
      });
    }

    // 2. Unstarted Solar Roof projects:
    //    - Full Project Admin (`canViewAll`): sees ALL active Solar projects automatically.
    //    - Other roles: ONLY sees active Solar projects explicitly assigned to them (`isUserAssignedToProject`).
    const unstartedProjects: {
      id: string;
      projectNumber: string;
      name: string;
      clientName: string;
      province: string;
      projectCategory: string;
      jobNumber: string;
    }[] = [];

    for (const proj of allProjects) {
      if (startedProjectIds.has(proj.id)) {
        // Still allow another role to search by PJ/JB code in the picker if they need to submit info to Project Admin
        if (!canViewAll && !items.some((it) => it.project.id === proj.id)) {
          unstartedProjects.push({
            id: proj.id,
            projectNumber: proj.projectNumber,
            name: proj.name,
            clientName: proj.clientName || proj.job?.customerName || '-',
            province: proj.province || '-',
            projectCategory: proj.projectCategory || '-',
            jobNumber: proj.job?.jobNumber || proj.jbNumber || '-',
          });
        }
        continue;
      }

      const catLower = (proj.projectCategory || '').toLowerCase();
      const nameLower = (proj.name || '').toLowerCase();
      const isSolarRoof =
        catLower === 'solar roof' ||
        catLower === 'solar' ||
        nameLower.includes('solar') ||
        nameLower.includes('โซลาร์') ||
        nameLower.includes('แสงอาทิตย์');

      const shouldAutoListInTable =
        isSolarRoof &&
        proj.status !== 'Completed' &&
        (canViewAll || isUserAssignedToProject(proj));

      if (shouldAutoListInTable) {
        const draftPermit = buildUnsavedDefaultPermitRecord(proj);
        const progress = computePeaPermitProgress(draftPermit, proj.checklistImages);
        items.push({
          permit: draftPermit,
          isSavedInDb: false,
          project: {
            id: proj.id,
            projectNumber: proj.projectNumber,
            name: proj.name,
            clientName: proj.clientName || proj.job?.customerName || '-',
            siteAddress: proj.siteAddress || '-',
            province: proj.province || '-',
            projectCategory: proj.projectCategory || 'Solar',
            status: proj.status || 'Planning',
            jobNumber: proj.job?.jobNumber || proj.jbNumber || '-',
            sellerName: proj.job?.sellerName || '-',
            managerName: proj.manager?.fullName || '-',
          },
          progress,
        });
      }

      unstartedProjects.push({
        id: proj.id,
        projectNumber: proj.projectNumber,
        name: proj.name,
        clientName: proj.clientName || proj.job?.customerName || '-',
        province: proj.province || '-',
        projectCategory: proj.projectCategory || '-',
        jobNumber: proj.job?.jobNumber || proj.jbNumber || '-',
      });
    }

    return {
      success: true,
      items,
      unstartedProjects,
      canReviewAsAdmin: canReviewPeaPermitAsAdmin(user.role, false),
      canViewAll,
    };
  } catch (err: unknown) {
    console.error('[getPeaPermitsDashboardData] error:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'โหลดข้อมูลแดชบอร์ดขออนุญาตไม่สำเร็จ',
    };
  }
}
