import crypto from 'node:crypto';
import prisma from '@/app/lib/db';
import {
  createDefaultPoaData,
  createDefaultSelfCertData,
  detectDefaultApplicantType,
  getDefaultDocChecklist,
  normalizeDocChecklist,
  normalizePoaData,
  normalizeSelfCertData,
  type PeaPermitPresetRecord,
  type PeaPermitWorkflowStatus,
  type PermitApplicantType,
  type PermitSubmissionLogEntry,
  type ProjectContextForPermit,
  type ProjectPeaPermitRecord,
  type SignaturePrintMode,
  type UtilityAuthority,
} from '@/app/lib/peaPermitConfig';

let tablesEnsured = false;

export async function ensurePeaPermitTables(): Promise<void> {
  if (tablesEnsured) return;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS project_pea_permits (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL UNIQUE,
        company_code TEXT NOT NULL DEFAULT 'TE',
        authority TEXT NOT NULL DEFAULT 'PEA',
        applicant_type TEXT NOT NULL DEFAULT 'COMPANY',
        workflow_status TEXT NOT NULL DEFAULT 'COLLECTING_DOCS',
        signature_mode TEXT NOT NULL DEFAULT 'EMBED_ALL',
        ppim_request_no TEXT NOT NULL DEFAULT '',
        ca_number TEXT NOT NULL DEFAULT '',
        pv_capacity_kwp TEXT NOT NULL DEFAULT '',
        inverter_capacity_kw TEXT NOT NULL DEFAULT '',
        submission_date TIMESTAMPTZ NULL,
        approval_date TIMESTAMPTZ NULL,
        internal_remark TEXT NOT NULL DEFAULT '',
        doc_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
        poa_data JSONB NOT NULL DEFAULT '{}'::jsonb,
        self_cert_data JSONB NOT NULL DEFAULT '{}'::jsonb,
        pending_admin_review BOOLEAN NOT NULL DEFAULT FALSE,
        last_submitted_by_id TEXT NULL,
        last_submitted_by_name TEXT NULL,
        last_submitted_by_role TEXT NULL,
        last_submitted_at TIMESTAMPTZ NULL,
        last_submission_note TEXT NULL,
        admin_reviewed_by_name TEXT NULL,
        admin_reviewed_at TIMESTAMPTZ NULL,
        submission_history JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_by_id TEXT NULL,
        updated_by_name TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS idx_project_pea_permits_status
      ON project_pea_permits (workflow_status, pending_admin_review);
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS project_pea_permit_presets (
        id TEXT PRIMARY KEY,
        preset_type TEXT NOT NULL,
        label TEXT NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    tablesEnsured = true;
  } catch (err) {
    console.error('[ensurePeaPermitTables] Error ensuring PEA permit tables:', err);
  }
}

interface RawPeaPermitRow {
  id: string;
  project_id: string;
  company_code: string;
  authority: string;
  applicant_type: string;
  workflow_status: string;
  signature_mode: string;
  ppim_request_no: string;
  ca_number: string;
  pv_capacity_kwp: string;
  inverter_capacity_kw: string;
  submission_date: Date | string | null;
  approval_date: Date | string | null;
  internal_remark: string;
  doc_checklist: unknown;
  poa_data: unknown;
  self_cert_data: unknown;
  pending_admin_review: boolean;
  last_submitted_by_id: string | null;
  last_submitted_by_name: string | null;
  last_submitted_by_role: string | null;
  last_submitted_at: Date | string | null;
  last_submission_note: string | null;
  admin_reviewed_by_name: string | null;
  admin_reviewed_at: Date | string | null;
  submission_history: unknown;
  updated_by_id: string | null;
  updated_by_name: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseJsonMaybe(val: unknown): unknown {
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return val;
}

function normalizeAuthority(val: unknown): UtilityAuthority {
  return val === 'MEA' ? 'MEA' : 'PEA';
}

function normalizeApplicantType(
  val: unknown,
  fallbackCustomerName?: string | null
): PermitApplicantType {
  if (val === 'GOVERNMENT' || val === 'COMPANY' || val === 'INDIVIDUAL') {
    return val;
  }
  return detectDefaultApplicantType(fallbackCustomerName);
}

function normalizeWorkflowStatus(val: unknown): PeaPermitWorkflowStatus {
  const valid: PeaPermitWorkflowStatus[] = [
    'COLLECTING_DOCS',
    'PENDING_SIGNATURES',
    'READY_TO_SUBMIT',
    'SUBMITTED_PORTAL',
    'UTILITY_INSPECTION',
    'APPROVED_CONNECTED',
  ];
  return valid.includes(val as PeaPermitWorkflowStatus)
    ? (val as PeaPermitWorkflowStatus)
    : 'COLLECTING_DOCS';
}

function normalizeSignatureMode(val: unknown): SignaturePrintMode {
  if (val === 'ENGINEER_ONLY' || val === 'BLANK_FOR_WET_SIGN') return val;
  return 'EMBED_ALL';
}

export function mapRawPeaPermitRow(
  row: RawPeaPermitRow,
  project?: ProjectContextForPermit | null
): ProjectPeaPermitRecord {
  const authority = normalizeAuthority(row.authority);
  const applicantType = normalizeApplicantType(
    row.applicant_type,
    project?.clientName || project?.job?.customerName
  );
  const docChecklist = normalizeDocChecklist(
    parseJsonMaybe(row.doc_checklist),
    applicantType,
    authority
  );
  const poaData = normalizePoaData(parseJsonMaybe(row.poa_data), project);
  const selfCertData = normalizeSelfCertData(parseJsonMaybe(row.self_cert_data), project);

  // Sync top-level convenience fields into selfCertData if empty
  if (row.ppim_request_no && !selfCertData.ppimRequestNo) {
    selfCertData.ppimRequestNo = row.ppim_request_no;
  }
  if (row.ca_number && !selfCertData.caNumber) {
    selfCertData.caNumber = row.ca_number;
  }
  if (row.pv_capacity_kwp && !selfCertData.pvCapacityKwp) {
    selfCertData.pvCapacityKwp = row.pv_capacity_kwp;
  }
  if (row.inverter_capacity_kw && !selfCertData.inverterCapacityKw) {
    selfCertData.inverterCapacityKw = row.inverter_capacity_kw;
  }

  const rawHistory = parseJsonMaybe(row.submission_history);
  const submissionHistory: PermitSubmissionLogEntry[] = Array.isArray(rawHistory)
    ? (rawHistory.filter((h) => h && typeof h === 'object') as PermitSubmissionLogEntry[])
    : [];

  return {
    id: row.id,
    projectId: row.project_id,
    companyCode: row.company_code || project?.job?.companyCode || 'TE',
    authority,
    applicantType,
    workflowStatus: normalizeWorkflowStatus(row.workflow_status),
    signatureMode: normalizeSignatureMode(row.signature_mode),
    ppimRequestNo: row.ppim_request_no || selfCertData.ppimRequestNo || '',
    caNumber: row.ca_number || selfCertData.caNumber || '',
    pvCapacityKwp: row.pv_capacity_kwp || selfCertData.pvCapacityKwp || '',
    inverterCapacityKw: row.inverter_capacity_kw || selfCertData.inverterCapacityKw || '',
    submissionDate: toIso(row.submission_date),
    approvalDate: toIso(row.approval_date),
    internalRemark: row.internal_remark || '',

    docChecklist,
    poaData,
    selfCertData,

    pendingAdminReview: Boolean(row.pending_admin_review),
    lastSubmittedById: row.last_submitted_by_id || null,
    lastSubmittedByName: row.last_submitted_by_name || null,
    lastSubmittedByRole: row.last_submitted_by_role || null,
    lastSubmittedAt: toIso(row.last_submitted_at),
    lastSubmissionNote: row.last_submission_note || null,
    adminReviewedByName: row.admin_reviewed_by_name || null,
    adminReviewedAt: toIso(row.admin_reviewed_at),
    submissionHistory,

    updatedById: row.updated_by_id || null,
    updatedByName: row.updated_by_name || null,
    createdAt: toIso(row.created_at) || new Date().toISOString(),
    updatedAt: toIso(row.updated_at) || new Date().toISOString(),
  };
}

export function buildUnsavedDefaultPermitRecord(
  project: ProjectContextForPermit
): ProjectPeaPermitRecord {
  const custName =
    project.clientName ||
    project.job?.customerName ||
    project.job?.quotation?.company?.companyName ||
    '';
  const applicantType = detectDefaultApplicantType(custName);
  const authority: UtilityAuthority = 'PEA';
  const selfCertData = createDefaultSelfCertData(project);

  return {
    id: `draft_${project.id}`,
    projectId: project.id,
    companyCode: project.job?.companyCode || 'TE',
    authority,
    applicantType,
    workflowStatus: 'COLLECTING_DOCS',
    signatureMode: 'EMBED_ALL',
    ppimRequestNo: '',
    caNumber: '',
    pvCapacityKwp: selfCertData.pvCapacityKwp || '',
    inverterCapacityKw: '',
    submissionDate: null,
    approvalDate: null,
    internalRemark: '',

    docChecklist: getDefaultDocChecklist(applicantType, authority),
    poaData: createDefaultPoaData(project),
    selfCertData,

    pendingAdminReview: false,
    lastSubmittedById: null,
    lastSubmittedByName: null,
    lastSubmittedByRole: null,
    lastSubmittedAt: null,
    lastSubmissionNote: null,
    adminReviewedByName: null,
    adminReviewedAt: null,
    submissionHistory: [],

    updatedById: null,
    updatedByName: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function dbGetPeaPermitByProjectId(
  projectId: string,
  project?: ProjectContextForPermit | null
): Promise<ProjectPeaPermitRecord | null> {
  await ensurePeaPermitTables();
  const rows = await prisma.$queryRawUnsafe<RawPeaPermitRow[]>(
    `SELECT * FROM project_pea_permits WHERE project_id = $1 LIMIT 1`,
    projectId
  );
  if (!rows || rows.length === 0) return null;
  return mapRawPeaPermitRow(rows[0], project);
}

export async function dbListAllPeaPermits(): Promise<RawPeaPermitRow[]> {
  await ensurePeaPermitTables();
  const rows = await prisma.$queryRawUnsafe<RawPeaPermitRow[]>(
    `SELECT * FROM project_pea_permits ORDER BY pending_admin_review DESC, updated_at DESC`
  );
  return rows || [];
}

export async function dbCountPendingAdminPeaPermits(): Promise<number> {
  await ensurePeaPermitTables();
  try {
    const rows = await prisma.$queryRawUnsafe<{ cnt: number | bigint | string }[]>(
      `SELECT COUNT(*)::int AS cnt FROM project_pea_permits WHERE pending_admin_review = TRUE`
    );
    return Number(rows?.[0]?.cnt || 0);
  } catch {
    return 0;
  }
}

export interface UpsertPeaPermitPayload {
  projectId: string;
  companyCode: string;
  authority: UtilityAuthority;
  applicantType: PermitApplicantType;
  workflowStatus: PeaPermitWorkflowStatus;
  signatureMode: SignaturePrintMode;
  ppimRequestNo: string;
  caNumber: string;
  pvCapacityKwp: string;
  inverterCapacityKw: string;
  submissionDate: Date | null;
  approvalDate: Date | null;
  internalRemark: string;
  docChecklist: unknown;
  poaData: unknown;
  selfCertData: unknown;
  pendingAdminReview: boolean;
  lastSubmittedById: string | null;
  lastSubmittedByName: string | null;
  lastSubmittedByRole: string | null;
  lastSubmittedAt: Date | null;
  lastSubmissionNote: string | null;
  adminReviewedByName: string | null;
  adminReviewedAt: Date | null;
  submissionHistory: unknown;
  updatedById: string;
  updatedByName: string;
}

export async function dbUpsertPeaPermit(
  payload: UpsertPeaPermitPayload,
  project?: ProjectContextForPermit | null
): Promise<ProjectPeaPermitRecord> {
  await ensurePeaPermitTables();
  const newId = `peap_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const rows = await prisma.$queryRawUnsafe<RawPeaPermitRow[]>(
    `
    INSERT INTO project_pea_permits (
      id, project_id, company_code, authority, applicant_type, workflow_status, signature_mode,
      ppim_request_no, ca_number, pv_capacity_kwp, inverter_capacity_kw,
      submission_date, approval_date, internal_remark,
      doc_checklist, poa_data, self_cert_data,
      pending_admin_review, last_submitted_by_id, last_submitted_by_name, last_submitted_by_role,
      last_submitted_at, last_submission_note, admin_reviewed_by_name, admin_reviewed_at,
      submission_history, updated_by_id, updated_by_name, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11,
      $12, $13, $14,
      $15::jsonb, $16::jsonb, $17::jsonb,
      $18, $19, $20, $21,
      $22, $23, $24, $25,
      $26::jsonb, $27, $28, CURRENT_TIMESTAMP
    )
    ON CONFLICT (project_id) DO UPDATE SET
      company_code = EXCLUDED.company_code,
      authority = EXCLUDED.authority,
      applicant_type = EXCLUDED.applicant_type,
      workflow_status = EXCLUDED.workflow_status,
      signature_mode = EXCLUDED.signature_mode,
      ppim_request_no = EXCLUDED.ppim_request_no,
      ca_number = EXCLUDED.ca_number,
      pv_capacity_kwp = EXCLUDED.pv_capacity_kwp,
      inverter_capacity_kw = EXCLUDED.inverter_capacity_kw,
      submission_date = EXCLUDED.submission_date,
      approval_date = EXCLUDED.approval_date,
      internal_remark = EXCLUDED.internal_remark,
      doc_checklist = EXCLUDED.doc_checklist,
      poa_data = EXCLUDED.poa_data,
      self_cert_data = EXCLUDED.self_cert_data,
      pending_admin_review = EXCLUDED.pending_admin_review,
      last_submitted_by_id = EXCLUDED.last_submitted_by_id,
      last_submitted_by_name = EXCLUDED.last_submitted_by_name,
      last_submitted_by_role = EXCLUDED.last_submitted_by_role,
      last_submitted_at = EXCLUDED.last_submitted_at,
      last_submission_note = EXCLUDED.last_submission_note,
      admin_reviewed_by_name = EXCLUDED.admin_reviewed_by_name,
      admin_reviewed_at = EXCLUDED.admin_reviewed_at,
      submission_history = EXCLUDED.submission_history,
      updated_by_id = EXCLUDED.updated_by_id,
      updated_by_name = EXCLUDED.updated_by_name,
      updated_at = CURRENT_TIMESTAMP
    RETURNING *;
    `,
    newId,
    payload.projectId,
    payload.companyCode,
    payload.authority,
    payload.applicantType,
    payload.workflowStatus,
    payload.signatureMode,
    payload.ppimRequestNo,
    payload.caNumber,
    payload.pvCapacityKwp,
    payload.inverterCapacityKw,
    payload.submissionDate,
    payload.approvalDate,
    payload.internalRemark,
    JSON.stringify(payload.docChecklist ?? []),
    JSON.stringify(payload.poaData ?? {}),
    JSON.stringify(payload.selfCertData ?? {}),
    payload.pendingAdminReview,
    payload.lastSubmittedById,
    payload.lastSubmittedByName,
    payload.lastSubmittedByRole,
    payload.lastSubmittedAt,
    payload.lastSubmissionNote,
    payload.adminReviewedByName,
    payload.adminReviewedAt,
    JSON.stringify(payload.submissionHistory ?? []),
    payload.updatedById,
    payload.updatedByName
  );

  return mapRawPeaPermitRow(rows[0], project);
}

export async function dbListPeaPermitPresets(): Promise<PeaPermitPresetRecord[]> {
  await ensurePeaPermitTables();
  const rows = await prisma.$queryRawUnsafe<
    { id: string; preset_type: string; label: string; payload: unknown; updated_at: Date | string }[]
  >(`SELECT * FROM project_pea_permit_presets ORDER BY updated_at DESC`);

  return (rows || []).map((r) => ({
    id: r.id,
    presetType: r.preset_type === 'ENGINEER' ? 'ENGINEER' : 'ATTORNEY',
    label: r.label,
    payload:
      parseJsonMaybe(r.payload) && typeof parseJsonMaybe(r.payload) === 'object'
        ? (parseJsonMaybe(r.payload) as Record<string, unknown>)
        : {},
    updatedAt: toIso(r.updated_at) || new Date().toISOString(),
  }));
}

export async function dbSavePeaPermitPreset(input: {
  id?: string;
  presetType: 'ATTORNEY' | 'ENGINEER';
  label: string;
  payload: Record<string, unknown>;
}): Promise<PeaPermitPresetRecord> {
  await ensurePeaPermitTables();
  const id =
    input.id ||
    `ppreset_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

  const rows = await prisma.$queryRawUnsafe<
    { id: string; preset_type: string; label: string; payload: unknown; updated_at: Date | string }[]
  >(
    `
    INSERT INTO project_pea_permit_presets (id, preset_type, label, payload, updated_at)
    VALUES ($1, $2, $3, $4::jsonb, CURRENT_TIMESTAMP)
    ON CONFLICT (id) DO UPDATE SET
      label = EXCLUDED.label,
      payload = EXCLUDED.payload,
      updated_at = CURRENT_TIMESTAMP
    RETURNING *;
    `,
    id,
    input.presetType,
    input.label.trim(),
    JSON.stringify(input.payload ?? {})
  );

  const r = rows[0];
  return {
    id: r.id,
    presetType: r.preset_type === 'ENGINEER' ? 'ENGINEER' : 'ATTORNEY',
    label: r.label,
    payload:
      parseJsonMaybe(r.payload) && typeof parseJsonMaybe(r.payload) === 'object'
        ? (parseJsonMaybe(r.payload) as Record<string, unknown>)
        : {},
    updatedAt: toIso(r.updated_at) || new Date().toISOString(),
  };
}

export async function dbDeletePeaPermitPreset(id: string): Promise<void> {
  await ensurePeaPermitTables();
  await prisma.$executeRawUnsafe(
    `DELETE FROM project_pea_permit_presets WHERE id = $1`,
    id
  );
}
