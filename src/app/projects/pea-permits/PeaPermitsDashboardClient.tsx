'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  BellRing,
  Building2,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileSignature,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  Search,
  Sparkles,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import Swal from 'sweetalert2';
import {
  APPLICANT_TYPE_META,
  UTILITY_AUTHORITY_META,
  WORKFLOW_STATUS_OPTIONS,
  type PeaPermitWorkflowStatus,
  type PermitApplicantType,
  type UtilityAuthority,
} from '@/app/lib/peaPermitConfig';
import {
  acknowledgePeaPermitAdminReview,
  type PeaPermitDashboardItem,
} from '@/app/actions/peaPermits';

interface UnstartedProjectOption {
  id: string;
  projectNumber: string;
  name: string;
  clientName: string;
  province: string;
  projectCategory: string;
  jobNumber: string;
}

interface Props {
  initialItems: PeaPermitDashboardItem[];
  unstartedProjects: UnstartedProjectOption[];
  canReviewAsAdmin: boolean;
  canViewAll: boolean;
  currentUser: {
    id: string;
    fullName: string;
    role: string;
  };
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

export default function PeaPermitsDashboardClient({
  initialItems,
  unstartedProjects,
  canReviewAsAdmin,
  canViewAll,
}: Props) {
  const router = useRouter();
  const [items, setItems] = useState<PeaPermitDashboardItem[]>(initialItems);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [authorityFilter, setAuthorityFilter] = useState<'ALL' | UtilityAuthority>('ALL');
  const [applicantFilter, setApplicantFilter] = useState<'ALL' | PermitApplicantType>('ALL');
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  const [showPickerModal, setShowPickerModal] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');

  const kpis = useMemo(() => {
    const total = items.length;
    const pendingAdmin = items.filter((i) => i.permit.pendingAdminReview).length;
    const preparing = items.filter((i) =>
      ['COLLECTING_DOCS', 'PENDING_SIGNATURES', 'READY_TO_SUBMIT'].includes(
        i.permit.workflowStatus
      )
    ).length;
    const inPortal = items.filter((i) =>
      ['SUBMITTED_PORTAL', 'UTILITY_INSPECTION'].includes(i.permit.workflowStatus)
    ).length;
    const approved = items.filter(
      (i) => i.permit.workflowStatus === 'APPROVED_CONNECTED'
    ).length;
    return { total, pendingAdmin, preparing, inPortal, approved };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'PENDING_ADMIN' && !item.permit.pendingAdminReview) {
        return false;
      }
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'PENDING_ADMIN' &&
        item.permit.workflowStatus !== statusFilter
      ) {
        return false;
      }
      if (authorityFilter !== 'ALL' && item.permit.authority !== authorityFilter) {
        return false;
      }
      if (applicantFilter !== 'ALL' && item.permit.applicantType !== applicantFilter) {
        return false;
      }

      if (!q) return true;
      return (
        item.project.projectNumber.toLowerCase().includes(q) ||
        item.project.name.toLowerCase().includes(q) ||
        item.project.clientName.toLowerCase().includes(q) ||
        item.project.jobNumber.toLowerCase().includes(q) ||
        item.project.province.toLowerCase().includes(q) ||
        item.permit.ppimRequestNo.toLowerCase().includes(q) ||
        item.permit.caNumber.toLowerCase().includes(q) ||
        (item.permit.lastSubmittedByName || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter, authorityFilter, applicantFilter]);

  const filteredPickerProjects = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    // Non-Project-Admin roles must search by PJ/JB/customer (at least 2 chars) instead of seeing all projects upfront
    if (!canViewAll && q.length < 2) {
      return [];
    }
    if (!q) return unstartedProjects.slice(0, 60);
    return unstartedProjects
      .filter(
        (p) =>
          p.projectNumber.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.clientName.toLowerCase().includes(q) ||
          p.jobNumber.toLowerCase().includes(q) ||
          p.province.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [unstartedProjects, pickerSearch, canViewAll]);

  const handleQuickAcknowledge = async (projectId: string) => {
    setAcknowledgingId(projectId);
    try {
      const res = await acknowledgePeaPermitAdminReview(projectId);
      if (!res.success || !res.record) {
        Swal.fire({
          icon: 'error',
          title: 'ไม่สามารถตรวจรับสรุปได้',
          text: res.error || '',
        });
        return;
      }
      setItems((prev) =>
        prev.map((it) =>
          it.project.id === projectId ? { ...it, permit: res.record!, isSavedInDb: true } : it
        )
      );
      window.dispatchEvent(new Event('pea-permit-updated'));
      Swal.fire({
        icon: 'success',
        title: 'ตรวจรับสรุปเรียบร้อย',
        timer: 1300,
        showConfirmButton: false,
      });
    } finally {
      setAcknowledgingId(null);
    }
  };

  return (
    <div className="p-3 sm:p-6 md:p-8 pb-24 max-w-[1680px] mx-auto space-y-5 sm:space-y-6">
      {/* ── 1. Header Banner ── */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#ff2301] text-white flex items-center justify-center shrink-0 shadow-sm shadow-red-200">
            <Zap size={24} />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-2xl font-black text-gray-900 tracking-tight">
                {canViewAll
                  ? 'ศูนย์ติดตามการขออนุญาตขนานไฟฟ้า (PEA / MEA Dashboard)'
                  : 'รายการส่งข้อมูลขออนุญาตการไฟฟ้า (เฉพาะรายการของฉัน)'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-[#ff2301] border border-red-200 text-xs font-bold">
                {canViewAll ? 'มุมมองแอดมินโปรเจค (เห็นทั้งหมด)' : 'เห็นเฉพาะรายการของคุณ'}
              </span>
            </div>
            <p className="text-xs text-gray-500">
              {canViewAll
                ? 'แดชบอร์ดรวมทุกโปรเจกต์สำหรับแอดมินโปรเจค • ตรวจสอบเอกสารลูกค้า หนังสือมอบอำนาจ และเล่มแบบฟอร์มรับรองตนเองที่ทุกแผนกส่งเข้ามา'
                : 'แสดงเฉพาะโครงการที่คุณรับผิดชอบหรือเป็นผู้กรอกส่งสรุปเท่านั้น (ข้อมูลรวมทุกโปรเจกต์สงวนสิทธิ์เฉพาะ Role แอดมินโปรเจค)'}
            </p>
          </div>
        </div>

        <div
          className={`${
            canViewAll
              ? 'grid grid-cols-1 sm:grid-cols-2 lg:flex'
              : 'flex'
          } items-center gap-2.5 w-full lg:w-auto shrink-0`}
        >
          {canViewAll && (
            <Link
              href="/projects"
              className="h-10 w-full lg:w-auto px-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <FolderOpen size={14} />
              <span>ทะเบียนโครงการ</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setShowPickerModal(true)}
            className="h-10 w-full lg:w-auto px-4 rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus size={15} />
            <span>
              {canViewAll
                ? 'เลือกโปรเจกต์เพื่อทำเอกสารขออนุญาต'
                : 'ค้นหาโปรเจกต์เพื่อกรอกส่งแอดมินโปรเจค'}
            </span>
          </button>
        </div>
      </div>

      {/* ── 2. Symmetrical KPI Cards (Zero Orphan Cells Across All Breakpoints) ── */}
      <div
        className={`grid grid-cols-2 ${
          canViewAll ? 'sm:grid-cols-6 lg:grid-cols-5' : 'lg:grid-cols-4'
        } gap-3.5 items-stretch`}
      >
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2 min-h-[92px] h-full cursor-pointer ${
            canViewAll ? 'sm:col-span-2 lg:col-span-1' : ''
          } ${
            statusFilter === 'ALL'
              ? 'bg-gray-900 text-white border-gray-900 shadow-sm'
              : 'bg-white text-gray-900 border-gray-200 hover:border-gray-300'
          }`}
        >
          <span
            className={`text-[11px] font-bold block ${
              statusFilter === 'ALL' ? 'text-gray-300' : 'text-gray-500'
            }`}
          >
            {canViewAll ? 'โครงการที่ติดตามทั้งหมด' : 'รายการของฉันทั้งหมด'}
          </span>
          <span className="text-2xl font-black font-mono tabular-nums block">
            {kpis.total}
          </span>
        </button>

        {canViewAll && (
          <button
            type="button"
            onClick={() =>
              setStatusFilter(statusFilter === 'PENDING_ADMIN' ? 'ALL' : 'PENDING_ADMIN')
            }
            className={`sm:col-span-2 lg:col-span-1 p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2 min-h-[92px] h-full cursor-pointer ${
              statusFilter === 'PENDING_ADMIN'
                ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                : kpis.pendingAdmin > 0
                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100/70'
                : 'bg-white text-gray-900 border-gray-200 hover:border-gray-300'
            }`}
          >
            <span className="text-[11px] font-bold flex items-center gap-1">
              <BellRing size={12} className="shrink-0" />
              <span>รอแอดมินโปรเจคตรวจรับ</span>
            </span>
            <span className="text-2xl font-black font-mono tabular-nums block">
              {kpis.pendingAdmin}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'COLLECTING_DOCS' ? 'ALL' : 'COLLECTING_DOCS')
          }
          className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2 min-h-[92px] h-full cursor-pointer ${
            canViewAll ? 'sm:col-span-2 lg:col-span-1' : ''
          } ${
            statusFilter === 'COLLECTING_DOCS'
              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
              : 'bg-white text-gray-900 border-gray-200 hover:border-gray-300'
          }`}
        >
          <span
            className={`text-[11px] font-bold block ${
              statusFilter === 'COLLECTING_DOCS' ? 'text-blue-100' : 'text-gray-500'
            }`}
          >
            เตรียมเอกสาร &amp; รอลงนาม
          </span>
          <span className="text-2xl font-black font-mono tabular-nums block">
            {kpis.preparing}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(
              statusFilter === 'SUBMITTED_PORTAL' ? 'ALL' : 'SUBMITTED_PORTAL'
            )
          }
          className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2 min-h-[92px] h-full cursor-pointer ${
            canViewAll ? 'sm:col-span-3 lg:col-span-1' : ''
          } ${
            statusFilter === 'SUBMITTED_PORTAL'
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
              : 'bg-white text-gray-900 border-gray-200 hover:border-gray-300'
          }`}
        >
          <span
            className={`text-[11px] font-bold block ${
              statusFilter === 'SUBMITTED_PORTAL' ? 'text-indigo-100' : 'text-gray-500'
            }`}
          >
            ยื่นเข้าระบบ / รอการไฟฟ้าตรวจ
          </span>
          <span className="text-2xl font-black font-mono tabular-nums block">
            {kpis.inPortal}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(
              statusFilter === 'APPROVED_CONNECTED' ? 'ALL' : 'APPROVED_CONNECTED'
            )
          }
          className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2 min-h-[92px] h-full cursor-pointer ${
            canViewAll ? 'col-span-2 sm:col-span-3 lg:col-span-1' : ''
          } ${
            statusFilter === 'APPROVED_CONNECTED'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
              : 'bg-white text-gray-900 border-gray-200 hover:border-gray-300'
          }`}
        >
          <span
            className={`text-[11px] font-bold block ${
              statusFilter === 'APPROVED_CONNECTED' ? 'text-emerald-100' : 'text-gray-500'
            }`}
          >
            อนุมัติขนานไฟสำเร็จ
          </span>
          <span className="text-2xl font-black font-mono tabular-nums block">
            {kpis.approved}
          </span>
        </button>
      </div>

      {/* ── 3. Symmetrical Search & Filters Bar ── */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-6 lg:grid-cols-12 gap-3 items-center">
        <div className="sm:col-span-6 lg:col-span-5 relative">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาเลขโปรเจกต์, JOB, ชื่อลูกค้า, เลขคำขอ PPIM, CA, จังหวัด..."
            className="w-full h-10 pl-9 pr-3 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-[#ff2301] outline-none"
          />
        </div>

        <div className="sm:col-span-2 lg:col-span-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none cursor-pointer"
          >
            <option value="ALL">ทุกสถานะการดำเนินงาน</option>
            {canViewAll && (
              <option value="PENDING_ADMIN">รอแอดมินโปรเจคตรวจสอบสรุป</option>
            )}
            {WORKFLOW_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2 lg:col-span-2">
          <select
            value={authorityFilter}
            onChange={(e) => setAuthorityFilter(e.target.value as 'ALL' | UtilityAuthority)}
            className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none cursor-pointer"
          >
            <option value="ALL">ทุกการไฟฟ้า (PEA / MEA)</option>
            <option value="PEA">กฟภ. (PEA)</option>
            <option value="MEA">กฟน. (MEA)</option>
          </select>
        </div>

        <div className="sm:col-span-2 lg:col-span-2">
          <select
            value={applicantFilter}
            onChange={(e) =>
              setApplicantFilter(e.target.value as 'ALL' | PermitApplicantType)
            }
            className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-gray-200 bg-gray-50 focus:bg-white outline-none cursor-pointer"
          >
            <option value="ALL">ผู้ยื่นทุกประเภท</option>
            <option value="GOVERNMENT">หน่วยงานของรัฐ</option>
            <option value="COMPANY">บริษัทเอกชน / นิติบุคคล</option>
            <option value="INDIVIDUAL">บุคคลธรรมดา</option>
          </select>
        </div>
      </div>

      {/* ── 4. Projects Table / Cards ── */}
      {filteredItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center space-y-3">
          <Zap size={32} className="mx-auto text-gray-300" />
          <p className="text-sm font-black text-gray-800">
            {canViewAll
              ? 'ไม่พบโครงการที่ตรงกับตัวกรอง'
              : 'ยังไม่มีรายการขออนุญาตการไฟฟ้าที่คุณเป็นผู้ส่งหรือรับผิดชอบ'}
          </p>
          <p className="text-xs text-gray-500">
            {canViewAll
              ? 'กดปุ่ม “เลือกโปรเจกต์เพื่อทำเอกสารขออนุญาต” ด้านบนเพื่อเริ่มกรอกข้อมูลของโปรเจกต์ใดก็ได้'
              : 'หากต้องการกรอกข้อมูลส่งให้แอดมินโปรเจค กดปุ่ม “ค้นหาโปรเจกต์เพื่อกรอกส่งแอดมินโปรเจค” ด้านบนแล้วพิมพ์รหัส PJ หรือ JB'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-black text-gray-600 uppercase">
                  <th className="py-3.5 px-4">โครงการ / ลูกค้า</th>
                  <th className="py-3.5 px-3">การไฟฟ้า &amp; ผู้ยื่น</th>
                  <th className="py-3.5 px-3">เลขคำขอ / ขนาดระบบ</th>
                  <th className="py-3.5 px-3">ความครบถ้วนเอกสาร &amp; รูป</th>
                  <th className="py-3.5 px-3">สถานะ &amp; สรุปแอดมินโปรเจค</th>
                  <th className="py-3.5 px-4 text-right">จัดการ / ออก PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredItems.map((item) => {
                  const { permit, project, progress } = item;
                  const authMeta = UTILITY_AUTHORITY_META[permit.authority];
                  const appMeta = APPLICANT_TYPE_META[permit.applicantType];
                  const stMeta =
                    WORKFLOW_STATUS_OPTIONS.find(
                      (s) => s.value === permit.workflowStatus
                    ) || WORKFLOW_STATUS_OPTIONS[0];

                  return (
                    <tr
                      key={project.id}
                      className={`hover:bg-gray-50/70 transition ${
                        permit.pendingAdminReview ? 'bg-amber-50/30' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4 align-top max-w-[290px]">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="px-2 py-0.5 rounded bg-gray-900 text-white font-mono font-bold text-[10px]">
                            {project.projectNumber}
                          </span>
                          {project.jobNumber !== '-' && (
                            <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-200 font-mono text-[10px] font-bold">
                              {project.jobNumber}
                            </span>
                          )}
                          {!item.isSavedInDb && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-bold">
                              พร้อมเริ่มกรอก
                            </span>
                          )}
                        </div>
                        <Link
                          href={`/projects/${project.id}?tab=pea_permit`}
                          className="font-black text-gray-900 hover:text-[#ff2301] line-clamp-2 leading-snug"
                        >
                          {project.name}
                        </Link>
                        <div className="text-[11px] text-gray-500 mt-0.5 truncate">
                          <Building2 size={11} className="inline mr-1 text-gray-400" />
                          {project.clientName}
                          {project.province !== '-' ? ` • ${project.province}` : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 text-[#ff2301] border border-red-200 font-black text-[11px]">
                          {authMeta.shortNameTh} ({authMeta.portalName})
                        </span>
                        <div className="text-[11px] font-bold text-gray-700 mt-1">
                          {appMeta.label}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <div className="font-mono font-bold text-gray-900">
                          {permit.ppimRequestNo ? (
                            <span>#{permit.ppimRequestNo}</span>
                          ) : (
                            <span className="text-gray-400 text-[11px] font-sans">
                              ยังไม่ระบุเลขคำขอ
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500 font-mono mt-0.5">
                          {permit.pvCapacityKwp ? `${permit.pvCapacityKwp} kWp` : '- kWp'} /{' '}
                          {permit.inverterCapacityKw
                            ? `${permit.inverterCapacityKw} kW`
                            : '- kW'}
                        </div>
                        {permit.caNumber && (
                          <div className="text-[10px] text-gray-500 font-mono">
                            CA: {permit.caNumber}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 align-top min-w-[185px]">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-gray-600 inline-flex items-center gap-1">
                              <ClipboardCheck size={12} className="text-blue-600" />
                              เอกสารลูกค้า
                            </span>
                            <span className="font-mono font-bold text-gray-900">
                              {progress.docsReceivedCount}/{progress.docsTotalCount}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${progress.docsPercent}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between text-[11px] pt-0.5">
                            <span className="text-gray-600 inline-flex items-center gap-1">
                              <Camera size={12} className="text-emerald-600" />
                              รูปแนบ 1–8
                            </span>
                            <span className="font-mono font-bold text-gray-900">
                              {progress.photoSectionsReady}/8 หมวด
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full"
                              style={{ width: `${progress.photosPercent}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between text-[11px] pt-0.5">
                            <span className="text-gray-600 inline-flex items-center gap-1">
                              <FileText
                                size={12}
                                className={
                                  progress.hasEngineerLicense ? 'text-indigo-600' : 'text-rose-600'
                                }
                              />
                              <span>ใบ กว. + สภาวิศวกร *</span>
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                progress.hasEngineerLicense ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {progress.engineerDocsAttachedCount}/2
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top max-w-[250px]">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${stMeta.badgeClass}`}
                        >
                          {stMeta.shortLabel}
                        </span>

                        {permit.pendingAdminReview ? (
                          <div className="mt-2 p-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] space-y-1">
                            <div className="font-black text-amber-900 flex items-center gap-1">
                              <Clock size={11} className="text-amber-600 shrink-0" />
                              <span>รอแอดมินโปรเจคตรวจ</span>
                            </div>
                            <div className="text-amber-800 truncate">
                              ส่งโดย {permit.lastSubmittedByName || '-'}
                            </div>
                            {permit.lastSubmissionNote && (
                              <div className="text-amber-700 line-clamp-1 italic">
                                “{permit.lastSubmissionNote}”
                              </div>
                            )}
                            {canReviewAsAdmin && (
                              <button
                                type="button"
                                disabled={acknowledgingId === project.id}
                                onClick={() => handleQuickAcknowledge(project.id)}
                                className="mt-1 w-full py-1 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                              >
                                {acknowledgingId === project.id ? (
                                  <Loader2 size={11} className="animate-spin" />
                                ) : (
                                  <UserCheck size={11} />
                                )}
                                <span>ตรวจรับสรุปแล้ว</span>
                              </button>
                            )}
                          </div>
                        ) : permit.adminReviewedByName ? (
                          <div className="text-[10px] text-emerald-700 font-semibold mt-1.5 flex items-center gap-1">
                            <CheckCircle2 size={11} />
                            <span>
                              ตรวจรับโดย {permit.adminReviewedByName} (
                              {formatThaiDateTimeShort(permit.adminReviewedAt)})
                            </span>
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="w-[236px] ml-auto flex flex-col gap-1.5">
                          <Link
                            href={`/projects/${project.id}?tab=pea_permit`}
                            className="h-8 w-full px-3 rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition"
                          >
                            <span>เปิดกรอก / จัดการ</span>
                            <ArrowUpRight size={13} />
                          </Link>

                          <div className="grid grid-cols-2 gap-1.5 w-full">
                            <a
                              href={`/api/projects/${project.id}/pea-permit-pdf?doc=checklist_pack&sigMode=${permit.signatureMode}&mode=inline`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="เปิด PDF ใบปะหน้ารายการเอกสาร + หนังสือมอบอำนาจ"
                              className="h-7 w-full px-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                            >
                              <FileSignature size={11} className="shrink-0" />
                              <span className="truncate">ใบปะหน้า</span>
                            </a>
                            <a
                              href={`/api/projects/${project.id}/pea-permit-pdf?doc=self_cert&sigMode=${permit.signatureMode}&mode=inline`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                if (!progress.hasEngineerLicense) {
                                  e.preventDefault();
                                  const missingHtml = (progress.missingEngineerDocLabels || [])
                                    .map((m) => `<li class="font-bold text-rose-700">• ${m}</li>`)
                                    .join('');
                                  Swal.fire({
                                    icon: 'warning',
                                    title: 'ยังไม่สามารถออกเล่มรับรองตนเองได้',
                                    html: `<div class="text-left text-xs text-gray-600 space-y-2">
                                      <p>กรุณาแนบเอกสารบังคับใน <b>เอกสารแนบ 9</b> ให้ครบทั้ง 2 รายการก่อนสร้างไฟล์ PDF:</p>
                                      <ul class="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">${missingHtml}</ul>
                                    </div>`,
                                    showCancelButton: true,
                                    confirmButtonColor: '#ff2301',
                                    cancelButtonColor: '#6b7280',
                                    confirmButtonText: 'ไปหน้าแนบเอกสารวิศวกร',
                                    cancelButtonText: 'ปิด',
                                  }).then((res) => {
                                    if (res.isConfirmed) {
                                      router.push(`/projects/${project.id}?tab=pea_permit`);
                                    }
                                  });
                                }
                              }}
                              title="เปิด PDF เล่มแบบฟอร์มรับรองตนเอง"
                              className="h-7 w-full px-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#ff2301] text-[11px] font-bold inline-flex items-center justify-center gap-1 transition"
                            >
                              <Sparkles size={11} className="shrink-0" />
                              <span className="truncate">รับรองตนเอง</span>
                            </a>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── MODAL: Pick Any Project to Open PEA Permit Tab ── */}
      {showPickerModal && (
        <div
          className="fixed inset-0 z-50 bg-gray-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPickerModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-black text-gray-900">
                  เลือกโปรเจกต์เพื่อทำเอกสารขออนุญาตการไฟฟ้า (PEA / MEA)
                </h3>
                <p className="text-xs text-gray-500">
                  เลือกจากรายชื่อโครงการในระบบเพื่อเปิดแท็บกรอกข้อมูลและออก PDF ได้ทันที
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPickerModal(false)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-500 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 border-b border-gray-100">
              <div className="relative">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
                />
                <input
                  type="text"
                  autoFocus
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="พิมพ์ค้นหาเลขโปรเจกต์, เลข JOB, ชื่อโครงการ หรือชื่อลูกค้า..."
                  className="w-full pl-9 pr-3 py-2.5 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-[#ff2301] outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-gray-100 p-2">
              {!canViewAll && pickerSearch.trim().length < 2 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  กรุณาพิมพ์รหัสโปรเจกต์ (เช่น <span className="font-mono font-bold">PJ26-...</span>) หรือรหัส Job (เช่น <span className="font-mono font-bold">JB69-...</span>) อย่างน้อย 2 ตัวอักษรเพื่อค้นหา
                </div>
              ) : filteredPickerProjects.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400">
                  ไม่พบโครงการที่ค้นหา
                </div>
              ) : (
                filteredPickerProjects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setShowPickerModal(false);
                      router.push(`/projects/${p.id}?tab=pea_permit`);
                    }}
                    className="w-full p-3 rounded-xl hover:bg-red-50/60 text-left flex items-center justify-between gap-3 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="px-2 py-0.5 rounded bg-gray-900 text-white font-mono text-[10px] font-bold">
                          {p.projectNumber}
                        </span>
                        {p.jobNumber !== '-' && (
                          <span className="text-[10px] font-mono font-bold text-gray-500">
                            JOB: {p.jobNumber}
                          </span>
                        )}
                        {p.projectCategory !== '-' && (
                          <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-bold">
                            {p.projectCategory}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-black text-gray-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-gray-500 truncate">
                        {p.clientName}
                        {p.province !== '-' ? ` • ${p.province}` : ''}
                      </p>
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-[#ff2301] text-white text-xs font-bold shrink-0">
                      เปิดทำเอกสาร
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
