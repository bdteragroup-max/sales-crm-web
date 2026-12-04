'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FileSignature,
  FileText,
  History,
  Loader2,
  MapPin,
  PenTool,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Zap,
} from 'lucide-react';
import Swal from 'sweetalert2';
import SurveySignatureBox from '@/app/sales/surveys/components/SurveySignatureBox';
import { SURVEY_COMPANY_OPTIONS } from '@/app/lib/surveyMetadata';
import {
  APPLICANT_TYPE_META,
  SELF_CERT_ATTACHMENT_DEFS,
  SIGNATURE_MODE_OPTIONS,
  UTILITY_AUTHORITY_META,
  WORKFLOW_STATUS_OPTIONS,
  computePeaPermitProgress,
  getDefaultDocChecklist,
  isWorkflowStatusRequiringEngineerDocs,
  resolveSelfCertAttachmentPhotos,
  validateEngineerLicenseAttachments,
  type CustomerDocChecklistItem,
  type CustomerDocStatus,
  type PeaPermitPresetRecord,
  type PeaPermitWorkflowStatus,
  type PermitApplicantType,
  type ProjectPeaPermitRecord,
  type SignaturePrintMode,
  type UtilityAuthority,
} from '@/app/lib/peaPermitConfig';
import {
  acknowledgePeaPermitAdminReview,
  deletePeaPermitPresetAction,
  getProjectPeaPermitBundle,
  savePeaPermitPresetAction,
  saveProjectPeaPermit,
  submitPeaPermitSummaryToProjectAdmin,
  type SavePeaPermitInput,
} from '@/app/actions/peaPermits';

type SubTabKey = 'overview' | 'checklist' | 'poa' | 'self_cert' | 'pdf_export';

interface PeaPermitTabProps {
  project: {
    id: string;
    projectNumber?: string | null;
    name?: string | null;
    clientName?: string | null;
    siteAddress?: string | null;
    checklistImages?: unknown;
  };
  currentUser?: {
    id?: string | null;
    fullName?: string | null;
    role?: string | null;
  } | null;
}

async function uploadFileToStorage(file: File): Promise<string> {
  try {
    const supabase = (await import('@supabase/supabase-js')).createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } }
    );
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const pathKey = `pea-permits/${suffix}-${safeName}`;
    const { data, error } = await supabase.storage
      .from('uploadsService')
      .upload(pathKey, file, { contentType: file.type, upsert: false });
    if (!error && data?.path) {
      const { data: pub } = supabase.storage.from('uploadsService').getPublicUrl(data.path);
      if (pub?.publicUrl) return pub.publicUrl;
    }
  } catch {
    // Fallback to /api/upload
  }

  const fd = new FormData();
  fd.append('file', file);
  fd.append('bucket', 'uploadsService');
  const res = await fetch('/api/upload', { method: 'POST', body: fd });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success || !json?.url) {
    throw new Error(json?.error || 'อัปโหลดไฟล์ไม่สำเร็จ');
  }
  return json.url as string;
}

async function uploadSignatureIfDataUrl(
  val: string | null | undefined,
  tag: string
): Promise<string | null> {
  if (!val) return null;
  if (!val.startsWith('data:image/')) return val;
  try {
    const res = await fetch(val);
    const blob = await res.blob();
    const file = new File([blob], `pea-sig-${tag}-${Date.now()}.png`, {
      type: 'image/png',
    });
    return await uploadFileToStorage(file);
  } catch {
    return val;
  }
}

function toInputDateVal(isoOrYmd?: string | null): string {
  if (!isoOrYmd) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd.trim())) return isoOrYmd.trim();
  const d = new Date(isoOrYmd);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatThaiDateTimeShort(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function PeaPermitTab({ project, currentUser }: PeaPermitTabProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [record, setRecord] = useState<ProjectPeaPermitRecord | null>(null);
  const [presets, setPresets] = useState<PeaPermitPresetRecord[]>([]);
  const [canReviewAsAdmin, setCanReviewAsAdmin] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const [subTab, setSubTab] = useState<SubTabKey>('overview');
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmittingSummary, setIsSubmittingSummary] = useState(false);
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingUploadActionRef = useRef<((files: File[]) => Promise<void>) | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await getProjectPeaPermitBundle(project.id);
    if (!res.success || !res.record) {
      setLoadError(res.error || 'ไม่สามารถโหลดข้อมูลได้');
    } else {
      setRecord(res.record);
      setPresets(res.presets || []);
      setCanReviewAsAdmin(Boolean(res.canReviewAsAdmin));
      setIsDirty(false);
    }
    setLoading(false);
  }, [project.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateRecord = useCallback(
    (updater: (prev: ProjectPeaPermitRecord) => ProjectPeaPermitRecord) => {
      setRecord((prev) => {
        if (!prev) return prev;
        setIsDirty(true);
        return updater(prev);
      });
    },
    []
  );

  const progress = useMemo(() => {
    if (!record) return null;
    return computePeaPermitProgress(record, project.checklistImages);
  }, [record, project.checklistImages]);

  const attorneyPresets = useMemo(
    () => presets.filter((p) => p.presetType === 'ATTORNEY'),
    [presets]
  );
  const engineerPresets = useMemo(
    () => presets.filter((p) => p.presetType === 'ENGINEER'),
    [presets]
  );

  const triggerFilePicker = (handler: (files: File[]) => Promise<void>) => {
    pendingUploadActionRef.current = handler;
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !pendingUploadActionRef.current) return;
    const handler = pendingUploadActionRef.current;
    pendingUploadActionRef.current = null;
    await handler(files);
  };

  const jumpToAttachment9 = useCallback(() => {
    setSubTab('self_cert');
    setTimeout(() => {
      document
        .getElementById('pea-attachment-9-card')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  }, []);

  const promptMissingEngineerDocs = useCallback(
    async (missingLabels: string[], titleText: string) => {
      const listHtml = missingLabels
        .map((m) => `<li class="font-bold text-rose-700">• ${m}</li>`)
        .join('');
      const res = await Swal.fire({
        icon: 'warning',
        title: titleText,
        html: `<div class="text-left text-xs text-gray-600 space-y-2">
          <p>ระบบบังคับให้แนบเอกสารของวิศวกรผู้รับรองใน <b>เอกสารแนบ 9</b> ให้ครบทั้ง 2 รายการ:</p>
          <ul class="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">${listHtml}</ul>
        </div>`,
        showCancelButton: true,
        confirmButtonColor: '#ff2301',
        cancelButtonColor: '#6b7280',
        confirmButtonText: 'ไปหน้าแนบเอกสารวิศวกร',
        cancelButtonText: 'ปิด',
      });
      if (res.isConfirmed) {
        jumpToAttachment9();
      }
    },
    [jumpToAttachment9]
  );

  const buildSavePayload = async (
    current: ProjectPeaPermitRecord
  ): Promise<SavePeaPermitInput> => {
    const [
      grantorSignUrl,
      attorneySignUrl,
      witness1SignUrl,
      witness2SignUrl,
      customerSignUrl,
      engineerSignUrl,
    ] = await Promise.all([
      uploadSignatureIfDataUrl(current.poaData.grantorSignUrl, 'poa-grantor'),
      uploadSignatureIfDataUrl(current.poaData.attorneySignUrl, 'poa-attorney'),
      uploadSignatureIfDataUrl(current.poaData.witness1SignUrl, 'poa-w1'),
      uploadSignatureIfDataUrl(current.poaData.witness2SignUrl, 'poa-w2'),
      uploadSignatureIfDataUrl(current.selfCertData.customerSignUrl, 'sc-customer'),
      uploadSignatureIfDataUrl(current.selfCertData.engineerSignUrl, 'sc-engineer'),
    ]);

    const gvUrls = (current.selfCertData.engineerGvLicenseUrls || []).filter(Boolean);
    const councilUrls = (current.selfCertData.engineerCouncilCertUrls || []).filter(Boolean);
    const syncedLicenseUrls = Array.from(new Set([...gvUrls, ...councilUrls]));

    return {
      companyCode: current.companyCode,
      authority: current.authority,
      applicantType: current.applicantType,
      workflowStatus: current.workflowStatus,
      signatureMode: current.signatureMode,
      ppimRequestNo: current.selfCertData.ppimRequestNo,
      caNumber: current.selfCertData.caNumber,
      pvCapacityKwp: current.selfCertData.pvCapacityKwp,
      inverterCapacityKw: current.selfCertData.inverterCapacityKw,
      submissionDate: current.submissionDate,
      approvalDate: current.approvalDate,
      internalRemark: current.internalRemark,
      docChecklist: current.docChecklist,
      poaData: {
        ...current.poaData,
        grantorSignUrl,
        attorneySignUrl,
        witness1SignUrl,
        witness2SignUrl,
      },
      selfCertData: {
        ...current.selfCertData,
        customerSignUrl,
        engineerSignUrl,
        engineerGvLicenseUrls: gvUrls,
        engineerCouncilCertUrls: councilUrls,
        engineerLicenseFileUrls: syncedLicenseUrls,
      },
    };
  };

  const handleSaveOnly = async (silent = false): Promise<boolean> => {
    if (!record) return false;
    if (isWorkflowStatusRequiringEngineerDocs(record.workflowStatus)) {
      const engCheck = validateEngineerLicenseAttachments(record.selfCertData);
      if (!engCheck.isComplete) {
        if (!silent) {
          await promptMissingEngineerDocs(
            engCheck.missingLabels,
            'กรุณาแนบใบ กว. และหนังสือรับรองสภาวิศวกรให้ครบถ้วน'
          );
        }
        return false;
      }
    }
    setIsSaving(true);
    try {
      const payload = await buildSavePayload(record);
      const res = await saveProjectPeaPermit(project.id, payload);
      if (!res.success || !res.record) {
        if (!silent) {
          Swal.fire({
            icon: 'error',
            title: 'บันทึกไม่สำเร็จ',
            text: res.error || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล',
          });
        }
        return false;
      }
      setRecord(res.record);
      setIsDirty(false);
      if (!silent) {
        Swal.fire({
          icon: 'success',
          title: 'บันทึกข้อมูลเรียบร้อย',
          text: 'อัปเดตข้อมูลขออนุญาตการไฟฟ้าของโครงการแล้ว',
          timer: 1400,
          showConfirmButton: false,
        });
      }
      return true;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitSummaryToAdmin = async () => {
    if (!record) return;
    const engCheck = validateEngineerLicenseAttachments(record.selfCertData);
    if (!engCheck.isComplete) {
      await promptMissingEngineerDocs(
        engCheck.missingLabels,
        'ยังไม่สามารถส่งสรุปให้แอดมินโปรเจคได้'
      );
      return;
    }
    const { isConfirmed, value: noteText } = await Swal.fire({
      title: 'ส่งสรุปแจ้งแอดมินโปรเจค',
      html: `<div class="text-left text-xs text-gray-600 space-y-2">
        <p>ระบบจะบันทึกข้อมูลล่าสุดและส่งแจ้งเตือนสรุปความคืบหน้าไปยัง <b>Role แอดมินโปรเจค</b> ทันที</p>
        <p class="text-[11px] text-gray-500">ผู้ส่ง: <b>${currentUser?.fullName || '-'}</b> (${currentUser?.role || '-'})</p>
      </div>`,
      input: 'textarea',
      inputLabel: 'ข้อความสรุปเพิ่มเติมถึงแอดมินโปรเจค (ถ้ามี)',
      inputPlaceholder:
        'เช่น อัปโหลดบิลค่าไฟและรูป Inverter Setting ครบแล้ว รบกวนแอดมินโปรเจคตรวจสอบออกเล่มยื่น PPIM ครับ...',
      showCancelButton: true,
      confirmButtonColor: '#ff2301',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'บันทึก & ส่งสรุปทันที',
      cancelButtonText: 'ยกเลิก',
    });

    if (!isConfirmed) return;

    setIsSubmittingSummary(true);
    try {
      const payload = await buildSavePayload(record);
      const res = await submitPeaPermitSummaryToProjectAdmin(
        project.id,
        payload,
        typeof noteText === 'string' ? noteText : ''
      );
      if (!res.success || !res.record) {
        Swal.fire({
          icon: 'error',
          title: 'ส่งสรุปไม่สำเร็จ',
          text: res.error || 'เกิดข้อผิดพลาด',
        });
        return;
      }
      setRecord(res.record);
      setIsDirty(false);
      window.dispatchEvent(new Event('pea-permit-updated'));
      Swal.fire({
        icon: 'success',
        title: 'ส่งสรุปไปยังแอดมินโปรเจคแล้ว!',
        text: `บันทึกข้อมูลและแจ้งเตือนไปยังแอดมินโปรเจคเรียบร้อย (${
          res.notifiedCount || 0
        } ท่าน)`,
        timer: 2000,
        showConfirmButton: false,
      });
    } finally {
      setIsSubmittingSummary(false);
    }
  };

  const handleAcknowledgeReview = async () => {
    setIsAcknowledging(true);
    try {
      const res = await acknowledgePeaPermitAdminReview(project.id);
      if (!res.success || !res.record) {
        Swal.fire({
          icon: 'error',
          title: 'ไม่สามารถตรวจรับได้',
          text: res.error || 'เกิดข้อผิดพลาด',
        });
        return;
      }
      setRecord(res.record);
      window.dispatchEvent(new Event('pea-permit-updated'));
      Swal.fire({
        icon: 'success',
        title: 'ตรวจรับสรุปเรียบร้อย',
        text: 'บันทึกสถานะแอดมินโปรเจครับทราบข้อมูลแล้ว',
        timer: 1500,
        showConfirmButton: false,
      });
    } finally {
      setIsAcknowledging(false);
    }
  };

  const handleOpenPdf = async (
    docType: 'checklist_pack' | 'poa_only' | 'self_cert',
    mode: 'inline' | 'download'
  ) => {
    if (!record) return;
    if (docType === 'self_cert') {
      const engCheck = validateEngineerLicenseAttachments(record.selfCertData);
      if (!engCheck.isComplete) {
        await promptMissingEngineerDocs(
          engCheck.missingLabels,
          'ยังไม่สามารถออกเล่ม “แบบฟอร์มรับรองตนเอง” ได้'
        );
        return;
      }
    }
    // Always persist unsaved edits before generating server-side PDF so output matches UI 100%
    if (isDirty || record.id.startsWith('draft_')) {
      const ok = await handleSaveOnly(true);
      if (!ok) {
        Swal.fire({
          icon: 'error',
          title: 'กรุณาบันทึกข้อมูลก่อนพิมพ์ PDF',
          text: 'ไม่สามารถบันทึกข้อมูลล่าสุดก่อนสร้างไฟล์ PDF ได้',
        });
        return;
      }
    }
    const url = `/api/projects/${project.id}/pea-permit-pdf?doc=${docType}&sigMode=${record.signatureMode}&mode=${mode}&t=${Date.now()}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleChangeApplicantType = async (nextType: PermitApplicantType) => {
    if (!record || record.applicantType === nextType) return;
    const hasUploadedDocs = record.docChecklist.some(
      (d) => d.status === 'RECEIVED' || d.fileUrls.length > 0
    );

    let replaceChecklist = true;
    if (hasUploadedDocs) {
      const ask = await Swal.fire({
        title: `เปลี่ยนเป็น "${APPLICANT_TYPE_META[nextType].label}"?`,
        text: 'ต้องการเปลี่ยนตารางเช็คลิสต์เอกสารเป็นชุดมาตรฐานของประเภทผู้ยื่นใหม่ด้วยหรือไม่? (หากไม่เปลี่ยน รายการเอกสารเดิมที่อัปโหลดไว้จะยังคงอยู่)',
        icon: 'question',
        showCancelButton: true,
        showDenyButton: true,
        confirmButtonColor: '#ff2301',
        denyButtonColor: '#374151',
        confirmButtonText: 'เปลี่ยนชุดรายการเอกสารใหม่',
        denyButtonText: 'เก็บรายการเอกสารเดิมไว้',
        cancelButtonText: 'ยกเลิก',
      });
      if (ask.isDismissed) return;
      replaceChecklist = ask.isConfirmed;
    }

    updateRecord((prev) => ({
      ...prev,
      applicantType: nextType,
      docChecklist: replaceChecklist
        ? getDefaultDocChecklist(nextType, prev.authority)
        : prev.docChecklist,
      poaData: {
        ...prev.poaData,
        grantorSignerPosition:
          prev.poaData.grantorSignerPosition ||
          APPLICANT_TYPE_META[nextType].signatoryPositionDefault,
      },
    }));
  };

  const handleSaveAttorneyPreset = async () => {
    if (!record) return;
    const poa = record.poaData;
    const defaultLabel = poa.attorneyName
      ? `${poa.attorneyName}${poa.attorneyPhone ? ` (${poa.attorneyPhone})` : ''}`
      : '';
    const { isConfirmed, value: label } = await Swal.fire({
      title: 'บันทึกโปรไฟล์ผู้รับมอบอำนาจ',
      input: 'text',
      inputValue: defaultLabel,
      inputLabel: 'ตั้งชื่อโปรไฟล์สำหรับเลือกใช้ในโปรเจกต์ถัดไป',
      inputPlaceholder: 'เช่น คุณสมชาย ใจดี (ทีมยื่นเอกสาร กฟภ.)',
      showCancelButton: true,
      confirmButtonColor: '#ff2301',
      confirmButtonText: 'บันทึกโปรไฟล์',
      cancelButtonText: 'ยกเลิก',
    });
    if (!isConfirmed || !label?.trim()) return;

    const attorneySignUrl = await uploadSignatureIfDataUrl(
      poa.attorneySignUrl,
      'preset-attorney'
    );
    const res = await savePeaPermitPresetAction({
      presetType: 'ATTORNEY',
      label: label.trim(),
      payload: {
        attorneyName: poa.attorneyName,
        attorneyAge: poa.attorneyAge,
        attorneyCitizenId: poa.attorneyCitizenId,
        attorneyAddressNo: poa.attorneyAddressNo,
        attorneyMoo: poa.attorneyMoo,
        attorneySubDistrict: poa.attorneySubDistrict,
        attorneyDistrict: poa.attorneyDistrict,
        attorneyProvince: poa.attorneyProvince,
        attorneyPostalCode: poa.attorneyPostalCode,
        attorneyPhone: poa.attorneyPhone,
        attorneyEmail: poa.attorneyEmail,
        attorneySignUrl,
      },
    });
    if (res.success && res.preset) {
      setPresets((prev) => [res.preset!, ...prev.filter((p) => p.id !== res.preset!.id)]);
      Swal.fire({
        icon: 'success',
        title: 'บันทึกโปรไฟล์ผู้รับมอบอำนาจแล้ว',
        timer: 1300,
        showConfirmButton: false,
      });
    }
  };

  const handleApplyAttorneyPreset = (preset: PeaPermitPresetRecord) => {
    const p = preset.payload as Record<string, string | null>;
    updateRecord((prev) => ({
      ...prev,
      poaData: {
        ...prev.poaData,
        attorneyName: p.attorneyName || '',
        attorneyAge: p.attorneyAge || '',
        attorneyCitizenId: p.attorneyCitizenId || '',
        attorneyAddressNo: p.attorneyAddressNo || '',
        attorneyMoo: p.attorneyMoo || '',
        attorneySubDistrict: p.attorneySubDistrict || '',
        attorneyDistrict: p.attorneyDistrict || '',
        attorneyProvince: p.attorneyProvince || '',
        attorneyPostalCode: p.attorneyPostalCode || '',
        attorneyPhone: p.attorneyPhone || '',
        attorneyEmail: p.attorneyEmail || '',
        attorneySignUrl: p.attorneySignUrl || prev.poaData.attorneySignUrl,
      },
    }));
  };

  const handleSaveEngineerPreset = async () => {
    if (!record) return;
    const sc = record.selfCertData;
    const engCheck = validateEngineerLicenseAttachments(sc);
    if (!engCheck.isComplete) {
      await promptMissingEngineerDocs(
        engCheck.missingLabels,
        'กรุณาแนบใบ กว. และหนังสือรับรองสภาวิศวกรก่อนบันทึกโปรไฟล์วิศวกร'
      );
      return;
    }
    const defaultLabel = sc.engineerName
      ? `${sc.engineerName}${sc.engineerLicenseNo ? ` (${sc.engineerLicenseNo})` : ''}`
      : '';
    const { isConfirmed, value: label } = await Swal.fire({
      title: 'บันทึกโปรไฟล์วิศวกรผู้รับรอง (กว.)',
      input: 'text',
      inputValue: defaultLabel,
      inputLabel: 'ตั้งชื่อโปรไฟล์วิศวกร (จำชื่อ, เลข กว., ลายเซ็น, ใบ กว. และหนังสือรับรองสภาวิศวกร)',
      inputPlaceholder: 'เช่น นายวิศวะ โซลาร์ (สฟก.12345)',
      showCancelButton: true,
      confirmButtonColor: '#ff2301',
      confirmButtonText: 'บันทึกโปรไฟล์วิศวกร',
      cancelButtonText: 'ยกเลิก',
    });
    if (!isConfirmed || !label?.trim()) return;

    const engineerSignUrl = await uploadSignatureIfDataUrl(
      sc.engineerSignUrl,
      'preset-engineer'
    );
    const gvUrls = (sc.engineerGvLicenseUrls || []).filter(Boolean);
    const councilUrls = (sc.engineerCouncilCertUrls || []).filter(Boolean);
    const combinedUrls = Array.from(new Set([...gvUrls, ...councilUrls]));

    const res = await savePeaPermitPresetAction({
      presetType: 'ENGINEER',
      label: label.trim(),
      payload: {
        engineerName: sc.engineerName,
        engineerLicenseNo: sc.engineerLicenseNo,
        engineerSignUrl,
        engineerGvLicenseUrls: gvUrls,
        engineerCouncilCertUrls: councilUrls,
        engineerLicenseFileUrls: combinedUrls,
      },
    });
    if (res.success && res.preset) {
      setPresets((prev) => [res.preset!, ...prev.filter((p) => p.id !== res.preset!.id)]);
      Swal.fire({
        icon: 'success',
        title: 'บันทึกโปรไฟล์วิศวกรเรียบร้อย',
        timer: 1300,
        showConfirmButton: false,
      });
    }
  };

  const handleApplyEngineerPreset = (preset: PeaPermitPresetRecord) => {
    const p = preset.payload as {
      engineerName?: string;
      engineerLicenseNo?: string;
      engineerSignUrl?: string | null;
      engineerGvLicenseUrls?: string[];
      engineerCouncilCertUrls?: string[];
      engineerLicenseFileUrls?: string[];
    };
    const legacyList = Array.isArray(p.engineerLicenseFileUrls)
      ? p.engineerLicenseFileUrls.filter(Boolean)
      : [];
    const nextGvUrls = Array.isArray(p.engineerGvLicenseUrls)
      ? p.engineerGvLicenseUrls.filter(Boolean)
      : legacyList.length > 0
      ? [legacyList[0]]
      : [];
    const nextCouncilUrls = Array.isArray(p.engineerCouncilCertUrls)
      ? p.engineerCouncilCertUrls.filter(Boolean)
      : legacyList.length > 1
      ? legacyList.slice(1)
      : [];
    const nextCombined = Array.from(new Set([...nextGvUrls, ...nextCouncilUrls]));

    updateRecord((prev) => ({
      ...prev,
      selfCertData: {
        ...prev.selfCertData,
        engineerName: p.engineerName || '',
        engineerLicenseNo: p.engineerLicenseNo || '',
        engineerSignUrl: p.engineerSignUrl ?? prev.selfCertData.engineerSignUrl,
        engineerGvLicenseUrls:
          nextGvUrls.length > 0 ? nextGvUrls : prev.selfCertData.engineerGvLicenseUrls,
        engineerCouncilCertUrls:
          nextCouncilUrls.length > 0
            ? nextCouncilUrls
            : prev.selfCertData.engineerCouncilCertUrls,
        engineerLicenseFileUrls:
          nextCombined.length > 0
            ? nextCombined
            : prev.selfCertData.engineerLicenseFileUrls,
      },
    }));
  };

  const handleDeletePreset = async (presetId: string) => {
    const res = await deletePeaPermitPresetAction(presetId);
    if (res.success) {
      setPresets((prev) => prev.filter((p) => p.id !== presetId));
    }
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      Swal.fire({ icon: 'warning', title: 'เบราว์เซอร์ไม่รองรับการดึงพิกัด GPS' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        updateRecord((prev) => ({
          ...prev,
          selfCertData: {
            ...prev.selfCertData,
            latitude: lat,
            longitude: lng,
          },
        }));
      },
      () => {
        Swal.fire({
          icon: 'warning',
          title: 'ไม่สามารถดึงพิกัดได้',
          text: 'กรุณาอนุญาตการเข้าถึงตำแหน่ง หรือพิมพ์พิกัด Latitude / Longitude ด้วยตนเอง',
        });
      }
    );
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 p-12 flex flex-col items-center justify-center gap-3 text-gray-500">
        <Loader2 size={28} className="animate-spin text-[#ff2301]" />
        <p className="text-xs font-bold">กำลังโหลดข้อมูลขออนุญาตการไฟฟ้า...</p>
      </div>
    );
  }

  if (loadError || !record || !progress) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <AlertCircle size={30} className="mx-auto text-rose-600" />
        <p className="text-sm font-bold text-gray-900">
          {loadError || 'ไม่พบข้อมูลการขออนุญาตการไฟฟ้า'}
        </p>
        <button
          type="button"
          onClick={loadData}
          className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-bold cursor-pointer"
        >
          ลองใหม่อีกครั้ง
        </button>
      </div>
    );
  }

  const authMeta = UTILITY_AUTHORITY_META[record.authority];
  const appMeta = APPLICANT_TYPE_META[record.applicantType];
  const statusMeta =
    WORKFLOW_STATUS_OPTIONS.find((s) => s.value === record.workflowStatus) ||
    WORKFLOW_STATUS_OPTIONS[0];

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf"
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* ── 1. Sticky Top Command Header ── */}
      <div className="sticky top-2 z-20 bg-white/95 backdrop-blur-xs rounded-2xl border border-gray-200 shadow-xs p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 text-[#ff2301] border border-red-200 text-xs font-black">
                <Zap size={13} />
                <span>ขออนุญาตขนานไฟ {authMeta.shortNameTh}</span>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800 border border-gray-200 text-xs font-bold">
                {appMeta.label}
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${statusMeta.badgeClass}`}
              >
                {statusMeta.shortLabel}
              </span>
              {isDirty && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                  มีการแก้ไขที่ยังไม่บันทึก
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500">
              ทุก Role สามารถช่วยกรอกและอัปโหลดรูป/เอกสารได้ และกด{' '}
              <strong className="text-gray-800">“บันทึก &amp; ส่งสรุปให้แอดมินโปรเจค”</strong>{' '}
              เพื่อแจ้งเตือนแอดมินโปรเจคตรวจสอบออกเล่มยื่น {authMeta.portalName}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2 w-full lg:w-auto shrink-0">
            <button
              type="button"
              disabled={isSaving || isSubmittingSummary}
              onClick={() => handleSaveOnly(false)}
              className="h-10 w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-4 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>บันทึกข้อมูล</span>
            </button>

            <button
              type="button"
              disabled={isSaving || isSubmittingSummary}
              onClick={handleSubmitSummaryToAdmin}
              className="h-10 w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isSubmittingSummary ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Send size={14} />
              )}
              <span>บันทึก &amp; ส่งสรุปให้แอดมินโปรเจค</span>
            </button>
          </div>
        </div>

        {/* Readiness Progress Strip (4 Uniform-Height Symmetrical Tiles) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-gray-100 text-xs items-stretch">
          <div className="p-3 rounded-xl bg-gray-50 border border-gray-200/80 flex flex-col justify-between gap-1 h-full">
            <span className="text-[11px] text-gray-500 font-semibold">เอกสารลูกค้า</span>
            <span className="font-mono font-black text-gray-900">
              {progress.docsReceivedCount}/{progress.docsTotalCount} ({progress.docsPercent}%)
            </span>
          </div>
          <div className="p-3 rounded-xl bg-gray-50 border border-gray-200/80 flex flex-col justify-between gap-1 h-full">
            <span className="text-[11px] text-gray-500 font-semibold">รูปถ่ายแนบ 1–8</span>
            <span className="font-mono font-black text-gray-900">
              {progress.photoSectionsReady}/{progress.photoSectionsTotal} หมวด ({progress.totalPhotoFiles} รูป)
            </span>
          </div>
          <button
            type="button"
            onClick={jumpToAttachment9}
            title="คลิกเพื่อไปยังส่วนแนบสำเนาใบ กว. และหนังสือรับรองสภาวิศวกร"
            className={`p-3 rounded-xl border text-left flex flex-col justify-between gap-1 h-full transition cursor-pointer ${
              progress.hasEngineerLicense
                ? 'bg-emerald-50/50 border-emerald-200 hover:bg-emerald-50'
                : 'bg-rose-50/60 border-rose-200 hover:bg-rose-50'
            }`}
          >
            <span className="text-[11px] text-gray-600 font-semibold">
              ใบ กว. + สภาวิศวกร (แนบ 9) <span className="text-rose-600 font-black">*</span>
            </span>
            <span
              className={`font-bold ${
                progress.hasEngineerLicense ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {progress.hasEngineerLicense
                ? 'ครบทั้ง 2 ฉบับแล้ว (2/2)'
                : `บังคับแนบ (${progress.engineerDocsAttachedCount}/2 ฉบับ)`}
            </span>
          </button>
          <div className="p-3 rounded-xl bg-gray-50 border border-gray-200/80 flex flex-col justify-between gap-1 h-full">
            <span className="text-[11px] text-gray-500 font-semibold">เลขคำขอ {authMeta.portalName}</span>
            <span className="font-mono font-bold text-gray-900 truncate">
              {record.selfCertData.ppimRequestNo || '-'}
            </span>
          </div>
        </div>

        {/* Pending Project Admin Review Alert Banner */}
        {record.pendingAdminReview && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div className="flex items-start gap-2 text-amber-900">
              <Clock size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-black">
                  รอแอดมินโปรเจคตรวจสอบสรุป — ส่งโดย {record.lastSubmittedByName || '-'} (
                  {record.lastSubmittedByRole || '-'}) เมื่อ{' '}
                  {formatThaiDateTimeShort(record.lastSubmittedAt)}
                </p>
                {record.lastSubmissionNote && (
                  <p className="text-amber-800 mt-0.5">
                    หมายเหตุผู้ส่ง: “{record.lastSubmissionNote}”
                  </p>
                )}
              </div>
            </div>

            {canReviewAsAdmin && (
              <button
                type="button"
                disabled={isAcknowledging}
                onClick={handleAcknowledgeReview}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isAcknowledging ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <UserCheck size={14} />
                )}
                <span>แอดมินโปรเจคตรวจรับสรุปแล้ว</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── 2. Internal Sub-Navigation Tabs (Zero Orphan Cells: 2+2+1 Mobile / 3+2 Tablet / 5 Desktop) ── */}
      <div className="bg-gray-100/90 p-1.5 rounded-2xl border border-gray-200 grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-5 gap-1.5">
        {(
          [
            { key: 'overview', label: '1. ตั้งค่า & สถานะ', icon: ShieldCheck },
            {
              key: 'checklist',
              label: `2. เอกสารลูกค้า (${progress.docsReceivedCount}/${progress.docsTotalCount})`,
              icon: ClipboardCheck,
            },
            { key: 'poa', label: '3. หนังสือมอบอำนาจ', icon: FileSignature },
            {
              key: 'self_cert',
              label: `4. รับรองตนเอง & รูป (${progress.photoSectionsReady}/8)`,
              icon: Camera,
            },
            { key: 'pdf_export', label: '5. พิมพ์ PDF & ลายเซ็น', icon: Download },
          ] as { key: SubTabKey; label: string; icon: React.ElementType }[]
        ).map((item, idx) => {
          const Icon = item.icon;
          const active = subTab === item.key;
          const spanClass =
            idx < 3
              ? 'sm:col-span-2 lg:col-span-1'
              : idx === 3
              ? 'sm:col-span-3 lg:col-span-1'
              : 'col-span-2 sm:col-span-3 lg:col-span-1';
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setSubTab(item.key)}
              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${spanClass} ${
                active
                  ? 'bg-white text-[#ff2301] border border-red-200 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900 hover:bg-white/60 border border-transparent'
              }`}
            >
              <Icon size={14} className="shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── SUB-TAB 1: OVERVIEW & STATUS ── */}
      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Card A: Utility, Company & Applicant Type */}
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-2xs h-full">
            <div className="flex items-center gap-2.5 border-b border-gray-100 pb-3">
              <div className="w-8 h-8 rounded-lg bg-red-50 text-[#ff2301] flex items-center justify-center border border-red-200">
                <Building2 size={16} />
              </div>
              <div>
                <h3 className="text-sm font-black text-gray-900">
                  รูปแบบการยื่นขออนุญาต &amp; ประเภทผู้ยื่น
                </h3>
                <p className="text-[11px] text-gray-500">
                  รองรับทั้ง กฟภ. (PEA) / กฟน. (MEA) และผู้ยื่นทั้ง 3 รูปแบบ
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <label className="text-xs font-bold text-gray-700 block">
                1. การไฟฟ้าที่ยื่นขนานไฟ
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {(['PEA', 'MEA'] as UtilityAuthority[]).map((code) => {
                  const meta = UTILITY_AUTHORITY_META[code];
                  const selected = record.authority === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() =>
                        updateRecord((prev) => ({
                          ...prev,
                          authority: code,
                        }))
                      }
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        selected
                          ? 'bg-red-50/70 border-[#ff2301] ring-1 ring-[#ff2301]/20'
                          : 'bg-gray-50 border-gray-200 hover:bg-white'
                      }`}
                    >
                      <div className="text-xs font-black text-gray-900">
                        {meta.shortNameTh} ({meta.code})
                      </div>
                      <div className="text-[11px] text-gray-500 mt-0.5">
                        {meta.fullNameTh} • ระบบ {meta.portalName}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <label className="text-xs font-bold text-gray-700 block">
                2. ประเภทลูกค้า / ผู้ใช้ไฟฟ้าตามบิลค่าไฟ
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(['GOVERNMENT', 'COMPANY', 'INDIVIDUAL'] as PermitApplicantType[]).map(
                  (type) => {
                    const meta = APPLICANT_TYPE_META[type];
                    const selected = record.applicantType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => handleChangeApplicantType(type)}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                            : 'bg-gray-50 text-gray-800 border-gray-200 hover:bg-white'
                        }`}
                      >
                        <div className="text-xs font-black">{meta.label}</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            selected ? 'text-gray-300' : 'text-gray-500'
                          }`}
                        >
                          {meta.sectionTitle}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-700 block">
                3. หัวกระดาษบริษัทในเครือ (สำหรับใบปะหน้ารายการเอกสาร)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {SURVEY_COMPANY_OPTIONS.map((c) => {
                  const selected = record.companyCode === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() =>
                        updateRecord((prev) => ({
                          ...prev,
                          companyCode: c.code,
                        }))
                      }
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        selected
                          ? 'bg-blue-50 text-blue-800 border-blue-300'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-white'
                      }`}
                    >
                      {c.code} • {c.shortName}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  เลขที่คำขอในระบบ {authMeta.portalName}
                </label>
                <input
                  type="text"
                  value={record.selfCertData.ppimRequestNo}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      ppimRequestNo: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        ppimRequestNo: e.target.value,
                      },
                    }))
                  }
                  placeholder={`ระบุเลขที่คำขอ ${authMeta.portalName}...`}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-[#ff2301] outline-none font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  หมายเลขผู้ใช้ไฟฟ้า (CA / บิลค่าไฟ)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.caNumber}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      caNumber: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        caNumber: e.target.value,
                      },
                    }))
                  }
                  placeholder="เช่น 020012345678"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-[#ff2301] outline-none font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  ขนาดติดตั้งแผง PV (kWp)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.pvCapacityKwp}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      pvCapacityKwp: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        pvCapacityKwp: e.target.value,
                      },
                    }))
                  }
                  placeholder="เช่น 50.40"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-[#ff2301] outline-none font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  ขนาดกำลังผลิต Inverter (kW)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.inverterCapacityKw}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      inverterCapacityKw: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        inverterCapacityKw: e.target.value,
                      },
                    }))
                  }
                  placeholder="เช่น 50.00"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-[#ff2301] outline-none font-mono"
                />
              </div>
            </div>
          </div>

          {/* Card B: Workflow Stage + Dates + Submission Log */}
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-2xs h-full">
            <div className="flex items-center gap-2.5 border-b border-gray-100 pb-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-200">
                <FileCheck2 size={16} />
              </div>
              <div>
                <h3 className="text-sm font-black text-gray-900">
                  สถานะความคืบหน้าการยื่นขนานไฟ
                </h3>
                <p className="text-[11px] text-gray-500">
                  แสดงผลเชื่อมตรงไปยังหน้า Dashboard รวมทุกโปรเจกต์
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {WORKFLOW_STATUS_OPTIONS.map((opt) => {
                const selected = record.workflowStatus === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      updateRecord((prev) => ({
                        ...prev,
                        workflowStatus: opt.value as PeaPermitWorkflowStatus,
                      }))
                    }
                    className={`p-2.5 rounded-xl border text-left text-xs font-bold transition flex items-center justify-between gap-2 cursor-pointer ${
                      selected
                        ? 'bg-red-50 border-[#ff2301] text-gray-900 shadow-2xs'
                        : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-white'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {selected && <CheckCircle2 size={15} className="text-[#ff2301] shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  วันที่ยื่นคำขอเข้าระบบ
                </label>
                <input
                  type="date"
                  value={toInputDateVal(record.submissionDate)}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      submissionDate: e.target.value || null,
                    }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  วันที่อนุมัติขนานไฟสำเร็จ
                </label>
                <input
                  type="date"
                  value={toInputDateVal(record.approvalDate)}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      approvalDate: e.target.value || null,
                    }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">
                หมายเหตุการติดตามงาน / สิ่งที่ยังขาด
              </label>
              <textarea
                rows={2}
                value={record.internalRemark}
                onChange={(e) =>
                  updateRecord((prev) => ({
                    ...prev,
                    internalRemark: e.target.value,
                  }))
                }
                placeholder="บันทึกหมายเหตุร่วมกันระหว่างเซลล์ ช่าง วิศวกร และแอดมินโปรเจค..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
              />
            </div>

            {/* Recent Submission History to Project Admin */}
            <div className="pt-2 border-t border-gray-100 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-black text-gray-800 inline-flex items-center gap-1.5">
                  <History size={13} className="text-gray-500" />
                  <span>ประวัติการส่งสรุปให้แอดมินโปรเจค</span>
                </span>
                {record.adminReviewedByName && (
                  <span className="text-[11px] text-emerald-700 font-bold">
                    ตรวจรับล่าสุดโดย {record.adminReviewedByName}
                  </span>
                )}
              </div>

              {record.submissionHistory.length === 0 ? (
                <p className="text-[11px] text-gray-400 bg-gray-50 rounded-xl p-3 border border-gray-100">
                  ยังไม่มีประวัติการกดส่งสรุปแจ้งแอดมินโปรเจค
                </p>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {record.submissionHistory.slice(0, 8).map((log, idx) => (
                    <div
                      key={`${log.submittedAt}-${idx}`}
                      className="p-2.5 rounded-xl bg-gray-50 border border-gray-200/70 text-[11px] space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 font-bold text-gray-800">
                        <span>
                          {log.submittedByName} ({log.submittedByRole})
                        </span>
                        <span className="text-gray-400 font-mono">
                          {formatThaiDateTimeShort(log.submittedAt)}
                        </span>
                      </div>
                      <div className="text-gray-600">
                        เอกสาร {log.docsReceivedCount}/{log.docsTotalCount} • รูปแนบ{' '}
                        {log.photoSectionsReady}/8 หมวด
                        {log.note ? ` • “${log.note}”` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 2: CUSTOMER DOCUMENT CHECKLIST (PAGE 1 OF PDF 1) ── */}
      {subTab === 'checklist' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-5 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div>
              <h3 className="text-sm font-black text-gray-900">
                ใบปะหน้า &amp; รายการเอกสารลูกค้า ({appMeta.sectionTitle})
              </h3>
              <p className="text-xs text-gray-500">
                **ขอเอกสารตรงตามชื่อผู้ใช้ไฟฟ้า ตามบิลค่าไฟฟ้า** • เพิ่ม/ลบหัวข้อและแนบไฟล์สแกนเก็บไว้ได้ทันที
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={() =>
                  updateRecord((prev) => ({
                    ...prev,
                    docChecklist: [
                      ...prev.docChecklist,
                      {
                        id: `custom_${Date.now()}`,
                        title: 'เอกสารเพิ่มเติม (ระบุชื่อเอกสาร)',
                        copies: 1,
                        status: 'PENDING',
                        fileUrls: [],
                        remark: '',
                      },
                    ],
                  }))
                }
                className="h-9 px-3.5 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus size={14} />
                <span>เพิ่มรายการเอกสาร</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenPdf('checklist_pack', 'inline')}
                className="h-9 px-3.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#ff2301] border border-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText size={14} />
                <span>เปิด PDF ใบปะหน้า + มอบอำนาจ</span>
              </button>
            </div>
          </div>

          {/* Cover Sheet Top Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-gray-50 p-4 rounded-xl border border-gray-200">
            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                ชื่อลูกค้า (แสดงบนใบปะหน้า)
              </label>
              <input
                type="text"
                value={record.selfCertData.coverCustomerName}
                onChange={(e) =>
                  updateRecord((prev) => ({
                    ...prev,
                    selfCertData: {
                      ...prev.selfCertData,
                      coverCustomerName: e.target.value,
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                เลข JOB
              </label>
              <input
                type="text"
                value={record.selfCertData.coverJobNumber}
                onChange={(e) =>
                  updateRecord((prev) => ({
                    ...prev,
                    selfCertData: {
                      ...prev.selfCertData,
                      coverJobNumber: e.target.value,
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white font-mono outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                ติดตั้งวันที่
              </label>
              <input
                type="date"
                value={toInputDateVal(record.selfCertData.coverInstallDate)}
                onChange={(e) =>
                  updateRecord((prev) => ({
                    ...prev,
                    selfCertData: {
                      ...prev.selfCertData,
                      coverInstallDate: e.target.value,
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                ที่อยู่สถานที่ติดตั้ง
              </label>
              <input
                type="text"
                value={record.selfCertData.coverInstallAddress}
                onChange={(e) =>
                  updateRecord((prev) => ({
                    ...prev,
                    selfCertData: {
                      ...prev.selfCertData,
                      coverInstallAddress: e.target.value,
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
              />
            </div>
          </div>

          {/* Checklist Items List */}
          <div className="space-y-3">
            {record.docChecklist.map((item, idx) => {
              const isUploading = uploadingTarget === `doc_${item.id}`;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 space-y-2.5 transition ${
                    item.status === 'RECEIVED'
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : item.status === 'NEEDS_FIX'
                      ? 'bg-rose-50/40 border-rose-200'
                      : item.status === 'NOT_REQUIRED'
                      ? 'bg-gray-50 opacity-60 border-gray-200'
                      : 'bg-white border-gray-200'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-gray-900 text-white text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>

                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          docChecklist: prev.docChecklist.map((d) =>
                            d.id === item.id ? { ...d, title: e.target.value } : d
                          ),
                        }))
                      }
                      className="flex-1 h-9 px-3 text-xs font-bold text-gray-900 rounded-lg border border-gray-200 bg-white outline-none"
                    />

                    <input
                      type="text"
                      value={item.redHighlight || ''}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          docChecklist: prev.docChecklist.map((d) =>
                            d.id === item.id ? { ...d, redHighlight: e.target.value } : d
                          ),
                        }))
                      }
                      placeholder="*คำเน้นสีแดง (ถ้ามี)"
                      className="w-full lg:w-40 h-9 px-2.5 text-xs font-bold text-red-600 rounded-lg border border-gray-200 bg-white outline-none"
                    />

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                      <label className="text-[11px] text-gray-500 font-semibold">ชุด:</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={item.copies}
                        onChange={(e) =>
                          updateRecord((prev) => ({
                            ...prev,
                            docChecklist: prev.docChecklist.map((d) =>
                              d.id === item.id
                                ? { ...d, copies: Math.max(1, Number(e.target.value) || 1) }
                                : d
                            ),
                          }))
                        }
                        className="w-14 h-9 px-2 text-xs font-mono font-bold text-center rounded-lg border border-gray-200 bg-white"
                      />

                      <select
                        value={item.status}
                        onChange={(e) =>
                          updateRecord((prev) => ({
                            ...prev,
                            docChecklist: prev.docChecklist.map((d) =>
                              d.id === item.id
                                ? { ...d, status: e.target.value as CustomerDocStatus }
                                : d
                            ),
                          }))
                        }
                        className="h-9 px-2.5 text-xs font-bold rounded-lg border border-gray-200 bg-white cursor-pointer"
                      >
                        <option value="PENDING">รอเอกสาร</option>
                        <option value="RECEIVED">ได้รับครบแล้ว</option>
                        <option value="NEEDS_FIX">รอแก้ไข/ไม่ตรงบิล</option>
                        <option value="NOT_REQUIRED">ไม่ต้องใช้ (ซ่อนใน PDF)</option>
                      </select>

                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() =>
                          triggerFilePicker(async (files) => {
                            setUploadingTarget(`doc_${item.id}`);
                            try {
                              const urls: string[] = [];
                              for (const f of files) {
                                urls.push(await uploadFileToStorage(f));
                              }
                              updateRecord((prev) => ({
                                ...prev,
                                docChecklist: prev.docChecklist.map((d) =>
                                  d.id === item.id
                                    ? {
                                        ...d,
                                        status: 'RECEIVED',
                                        fileUrls: [...d.fileUrls, ...urls],
                                      }
                                    : d
                                ),
                              }));
                            } catch (err) {
                              Swal.fire({
                                icon: 'error',
                                title: 'อัปโหลดไม่สำเร็จ',
                                text: err instanceof Error ? err.message : '',
                              });
                            } finally {
                              setUploadingTarget(null);
                            }
                          })
                        }
                        className="h-9 px-3 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {isUploading ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Upload size={13} />
                        )}
                        <span>แนบไฟล์</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateRecord((prev) => ({
                            ...prev,
                            docChecklist: prev.docChecklist.filter((d) => d.id !== item.id),
                          }))
                        }
                        title="ลบรายการนี้"
                        className="h-9 w-9 rounded-lg border border-gray-200 hover:bg-rose-50 hover:text-rose-600 text-gray-400 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {item.fileUrls.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pl-8">
                      {item.fileUrls.map((u, fIdx) => (
                        <div
                          key={`${u}-${fIdx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[11px] font-semibold text-blue-700"
                        >
                          <a
                            href={u}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline inline-flex items-center gap-1"
                          >
                            <ExternalLink size={11} />
                            <span>ไฟล์แนบ #{fIdx + 1}</span>
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              updateRecord((prev) => ({
                                ...prev,
                                docChecklist: prev.docChecklist.map((d) =>
                                  d.id === item.id
                                    ? {
                                        ...d,
                                        fileUrls: d.fileUrls.filter((_, i) => i !== fIdx),
                                      }
                                    : d
                                ),
                              }))
                            }
                            className="text-gray-400 hover:text-rose-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── SUB-TAB 3: POWER OF ATTORNEY (PAGE 3 OF PDF 1) ── */}
      {subTab === 'poa' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-sm font-black text-gray-900">
                  หนังสือมอบอำนาจ การขอเชื่อมต่อเครื่องกำเนิดไฟฟ้า ({authMeta.fullNameTh})
                </h3>
                <p className="text-xs text-gray-500">
                  กรอกข้อมูลผู้มอบอำนาจและผู้รับมอบอำนาจ พร้อมตัวเลือกบันทึกโปรไฟล์พนักงานเดินเรื่องไว้ใช้ซ้ำ
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenPdf('poa_only', 'inline')}
                className="h-9 px-3.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#ff2301] border border-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <FileSignature size={14} />
                <span>เปิดพรีวิว PDF หนังสือมอบอำนาจ</span>
              </button>
            </div>

            {/* Date & Place */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">เขียนที่</label>
                <input
                  type="text"
                  value={record.poaData.writtenAt}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, writtenAt: e.target.value },
                    }))
                  }
                  placeholder="เช่น สำนักงาน / จังหวัด..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  วันที่ลงนามหนังสือมอบอำนาจ
                </label>
                <input
                  type="date"
                  value={toInputDateVal(record.poaData.writtenDate)}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, writtenDate: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  มีผลจนถึงวันที่ (เว้นว่างได้)
                </label>
                <input
                  type="date"
                  value={toInputDateVal(record.poaData.validUntilDate)}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, validUntilDate: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>
            </div>

            {/* Grantor Section */}
            <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
              <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                ส่วนที่ 1: ข้อมูลผู้มอบอำนาจ (ลูกค้า / หน่วยงาน / บริษัท)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    ชื่อหน่วยงาน / บริษัท / ผู้ใช้ไฟฟ้า
                  </label>
                  <input
                    type="text"
                    value={record.poaData.grantorOrgName}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorOrgName: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    เลขประจำตัวผู้เสียภาษี / เลขบัตรประชาชน 13 หลัก
                  </label>
                  <input
                    type="text"
                    value={record.poaData.grantorTaxId}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorTaxId: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>

                {record.applicantType !== 'INDIVIDUAL' && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-bold text-gray-600 block mb-1">
                        โดย (ชื่อผู้มีอำนาจลงนาม)
                      </label>
                      <input
                        type="text"
                        value={record.poaData.grantorSignerName}
                        onChange={(e) =>
                          updateRecord((prev) => ({
                            ...prev,
                            poaData: { ...prev.poaData, grantorSignerName: e.target.value },
                          }))
                        }
                        placeholder="เช่น นายสมศักดิ์ รักชาติ"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-bold text-gray-600 block mb-1">
                        ตำแหน่งผู้มีอำนาจลงนาม
                      </label>
                      <input
                        type="text"
                        value={record.poaData.grantorSignerPosition}
                        onChange={(e) =>
                          updateRecord((prev) => ({
                            ...prev,
                            poaData: {
                              ...prev.poaData,
                              grantorSignerPosition: e.target.value,
                            },
                          }))
                        }
                        placeholder="เช่น ผู้อำนวยการ / กรรมการผู้จัดการ"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">ตั้งอยู่เลขที่</label>
                  <input
                    type="text"
                    value={record.poaData.grantorAddressNo}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorAddressNo: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">หมู่ที่</label>
                  <input
                    type="text"
                    value={record.poaData.grantorMoo}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorMoo: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">ตรอก/ซอย</label>
                  <input
                    type="text"
                    value={record.poaData.grantorSoi}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorSoi: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">ถนน</label>
                  <input
                    type="text"
                    value={record.poaData.grantorRoad}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorRoad: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">แขวง/ตำบล</label>
                  <input
                    type="text"
                    value={record.poaData.grantorSubDistrict}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorSubDistrict: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">เขต/อำเภอ</label>
                  <input
                    type="text"
                    value={record.poaData.grantorDistrict}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorDistrict: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">จังหวัด</label>
                  <input
                    type="text"
                    value={record.poaData.grantorProvince}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorProvince: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">รหัสไปรษณีย์</label>
                  <input
                    type="text"
                    value={record.poaData.grantorPostalCode}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorPostalCode: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Attorney Section + Preset Picker */}
            <div className="p-4 rounded-xl bg-blue-50/40 border border-blue-200/80 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider">
                  ส่วนที่ 2: ข้อมูลผู้รับมอบอำนาจ (พนักงานผู้ยื่นคำขอ)
                </h4>
                <button
                  type="button"
                  onClick={handleSaveAttorneyPreset}
                  className="h-8 px-3 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start"
                >
                  <BookmarkPlus size={13} />
                  <span>บันทึกเป็นโปรไฟล์ผู้รับมอบอำนาจประจำบริษัท</span>
                </button>
              </div>

              {attorneyPresets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-blue-800">เลือกด่วน:</span>
                  {attorneyPresets.map((pr) => (
                    <div
                      key={pr.id}
                      className="inline-flex items-center rounded-lg bg-white border border-blue-200 overflow-hidden text-[11px] font-bold"
                    >
                      <button
                        type="button"
                        onClick={() => handleApplyAttorneyPreset(pr)}
                        className="px-2.5 py-1 text-blue-800 hover:bg-blue-50 cursor-pointer"
                      >
                        {pr.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(pr.id)}
                        className="px-1.5 py-1 text-gray-400 hover:text-rose-600 border-l border-blue-100 cursor-pointer"
                        title="ลบโปรไฟล์นี้"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    ขอมอบอำนาจให้ (ชื่อบุคคล)
                  </label>
                  <input
                    type="text"
                    value={record.poaData.attorneyName}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyName: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">อายุ (ปี)</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyAge}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyAge: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    เลขประจำตัวประชาชน
                  </label>
                  <input
                    type="text"
                    value={record.poaData.attorneyCitizenId}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyCitizenId: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">อยู่บ้านเลขที่</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyAddressNo}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyAddressNo: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">หมู่ที่</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyMoo}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyMoo: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">แขวง/ตำบล</label>
                  <input
                    type="text"
                    value={record.poaData.attorneySubDistrict}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneySubDistrict: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">เขต/อำเภอ</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyDistrict}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyDistrict: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">จังหวัด</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyProvince}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyProvince: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">รหัสไปรษณีย์</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyPostalCode}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyPostalCode: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">เบอร์โทรศัพท์</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyPhone}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyPhone: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">Email (ถ้ามี)</label>
                  <input
                    type="text"
                    value={record.poaData.attorneyEmail}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyEmail: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Scope Checkboxes 1..4 */}
            <div className="space-y-2">
              <label className="text-xs font-black text-gray-800 block">
                ขอบเขตอำนาจที่มอบหมาย (ข้อที่ไม่ติ๊ก ระบบจะใส่เครื่องหมายขีด “–” ตามระเบียบการไฟฟ้าอัตโนมัติ)
              </label>
              {(
                [
                  {
                    k: 'scope1',
                    label:
                      '1. ยื่นแบบคำขอเชื่อมต่อเครื่องกำเนิดไฟฟ้ากับระบบโครงข่ายไฟฟ้า และเอกสารที่เกี่ยวข้องทั้งหมด',
                  },
                  {
                    k: 'scope2',
                    label:
                      '2. ลงนามในเอกสาร แก้ไข รับรองเอกสาร ประสานงาน ให้ถ้อยคำ รับ-ส่งเอกสารที่เกี่ยวข้องทั้งหมด',
                  },
                  {
                    k: 'scope3',
                    label: '3. ลงนามรับทราบ ยอมรับ เงื่อนไขในการขอเชื่อมต่อเครื่องกำเนิดไฟฟ้า',
                  },
                ] as const
              ).map((sc) => (
                <label
                  key={sc.k}
                  className="flex items-center gap-2.5 text-xs font-medium text-gray-800 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={record.poaData[sc.k]}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, [sc.k]: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 rounded text-[#ff2301]"
                  />
                  <span>{sc.label}</span>
                </label>
              ))}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label className="flex items-center gap-2.5 text-xs font-medium text-gray-800 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={record.poaData.scope4}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, scope4: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 rounded text-[#ff2301]"
                  />
                  <span>4. อื่น ๆ (ระบุ):</span>
                </label>
                <input
                  type="text"
                  value={record.poaData.scope4Detail}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, scope4Detail: e.target.value },
                    }))
                  }
                  placeholder="ระบุรายละเอียดเพิ่มเติม (ถ้ามี)..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>
            </div>

            {/* Symmetrical 2x2 POA Signatures Matrix */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-gray-100 items-stretch">
              <div className="p-4 rounded-xl bg-gray-50/70 border border-gray-200 flex flex-col justify-between gap-3 h-full">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    ชื่อผู้มอบอำนาจ (ตัวบรรจงใต้ลายเซ็น)
                  </label>
                  <input
                    type="text"
                    value={record.poaData.grantorSignerName}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, grantorSignerName: e.target.value },
                      }))
                    }
                    placeholder={record.poaData.grantorOrgName || 'ชื่อผู้มอบอำนาจ (ตัวบรรจง)'}
                    className="w-full h-9 px-3 text-xs font-bold rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <SurveySignatureBox
                  title="ลายเซ็นผู้มอบอำนาจ (ลูกค้า)"
                  subtitle="เว้นว่างเพื่อปริ้นท์ให้ลูกค้าเซ็นสดพร้อมประทับตราได้"
                  signerName={record.poaData.grantorSignerName || record.poaData.grantorOrgName}
                  value={record.poaData.grantorSignUrl}
                  onChange={(url) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, grantorSignUrl: url },
                    }))
                  }
                />
              </div>

              <div className="p-4 rounded-xl bg-gray-50/70 border border-gray-200 flex flex-col justify-between gap-3 h-full">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    ชื่อผู้รับมอบอำนาจ (ตัวบรรจงใต้ลายเซ็น)
                  </label>
                  <input
                    type="text"
                    value={record.poaData.attorneyName}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, attorneyName: e.target.value },
                      }))
                    }
                    placeholder="ชื่อผู้รับมอบอำนาจ (ตัวบรรจง)"
                    className="w-full h-9 px-3 text-xs font-bold rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <SurveySignatureBox
                  title="ลายเซ็นผู้รับมอบอำนาจ"
                  subtitle="พนักงานผู้เดินเรื่องยื่นเอกสาร"
                  signerName={record.poaData.attorneyName}
                  savedKeyName={record.poaData.attorneyName || 'poa_attorney'}
                  value={record.poaData.attorneySignUrl}
                  onChange={(url) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, attorneySignUrl: url },
                    }))
                  }
                />
              </div>

              <div className="p-4 rounded-xl bg-gray-50/70 border border-gray-200 flex flex-col justify-between gap-3 h-full">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    ชื่อพยานคนที่ 1 (ตัวบรรจงใต้ลายเซ็น)
                  </label>
                  <input
                    type="text"
                    value={record.poaData.witness1Name}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, witness1Name: e.target.value },
                      }))
                    }
                    placeholder="ชื่อพยานคนที่ 1 (ตัวบรรจง)"
                    className="w-full h-9 px-3 text-xs font-bold rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <SurveySignatureBox
                  title="ลายเซ็นพยานคนที่ 1"
                  subtitle="พยานรับรองการมอบอำนาจ"
                  signerName={record.poaData.witness1Name}
                  savedKeyName={record.poaData.witness1Name || 'poa_witness1'}
                  accentColor="slate"
                  value={record.poaData.witness1SignUrl}
                  onChange={(url) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, witness1SignUrl: url },
                    }))
                  }
                />
              </div>

              <div className="p-4 rounded-xl bg-gray-50/70 border border-gray-200 flex flex-col justify-between gap-3 h-full">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 block mb-1">
                    ชื่อพยานคนที่ 2 (ตัวบรรจงใต้ลายเซ็น)
                  </label>
                  <input
                    type="text"
                    value={record.poaData.witness2Name}
                    onChange={(e) =>
                      updateRecord((prev) => ({
                        ...prev,
                        poaData: { ...prev.poaData, witness2Name: e.target.value },
                      }))
                    }
                    placeholder="ชื่อพยานคนที่ 2 (ตัวบรรจง)"
                    className="w-full h-9 px-3 text-xs font-bold rounded-lg border border-gray-200 bg-white outline-none"
                  />
                </div>
                <SurveySignatureBox
                  title="ลายเซ็นพยานคนที่ 2"
                  subtitle="พยานรับรองการมอบอำนาจ"
                  signerName={record.poaData.witness2Name}
                  savedKeyName={record.poaData.witness2Name || 'poa_witness2'}
                  accentColor="slate"
                  value={record.poaData.witness2SignUrl}
                  onChange={(url) =>
                    updateRecord((prev) => ({
                      ...prev,
                      poaData: { ...prev.poaData, witness2SignUrl: url },
                    }))
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 4: SELF-CERTIFICATION & ATTACHMENTS 1..9 (DOCX) ── */}
      {subTab === 'self_cert' && (
        <div className="space-y-5">
          {/* Section A: Cover Page Fields */}
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-sm font-black text-gray-900">
                  แบบฟอร์มรับรองตนเองการติดตั้งระบบผลิตไฟฟ้าพลังงานแสงอาทิตย์ ({authMeta.shortNameTh})
                </h3>
                <p className="text-xs text-gray-500">
                  ข้อมูลหน้า 1 + ดึงรูปถ่ายอัตโนมัติจากแท็บแบบฟอร์มโซลาร์ลงเอกสารแนบ 1–8 + ลายเซ็นวิศวกรท้ายทุกแผ่น
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenPdf('self_cert', 'inline')}
                className="h-9 px-3.5 rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Sparkles size={14} />
                <span>เปิดพรีวิวเล่มรับรองตนเอง (PDF)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  ชื่อผู้ใช้ไฟฟ้า (ตรงตามบิลค่าไฟ)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.electricityUserName}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: {
                        ...prev.selfCertData,
                        electricityUserName: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  เลขที่คำขอในระบบ {authMeta.portalName}
                </label>
                <input
                  type="text"
                  value={record.selfCertData.ppimRequestNo}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      ppimRequestNo: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        ppimRequestNo: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  หมายเลขผู้ใช้ไฟฟ้า (CA)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.caNumber}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      caNumber: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        caNumber: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  กำลังผลิตติดตั้งแผง PV (kWp)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.pvCapacityKwp}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      pvCapacityKwp: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        pvCapacityKwp: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  กำลังผลิต Inverter (kW)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.inverterCapacityKw}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      inverterCapacityKw: e.target.value,
                      selfCertData: {
                        ...prev.selfCertData,
                        inverterCapacityKw: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  value={record.selfCertData.phone}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: { ...prev.selfCertData, phone: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">อีเมล</label>
                <input
                  type="text"
                  value={record.selfCertData.email}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: { ...prev.selfCertData, email: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-gray-700 min-h-[20px] flex items-center mb-1">
                  สถานที่ติดตั้งระบบผลิตไฟฟ้า
                </label>
                <input
                  type="text"
                  value={record.selfCertData.installationAddress}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: {
                        ...prev.selfCertData,
                        installationAddress: e.target.value,
                      },
                    }))
                  }
                  className="w-full h-9 px-3 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 min-h-[20px] flex items-center mb-1">
                  พิกัด Latitude (เอกสารแนบ 1)
                </label>
                <input
                  type="text"
                  value={record.selfCertData.latitude}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: { ...prev.selfCertData, latitude: e.target.value },
                    }))
                  }
                  placeholder="เช่น 13.756331"
                  className="w-full h-9 px-3 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>

              <div>
                <div className="min-h-[20px] flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-gray-700">พิกัด Longitude</label>
                  <button
                    type="button"
                    onClick={handleUseBrowserGps}
                    className="text-[11px] font-bold text-[#ff2301] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin size={11} />
                    <span>ดึงพิกัดปัจจุบัน</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={record.selfCertData.longitude}
                  onChange={(e) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: { ...prev.selfCertData, longitude: e.target.value },
                    }))
                  }
                  placeholder="เช่น 100.501762"
                  className="w-full h-9 px-3 text-xs font-mono rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section B: Attachments 1..8 Photo Cards */}
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-sm font-black text-gray-900">
                  รูปถ่ายประกอบ เอกสารแนบ 1 ถึง 8 (เชื่อมอัตโนมัติจากแท็บแบบฟอร์มโซลาร์ + อัปโหลดเพิ่มได้)
                </h4>
                <p className="text-xs text-gray-500">
                  รูปที่ช่างถ่ายในแท็บแบบฟอร์มโซลาร์จะแสดงขึ้นให้อัตโนมัติ สามารถกดเพิ่มรูปเฉพาะเล่มขออนุญาตได้ทุกหัวข้อ
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {SELF_CERT_ATTACHMENT_DEFS.map((def) => {
                const sec = record.selfCertData.sections?.[def.key] || {
                  useProjectChecklistPhotos: true,
                  excludedChecklistUrls: [],
                  extraPhotoUrls: [],
                  caption: '',
                };
                const mergedPhotos = resolveSelfCertAttachmentPhotos(
                  def,
                  record.selfCertData,
                  project.checklistImages
                );
                const extraSet = new Set(sec.extraPhotoUrls || []);
                const isUploading = uploadingTarget === def.key;

                return (
                  <div
                    key={def.key}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 h-full ${
                      mergedPhotos.length > 0
                        ? 'bg-emerald-50/25 border-emerald-200'
                        : 'bg-gray-50/60 border-gray-200'
                    }`}
                  >
                    <div className="space-y-2.5 flex-1 flex flex-col justify-between">
                      <div className="flex items-start justify-between gap-2 min-h-[42px]">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-gray-900 text-white">
                            {def.pageHeaderLabel}
                          </span>
                          <h5 className="text-xs font-black text-gray-900 mt-1">
                            {def.topicHeading}
                          </h5>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold shrink-0 ${
                            mergedPhotos.length > 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {mergedPhotos.length} รูป
                        </span>
                      </div>

                      {mergedPhotos.length > 0 ? (
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
                          {mergedPhotos.map((url, pIdx) => {
                            const isExtra = extraSet.has(url);
                            return (
                              <div
                                key={`${url}-${pIdx}`}
                                className="relative group aspect-square rounded-lg border border-gray-200 bg-white overflow-hidden"
                              >
                                <a href={url} target="_blank" rel="noopener noreferrer">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={url}
                                    alt={def.pageHeaderLabel}
                                    className="w-full h-full object-cover"
                                  />
                                </a>
                                <button
                                  type="button"
                                  title={
                                    isExtra
                                      ? 'ลบรูปที่อัปโหลดเพิ่มนี้'
                                      : 'ซ่อนรูปนี้จากเล่มขออนุญาต (ไม่ลบรูปในเช็คลิสต์ช่าง)'
                                  }
                                  onClick={() =>
                                    updateRecord((prev) => {
                                      const curSec = prev.selfCertData.sections?.[def.key] || sec;
                                      const nextSec = isExtra
                                        ? {
                                            ...curSec,
                                            extraPhotoUrls: curSec.extraPhotoUrls.filter(
                                              (u) => u !== url
                                            ),
                                          }
                                        : {
                                            ...curSec,
                                            excludedChecklistUrls: [
                                              ...(curSec.excludedChecklistUrls || []),
                                              url,
                                            ],
                                          };
                                      return {
                                        ...prev,
                                        selfCertData: {
                                          ...prev.selfCertData,
                                          sections: {
                                            ...prev.selfCertData.sections,
                                            [def.key]: nextSec,
                                          },
                                        },
                                      };
                                    })
                                  }
                                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-600 text-white text-xs flex items-center justify-center opacity-90 cursor-pointer"
                                >
                                  ×
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="py-5 rounded-lg border border-dashed border-gray-300 bg-white text-center text-[11px] text-gray-400">
                          ยังไม่มีรูปในหัวข้อนี้ — กดปุ่มอัปโหลดรูปด้านล่างได้เลย
                        </div>
                      )}

                      <input
                        type="text"
                        value={sec.caption || ''}
                        onChange={(e) =>
                          updateRecord((prev) => ({
                            ...prev,
                            selfCertData: {
                              ...prev.selfCertData,
                              sections: {
                                ...prev.selfCertData.sections,
                                [def.key]: {
                                  ...sec,
                                  caption: e.target.value,
                                },
                              },
                            },
                          }))
                        }
                        placeholder="คำอธิบายใต้หัวข้อเพิ่มเติม (เช่น ยี่ห้อ/รุ่นแผง หรือขนาดเบรกเกอร์)..."
                        className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-gray-200 bg-white outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {(sec.excludedChecklistUrls || []).length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            updateRecord((prev) => ({
                              ...prev,
                              selfCertData: {
                                ...prev.selfCertData,
                                sections: {
                                  ...prev.selfCertData.sections,
                                  [def.key]: {
                                    ...sec,
                                    excludedChecklistUrls: [],
                                  },
                                },
                              },
                            }))
                          }
                          className="text-[11px] font-bold text-gray-600 hover:text-gray-900 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw size={11} />
                          <span>คืนค่ารูปที่ซ่อน ({sec.excludedChecklistUrls.length})</span>
                        </button>
                      ) : (
                        <span className="text-[10px] text-gray-400">ดึงรูปอัตโนมัติ + เพิ่มเองได้</span>
                      )}

                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() =>
                          triggerFilePicker(async (files) => {
                            setUploadingTarget(def.key);
                            try {
                              const urls: string[] = [];
                              for (const f of files) {
                                urls.push(await uploadFileToStorage(f));
                              }
                              updateRecord((prev) => {
                                const curSec = prev.selfCertData.sections?.[def.key] || sec;
                                return {
                                  ...prev,
                                  selfCertData: {
                                    ...prev.selfCertData,
                                    sections: {
                                      ...prev.selfCertData.sections,
                                      [def.key]: {
                                        ...curSec,
                                        extraPhotoUrls: [...curSec.extraPhotoUrls, ...urls],
                                      },
                                    },
                                  },
                                };
                              });
                            } catch (err) {
                              Swal.fire({
                                icon: 'error',
                                title: 'อัปโหลดรูปไม่สำเร็จ',
                                text: err instanceof Error ? err.message : '',
                              });
                            } finally {
                              setUploadingTarget(null);
                            }
                          })
                        }
                        className="h-8 px-3 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isUploading ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Camera size={13} />
                        )}
                        <span>+ อัปโหลดรูปเพิ่ม</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section C: Signatures & Engineer กว. Attachment 9 */}
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-sm font-black text-gray-900">
                  ลายเซ็นผู้รับรองตนเอง &amp; วิศวกรผู้ควบคุมงาน (พร้อมเอกสารแนบ 9 ใบ กว.)
                </h4>
                <p className="text-xs text-gray-500">
                  ลายเซ็นวิศวกรที่บันทึกไว้จะถูกนำไปวางท้ายกระดาษของเอกสารแนบทุกหน้าให้อัตโนมัติเมื่อเลือกโหมดฝังลายเซ็น
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveEngineerPreset}
                className="h-8 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start"
              >
                <BookmarkPlus size={13} />
                <span>บันทึกโปรไฟล์วิศวกร กว. ไว้ใช้ซ้ำ</span>
              </button>
            </div>

            {engineerPresets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-indigo-800">เลือกวิศวกรด่วน:</span>
                {engineerPresets.map((pr) => (
                  <div
                    key={pr.id}
                    className="inline-flex items-center rounded-lg bg-indigo-50/60 border border-indigo-200 overflow-hidden text-[11px] font-bold"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyEngineerPreset(pr)}
                      className="px-2.5 py-1 text-indigo-900 hover:bg-indigo-100 cursor-pointer"
                    >
                      {pr.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePreset(pr.id)}
                      className="px-1.5 py-1 text-gray-400 hover:text-rose-600 border-l border-indigo-200 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
              {/* Customer Signer */}
              <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 flex flex-col justify-between gap-3.5 h-full">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">
                      ชื่อผู้ใช้ไฟฟ้า / ผู้รับมอบอำนาจ
                    </label>
                    <input
                      type="text"
                      value={record.selfCertData.customerSignerName}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          selfCertData: {
                            ...prev.selfCertData,
                            customerSignerName: e.target.value,
                          },
                        }))
                      }
                      className="w-full h-9 px-3 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">
                      ลงวันที่
                    </label>
                    <input
                      type="date"
                      value={toInputDateVal(record.selfCertData.customerSignDate)}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          selfCertData: {
                            ...prev.selfCertData,
                            customerSignDate: e.target.value,
                          },
                        }))
                      }
                      className="w-full h-9 px-3 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                    />
                  </div>
                </div>

                <SurveySignatureBox
                  title="ลายเซ็นดิจิทัล ผู้ใช้ไฟฟ้า / ผู้รับมอบอำนาจ"
                  subtitle="แสดงในหน้า 1 เมื่อเลือกโหมดฝังลายเซ็นครบทุกหน้า"
                  signerName={record.selfCertData.customerSignerName}
                  value={record.selfCertData.customerSignUrl}
                  onChange={(url) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: { ...prev.selfCertData, customerSignUrl: url },
                    }))
                  }
                />
              </div>

              {/* Engineer Signer (Matched Height with Customer Signer) */}
              <div className="p-4 rounded-xl bg-indigo-50/30 border border-indigo-200/80 flex flex-col justify-between gap-3.5 h-full">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">
                      ชื่อ-สกุล วิศวกรผู้รับรอง
                    </label>
                    <input
                      type="text"
                      value={record.selfCertData.engineerName}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          selfCertData: {
                            ...prev.selfCertData,
                            engineerName: e.target.value,
                          },
                        }))
                      }
                      placeholder="เช่น นายกิตติพงศ์ ใจซื่อ"
                      className="w-full h-9 px-3 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">
                      เลขทะเบียน กว.
                    </label>
                    <input
                      type="text"
                      value={record.selfCertData.engineerLicenseNo}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          selfCertData: {
                            ...prev.selfCertData,
                            engineerLicenseNo: e.target.value,
                          },
                        }))
                      }
                      placeholder="เช่น สฟก.12345"
                      className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-600 block mb-1">
                      ลงวันที่
                    </label>
                    <input
                      type="date"
                      value={toInputDateVal(record.selfCertData.engineerSignDate)}
                      onChange={(e) =>
                        updateRecord((prev) => ({
                          ...prev,
                          selfCertData: {
                            ...prev.selfCertData,
                            engineerSignDate: e.target.value,
                          },
                        }))
                      }
                      className="w-full h-9 px-3 text-xs rounded-lg border border-gray-200 bg-white outline-none"
                    />
                  </div>
                </div>

                <SurveySignatureBox
                  title="ลายเซ็นดิจิทัล วิศวกรผู้รับรอง (ฝังท้ายกระดาษทุกหน้าอัตโนมัติ)"
                  subtitle="ระบบจะวางลายเซ็นนี้ในหน้า 1 และท้ายเอกสารแนบ 1–9 ทุกแผ่น"
                  signerName={record.selfCertData.engineerName}
                  savedKeyName={record.selfCertData.engineerName || 'pea_engineer'}
                  value={record.selfCertData.engineerSignUrl}
                  onChange={(url) =>
                    updateRecord((prev) => ({
                      ...prev,
                      selfCertData: { ...prev.selfCertData, engineerSignUrl: url },
                    }))
                  }
                />
              </div>
            </div>

            {/* Mandatory Attachment 9 Section: 2 Required Engineer Documents */}
            <div
              id="pea-attachment-9-card"
              className={`p-4 sm:p-5 rounded-2xl border space-y-4 transition ${
                progress.hasEngineerLicense
                  ? 'bg-emerald-50/25 border-emerald-200'
                  : 'bg-rose-50/35 border-rose-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-200/70">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-indigo-700 text-white text-[10px] font-black uppercase">
                      เอกสารแนบ 9
                    </span>
                    <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black">
                      บังคับแนบครบทั้ง 2 รายการ *
                    </span>
                    <span className="text-xs font-black text-gray-900">
                      สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองสภาวิศวกร
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-600">
                    รองรับทั้งไฟล์รูปภาพ (.jpg / .png) และไฟล์ PDF (.pdf) — ระบบจะรวมต่อท้ายเป็นหน้าเอกสารแนบ 9 ในเล่มรับรองตนเองให้อัตโนมัติ
                  </p>
                </div>

                <span
                  className={`px-3 py-1 rounded-full text-xs font-black shrink-0 self-start sm:self-center ${
                    progress.hasEngineerLicense
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-100 text-rose-800 border border-rose-200'
                  }`}
                >
                  {progress.hasEngineerLicense
                    ? 'แนบครบ 2/2 รายการแล้ว'
                    : `แนบแล้ว ${progress.engineerDocsAttachedCount}/2 รายการ`}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                {/* 9.1 สำเนาใบ กว. */}
                {(() => {
                  const gvFiles = record.selfCertData.engineerGvLicenseUrls || [];
                  const isUploadingGv = uploadingTarget === 'att_9_gv';
                  return (
                    <div
                      className={`p-4 rounded-xl border bg-white flex flex-col justify-between gap-3 h-full ${
                        gvFiles.length > 0 ? 'border-emerald-300' : 'border-rose-300'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                              เอกสารบังคับที่ 1
                            </span>
                            <h5 className="text-xs font-black text-gray-900 mt-1">
                              สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.){' '}
                              <span className="text-rose-600">*</span>
                            </h5>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              gvFiles.length > 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {gvFiles.length > 0 ? `แนบแล้ว (${gvFiles.length})` : 'ยังไม่แนบ *'}
                          </span>
                        </div>

                        {gvFiles.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {gvFiles.map((u, idx) => {
                              const isPdf = /\.pdf(?:$|\?)/i.test(u);
                              return (
                                <div
                                  key={`${u}-${idx}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-50/60 border border-indigo-200 text-[11px] font-bold text-indigo-900"
                                >
                                  <a
                                    href={u}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:underline inline-flex items-center gap-1"
                                  >
                                    {isPdf ? <FileText size={12} /> : <ExternalLink size={12} />}
                                    <span>สำเนาใบ กว. #{idx + 1}{isPdf ? ' (PDF)' : ''}</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRecord((prev) => {
                                        const nextGv = (
                                          prev.selfCertData.engineerGvLicenseUrls || []
                                        ).filter((_, i) => i !== idx);
                                        const curCouncil =
                                          prev.selfCertData.engineerCouncilCertUrls || [];
                                        return {
                                          ...prev,
                                          selfCertData: {
                                            ...prev.selfCertData,
                                            engineerGvLicenseUrls: nextGv,
                                            engineerLicenseFileUrls: Array.from(
                                              new Set([...nextGv, ...curCouncil])
                                            ),
                                          },
                                        };
                                      })
                                    }
                                    className="text-gray-400 hover:text-rose-600 cursor-pointer ml-1"
                                    title="ลบไฟล์นี้"
                                  >
                                    ×
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="py-4 px-3 rounded-lg border border-dashed border-rose-300 bg-rose-50/40 text-center text-[11px] font-semibold text-rose-700">
                            กรุณาแนบไฟล์สำเนาใบอนุญาต กว. อย่างน้อย 1 ไฟล์ (.jpg / .png / .pdf)
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isUploadingGv}
                        onClick={() =>
                          triggerFilePicker(async (files) => {
                            setUploadingTarget('att_9_gv');
                            try {
                              const urls: string[] = [];
                              for (const f of files) {
                                urls.push(await uploadFileToStorage(f));
                              }
                              updateRecord((prev) => {
                                const nextGv = [
                                  ...(prev.selfCertData.engineerGvLicenseUrls || []),
                                  ...urls,
                                ];
                                const curCouncil =
                                  prev.selfCertData.engineerCouncilCertUrls || [];
                                return {
                                  ...prev,
                                  selfCertData: {
                                    ...prev.selfCertData,
                                    engineerGvLicenseUrls: nextGv,
                                    engineerLicenseFileUrls: Array.from(
                                      new Set([...nextGv, ...curCouncil])
                                    ),
                                  },
                                };
                              });
                            } catch (err) {
                              Swal.fire({
                                icon: 'error',
                                title: 'อัปโหลดสำเนาใบ กว. ไม่สำเร็จ',
                                text: err instanceof Error ? err.message : '',
                              });
                            } finally {
                              setUploadingTarget(null);
                            }
                          })
                        }
                        className="h-9 w-full px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isUploadingGv ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Upload size={13} />
                        )}
                        <span>+ อัปโหลดสำเนาใบ กว.</span>
                      </button>
                    </div>
                  );
                })()}

                {/* 9.2 หนังสือรับรองสภาวิศวกร */}
                {(() => {
                  const councilFiles = record.selfCertData.engineerCouncilCertUrls || [];
                  const isUploadingCouncil = uploadingTarget === 'att_9_council';
                  return (
                    <div
                      className={`p-4 rounded-xl border bg-white flex flex-col justify-between gap-3 h-full ${
                        councilFiles.length > 0 ? 'border-emerald-300' : 'border-rose-300'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                              เอกสารบังคับที่ 2
                            </span>
                            <h5 className="text-xs font-black text-gray-900 mt-1">
                              หนังสือรับรองสภาวิศวกร <span className="text-rose-600">*</span>
                            </h5>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              councilFiles.length > 0
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {councilFiles.length > 0
                              ? `แนบแล้ว (${councilFiles.length})`
                              : 'ยังไม่แนบ *'}
                          </span>
                        </div>

                        {councilFiles.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {councilFiles.map((u, idx) => {
                              const isPdf = /\.pdf(?:$|\?)/i.test(u);
                              return (
                                <div
                                  key={`${u}-${idx}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-50/60 border border-indigo-200 text-[11px] font-bold text-indigo-900"
                                >
                                  <a
                                    href={u}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:underline inline-flex items-center gap-1"
                                  >
                                    {isPdf ? <FileText size={12} /> : <ExternalLink size={12} />}
                                    <span>
                                      หนังสือรับรองสภาวิศวกร #{idx + 1}
                                      {isPdf ? ' (PDF)' : ''}
                                    </span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateRecord((prev) => {
                                        const curGv =
                                          prev.selfCertData.engineerGvLicenseUrls || [];
                                        const nextCouncil = (
                                          prev.selfCertData.engineerCouncilCertUrls || []
                                        ).filter((_, i) => i !== idx);
                                        return {
                                          ...prev,
                                          selfCertData: {
                                            ...prev.selfCertData,
                                            engineerCouncilCertUrls: nextCouncil,
                                            engineerLicenseFileUrls: Array.from(
                                              new Set([...curGv, ...nextCouncil])
                                            ),
                                          },
                                        };
                                      })
                                    }
                                    className="text-gray-400 hover:text-rose-600 cursor-pointer ml-1"
                                    title="ลบไฟล์นี้"
                                  >
                                    ×
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="py-4 px-3 rounded-lg border border-dashed border-rose-300 bg-rose-50/40 text-center text-[11px] font-semibold text-rose-700">
                            กรุณาแนบไฟล์หนังสือรับรองสภาวิศวกร อย่างน้อย 1 ไฟล์ (.jpg / .png / .pdf)
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isUploadingCouncil}
                        onClick={() =>
                          triggerFilePicker(async (files) => {
                            setUploadingTarget('att_9_council');
                            try {
                              const urls: string[] = [];
                              for (const f of files) {
                                urls.push(await uploadFileToStorage(f));
                              }
                              updateRecord((prev) => {
                                const curGv = prev.selfCertData.engineerGvLicenseUrls || [];
                                const nextCouncil = [
                                  ...(prev.selfCertData.engineerCouncilCertUrls || []),
                                  ...urls,
                                ];
                                return {
                                  ...prev,
                                  selfCertData: {
                                    ...prev.selfCertData,
                                    engineerCouncilCertUrls: nextCouncil,
                                    engineerLicenseFileUrls: Array.from(
                                      new Set([...curGv, ...nextCouncil])
                                    ),
                                  },
                                };
                              });
                            } catch (err) {
                              Swal.fire({
                                icon: 'error',
                                title: 'อัปโหลดหนังสือรับรองสภาวิศวกรไม่สำเร็จ',
                                text: err instanceof Error ? err.message : '',
                              });
                            } finally {
                              setUploadingTarget(null);
                            }
                          })
                        }
                        className="h-9 w-full px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isUploadingCouncil ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Upload size={13} />
                        )}
                        <span>+ อัปโหลดหนังสือรับรองสภาวิศวกร</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 5: PDF EXPORT & SIGNATURE PRINT MODE ── */}
      {subTab === 'pdf_export' && (
        <div className="space-y-5">
          {/* Signature Mode Selector */}
          <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2.5 border-b border-gray-100 pb-3">
              <div className="w-8 h-8 rounded-lg bg-red-50 text-[#ff2301] flex items-center justify-center border border-red-200">
                <PenTool size={16} />
              </div>
              <div>
                <h3 className="text-sm font-black text-gray-900">
                  เลือกรูปแบบการแสดงลายเซ็นในไฟล์ PDF (เลือกสลับได้ทั้งแบบฝังลายเซ็นและเว้นว่างเซ็นสด)
                </h3>
                <p className="text-xs text-gray-500">
                  ปรับโหมดด้านล่างได้ตลอดเวลาโดยที่รูปลายเซ็นดิจิทัลที่บันทึกไว้จะไม่สูญหาย
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-stretch">
              {SIGNATURE_MODE_OPTIONS.map((opt) => {
                const selected = record.signatureMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      updateRecord((prev) => ({
                        ...prev,
                        signatureMode: opt.value as SignaturePrintMode,
                      }))
                    }
                    className={`p-4 rounded-xl border text-left transition flex flex-col justify-between gap-2.5 h-full cursor-pointer ${
                      selected
                        ? 'bg-red-50/70 border-[#ff2301] ring-1 ring-[#ff2301]/25'
                        : 'bg-gray-50 border-gray-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-black text-gray-900 leading-snug">
                        {opt.label}
                      </span>
                      {selected ? (
                        <Check size={16} className="text-[#ff2301] shrink-0" />
                      ) : opt.value === 'BLANK_FOR_WET_SIGN' ? (
                        <EyeOff size={15} className="text-gray-400 shrink-0" />
                      ) : (
                        <Eye size={15} className="text-gray-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 leading-relaxed">{opt.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Symmetrical Document Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col justify-between gap-4 shadow-2xs h-full">
              <div className="space-y-1.5">
                <span className="px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-black">
                  ชุดเตรียมเอกสารลูกค้า (3 หน้า)
                </span>
                <h4 className="text-sm font-black text-gray-900">
                  1. รายการเอกสารขออนุญาต + รูปประกอบ + หนังสือมอบอำนาจ
                </h4>
                <p className="text-xs text-gray-500 leading-relaxed">
                  ประกอบด้วยใบปะหน้าตารางเอกสาร ({appMeta.label}) หน้ารายการรูปถ่าย และหนังสือมอบอำนาจ{' '}
                  {authMeta.shortNameTh} ครบชุด
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenPdf('checklist_pack', 'inline')}
                  className="h-10 rounded-xl border border-gray-300 hover:bg-gray-50 text-gray-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye size={14} />
                  <span>เปิดพรีวิว</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPdf('checklist_pack', 'download')}
                  className="h-10 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} />
                  <span>ดาวน์โหลด</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col justify-between gap-4 shadow-2xs h-full">
              <div className="space-y-1.5">
                <span className="px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-black">
                  เอกสารเดี่ยว (1 หน้า)
                </span>
                <h4 className="text-sm font-black text-gray-900">
                  2. เฉพาะหนังสือมอบอำนาจ ({authMeta.shortNameTh})
                </h4>
                <p className="text-xs text-gray-500 leading-relaxed">
                  ส่งเฉพาะหน้าหนังสือมอบอำนาจติดอากรแสตมป์ 30 บาท ให้ผู้มีอำนาจลงนามเซ็นและประทับตราก่อนล่วงหน้า
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenPdf('poa_only', 'inline')}
                  className="h-10 rounded-xl border border-gray-300 hover:bg-gray-50 text-gray-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye size={14} />
                  <span>เปิดพรีวิว</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPdf('poa_only', 'download')}
                  className="h-10 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} />
                  <span>ดาวน์โหลด</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-red-200 p-5 flex flex-col justify-between gap-4 shadow-2xs h-full">
              <div className="space-y-2">
                <span className="px-2.5 py-0.5 rounded-md bg-red-50 text-[#ff2301] border border-red-200 text-[10px] font-black">
                  เล่มยื่นระบบ {authMeta.portalName} (ครบทุกหน้า)
                </span>
                <h4 className="text-sm font-black text-gray-900">
                  3. แบบฟอร์มรับรองตนเอง + เอกสารแนบ 1–9
                </h4>
                <p className="text-xs text-gray-500 leading-relaxed">
                  ใบรับรองตนเองพร้อมตราการไฟฟ้า + รูปถ่ายเอกสารแนบ 1–8 + สำเนาใบ กว. และหนังสือรับรองสภาวิศวกร (แนบ 9) พร้อมลายเซ็นวิศวกรรับรองทุกแผ่นตามโหมดที่เลือก
                </p>

                {!progress.hasEngineerLicense && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 space-y-1.5">
                    <p className="font-black flex items-center gap-1">
                      <AlertCircle size={13} className="text-rose-600 shrink-0" />
                      <span>ต้องแนบเอกสารแนบ 9 ให้ครบก่อนออก PDF ({progress.engineerDocsAttachedCount}/2)</span>
                    </p>
                    <button
                      type="button"
                      onClick={jumpToAttachment9}
                      className="text-[11px] font-black text-[#ff2301] hover:underline cursor-pointer"
                    >
                      + ไปแนบสำเนาใบ กว. และหนังสือรับรองสภาวิศวกร →
                    </button>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenPdf('self_cert', 'inline')}
                  className="h-10 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-[#ff2301] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye size={14} />
                  <span>เปิดพรีวิว</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPdf('self_cert', 'download')}
                  className="h-10 rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} />
                  <span>ดาวน์โหลด</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
