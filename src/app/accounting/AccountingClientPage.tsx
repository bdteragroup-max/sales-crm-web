"use client";

import React, { useState, useTransition, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  formatTaskRoundLabel,
  getBangkokDayDiff,
  getNextPendingScheduleTask,
  getTaskOverdueDays,
  getTaskRemainingAmount,
  isScheduleTaskSettled,
  isTaskOverdue,
} from "@/app/lib/accounting-schedule";
import { resolveProjectAmounts } from "@/app/lib/project-utils";
import {
  DollarSign,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Eye,
  X,
  Loader2,
  ClipboardList,
  ChevronUp,
  ChevronDown,
  Filter,
  Download,
  Award,
  BarChart3,
  RotateCcw,
  User,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  Receipt,
  FileCheck,
  CreditCard,
  Layers,
  ArrowDownRight,
  AlertCircle,
  Package,
  Plus,
  Pencil,
  Trash2,
  FileText
} from "lucide-react";
import * as XLSX from "xlsx";
import Swal from "sweetalert2";
import {
  updatePaymentTaskStatus,
  recordPaymentDeposit,
  updatePaymentTaskCreditType,
  savePaymentScheduleItem,
  deletePaymentScheduleItem,
  saveAccountingJobVerification
} from "@/app/actions/accounting";
import {
  AccountingDocType,
  AccountingStepLogLike,
  AccountingTaxDocument,
  areAllPaymentTasksFullyCompleted,
  evaluateAccountingAmountReconciliation,
  evaluatePaymentTasksLinkState,
  extractAccountingDocsFromPaymentTasks,
  extractAccountingDocsFromStepLogs,
  findCompletedAccountingStepLog,
  mergeAccountingTaxDocuments,
  parseAccountingTaxDocuments,
  resolveQuotationAmountBeforeVat,
} from "@/app/lib/accounting-reconciliation";
import {
  deduplicatePersonNames,
  getPersonIdentityKey,
  isSamePersonName,
} from "@/app/lib/personName";

function getPrefillInvoiceFromTaskAndJob(
  task: any,
  job: any,
  tasksCount: number,
  stepLogs?: any[]
): { invoiceNumber: string; invoiceDate: string } {
  const rawInv = typeof task?.invoiceNumber === 'string' ? task.invoiceNumber.trim() : '';
  const normalizeDateInput = (val: unknown): string => {
    if (!val) return '';
    const d = new Date(val as any);
    if (Number.isNaN(d.getTime())) return '';
    if (d.getUTCFullYear() >= 2500) d.setUTCFullYear(d.getUTCFullYear() - 543);
    return d.toISOString().slice(0, 10);
  };
  if (rawInv) {
    return {
      invoiceNumber: rawInv,
      invoiceDate: normalizeDateInput(task?.invoiceDate),
    };
  }
  if (tasksCount === 1) {
    const mergedDocs = mergeAccountingTaxDocuments(
      parseAccountingTaxDocuments(job?.accountingTaxDocuments),
      extractAccountingDocsFromStepLogs(stepLogs ?? job?.stepLogs)
    );
    if (mergedDocs.length > 0) {
      return {
        invoiceNumber: mergedDocs.map((d) => d.docNumber).join(', '),
        invoiceDate: mergedDocs[0].docDate || '',
      };
    }
  }
  return { invoiceNumber: '', invoiceDate: '' };
}

function formatDate(d: string | Date | null | undefined) {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  if (date.getFullYear() >= 2500) {
    date.setFullYear(date.getFullYear() - 543);
  }
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(date);
  } catch {
    let year = date.getFullYear() + 543;
    return `${date.getDate().toString().padStart(2, '0')}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${year}`;
  }
}

function formatCurrency(amount: number | null | undefined) {
  if (amount === null || amount === undefined || isNaN(amount)) return '฿0.00';
  return new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB' }).format(amount);
}

function CompanyBadge({ code }: { code: string }) {
  const styles: Record<string, string> = {
    TP: "bg-blue-50 text-blue-800 border-blue-200",
    TG: "bg-emerald-50 text-emerald-800 border-emerald-200",
    TE: "bg-purple-50 text-purple-800 border-purple-200",
  };
  return (
    <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold border whitespace-nowrap ${styles[code] ?? "bg-slate-100 text-slate-700 border-slate-200"}`}>
      {code}
    </span>
  );
}

function JobDetailModal({
  jobId,
  onClose,
  onConfirmPayment,
  onRecordDeposit,
  onUpdateCreditType,
  onTasksUpdated,
  onAccountingVerified,
  isPending
}: {
  jobId: string,
  onClose: () => void,
  onConfirmPayment: (id: string, status: string, note: string, invoiceNumber?: string, invoiceDate?: string) => Promise<any> | void,
  onRecordDeposit: (id: string, amount: number, note: string, invoiceNumber?: string | null, invoiceDate?: string | null) => Promise<any> | void,
  onUpdateCreditType: (id: string, creditType: string) => void,
  onTasksUpdated?: (jobId: string, tasks: any[], updatedJob?: any) => void,
  onAccountingVerified?: (jobId: string, updatedJob: any) => void,
  isPending: boolean
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showDepositModal, setShowDepositModal] = useState<string | null>(null);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [depositInvoiceNumber, setDepositInvoiceNumber] = useState('');
  const [depositInvoiceDate, setDepositInvoiceDate] = useState('');
  const [confirmPaymentModal, setConfirmPaymentModal] = useState<{ id: string, status: string } | null>(null);
  const [confirmMode, setConfirmMode] = useState<'FULL' | 'DEPOSIT'>('FULL');
  const [confirmDepositAmount, setConfirmDepositAmount] = useState('');
  const [isSubmittingConfirm, setIsSubmittingConfirm] = useState(false);
  const [paymentNote, setPaymentNote] = useState('');
  const [acctVerifiedAmountInput, setAcctVerifiedAmountInput] = useState<string>('');
  const [acctDocs, setAcctDocs] = useState<AccountingTaxDocument[]>([]);
  const [acctVerificationNote, setAcctVerificationNote] = useState<string>('');
  const [isSavingVerification, setIsSavingVerification] = useState(false);
  const [isEditingAcctVerification, setIsEditingAcctVerification] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');

  // Add / Edit Payment Schedule Item State
  const [scheduleModal, setScheduleModal] = useState<{
    isOpen: boolean;
    item: any | null; // null for add, object for edit
  }>({ isOpen: false, item: null });

  const [scheduleType, setScheduleType] = useState<'DEPOSIT' | 'PROGRESS' | 'DELIVERY'>('PROGRESS');
  const [scheduleNo, setScheduleNo] = useState<number>(1);
  const [scheduleAmount, setScheduleAmount] = useState<string>('');
  const [scheduleDueDate, setScheduleDueDate] = useState<string>('');
  const [scheduleNote, setScheduleNote] = useState<string>('');
  const [scheduleCreditType, setScheduleCreditType] = useState<string>('');
  const [scheduleInvoiceNumber, setScheduleInvoiceNumber] = useState<string>('');
  const [scheduleInvoiceDate, setScheduleInvoiceDate] = useState<string>('');
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  const openAddScheduleModal = () => {
    const existingProgress = (data?.paymentTasks || []).filter((t: any) => t.installmentNo > 0);
    const nextNo = existingProgress.length + 1;
    const hasDeposit = (data?.paymentTasks || []).some((t: any) => t.installmentNo === 0 || t.creditType === 'DEPOSIT');

    setScheduleModal({ isOpen: true, item: null });
    setScheduleType(hasDeposit ? 'PROGRESS' : 'PROGRESS');
    setScheduleNo(nextNo);
    setScheduleAmount('');
    setScheduleDueDate('');
    setScheduleNote(`งวดที่ ${nextNo}`);
    setScheduleCreditType(data?.job?.creditTerms || '');
    setScheduleInvoiceNumber('');
    setScheduleInvoiceDate('');
  };

  const openEditScheduleModal = (pt: any) => {
    const isDeposit = pt.installmentNo === 0 || pt.creditType === 'DEPOSIT';
    const isDelivery = pt.creditType === 'DELIVERY' || (pt.note && (pt.note.includes('ส่งมอบ') || pt.note.includes('ล็อต')));
    setScheduleModal({ isOpen: true, item: pt });
    setScheduleType(isDeposit ? 'DEPOSIT' : isDelivery ? 'DELIVERY' : 'PROGRESS');
    setScheduleNo(pt.installmentNo || 1);
    setScheduleAmount(pt.installmentAmount ? String(pt.installmentAmount) : '');
    setScheduleDueDate(pt.dueDate ? new Date(pt.dueDate).toISOString().slice(0, 10) : '');
    setScheduleNote(pt.note || '');
    setScheduleCreditType(pt.creditType || '');
    setScheduleInvoiceNumber(pt.invoiceNumber || '');
    setScheduleInvoiceDate(pt.invoiceDate ? new Date(pt.invoiceDate).toISOString().slice(0, 10) : '');
  };

  const handleSaveSchedule = async () => {
    const numAmount = parseFloat(scheduleAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      Swal.fire({
        icon: 'error',
        title: 'กรุณาระบุจำนวนเงิน',
        text: 'จำนวนเงินต้องมากกว่า 0 บาท',
        confirmButtonColor: '#059669'
      });
      return;
    }

    try {
      setIsSavingSchedule(true);
      const res = await savePaymentScheduleItem({
        id: scheduleModal.item?.id,
        jobId,
        type: scheduleType,
        installmentNo: scheduleType === 'DEPOSIT' ? 0 : Number(scheduleNo),
        installmentAmount: numAmount,
        dueDate: scheduleDueDate ? new Date(scheduleDueDate) : null,
        note: scheduleNote.trim() || (scheduleType === 'DEPOSIT' ? 'เงินมัดจำเมื่อเซ็นสัญญา' : scheduleType === 'DELIVERY' ? `ส่งมอบสินค้า รอบที่ ${scheduleNo}` : `งวดที่ ${scheduleNo}`),
        creditType: scheduleCreditType.trim() || (scheduleType === 'DELIVERY' ? 'DELIVERY' : undefined),
        invoiceNumber: scheduleInvoiceNumber.trim() || null,
        invoiceDate: scheduleInvoiceDate ? new Date(scheduleInvoiceDate) : null,
      });

      if (res.success && res.paymentTasks) {
        setData((prev: any) => ({
          ...prev,
          job: res.job ? { ...prev?.job, ...res.job } : prev?.job,
          paymentTasks: res.paymentTasks
        }));
        const taskDocs = extractAccountingDocsFromPaymentTasks(res.paymentTasks);
        if (taskDocs.length > 0) {
          setAcctDocs((prev) => {
            const merged = mergeAccountingTaxDocuments(prev, taskDocs);
            return merged.length > 0 ? merged : prev;
          });
        }
        if (onTasksUpdated) {
          onTasksUpdated(jobId, res.paymentTasks, res.job);
        }
        setScheduleModal({ isOpen: false, item: null });
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: scheduleModal.item ? 'แก้ไขงวดชำระเงินเรียบร้อยแล้ว' : 'เพิ่มงวดชำระเงินเรียบร้อยแล้ว',
          text: 'ปรับปรุงฐานข้อมูลทุกระบบที่เกี่ยวข้องสำเร็จ',
          showConfirmButton: false,
          timer: 2500
        });
      }
    } catch (err: any) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'เกิดข้อผิดพลาด',
        text: err.message || 'ไม่สามารถบันทึกข้อมูลได้',
        confirmButtonColor: '#059669'
      });
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (ptId: string) => {
    const result = await Swal.fire({
      title: 'ยืนยันการลบงวดชำระนี้?',
      text: 'ระบบจะจัดลำดับงวดใหม่และปรับปรุงฐานข้อมูลของงาน/โปรเจกต์โดยอัตโนมัติ',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'ยืนยันลบ',
      cancelButtonText: 'ยกเลิก'
    });

    if (result.isConfirmed) {
      try {
        const res = await deletePaymentScheduleItem(ptId);
        if (res.success && res.paymentTasks) {
          setData((prev: any) => ({
            ...prev,
            job: res.job ? { ...prev?.job, ...res.job } : prev?.job,
            paymentTasks: res.paymentTasks
          }));
          if (onTasksUpdated) {
            onTasksUpdated(jobId, res.paymentTasks, res.job);
          }
          Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: 'ลบงวดชำระเรียบร้อยแล้ว',
            text: 'ปรับปรุงลำดับงวดและฐานข้อมูลสำเร็จ',
            showConfirmButton: false,
            timer: 2500
          });
        }
      } catch (err: any) {
        console.error(err);
        Swal.fire({
          icon: 'error',
          title: 'ไม่สามารถลบได้',
          text: err.message || 'เกิดข้อผิดพลาดในการลบงวดชำระ',
          confirmButtonColor: '#e11d48'
        });
      }
    }
  };

  useEffect(() => {
    fetch(`/api/accounting/job/${jobId}`, { cache: 'no-store' })
      .then(res => res.json())
      .then(res => {
        setData(res);
        const fetchedJob = res?.job;
        if (fetchedJob) {
          setAcctVerifiedAmountInput(
            fetchedJob.accountingVerifiedBeforeVat !== null &&
              fetchedJob.accountingVerifiedBeforeVat !== undefined
              ? String(fetchedJob.accountingVerifiedBeforeVat)
              : ''
          );
          setAcctVerificationNote(fetchedJob.accountingVerificationNote || '');
          const savedDocs = parseAccountingTaxDocuments(fetchedJob.accountingTaxDocuments);
          const seededDocs = extractAccountingDocsFromPaymentTasks(res.paymentTasks);
          const combinedDocs = mergeAccountingTaxDocuments(savedDocs, seededDocs);
          setAcctDocs(
            combinedDocs.length > 0
              ? combinedDocs
              : [{ id: `doc-${Date.now()}`, docType: 'TAX_INVOICE', docNumber: '', docDate: '', note: null }]
          );
        }
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  }, [jobId]);

  const handleSaveVerification = async (closeAccountingStep: boolean) => {
    const numVal = Number(acctVerifiedAmountInput);
    if (!Number.isFinite(numVal) || numVal <= 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'กรุณากรอกยอดก่อน VAT ในใบกำกับภาษี',
        text: 'ระบุตัวเลขยอดก่อน VAT ที่ถูกต้อง (มากกว่า 0 บาท)',
        confirmButtonColor: '#059669',
      });
      return;
    }

    const cleanedDocs = acctDocs
      .filter((d) => d.docNumber && d.docNumber.trim() !== '')
      .map((d, idx) => ({
        ...d,
        id: d.id || `doc-${idx}-${Date.now()}`,
        docNumber: d.docNumber.trim(),
        docDate: d.docDate || null,
      }));

    if (closeAccountingStep && cleanedDocs.length === 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'กรุณากรอกเลขที่ใบกำกับภาษี / ใบเสร็จอย่างน้อย 1 รายการ',
        text: 'สามารถกดปุ่ม "+ เพิ่มเลขที่เอกสาร" เพื่อระบุได้ไม่จำกัด',
        confirmButtonColor: '#059669',
      });
      return;
    }

    try {
      setIsSavingVerification(true);
      const res = await saveAccountingJobVerification({
        jobId,
        verifiedBeforeVat: numVal,
        taxDocuments: cleanedDocs,
        note: acctVerificationNote,
        closeAccountingStep,
      });

      if (res.success && res.job) {
        setData((prev: any) => ({
          ...prev,
          job: {
            ...prev?.job,
            ...res.job,
          },
          paymentTasks: res.paymentTasks || prev?.paymentTasks,
          stepLogs: res.stepLogs || prev?.stepLogs,
        }));
        setIsEditingAcctVerification(false);
        if (res.paymentTasks && onTasksUpdated) {
          onTasksUpdated(jobId, res.paymentTasks, res.job);
        }
        if (onAccountingVerified) {
          onAccountingVerified(jobId, res.job);
        }

        if (res.reconciliation?.hasMismatch) {
          await Swal.fire({
            icon: 'warning',
            title: closeAccountingStep ? 'บันทึกและจบงานฝั่งบัญชีแล้ว (ยอดไม่ตรงกับเซลล์)' : 'บันทึกยอดตรวจสอบแล้ว (ยอดไม่ตรงกับเซลล์)',
            text: `ระบบยึดยอดของฝ่ายบัญชี (${numVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท) เป็นหลัก และแจ้งเตือนเซลล์แล้ว โดย Job จะยังไม่สามารถปิดจบหรือขอค่าคอมมิชชั่นได้จนกว่าเซลล์จะแก้ไขยอดใบเสนอราคาให้ตรงกัน`,
            confirmButtonColor: '#d97706',
          });
        } else {
          await Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: closeAccountingStep ? 'ยืนยันยอดและจบงานบัญชีเรียบร้อยแล้ว' : 'บันทึกยอดตรวจสอบและเอกสารสำเร็จ',
            showConfirmButton: false,
            timer: 2500,
          });
        }
      }
    } catch (err: any) {
      await Swal.fire({
        icon: 'error',
        title: 'ไม่สามารถบันทึกได้',
        text: err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูลฝ่ายบัญชี',
        confirmButtonColor: '#e11d48',
      });
    } finally {
      setIsSavingVerification(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
        <div className="bg-white p-6 rounded-2xl flex flex-col items-center gap-3 shadow-xl">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
          <p className="text-sm font-medium text-slate-600">กำลังโหลดรายละเอียดงาน...</p>
        </div>
      </div>
    );
  }

  if (!data || !data.job) {
    return (
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
        <div className="bg-white p-6 rounded-2xl w-80 text-center relative shadow-xl">
          <button onClick={onClose} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
          <p className="text-rose-600 font-bold mb-4 mt-2">ไม่พบข้อมูลงาน</p>
          <button onClick={onClose} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl">
            ปิด
          </button>
        </div>
      </div>
    );
  }

  const { job, quotation, company, paymentTasks, stepLogs, project } = data;
  const resolvedProject = resolveProjectAmounts(project ? { ...project, job: { quotation } } : null);
  const projectValueExclVat = resolvedProject.beforeVat > 0 ? resolvedProject.beforeVat : undefined;

  // Format steps timeline
  const renderSteps = () => {
    if (!stepLogs || stepLogs.length === 0) return <p className="text-xs text-slate-500">ไม่มีข้อมูลขั้นตอน</p>;

    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {stepLogs.map((log: any, index: number) => (
          <React.Fragment key={log.id}>
            <span className="font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1">
              <CheckCircle2 size={13} /> {log.step}
            </span>
            {index < stepLogs.length - 1 && <span className="text-slate-300">&rarr;</span>}
          </React.Fragment>
        ))}
        {job.currentStep !== 'complete' && job.currentStep !== stepLogs[stepLogs.length - 1]?.step && (
          <>
            {stepLogs.length > 0 && <span className="text-slate-300">&rarr;</span>}
            <span className="font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 flex items-center gap-1">
              <Clock size={13} /> {job.currentStep}
            </span>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
      <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[90vh] overflow-y-auto relative shadow-2xl border border-slate-200 animate-in zoom-in-95">
        <div className="sticky top-0 bg-white/95 backdrop-blur-md border-b border-slate-100 p-6 flex items-center justify-between z-10">
          <div>
            <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
              <ClipboardList className="text-blue-600" size={22} />
              งาน {job.jobNumber}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{company?.companyName || project?.clientName || job.customerName}</p>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Customer Info */}
          <section>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Building2 size={14} /> ข้อมูลลูกค้า (Customer)
            </h3>
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-6 text-xs">
              <div>
                <p className="text-slate-400 mb-0.5 font-medium">ชื่อบริษัท / ลูกค้า</p>
                <p className="font-bold text-slate-900 text-sm">{company?.companyName || project?.clientName || job.customerName}</p>
              </div>
              <div>
                <p className="text-slate-400 mb-0.5 font-medium">เลขประจำตัวผู้เสียภาษี</p>
                <p className="font-semibold text-slate-800">{company?.taxId || '-'}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-slate-400 mb-0.5 font-medium">ที่อยู่</p>
                <p className="text-slate-700">{company?.address || '-'}</p>
              </div>
              {company?.phone && (
                <div>
                  <p className="text-slate-400 mb-0.5 font-medium">เบอร์โทรศัพท์</p>
                  <p className="text-slate-700">{company.phone}</p>
                </div>
              )}
            </div>
          </section>

          {/* Quotation / Project Info */}
          <section>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Receipt size={14} /> {project ? 'ข้อมูลโปรเจค (Project Info)' : 'ข้อมูลใบเสนอราคา'}
            </h3>
            <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-200/80 grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-6 text-xs">
              <div>
                <p className="text-blue-600/70 mb-0.5 font-medium">{project ? 'เลขที่โปรเจค' : 'เลขที่ใบเสนอราคา'}</p>
                <p className="font-bold text-blue-950 text-sm">{project?.projectNumber || quotation?.quotationNumber || job.quotationNumber || '-'}</p>
              </div>
              <div>
                <p className="text-blue-600/70 mb-0.5 font-medium">วันที่ลงนาม/เสนอราคา</p>
                <p className="font-semibold text-blue-950">
                  {project?.contractSigningDate
                    ? formatDate(project.contractSigningDate)
                    : (quotation?.quotationDate ? formatDate(quotation.quotationDate) : '-')}
                </p>
              </div>
              <div>
                <p className="text-blue-600/70 mb-0.5 font-medium">มูลค่ารวมสุทธิ (Excl. VAT)</p>
                <p className="font-black text-blue-700 text-sm">
                  {projectValueExclVat
                    ? formatCurrency(projectValueExclVat)
                    : (quotation?.totalAmountBeforeVat ? formatCurrency(quotation.totalAmountBeforeVat) : '-')}
                </p>
              </div>
              <div>
                <p className="text-blue-600/70 mb-0.5 font-medium">สินค้า/บริการ</p>
                <p className="font-semibold text-blue-950">{project?.name || quotation?.subject || job.item || '-'}</p>
              </div>
              <div>
                <p className="text-blue-600/70 mb-0.5 font-medium">ผู้รับผิดชอบ (Sales)</p>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-blue-950">{project?.contractSignatory || quotation?.salesperson?.fullName || job.sellerName || '-'}</p>
                  {(data.awardedGold || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-yellow-100 text-yellow-800 text-[10px] font-bold rounded-full border border-yellow-200">
                      <Award size={12} /> {data.awardedGold} เหรียญทอง
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Sales Confirmation Info */}
          {(job.salesOrderDate || job.deliveryDate || job.paymentDate || job.creditTerms || job.billingRegulations || job.percentageTerms) && (
            <section>
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5">ข้อมูลยืนยันการขาย (Sales Confirmation)</h3>
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-6 text-xs">
                <div>
                  <p className="text-slate-400 mb-0.5 font-medium">วันที่สั่งซื้อ (Order Date)</p>
                  <p className="font-semibold text-slate-900">{job.salesOrderDate ? formatDate(job.salesOrderDate) : '-'}</p>
                </div>
                <div>
                  <p className="text-slate-400 mb-0.5 font-medium">วันที่ส่งมอบ (Delivery Date)</p>
                  <p className="font-semibold text-slate-900">{job.deliveryDate ? formatDate(job.deliveryDate) : '-'}</p>
                </div>
                {job.paymentMethod === 'เงินสด' && (
                  <div>
                    <p className="text-slate-400 mb-0.5 font-medium">วันที่ชำระเงิน (Payment Date)</p>
                    <p className="font-semibold text-slate-900">{job.paymentDate ? formatDate(job.paymentDate) : '-'}</p>
                  </div>
                )}

                {job.paymentMethod !== 'เงินสด' && (
                  <>
                    <div className="sm:col-span-2 flex items-center justify-between">
                      <div>
                        <p className="text-slate-400 mb-0.5 font-medium">เงื่อนไขเครดิต</p>
                        <p className="font-semibold text-slate-800">{job.creditTerms || '-'}</p>
                      </div>
                      {job.creditDocsUrl && (
                        <a href={job.creditDocsUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-bold border border-blue-200 transition-colors">
                          ดูเอกสารอนุมัติเครดิต
                        </a>
                      )}
                    </div>
                    {job.billingRegulations && (
                      <div className="sm:col-span-2">
                        <p className="text-slate-400 mb-0.5 font-medium">ระเบียบการวางบิล และเงื่อนไขการจ่ายเงิน</p>
                        <p className="text-slate-700 bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 whitespace-pre-wrap">{job.billingRegulations}</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          )}

          {/* Payment Info */}
          <section>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <DollarSign size={14} className="text-emerald-600" /> รายการงวดชำระเงิน & รอบส่งมอบ (Payment Tasks)
              </h3>
              <button
                type="button"
                onClick={openAddScheduleModal}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 text-xs font-bold rounded-xl transition-all shadow-sm"
              >
                <Plus size={14} /> เพิ่มงวด / รอบส่งของ
              </button>
            </div>

            {/* Delivery Items Progress Banner (Approach 2) */}
            {(() => {
              const deliveryTasks = (paymentTasks || []).filter((t: any) => t.creditType === 'DELIVERY' || (t.note && (t.note.includes('ส่งมอบ') || t.note.includes('ล็อต'))));
              if (deliveryTasks.length === 0) return null;

              const totalDelivered = deliveryTasks.reduce((sum: number, t: any) => sum + (Number(t.installmentAmount) || 0), 0);
              const totalTarget = Number(projectValueExclVat || quotation?.actualClosingAmount || quotation?.totalAmountBeforeVat || 0);
              const remainingToDeliver = Math.max(0, totalTarget - totalDelivered);

              return (
                <div className="bg-purple-50/90 p-3.5 rounded-2xl border border-purple-200 mb-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center gap-2 text-purple-900 font-bold">
                    <Package className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>การทยอยส่งมอบสินค้า ({deliveryTasks.length} รอบส่งของ)</span>
                  </div>
                  <div className="flex items-center gap-3 text-slate-700 text-[11px] font-medium flex-wrap">
                    <span>มูลค่าส่งมอบแล้ว: <strong className="text-purple-700 font-bold">{formatCurrency(totalDelivered)}</strong></span>
                    {totalTarget > 0 && (
                      <>
                        <span className="text-purple-300">|</span>
                        <span>ยอดรวมทั้งงาน: <strong>{formatCurrency(totalTarget)}</strong></span>
                        <span className="text-purple-300">|</span>
                        <span>คงเหลือยังไม่ส่งมอบ: <strong className={remainingToDeliver > 0 ? "text-amber-700 font-bold" : "text-emerald-700 font-bold"}>{formatCurrency(remainingToDeliver)}</strong></span>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-3 text-xs">
              {(paymentTasks || []).map((pt: any) => {
                const ptIsCompleted = pt.status === 'ตรวจสอบและบันทึกแล้ว';
                const overdueDays = getTaskOverdueDays(pt);
                const isOverdue = overdueDays > 0;
                const isDeliveryItem = pt.creditType === 'DELIVERY' || (pt.note && (pt.note.includes('ส่งมอบ') || pt.note.includes('ล็อต')));
                return (
                  <div key={pt.id} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-6">
                    <div>
                      <p className="text-slate-400 mb-0.5 font-medium">
                        {isDeliveryItem ? 'รอบส่งมอบสินค้า' : 'งวดการชำระ'}
                      </p>
                      <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5 flex-wrap">
                        {isDeliveryItem ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-purple-100 text-purple-800 border border-purple-200 font-bold">
                              <Package size={11} /> รอบส่งมอบที่ {pt.installmentNo || 1}
                            </span>
                            <span>{formatCurrency(pt.installmentAmount)}</span>
                          </>
                        ) : pt.installmentNo !== undefined && pt.installmentNo !== null ? (
                          pt.installmentNo === 0 || pt.creditType === 'DEPOSIT'
                            ? `เงินมัดจำ - ${formatCurrency(pt.installmentAmount)}`
                            : `งวดที่ ${pt.installmentNo}/${pt.installmentTotal || '-'} - ${formatCurrency(
                                pt.installmentAmount ||
                                  ((paymentTasks || []).length === 1
                                    ? (projectValueExclVat || quotation?.actualClosingAmount || quotation?.totalAmountBeforeVat || 0)
                                    : 0)
                              )}`
                        ) : (
                          pt.job?.paymentMethod || pt.paymentMethod || job.paymentMethod || '-'
                        )}
                      </div>
                      {pt.note && (
                        <p className="text-[11px] text-slate-600 mt-0.5 font-medium">
                          {isDeliveryItem && <span className="text-slate-400 font-normal mr-1">รายการสินค้า:</span>}
                          {pt.note}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-slate-400 mb-0.5 font-medium">วันครบกำหนด</p>
                      <p className={`font-bold ${isOverdue ? 'text-rose-600 flex items-center gap-1' : 'text-slate-800'}`}>
                        {isOverdue && <AlertTriangle size={13} />}
                        <span>{pt.dueDate ? formatDate(pt.dueDate) : '-'}</span>
                        {isOverdue && <span className="text-[11px] font-semibold">({overdueDays} วัน)</span>}
                      </p>
                    </div>

                    {((pt.job?.paymentMethod || pt.paymentMethod || job.paymentMethod) !== 'เงินสด' && (pt.job?.paymentMethod || pt.paymentMethod || job.paymentMethod) !== 'จ่ายแล้ว') && (
                      <div className="sm:col-span-2">
                        <p className="text-slate-400 mb-0.5 font-medium">รูปแบบการให้เครดิต</p>
                        {ptIsCompleted ? (
                          <p className="font-bold text-slate-800">{pt.creditType || '-'}</p>
                        ) : (
                          <div className="flex gap-2">
                            <input
                              key={`${pt.id}-${pt.creditType || ''}`}
                              type="text"
                              placeholder="ระบุรูปแบบเครดิต (เช่น เช็ค, LC, วางบิล 30 วัน)"
                              defaultValue={pt.creditType || ''}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              onBlur={(e) => {
                                const nextVal = e.target.value.trim();
                                if (nextVal !== (pt.creditType || '')) {
                                  onUpdateCreditType(pt.id, nextVal);
                                  setData((prev: any) => ({
                                    ...prev,
                                    paymentTasks: prev.paymentTasks.map((t: any) => t.id === pt.id ? { ...t, creditType: nextVal || null } : t)
                                  }));
                                }
                              }}
                              className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white"
                            />
                            <span className="text-[10px] text-slate-400 self-center whitespace-nowrap">บันทึกอัตโนมัติ</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="sm:col-span-2 flex items-center justify-between mt-2 pt-2 border-t border-slate-200">
                      <div>
                        <p className="text-slate-400 mb-0.5 font-medium">สถานะงวดนี้</p>
                        <p className="font-bold flex items-center gap-1.5">
                          {ptIsCompleted ? (
                            <span className="text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1 font-semibold">
                              <CheckCircle2 size={13} /> ตรวจสอบและบันทึกแล้ว
                            </span>
                          ) : pt.status === 'ชำระมัดจำแล้ว' ? (
                            <span className="text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200 flex items-center gap-1 font-semibold">
                              <CheckCircle2 size={13} /> ชำระมัดจำแล้ว
                            </span>
                          ) : (
                            <span className="text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200 flex items-center gap-1 font-semibold">
                              <Clock size={13} /> {pt.status || 'รอดำเนินการ'}
                            </span>
                          )}
                        </p>
                      </div>
                      {!ptIsCompleted ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => openEditScheduleModal(pt)}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl transition-colors shadow-sm disabled:opacity-50"
                            title="แก้ไขงวดชำระ"
                          >
                            <Pencil size={12} />
                            แก้ไข
                          </button>
                          {(!pt.paidAmount || pt.paidAmount === 0) &&
                            pt.status !== 'ตรวจสอบและบันทึกแล้ว' &&
                            ((paymentTasks || []).length > 1 || pt.installmentNo !== null || Boolean(pt.installmentAmount)) && (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleDeleteSchedule(pt.id)}
                              className="flex items-center gap-1 px-2.5 py-1.5 bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-semibold rounded-xl transition-colors shadow-sm disabled:opacity-50"
                              title="ลบงวดชำระ"
                            >
                              <Trash2 size={12} />
                              ลบ
                            </button>
                          )}
                          {(!pt.paidAmount || pt.paidAmount === 0) && (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => {
                                setDepositAmount('');
                                setDepositNote(pt.note || '');
                                setDepositInvoiceNumber(pt.invoiceNumber || '');
                                setDepositInvoiceDate(pt.invoiceDate ? new Date(pt.invoiceDate).toISOString().slice(0, 10) : '');
                                setShowDepositModal(pt.id);
                              }}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-emerald-600 hover:bg-emerald-50 text-emerald-700 text-xs font-bold rounded-xl transition-colors shadow-sm disabled:opacity-50"
                            >
                              บันทึกเงินมัดจำ
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              const prefill = getPrefillInvoiceFromTaskAndJob(
                                pt,
                                job,
                                (paymentTasks || []).length,
                                data?.stepLogs
                              );
                              setConfirmMode('FULL');
                              setConfirmDepositAmount(pt.paidAmount ? String(pt.paidAmount) : '');
                              setInvoiceNumber(prefill.invoiceNumber);
                              setInvoiceDate(prefill.invoiceDate);
                              setPaymentNote('');
                              setConfirmPaymentModal({ id: pt.id, status: 'ตรวจสอบและบันทึกแล้ว' });
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors shadow-sm disabled:opacity-50"
                          >
                            {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 size={13} />}
                            ยืนยันรับเงิน
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              const rawInv = String(pt.invoiceNumber || '').trim();
                              const looksLikeAmount = /^\d{3,}(\.\d{1,2})?$/.test(rawInv);
                              setDepositAmount(
                                pt.paidAmount && Number(pt.paidAmount) > 0
                                  ? String(pt.paidAmount)
                                  : looksLikeAmount
                                  ? rawInv
                                  : ''
                              );
                              setDepositNote(pt.note || '');
                              setDepositInvoiceNumber(looksLikeAmount ? '' : rawInv);
                              setDepositInvoiceDate(
                                pt.invoiceDate ? new Date(pt.invoiceDate).toISOString().slice(0, 10) : ''
                              );
                              setShowDepositModal(pt.id);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-white border border-blue-300 hover:bg-blue-50 text-blue-700 text-xs font-bold rounded-xl transition-colors shadow-sm disabled:opacity-50"
                            title="เปลี่ยนสถานะกลับเป็นรับเฉพาะเงินมัดจำ (เปิดงานบัญชีใหม่)"
                          >
                            <RotateCcw size={12} />
                            เปลี่ยนเป็นเงินมัดจำ
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={async () => {
                              const confirmUndo = await Swal.fire({
                                icon: 'warning',
                                title: 'ยกเลิกการยืนยันรับเงินงวดนี้?',
                                text: 'สถานะงวดจะกลับเป็น "รอดำเนินการ" และระบบจะเปิดสถานะงานบัญชีกลับมาเป็นยังไม่ปิดจบงาน',
                                showCancelButton: true,
                                confirmButtonColor: '#e11d48',
                                cancelButtonColor: '#64748b',
                                confirmButtonText: 'ยืนยันยกเลิก',
                                cancelButtonText: 'ปิด',
                              });
                              if (!confirmUndo.isConfirmed) return;
                              const res = await onConfirmPayment(pt.id, 'รอดำเนินการ', pt.note || '', pt.invoiceNumber || '', '');
                              if ((res as any)?.success) {
                                const updatedRes = res as any;
                                setData((prev: any) => ({
                                  ...prev,
                                  job: updatedRes.job ? { ...prev?.job, ...updatedRes.job } : prev?.job,
                                  paymentTasks: Array.isArray(updatedRes.paymentTasks) ? updatedRes.paymentTasks : prev?.paymentTasks,
                                  stepLogs: Array.isArray(updatedRes.stepLogs) ? updatedRes.stepLogs : prev?.stepLogs,
                                  awardedGold: typeof updatedRes.awardedGold === 'number' ? updatedRes.awardedGold : prev?.awardedGold,
                                }));
                              }
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 text-slate-600 text-xs font-semibold rounded-xl transition-colors shadow-sm disabled:opacity-50"
                            title="ย้อนสถานะกลับเป็นรอดำเนินการ"
                          >
                            ยกเลิกยืนยัน
                          </button>
                        </div>
                      )}
                    </div>

                    {(pt.invoiceNumber || pt.invoiceDate) && (
                      <div className={`sm:col-span-2 p-3 rounded-xl border flex flex-wrap items-center gap-6 mt-1 ${
                        ptIsCompleted
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                          : isDeliveryItem
                            ? 'bg-purple-50/70 border-purple-200 text-purple-950'
                            : 'bg-blue-50/70 border-blue-200 text-blue-950'
                      }`}>
                        {pt.invoiceNumber && (
                          <div>
                            <p className={`text-[10px] font-bold uppercase tracking-wider mb-0.5 flex items-center gap-1 ${
                              ptIsCompleted ? 'text-emerald-800' : isDeliveryItem ? 'text-purple-800' : 'text-blue-800'
                            }`}>
                              <FileText size={11} /> {isDeliveryItem ? 'เลขที่ใบส่งของ (DO) / ใบแจ้งหนี้' : 'เลขที่เอกสาร / ใบแจ้งหนี้ / ใบกำกับ'}
                            </p>
                            <p className="text-sm font-black font-mono">{pt.invoiceNumber}</p>
                          </div>
                        )}
                        {pt.invoiceDate && (
                          <div>
                            <p className={`text-[10px] font-bold uppercase tracking-wider mb-0.5 ${
                              ptIsCompleted ? 'text-emerald-800' : isDeliveryItem ? 'text-purple-800' : 'text-blue-800'
                            }`}>
                              {isDeliveryItem ? 'วันที่ส่งมอบสินค้า' : 'วันที่ในเอกสาร'}
                            </p>
                            <p className="text-sm font-semibold">{formatDate(pt.invoiceDate)}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {pt.paidAmount !== null && pt.paidAmount !== undefined && pt.paidAmount > 0 && !ptIsCompleted && (
                      <div className="sm:col-span-2 bg-white p-3 rounded-xl border border-slate-200 mt-1">
                        <div className="flex justify-between items-center mb-1">
                          <p className="font-bold text-emerald-700">มัดจำแล้ว: {formatCurrency(pt.paidAmount)}</p>
                        </div>
                        <p className="text-slate-500 text-[11px]">
                          ยอดคงเหลือที่ต้องชำระ: {formatCurrency((pt.installmentAmount || projectValueExclVat || quotation?.actualClosingAmount || quotation?.totalAmountBeforeVat || 0) - pt.paidAmount)}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Accounting Pre-VAT Amount Verification, Unlimited Tax Invoices/Receipts, and Close Accounting Step */}
          <section>
            {(() => {
              const paymentLink = evaluatePaymentTasksLinkState({
                paymentTasks,
                paymentMethod: job.paymentMethod,
                creditTerms: job.creditTerms,
                expectedBeforeVat: projectValueExclVat || resolveQuotationAmountBeforeVat(quotation),
              });
              const typedStepLogs = Array.isArray(data?.stepLogs)
                ? (data.stepLogs as AccountingStepLogLike[])
                : [];
              const acctStepLog = findCompletedAccountingStepLog(typedStepLogs);
              const isAccountingClosed =
                paymentLink.canCloseAccounting && Boolean(job.accountingClosedAt);
              const closedByLabel = job.accountingClosedBy || acctStepLog?.completedBy || null;
              const closedAtValue = job.accountingClosedAt || acctStepLog?.completedAt || null;
              const savedAmountValue =
                typeof job.accountingVerifiedBeforeVat === 'number' &&
                Number.isFinite(job.accountingVerifiedBeforeVat)
                  ? job.accountingVerifiedBeforeVat
                  : null;
              const savedTaxDocs = parseAccountingTaxDocuments(job.accountingTaxDocuments);
              const parsedDraftAmt = Number(acctVerifiedAmountInput);
              const draftReconciliation = evaluateAccountingAmountReconciliation({
                accountingVerifiedBeforeVat:
                  acctVerifiedAmountInput.trim() !== '' && Number.isFinite(parsedDraftAmt)
                    ? parsedDraftAmt
                    : null,
                accountingClosedAt: job.accountingClosedAt,
                quotation,
              });
              const savedHasMismatch =
                savedAmountValue !== null &&
                draftReconciliation.quotationBeforeVat !== null &&
                Math.abs(savedAmountValue - draftReconciliation.quotationBeforeVat) > 0.01;
              const hasDraftSavedOnly = !isAccountingClosed && savedAmountValue !== null;
              const existingDocKeys = new Set(
                acctDocs.map((d) => d.docNumber.trim().toUpperCase()).filter(Boolean)
              );
              const unlinkedTaskDocs = paymentLink.linkedDocs.filter(
                (d) => !existingDocKeys.has(d.docNumber.trim().toUpperCase())
              );

              return (
                <>
                  <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                    <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                      <FileCheck size={14} className="text-indigo-600" />
                      <span>ตรวจสอบยอดก่อน VAT &amp; บันทึกเลขที่ใบกำกับภาษี / ใบเสร็จ (ฝ่ายบัญชี)</span>
                    </h3>
                    {isAccountingClosed ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 size={12} />
                        ยืนยันจบงานบัญชีแล้ว {closedByLabel ? `(${closedByLabel})` : ''}
                      </span>
                    ) : !paymentLink.canCloseAccounting ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        <Clock size={12} />
                        {paymentLink.isInstallmentJob
                          ? `ผ่อนชำระ ${paymentLink.settledTasks}/${paymentLink.totalTasks} งวด (ยังไม่ปิดงาน)`
                          : paymentLink.isCreditJob
                          ? `เครดิต ${paymentLink.settledTasks}/${paymentLink.totalTasks} รายการ (รอรับชำระ)`
                          : `ค้างรับชำระ ${paymentLink.settledTasks}/${paymentLink.totalTasks} รายการ`}
                      </span>
                    ) : null}
                  </div>

                  {isAccountingClosed && !isEditingAcctVerification ? (
                  <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                          <CheckCircle2 size={18} />
                        </div>
                        <div>
                          <div className="font-bold text-emerald-900 text-sm">
                            ยืนยันจบงานบัญชีเรียบร้อยแล้ว
                          </div>
                          <div className="text-[11px] text-emerald-700 mt-0.5">
                            {closedByLabel ? `ผู้ยืนยัน: ${closedByLabel}` : 'ปิดขั้นตอนบัญชีแล้ว'}
                            {closedAtValue ? ` • ${formatDate(closedAtValue)}` : ''}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsEditingAcctVerification(true)}
                        className="h-9 px-3.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                      >
                        <Pencil size={13} />
                        <span>แก้ไขข้อมูลยอด / ใบกำกับภาษี</span>
                      </button>
                    </div>

                    <div className="bg-white/85 rounded-xl border border-emerald-100 p-3 space-y-2">
                      {savedAmountValue !== null ? (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-slate-600">
                            ยอดก่อน VAT (ฝ่ายบัญชี):{' '}
                            <strong className="text-slate-900 tabular-nums">
                              {formatCurrency(savedAmountValue)}
                            </strong>
                          </span>
                          {draftReconciliation.quotationBeforeVat !== null && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                savedHasMismatch
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {savedHasMismatch
                                ? 'ยอดไม่ตรงกับใบเสนอราคา'
                                : 'ยอดตรงกับใบเสนอราคา'}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="text-slate-600">
                          งานนี้ผ่านการปิดขั้นตอนบัญชีแล้ว (ไม่มีรายการยอดค้างตรวจสอบหรือส่วนต่างกับใบเสนอราคา)
                        </div>
                      )}

                      {savedTaxDocs.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px] text-slate-500 font-semibold">เลขที่เอกสาร:</span>
                          {savedTaxDocs.map((doc, idx) => (
                            <span
                              key={doc.id || idx}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-mono font-semibold"
                            >
                              <span>{doc.docNumber}</span>
                              {doc.docDate && (
                                <span className="text-slate-500 font-sans font-normal">
                                  ({doc.docDate})
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}

                      {job.accountingVerificationNote && (
                        <div className="text-[11px] text-slate-600">
                          หมายเหตุ: <span className="text-slate-800">{job.accountingVerificationNote}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-4 text-xs">
                  {/* Live Link Banner to Payment Tasks */}
                  <div
                    className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                      paymentLink.canCloseAccounting
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {paymentLink.canCloseAccounting ? (
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold">
                          เชื่อมโยงงวดชำระเงิน (Payment Tasks):{' '}
                          {paymentLink.canCloseAccounting
                            ? `ยืนยันรับเงินครบแล้ว (${paymentLink.settledTasks}/${paymentLink.totalTasks} รายการ)`
                            : paymentLink.closeBlockReason}
                        </div>
                        {paymentLink.totalScheduledAmount > 0 && (
                          <div className="text-[11px] opacity-90 mt-0.5 tabular-nums">
                            ยอดรวมตามงวด: {formatCurrency(paymentLink.totalScheduledAmount)} • รับชำระแล้ว:{' '}
                            {formatCurrency(paymentLink.settledAmount)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {!acctVerifiedAmountInput && paymentLink.totalScheduledAmount > 0 && (
                        <button
                          type="button"
                          onClick={() => setAcctVerifiedAmountInput(String(paymentLink.totalScheduledAmount))}
                          className="h-7 px-2.5 rounded-lg bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-[11px] font-bold transition-colors"
                        >
                          ใช้ยอดรวมงวดชำระ
                        </button>
                      )}
                      {unlinkedTaskDocs.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAcctDocs((prev) => mergeAccountingTaxDocuments(prev, unlinkedTaskDocs))
                          }
                          className="h-7 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-[11px] font-bold transition-colors"
                        >
                          ดึงเลขที่เอกสารจากงวดชำระ (+{unlinkedTaskDocs.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {hasDraftSavedOnly && paymentLink.canCloseAccounting && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5 text-xs text-amber-900">
                      <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-bold">
                          บันทึกร่างยอด/เอกสารไว้แล้ว — พร้อมกดปิดงานบัญชี
                        </div>
                        <div className="text-[11px] text-amber-800">
                          งวดชำระเงินครบถ้วนแล้ว หากตรวจสอบยอดก่อน VAT และเลขที่เอกสารเรียบร้อย กรุณากดปุ่มสีเขียว &ldquo;ยืนยันยอด &amp; ปิดงานบัญชี&rdquo; ด้านล่างเพื่อจบงานฝั่งบัญชี
                        </div>
                      </div>
                    </div>
                  )}
                  {/* 3-Column Pre-VAT Amount Verification Box */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col justify-between">
                      <span className="text-[11px] font-medium text-slate-500">
                        ยอดก่อน VAT (ใบเสนอราคา / เซลล์)
                      </span>
                      <div className="text-sm font-black text-slate-900 mt-1 tabular-nums">
                        {draftReconciliation.quotationBeforeVat !== null
                          ? formatCurrency(draftReconciliation.quotationBeforeVat)
                          : '—'}
                      </div>
                      <span className="text-[10px] text-slate-400 mt-0.5">
                        {quotation?.quotationNumber ? `QT: ${quotation.quotationNumber}` : 'อ้างอิงจากใบเสนอราคา'}
                      </span>
                    </div>

                    <div className="bg-white p-3 rounded-xl border border-indigo-200 flex flex-col justify-between">
                      <label className="text-[11px] font-bold text-indigo-700">
                        ยอดก่อน VAT ในใบกำกับภาษี (ที่ถูกต้อง) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={acctVerifiedAmountInput}
                        onChange={(e) => setAcctVerifiedAmountInput(e.target.value)}
                        placeholder="กรอกยอดก่อน VAT ตามใบกำกับภาษี..."
                        className="mt-1.5 w-full h-9 px-2.5 rounded-lg border border-indigo-200 bg-indigo-50/30 text-sm font-black text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                      />
                    </div>

                    <div
                      className={`p-3 rounded-xl border flex flex-col justify-between ${
                        !draftReconciliation.hasAccountingVerifiedAmount
                          ? 'bg-white border-slate-200 text-slate-600'
                          : draftReconciliation.hasMismatch
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      <span className="text-[11px] font-bold">ผลการเทียบยอดกับเซลล์</span>
                      <div className="font-black text-sm mt-1 flex items-center gap-1.5">
                        {!draftReconciliation.hasAccountingVerifiedAmount ? (
                          <span className="text-slate-400 font-semibold text-xs">
                            กรอกยอดเพื่อเทียบอัตโนมัติ
                          </span>
                        ) : draftReconciliation.hasMismatch ? (
                          <>
                            <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                            <span>ไม่ตรงกับใบเสนอราคา</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                            <span>ยอดตรงกัน (Matched)</span>
                          </>
                        )}
                      </div>
                      <span className="text-[10px] mt-0.5 tabular-nums font-semibold">
                        {draftReconciliation.hasMismatch && draftReconciliation.differenceAmount !== null
                          ? `ส่วนต่าง: ${draftReconciliation.differenceAmount > 0 ? '+' : ''}${draftReconciliation.differenceAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท`
                          : draftReconciliation.isMatched
                          ? 'ปิด Job & ขอค่าคอมมิชชั่นได้'
                          : 'เทียบกับยอดก่อน VAT เซลล์'}
                      </span>
                    </div>
                  </div>

                  {draftReconciliation.hasMismatch && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 flex items-start gap-2.5 text-xs text-rose-800">
                      <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-bold">
                          ยอดก่อน VAT ไม่ตรงกับใบเสนอราคา — ระบบจะยึดยอดฝ่ายบัญชีเป็นหลัก
                        </div>
                        <div className="text-[11px]">
                          ทางบัญชีสามารถกดบันทึก/จบงานฝั่งบัญชีได้ทันที แต่ระบบจะล็อกการปิดสถานะ Job และไม่อนุญาตให้เซลล์ยื่นขอค่าคอมมิชชั่นจนกว่าเซลล์จะแก้ไขยอดในใบเสนอราคาให้ตรงกับฝ่ายบัญชี
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Dynamic Unlimited Tax Invoices & Receipts List */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="font-bold text-slate-800 flex items-center gap-1.5">
                        <FileText size={14} className="text-slate-600" />
                        <span>เลขที่ใบกำกับภาษี / ใบเสร็จรับเงิน (เพิ่มได้ไม่จำกัด)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setAcctDocs((prev) => [
                            ...prev,
                            {
                              id: `doc-${Date.now()}-${prev.length}`,
                              docType: 'TAX_INVOICE',
                              docNumber: '',
                              docDate: '',
                              note: null,
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold shadow-2xs transition-colors"
                      >
                        <Plus size={13} /> เพิ่มเลขที่เอกสาร
                      </button>
                    </div>

                    <div className="space-y-2">
                      {acctDocs.map((doc, index) => (
                        <div
                          key={doc.id || index}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200"
                        >
                          <div className="sm:col-span-4">
                            <select
                              value={doc.docType}
                              onChange={(e) => {
                                const val = e.target.value as AccountingDocType;
                                setAcctDocs((prev) =>
                                  prev.map((d, i) => (i === index ? { ...d, docType: val } : d))
                                );
                              }}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            >
                              <option value="TAX_INVOICE">ใบกำกับภาษี</option>
                              <option value="RECEIPT">ใบเสร็จรับเงิน</option>
                              <option value="TAX_INVOICE_RECEIPT">ใบกำกับภาษี/ใบเสร็จ</option>
                            </select>
                          </div>

                          <div className="sm:col-span-4">
                            <input
                              type="text"
                              value={doc.docNumber}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAcctDocs((prev) =>
                                  prev.map((d, i) => (i === index ? { ...d, docNumber: val } : d))
                                );
                              }}
                              placeholder="เช่น IV6911-001, RE6911-001"
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <input
                              type="date"
                              value={doc.docDate || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAcctDocs((prev) =>
                                  prev.map((d, i) => (i === index ? { ...d, docDate: val } : d))
                                );
                              }}
                              aria-label="วันที่ในเอกสาร"
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                          </div>

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setAcctDocs((prev) =>
                                  prev.length <= 1
                                    ? [{ id: `doc-${Date.now()}`, docType: 'TAX_INVOICE', docNumber: '', docDate: '', note: null }]
                                    : prev.filter((_, i) => i !== index)
                                );
                              }}
                              title="ลบรายการเอกสาร"
                              className="w-full sm:w-9 h-9 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 flex items-center justify-center transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Accounting Note + Action Buttons */}
                  <div className="grid grid-cols-1 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        หมายเหตุฝ่ายบัญชี (ถ้ามี)
                      </label>
                      <input
                        type="text"
                        value={acctVerificationNote}
                        onChange={(e) => setAcctVerificationNote(e.target.value)}
                        placeholder="เช่น ปรับลดยอดส่วนลดหน้าใบกำกับภาษี, ออกบิลรวม 2 ใบ..."
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                    </div>

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isSavingVerification || !paymentLink.canCloseAccounting}
                        onClick={() => handleSaveVerification(true)}
                        title={!paymentLink.canCloseAccounting ? paymentLink.closeBlockReason || undefined : undefined}
                        className={`w-full h-11 px-4 rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-60 ${
                          paymentLink.canCloseAccounting
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {isSavingVerification ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <CheckCircle2 size={15} />
                        )}
                        <span>
                          {!paymentLink.canCloseAccounting
                            ? 'ปิดงานบัญชีไม่ได้ (งวดชำระ/เครดิต ยังไม่ครบทุกงวด)'
                            : isAccountingClosed
                            ? 'บันทึกการแก้ไขยอด & เอกสารบัญชี'
                            : 'ยืนยันยอด & ปิดงานบัญชี'}
                        </span>
                      </button>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5">
                        {!isAccountingClosed ? (
                          <>
                            <span className="text-[11px] text-slate-500">
                              {paymentLink.canCloseAccounting
                                ? 'ยังไม่พร้อมปิดงาน? บันทึกยอด/เลขที่เอกสารค้างไว้ก่อนได้'
                                : 'สำหรับงานผ่อนชำระ / เครดิต สามารถบันทึกร่างยอดก่อน VAT & เลขที่ใบกำกับภาษีไว้ก่อนได้'}
                            </span>
                            <button
                              type="button"
                              disabled={isSavingVerification}
                              onClick={() => handleSaveVerification(false)}
                              className={`h-9 px-3.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-50 ${
                                paymentLink.canCloseAccounting
                                  ? 'border border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                                  : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                              }`}
                            >
                              {isSavingVerification && <Loader2 size={12} className="animate-spin" />}
                              <span>บันทึกร่างไว้ก่อน (ยังไม่ปิดงานบัญชี)</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="text-[11px] text-slate-500">
                              กำลังแก้ไขข้อมูลงานที่ปิดบัญชีแล้ว
                            </span>
                            <button
                              type="button"
                              disabled={isSavingVerification}
                              onClick={() => {
                                setAcctVerifiedAmountInput(
                                  typeof job.accountingVerifiedBeforeVat === 'number'
                                    ? String(job.accountingVerifiedBeforeVat)
                                    : ''
                                );
                                const existingDocs = parseAccountingTaxDocuments(
                                  job.accountingTaxDocuments
                                );
                                setAcctDocs(
                                  existingDocs.length > 0
                                    ? existingDocs
                                    : [
                                        {
                                          id: `doc-${Date.now()}`,
                                          docType: 'TAX_INVOICE',
                                          docNumber: '',
                                          docDate: '',
                                          note: null,
                                        },
                                      ]
                                );
                                setAcctVerificationNote(job.accountingVerificationNote || '');
                                setIsEditingAcctVerification(false);
                              }}
                              className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-50"
                            >
                              <span>ยกเลิกการแก้ไข</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                )}
                </>
              );
            })()}
          </section>

          {/* Job Status Steps */}
          <section>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5">สถานะขั้นตอนงาน (Job Steps)</h3>
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
              {renderSteps()}
            </div>
          </section>
        </div>

        {/* Deposit Modal */}
        {showDepositModal && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
            <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl relative border border-slate-200">
              <button
                onClick={() => {
                  setShowDepositModal(null);
                  setDepositAmount('');
                  setDepositNote('');
                  setDepositInvoiceNumber('');
                  setDepositInvoiceDate('');
                }}
                className="absolute right-4 top-4 text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
              <h3 className="text-base font-bold text-slate-900 mb-1 flex items-center gap-2">
                <DollarSign size={18} className="text-blue-600" />
                บันทึกเงินมัดจำ (ยังไม่ปิดจบงาน)
              </h3>
              <p className="text-[11px] text-slate-500 mb-3">
                สถานะจะบันทึกเป็น &ldquo;ชำระมัดจำแล้ว&rdquo; และยังคงเปิดงานค้างรับชำระยอดที่เหลือ
              </p>

              <div className="mb-4 space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ยอดเงินมัดจำที่ได้รับ (บาท) *</label>
                  <input
                    type="number"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-sm font-bold"
                    placeholder="0.00"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">เลขที่ใบเสร็จ / ใบกำกับมัดจำ (ถ้ามี)</label>
                  <input
                    type="text"
                    value={depositInvoiceNumber}
                    onChange={(e) => setDepositInvoiceNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs font-mono"
                    placeholder="เช่น RE-2026-001 (เว้นว่างได้)"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">วันที่ในเอกสาร (ถ้ามี)</label>
                  <input
                    type="date"
                    value={depositInvoiceDate}
                    onChange={(e) => setDepositInvoiceDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">หมายเหตุ (ถ้ามี)</label>
                  <input
                    type="text"
                    value={depositNote}
                    onChange={(e) => setDepositNote(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs"
                    placeholder="เช่น รับมัดจำ 20%..."
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  disabled={isSubmittingConfirm || isPending}
                  onClick={() => {
                    setShowDepositModal(null);
                    setDepositAmount('');
                    setDepositNote('');
                    setDepositInvoiceNumber('');
                    setDepositInvoiceDate('');
                  }}
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  onClick={async () => {
                    const amt = Number(depositAmount);
                    if (!(amt > 0) || !showDepositModal || isSubmittingConfirm) return;
                    let normDate = depositInvoiceDate;
                    if (normDate) {
                      const d = new Date(normDate);
                      if (!isNaN(d.getTime()) && d.getFullYear() >= 2500) {
                        d.setFullYear(d.getFullYear() - 543);
                        normDate = d.toISOString().slice(0, 10);
                      }
                    }
                    setIsSubmittingConfirm(true);
                    try {
                      const res = await onRecordDeposit(
                        showDepositModal,
                        amt,
                        depositNote,
                        depositInvoiceNumber,
                        normDate || null
                      );
                      if (!(res as any)?.success) return;
                      const updatedRes = res as any;
                      setData((prev: any) => ({
                        ...prev,
                        job: updatedRes.job ? { ...prev?.job, ...updatedRes.job } : prev?.job,
                        paymentTasks: Array.isArray(updatedRes.paymentTasks)
                          ? updatedRes.paymentTasks
                          : prev?.paymentTasks?.map((pt: any) =>
                              pt.id === showDepositModal
                                ? {
                                    ...pt,
                                    ...(updatedRes.task || {}),
                                    status: updatedRes.task?.status ?? 'ชำระมัดจำแล้ว',
                                    paidAmount: updatedRes.task?.paidAmount ?? amt,
                                    note: updatedRes.task?.note ?? (depositNote || pt.note),
                                  }
                                : pt
                            ),
                        stepLogs: Array.isArray(updatedRes.stepLogs) ? updatedRes.stepLogs : prev?.stepLogs,
                        awardedGold:
                          typeof updatedRes.awardedGold === 'number'
                            ? updatedRes.awardedGold
                            : prev?.awardedGold,
                      }));
                      if (updatedRes.job?.accountingTaxDocuments !== undefined) {
                        const nextServerDocs = parseAccountingTaxDocuments(
                          updatedRes.job.accountingTaxDocuments
                        );
                        setAcctDocs(
                          nextServerDocs.length > 0
                            ? nextServerDocs
                            : [
                                {
                                  id: `doc-${Date.now()}`,
                                  docType: 'TAX_INVOICE',
                                  docNumber: '',
                                  docDate: '',
                                  note: null,
                                },
                              ]
                        );
                      }
                      setShowDepositModal(null);
                      setDepositAmount('');
                      setDepositNote('');
                      setDepositInvoiceNumber('');
                      setDepositInvoiceDate('');
                    } finally {
                      setIsSubmittingConfirm(false);
                    }
                  }}
                  disabled={isSubmittingConfirm || isPending || !depositAmount || Number(depositAmount) <= 0}
                  className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  {isSubmittingConfirm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>บันทึกมัดจำ</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Payment Modal inside JobDetailModal */}
        {confirmPaymentModal && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
            <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-slate-200">
              <button
                disabled={isSubmittingConfirm}
                onClick={() => {
                  setConfirmPaymentModal(null);
                  setPaymentNote('');
                  setInvoiceNumber('');
                  setInvoiceDate('');
                  setConfirmDepositAmount('');
                  setConfirmMode('FULL');
                }}
                className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 disabled:opacity-50"
              >
                <X size={20} />
              </button>
              <h3 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
                <CheckCircle2 size={18} className={confirmMode === 'DEPOSIT' ? 'text-blue-600' : 'text-emerald-600'} />
                {confirmMode === 'DEPOSIT' ? 'บันทึกรับเงินมัดจำ (ยังไม่ปิดจบงาน)' : 'ยืนยันการรับเงิน'}
              </h3>

              {/* Mode Selector: Full vs Deposit */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl mb-4 text-xs">
                <button
                  type="button"
                  onClick={() => setConfirmMode('FULL')}
                  className={`py-2 px-2.5 rounded-lg font-bold transition-all ${
                    confirmMode === 'FULL'
                      ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  รับชำระเต็มจำนวน / ปิดงวดนี้
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmMode('DEPOSIT')}
                  className={`py-2 px-2.5 rounded-lg font-bold transition-all ${
                    confirmMode === 'DEPOSIT'
                      ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  รับเฉพาะมัดจำ (ไม่ปิดงาน)
                </button>
              </div>

              <div className="mb-4 space-y-3 text-xs">
                {confirmMode === 'DEPOSIT' && (
                  <div>
                    <label className="block font-semibold text-blue-800 mb-1">
                      ยอดเงินมัดจำที่ได้รับ (บาท) *
                    </label>
                    <input
                      type="number"
                      value={confirmDepositAmount}
                      onChange={(e) => setConfirmDepositAmount(e.target.value)}
                      className="w-full px-3 py-2 border border-blue-200 bg-blue-50/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-sm font-bold"
                      placeholder="0.00"
                      autoFocus
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {confirmMode === 'DEPOSIT'
                      ? 'เลขที่ใบเสร็จ / ใบกำกับมัดจำ (ถ้ามี)'
                      : 'เลขที่ใบกำกับภาษี / ใบเสร็จ'}
                  </label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs font-mono"
                    placeholder="เช่น INV-2026-001 (ห้ามกรอกยอดเงินในช่องนี้)"
                    autoFocus={confirmMode === 'FULL'}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">วันที่ในเอกสาร</label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">หมายเหตุ (ถ้ามี)</label>
                  <input
                    type="text"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                    placeholder={confirmMode === 'DEPOSIT' ? 'เช่น รับเงินมัดจำงวดแรก...' : 'พิมพ์หมายเหตุ...'}
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  disabled={isSubmittingConfirm}
                  onClick={() => {
                    setConfirmPaymentModal(null);
                    setPaymentNote('');
                    setInvoiceNumber('');
                    setInvoiceDate('');
                    setConfirmDepositAmount('');
                    setConfirmMode('FULL');
                  }}
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  onClick={async () => {
                    if (isSubmittingConfirm) return;
                    let normalizedInvoiceDate = invoiceDate;
                    if (normalizedInvoiceDate) {
                      const d = new Date(normalizedInvoiceDate);
                      if (!isNaN(d.getTime()) && d.getFullYear() >= 2500) {
                        d.setFullYear(d.getFullYear() - 543);
                        normalizedInvoiceDate = d.toISOString().slice(0, 10);
                      }
                    }

                    if (confirmMode === 'DEPOSIT') {
                      const amt = Number(confirmDepositAmount);
                      if (!(amt > 0)) {
                        Swal.fire({
                          icon: 'warning',
                          title: 'กรุณาระบุยอดเงินมัดจำ',
                          text: 'กรุณากรอกจำนวนเงินมัดจำที่ได้รับมากกว่า 0 บาท',
                          confirmButtonColor: '#2563eb',
                        });
                        return;
                      }
                      setIsSubmittingConfirm(true);
                      try {
                        const res = await onRecordDeposit(
                          confirmPaymentModal.id,
                          amt,
                          paymentNote,
                          invoiceNumber,
                          normalizedInvoiceDate || null
                        );
                        if (!(res as any)?.success) return;
                        const updatedRes = res as any;
                        setData((prev: any) => ({
                          ...prev,
                          job: updatedRes.job ? { ...prev?.job, ...updatedRes.job } : prev?.job,
                          paymentTasks: Array.isArray(updatedRes.paymentTasks)
                            ? updatedRes.paymentTasks
                            : prev?.paymentTasks,
                          stepLogs: Array.isArray(updatedRes.stepLogs) ? updatedRes.stepLogs : prev?.stepLogs,
                          awardedGold:
                            typeof updatedRes.awardedGold === 'number'
                              ? updatedRes.awardedGold
                              : prev?.awardedGold,
                        }));
                        setConfirmPaymentModal(null);
                        setPaymentNote('');
                        setInvoiceNumber('');
                        setInvoiceDate('');
                        setConfirmDepositAmount('');
                        setConfirmMode('FULL');
                      } finally {
                        setIsSubmittingConfirm(false);
                      }
                      return;
                    }

                    // Guard against typing a pure numeric deposit amount into the invoice number field
                    const cleanInv = invoiceNumber.trim();
                    if (/^\d{3,}(\.\d{1,2})?$/.test(cleanInv)) {
                      const numericVal = Number(cleanInv);
                      const check = await Swal.fire({
                        icon: 'question',
                        title: 'ตัวเลขที่กรอกคือ "ยอดเงินมัดจำ" หรือไม่?',
                        html: `คุณกรอกตัวเลข <b>${numericVal.toLocaleString('th-TH')}</b> ในช่องเลขที่ใบกำกับภาษี/ใบเสร็จ<br/><span style="font-size:12px;color:#475569;">หากต้องการรับเฉพาะเงินมัดจำ กรุณาเลือก "บันทึกเป็นเงินมัดจำ" เพื่อไม่ให้ระบบปิดจบงานบัญชี</span>`,
                        showDenyButton: true,
                        showCancelButton: true,
                        confirmButtonColor: '#2563eb',
                        denyButtonColor: '#059669',
                        confirmButtonText: `บันทึกเป็นเงินมัดจำ ฿${numericVal.toLocaleString('th-TH')}`,
                        denyButtonText: 'ไม่ใช่ (ยืนยันเป็นเลขที่เอกสาร)',
                        cancelButtonText: 'กลับไปแก้ไข',
                      });
                      if (check.isDismissed) return;
                      if (check.isConfirmed) {
                        setIsSubmittingConfirm(true);
                        try {
                          const res = await onRecordDeposit(
                            confirmPaymentModal.id,
                            numericVal,
                            paymentNote,
                            '',
                            normalizedInvoiceDate || null
                          );
                          if (!(res as any)?.success) return;
                          const updatedRes = res as any;
                          setData((prev: any) => ({
                            ...prev,
                            job: updatedRes.job ? { ...prev?.job, ...updatedRes.job } : prev?.job,
                            paymentTasks: Array.isArray(updatedRes.paymentTasks)
                              ? updatedRes.paymentTasks
                              : prev?.paymentTasks,
                            stepLogs: Array.isArray(updatedRes.stepLogs) ? updatedRes.stepLogs : prev?.stepLogs,
                            awardedGold:
                              typeof updatedRes.awardedGold === 'number'
                                ? updatedRes.awardedGold
                                : prev?.awardedGold,
                          }));
                          setConfirmPaymentModal(null);
                          setPaymentNote('');
                          setInvoiceNumber('');
                          setInvoiceDate('');
                          setConfirmDepositAmount('');
                          setConfirmMode('FULL');
                        } finally {
                          setIsSubmittingConfirm(false);
                        }
                        return;
                      }
                    }

                    setIsSubmittingConfirm(true);
                    try {
                      const res = await onConfirmPayment(
                        confirmPaymentModal.id,
                        confirmPaymentModal.status,
                        paymentNote,
                        invoiceNumber,
                        normalizedInvoiceDate
                      );
                      if (!(res as any)?.success) return;
                      const updatedRes = res as any;
                      setData((prev: any) => ({
                        ...prev,
                        job: updatedRes.job ? { ...prev?.job, ...updatedRes.job } : prev?.job,
                        paymentTasks: Array.isArray(updatedRes.paymentTasks)
                          ? updatedRes.paymentTasks
                          : prev?.paymentTasks?.map((pt: any) => pt.id === confirmPaymentModal.id ? {
                              ...pt,
                              ...(updatedRes.task || {}),
                              status: updatedRes.task?.status ?? confirmPaymentModal.status,
                              note: updatedRes.task?.note ?? (paymentNote || pt.note),
                              invoiceNumber: updatedRes.task?.invoiceNumber ?? (invoiceNumber || pt.invoiceNumber),
                              invoiceDate: updatedRes.task?.invoiceDate ?? (normalizedInvoiceDate ? new Date(normalizedInvoiceDate).toISOString() : pt.invoiceDate),
                              paidDate: updatedRes.task?.paidDate ?? (confirmPaymentModal.status === 'ตรวจสอบและบันทึกแล้ว' ? new Date().toISOString() : pt.paidDate)
                            } : pt),
                        stepLogs: Array.isArray(updatedRes.stepLogs) ? updatedRes.stepLogs : prev?.stepLogs,
                        awardedGold:
                          typeof updatedRes.awardedGold === 'number'
                            ? updatedRes.awardedGold
                            : prev?.awardedGold,
                      }));
                      const serverDocs = parseAccountingTaxDocuments(updatedRes.job?.accountingTaxDocuments);
                      const trimmedInv = invoiceNumber.trim();
                      if (serverDocs.length > 0 || trimmedInv) {
                        const extraDocs: AccountingTaxDocument[] = trimmedInv
                          ? [{
                              id: `doc-${Date.now()}-pt`,
                              docType: /^RE[-/]?\d/i.test(trimmedInv) ? 'RECEIPT' : 'TAX_INVOICE_RECEIPT',
                              docNumber: trimmedInv,
                              docDate: normalizedInvoiceDate
                                ? new Date(normalizedInvoiceDate).toISOString().slice(0, 10)
                                : null,
                              note: null,
                            }]
                          : [];
                        setAcctDocs((prev) => {
                          const merged = mergeAccountingTaxDocuments(prev, [...serverDocs, ...extraDocs]);
                          return merged.length > 0 ? merged : prev;
                        });
                      }
                      setConfirmPaymentModal(null);
                      setPaymentNote('');
                      setInvoiceNumber('');
                      setInvoiceDate('');
                      setConfirmDepositAmount('');
                      setConfirmMode('FULL');
                    } finally {
                      setIsSubmittingConfirm(false);
                    }
                  }}
                  disabled={
                    isSubmittingConfirm ||
                    isPending ||
                    (confirmMode === 'DEPOSIT' && (!confirmDepositAmount || Number(confirmDepositAmount) <= 0))
                  }
                  className={`flex-1 px-4 py-2 text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                    confirmMode === 'DEPOSIT'
                      ? 'bg-blue-600 hover:bg-blue-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isSubmittingConfirm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{confirmMode === 'DEPOSIT' ? 'บันทึกมัดจำ' : 'ยืนยันรับเงิน'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add / Edit Payment Schedule Modal */}
        {scheduleModal.isOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[70] p-4 animate-in fade-in">
            <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl relative border border-slate-200 animate-in zoom-in-95">
              <button
                type="button"
                onClick={() => setScheduleModal({ isOpen: false, item: null })}
                className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-bold text-slate-900 mb-1 flex items-center gap-2">
                {scheduleType === 'DELIVERY' ? (
                  <Package size={18} className="text-purple-600" />
                ) : (
                  <DollarSign size={18} className="text-emerald-600" />
                )}
                {scheduleModal.item
                  ? (scheduleType === 'DELIVERY' ? "แก้ไขรอบส่งมอบสินค้า" : "แก้ไขงวดชำระเงิน")
                  : (scheduleType === 'DELIVERY' ? "เพิ่มรอบส่งมอบสินค้าใหม่" : "เพิ่มงวดชำระเงินใหม่")}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                งาน {job.jobNumber} ({company?.companyName || project?.clientName || job.customerName})
              </p>

              <div className="space-y-3.5 text-xs">
                {/* Type selector */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">รูปแบบการเรียกเก็บเงิน</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleType('DEPOSIT');
                        if (!scheduleNote || scheduleNote.startsWith('งวดที่') || scheduleNote.startsWith('ส่งมอบ')) {
                          setScheduleNote('เงินมัดจำเมื่อเซ็นสัญญา');
                        }
                      }}
                      className={`py-2 px-1.5 rounded-xl font-bold border transition-all text-center text-[11px] ${
                        scheduleType === 'DEPOSIT'
                          ? 'bg-blue-50 text-blue-700 border-blue-300 ring-2 ring-blue-500/20'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      เงินมัดจำ (Deposit)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleType('PROGRESS');
                        if (!scheduleNote || scheduleNote === 'เงินมัดจำเมื่อเซ็นสัญญา' || scheduleNote.startsWith('ส่งมอบ')) {
                          setScheduleNote(`งวดที่ ${scheduleNo}`);
                        }
                      }}
                      className={`py-2 px-1.5 rounded-xl font-bold border transition-all text-center text-[11px] ${
                        scheduleType === 'PROGRESS'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-2 ring-emerald-500/20'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      ค่างวดงาน (Installment)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleType('DELIVERY');
                        if (!scheduleNote || scheduleNote === 'เงินมัดจำเมื่อเซ็นสัญญา' || scheduleNote.startsWith('งวดที่')) {
                          setScheduleNote(`ส่งมอบสินค้า รอบที่ ${scheduleNo}`);
                        }
                      }}
                      className={`py-2 px-1.5 rounded-xl font-bold border transition-all text-center text-[11px] flex items-center justify-center gap-1 ${
                        scheduleType === 'DELIVERY'
                          ? 'bg-purple-50 text-purple-700 border-purple-300 ring-2 ring-purple-500/20'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Package size={12} className={scheduleType === 'DELIVERY' ? 'text-purple-600' : 'text-slate-400'} />
                      ส่งมอบสินค้า (Delivery)
                    </button>
                  </div>
                </div>

                {/* Installment / Lot number */}
                {scheduleType !== 'DEPOSIT' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {scheduleType === 'DELIVERY' ? 'รอบส่งของที่ (Delivery Lot #)' : 'งวดที่'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={scheduleNo}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10) || 1;
                        setScheduleNo(val);
                        if (scheduleType === 'DELIVERY' && scheduleNote.startsWith('ส่งมอบ')) {
                          setScheduleNote(`ส่งมอบสินค้า รอบที่ ${val}`);
                        } else if (scheduleType === 'PROGRESS' && scheduleNote.startsWith('งวดที่')) {
                          setScheduleNote(`งวดที่ ${val}`);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs font-semibold"
                    />
                  </div>
                )}

                {/* Amount */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {scheduleType === 'DELIVERY' ? 'มูลค่าสินค้าที่ส่งรอบนี้ (บาท)' : 'จำนวนเงิน (บาท)'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={scheduleAmount}
                    onChange={(e) => setScheduleAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs font-semibold"
                    placeholder="เช่น 100000"
                    autoFocus
                  />
                </div>

                {/* Due Date */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {scheduleType === 'DELIVERY' ? 'วันครบกำหนดชำระ (ตามเครดิตเทอม)' : 'วันครบกำหนดชำระ'}
                  </label>
                  <input
                    type="date"
                    value={scheduleDueDate}
                    onChange={(e) => setScheduleDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                  />
                </div>

                {/* Title / Description */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {scheduleType === 'DELIVERY' ? 'รายการสินค้าที่ส่งมอบ (Item Name / Description)' : 'คำอธิบาย / ชื่องวด'}
                  </label>
                  <input
                    type="text"
                    value={scheduleNote}
                    onChange={(e) => setScheduleNote(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                    placeholder={scheduleType === 'DELIVERY' ? "เช่น ตู้ควบคุม MDB 1 ชุด, มอเตอร์ 5 ตัว" : "เช่น ส่งมอบงานงวดที่ 1"}
                  />
                </div>

                {/* Credit Type */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">รูปแบบการให้เครดิต</label>
                  <input
                    type="text"
                    value={scheduleCreditType}
                    onChange={(e) => setScheduleCreditType(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                    placeholder={scheduleType === 'DELIVERY' ? "เช่น วางบิลหลังส่งของ 30 วัน, เก็บเงินสดปลายทาง (COD)" : "เช่น โอนเงินสด, เช็ค 30 วัน, วางบิล 60 วัน, LC"}
                  />
                </div>

                {/* Document Details Section */}
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-slate-800 font-bold text-xs">
                    <FileText size={14} className={scheduleType === 'DELIVERY' ? "text-purple-600" : "text-blue-600"} />
                    <span>
                      {scheduleType === 'DELIVERY' ? 'เอกสารส่งมอบ / ใบส่งของ (Delivery Documents)' : 'ข้อมูลเอกสาร (Document Details)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1 text-[11px]">
                        {scheduleType === 'DELIVERY' ? 'เลขที่ใบส่งของ (DO) / ใบแจ้งหนี้' : 'เลขที่เอกสาร / ใบแจ้งหนี้ / ใบวางบิล'}
                      </label>
                      <input
                        type="text"
                        value={scheduleInvoiceNumber}
                        onChange={(e) => setScheduleInvoiceNumber(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs font-mono"
                        placeholder={scheduleType === 'DELIVERY' ? "เช่น DO-6909-012, INV-088" : "เช่น INV-6909-001, BL-01"}
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1 text-[11px]">
                        {scheduleType === 'DELIVERY' ? 'วันที่ส่งมอบสินค้า' : 'วันที่ในเอกสาร'}
                      </label>
                      <input
                        type="date"
                        value={scheduleInvoiceDate}
                        onChange={(e) => setScheduleInvoiceDate(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-2.5 mt-5">
                <button
                  type="button"
                  disabled={isSavingSchedule}
                  onClick={() => setScheduleModal({ isOpen: false, item: null })}
                  className="flex-1 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isSavingSchedule}
                  onClick={handleSaveSchedule}
                  className={`flex-1 px-4 py-2.5 text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 ${
                    scheduleType === 'DELIVERY' ? 'bg-purple-600 hover:bg-purple-700' : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isSavingSchedule ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 size={14} />}
                  บันทึกข้อมูล
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="sticky bottom-0 bg-white border-t border-slate-100 p-5 flex justify-end gap-3 z-10 rounded-b-3xl">
          <button
            onClick={onClose}
            className="px-5 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AccountingClientPage({ tasks: initialTasks }: { tasks: any[] }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [isPending] = useTransition();
  const [isMutating, setIsMutating] = useState(false);
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  useEffect(() => {
    setTasks(initialTasks);
  }, [initialTasks]);

  const [confirmPaymentModal, setConfirmPaymentModal] = useState<{ id: string, status: string } | null>(null);
  const [outerConfirmMode, setOuterConfirmMode] = useState<'FULL' | 'DEPOSIT'>('FULL');
  const [outerDepositAmount, setOuterDepositAmount] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');

  // Primary Status Tab Filter
  const [activeStatusTab, setActiveStatusTab] = useState<'ALL' | 'PENDING' | 'DEPOSIT' | 'COMPLETED' | 'OVERDUE' | 'MISMATCH'>('ALL');
  const [companyFilter, setCompanyFilter] = useState<'ALL' | 'TE' | 'TP' | 'TG'>('ALL');

  // Search & Filter Fields
  const [searchQuery, setSearchQuery] = useState("");
  const [filterPaymentMethod, setFilterPaymentMethod] = useState("");
  const [filterMonth, setFilterMonth] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const [filterSalesperson, setFilterSalesperson] = useState("");
  const [selectedJobTypes, setSelectedJobTypes] = useState<string[]>([]);
  const [isJobTypeDropdownOpen, setIsJobTypeDropdownOpen] = useState(false);

  // Pagination & Sorting
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 15;
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);

  const uniqueJobTypes = useMemo(() => Array.from(new Set(tasks.map(t => t.job?.jobType).filter(Boolean))), [tasks]);
  const uniquePaymentMethods = useMemo(() => Array.from(new Set(tasks.map(t => t.job?.paymentMethod).filter(Boolean))), [tasks]);
  const uniqueYears = useMemo(() => Array.from(new Set(tasks.map(t => t.job?.yearBe).filter(Boolean))).sort((a, b) => Number(b) - Number(a)), [tasks]);
  const uniqueSalespersons = useMemo(
    () =>
      deduplicatePersonNames(
        tasks.map(
          (t) =>
            t.job?.project?.contractSignatory ||
            t.job?.quotation?.salesperson?.fullName ||
            t.job?.sellerName
        )
      ),
    [tasks]
  );

  const handleUpdate = async (id: string, status: string, note: string = "", invoiceNumber?: string, invoiceDate?: string) => {
    setIsMutating(true);
    try {
      const res = await updatePaymentTaskStatus(id, status, note, invoiceNumber, invoiceDate);
      if (!res?.success) {
        await Swal.fire({
          icon: 'error',
          title: 'ไม่สามารถบันทึกได้',
          text: 'การบันทึกสถานะการชำระเงินไม่สำเร็จ',
          confirmButtonColor: '#e11d48'
        });
        return null;
      }

      setTasks(prev => {
        const targetJobId = res.job?.id || res.task?.jobId;
        const sampleJob = prev.find(t => (targetJobId ? t.jobId === targetJobId : t.id === id))?.job;
        const mergedJob = sampleJob
          ? {
              ...sampleJob,
              ...(res.job || {}),
              ...(res.stepLogs ? { stepLogs: res.stepLogs } : {}),
            }
          : res.job || undefined;

        if (targetJobId && Array.isArray(res.paymentTasks)) {
          const others = prev.filter(t => t.jobId !== targetJobId);
          const enriched = res.paymentTasks.map((pt: any) => ({
            ...pt,
            job: pt.job ? { ...mergedJob, ...pt.job } : mergedJob,
          }));
          return [...others, ...enriched];
        }

        return prev.map(t => {
          if (t.id === id) {
            return {
              ...t,
              ...(res.task || {}),
              status: res.task?.status ?? status,
              note: res.task?.note ?? (note || t.note),
              invoiceNumber: res.task?.invoiceNumber ?? (invoiceNumber || t.invoiceNumber),
              invoiceDate: res.task?.invoiceDate ?? (invoiceDate ? new Date(invoiceDate).toISOString() : t.invoiceDate),
              paidDate: res.task?.paidDate ?? (status === 'ตรวจสอบและบันทึกแล้ว' ? new Date().toISOString() : t.paidDate),
              job: mergedJob || t.job,
            };
          }
          if (targetJobId && t.jobId === targetJobId && mergedJob) {
            return { ...t, job: mergedJob };
          }
          return t;
        });
      });

      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'บันทึกสถานะการชำระเงินสำเร็จ',
        showConfirmButton: false,
        timer: 1500
      });
      return res;
    } catch (err: any) {
      console.error('Failed to update payment task status:', err);
      await Swal.fire({
        icon: 'error',
        title: 'ไม่สามารถบันทึกได้',
        text: err?.message || 'เกิดข้อผิดพลาดในการบันทึกสถานะการชำระเงิน',
        confirmButtonColor: '#e11d48'
      });
      return null;
    } finally {
      setIsMutating(false);
    }
  };

  const handleRecordDeposit = async (
    id: string,
    amount: number,
    note: string = "",
    invoiceNumberParam?: string | null,
    invoiceDateParam?: string | null
  ) => {
    setIsMutating(true);
    try {
      const res = await recordPaymentDeposit(id, amount, note, invoiceNumberParam, invoiceDateParam);
      if (!res?.success) {
        await Swal.fire({
          icon: 'error',
          title: 'ไม่สามารถบันทึกได้',
          text: 'การบันทึกเงินมัดจำไม่สำเร็จ',
          confirmButtonColor: '#e11d48'
        });
        return null;
      }

      setTasks(prev => {
        const targetJobId = res.job?.id || res.task?.jobId;
        const sampleJob = prev.find(t => (targetJobId ? t.jobId === targetJobId : t.id === id))?.job;
        const mergedJob = sampleJob && res.job
          ? {
              ...sampleJob,
              ...res.job,
              ...(res.stepLogs ? { stepLogs: res.stepLogs } : {}),
            }
          : (res.job || sampleJob);

        if (targetJobId && Array.isArray(res.paymentTasks)) {
          const others = prev.filter(t => t.jobId !== targetJobId);
          const enriched = res.paymentTasks.map((pt: any) => ({
            ...pt,
            job: pt.job ? { ...mergedJob, ...pt.job } : mergedJob,
          }));
          return [...others, ...enriched];
        }

        return prev.map(t => {
          if (t.id === id) {
            return {
              ...t,
              ...(res.task || {}),
              status: res.task?.status ?? 'ชำระมัดจำแล้ว',
              paidAmount: res.task?.paidAmount ?? amount,
              note: res.task?.note ?? (note || t.note),
              job: mergedJob || t.job,
            };
          }
          if (targetJobId && t.jobId === targetJobId && mergedJob) {
            return { ...t, job: mergedJob };
          }
          return t;
        });
      });

      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'บันทึกเงินมัดจำสำเร็จ (ยังไม่ปิดจบงาน)',
        showConfirmButton: false,
        timer: 1800
      });
      return res;
    } catch (err: any) {
      console.error('Failed to record deposit:', err);
      await Swal.fire({
        icon: 'error',
        title: 'ไม่สามารถบันทึกได้',
        text: err?.message || 'เกิดข้อผิดพลาดในการบันทึกเงินมัดจำ',
        confirmButtonColor: '#e11d48'
      });
      return null;
    } finally {
      setIsMutating(false);
    }
  };

  const handleUpdateCreditType = async (id: string, creditType: string) => {
    const normalized = creditType ? creditType.trim() : null;
    setTasks(prev => prev.map(t => t.id === id ? {
      ...t,
      creditType: normalized
    } : t));
    try {
      await updatePaymentTaskCreditType(id, creditType);
    } catch (err) {
      console.error("Failed to update credit type:", err);
    }
  };

  const handleTasksUpdated = (jId: string, updatedJobTasks: any[], updatedJobMeta?: any) => {
    setTasks(prev => {
      const others = prev.filter(t => t.jobId !== jId);
      const existingSample = prev.find(t => t.jobId === jId);
      const hasInstallments =
        updatedJobTasks.length > 1 ||
        updatedJobTasks.some(t => t.installmentNo !== null && t.installmentNo !== undefined);
      const updatedSampleJob = existingSample?.job || updatedJobMeta
        ? {
            ...(existingSample?.job || {}),
            ...(updatedJobMeta || {}),
            paymentMethod:
              updatedJobMeta?.paymentMethod ||
              (hasInstallments ? 'ผ่อนชำระ' : existingSample?.job?.paymentMethod),
          }
        : undefined;
      const enriched = updatedJobTasks.map(t => ({
        ...t,
        job: t.job ? { ...updatedSampleJob, ...t.job } : updatedSampleJob
      }));
      return [...others, ...enriched];
    });
  };

  const handleAccountingVerified = (jId: string, updatedJob: any) => {
    setTasks(prev =>
      prev.map(t =>
        t.jobId === jId && t.job
          ? {
              ...t,
              job: {
                ...t.job,
                currentStep: updatedJob.currentStep ?? t.job.currentStep,
                accountingVerifiedBeforeVat: updatedJob.accountingVerifiedBeforeVat,
                accountingTaxDocuments: updatedJob.accountingTaxDocuments,
                accountingClosedAt: updatedJob.accountingClosedAt,
                accountingClosedBy: updatedJob.accountingClosedBy,
                accountingVerificationNote: updatedJob.accountingVerificationNote,
              },
            }
          : t
      )
    );
  };

  // Group Tasks by Job
  const groupedJobs = useMemo(() => {
    const map = new Map<string, any>();
    tasks.forEach(t => {
      if (!t.job) return;
      if (!map.has(t.job.id)) {
        map.set(t.job.id, {
          id: t.job.id,
          job: t.job,
          tasks: []
        });
      }
      map.get(t.job.id).tasks.push(t);
    });

    const groups = Array.from(map.values());
    groups.forEach(g => {
      g.tasks.sort((a: any, b: any) => (a.installmentNo || 0) - (b.installmentNo || 0));
    });
    return groups;
  }, [tasks]);

  // High Level Financial KPIs
  const metrics = useMemo(() => {
    let pendingJobsCount = 0;
    let completedJobsCount = 0;
    let overdueJobsCount = 0;
    let depositJobsCount = 0;
    let mismatchJobsCount = 0;

    let pendingAmount = 0;
    let completedAmount = 0;
    let overdueAmount = 0;

    const now = new Date();

    groupedJobs.forEach(g => {
      const resolvedProjGroup = resolveProjectAmounts(g.job?.project ? { ...g.job.project, job: { quotation: g.job?.quotation } } : null);
      const groupExpectedBeforeVat = resolvedProjGroup.beforeVat > 0 ? resolvedProjGroup.beforeVat : resolveQuotationAmountBeforeVat(g.job?.quotation);
      const allCompleted = areAllPaymentTasksFullyCompleted(g.tasks, groupExpectedBeforeVat);
      const allSettled = g.tasks.every((t: any) => isScheduleTaskSettled(t));
      const hasDeposit = g.tasks.some((t: any) => t.status === 'ชำระมัดจำแล้ว');
      const isOverdue = !allSettled && g.tasks.some((t: any) => isTaskOverdue(t, now));
      const recon = evaluateAccountingAmountReconciliation({
        accountingVerifiedBeforeVat: g.job?.accountingVerifiedBeforeVat,
        accountingClosedAt: g.job?.accountingClosedAt,
        quotation: g.job?.quotation,
      });
      if (recon.hasMismatch) {
        mismatchJobsCount++;
      }

      if (allCompleted) {
        completedJobsCount++;
      } else {
        pendingJobsCount++;
        if (hasDeposit) depositJobsCount++;
        if (isOverdue) overdueJobsCount++;
      }

      g.tasks.forEach((t: any) => {
        const isPaid = t.status === 'ตรวจสอบและบันทึกแล้ว';
        const isSettled = isScheduleTaskSettled(t);
        const resolvedProj = resolveProjectAmounts(g.job?.project ? { ...g.job.project, job: { quotation: g.job?.quotation } } : null);
        const projectVal = resolvedProj.beforeVat > 0 ? resolvedProj.beforeVat : null;
        const totalVal = Number(projectVal || g.job?.quotation?.actualClosingAmount || g.job?.quotation?.totalAmountBeforeVat || 0);
        const taskAmt = Number(t.installmentAmount) || ((t.installmentNo && g.tasks.length > 1) ? 0 : totalVal);
        const paidAmt = Number(t.paidAmount) || 0;

        if (isPaid) {
          completedAmount += taskAmt > 0 ? taskAmt : (paidAmt > 0 ? paidAmt : totalVal);
        } else if (isSettled) {
          completedAmount += paidAmt > 0 ? paidAmt : taskAmt;
        } else {
          const remain = getTaskRemainingAmount(t, (t.installmentNo && g.tasks.length > 1) ? 0 : totalVal);
          pendingAmount += remain;
          if (isTaskOverdue(t, now)) {
            overdueAmount += remain;
          }
        }
      });
    });

    return {
      totalJobs: groupedJobs.length,
      pendingJobsCount,
      completedJobsCount,
      overdueJobsCount,
      depositJobsCount,
      mismatchJobsCount,
      pendingAmount,
      completedAmount,
      overdueAmount
    };
  }, [groupedJobs]);

  // Company Counts
  const companyCounts = useMemo(() => {
    const counts = { ALL: groupedJobs.length, TE: 0, TP: 0, TG: 0 };
    groupedJobs.forEach(g => {
      const c = g.job?.companyCode;
      if (c === 'TE') counts.TE++;
      if (c === 'TP') counts.TP++;
      if (c === 'TG') counts.TG++;
    });
    return counts;
  }, [groupedJobs]);

  // Main Filter Engine
  const filteredJobs = useMemo(() => {
    const now = new Date();

    return groupedJobs.filter(g => {
      const resolvedProjGroup = resolveProjectAmounts(g.job?.project ? { ...g.job.project, job: { quotation: g.job?.quotation } } : null);
      const groupExpectedBeforeVat = resolvedProjGroup.beforeVat > 0 ? resolvedProjGroup.beforeVat : resolveQuotationAmountBeforeVat(g.job?.quotation);
      const allCompleted = areAllPaymentTasksFullyCompleted(g.tasks, groupExpectedBeforeVat);
      const allSettled = g.tasks.every((t: any) => isScheduleTaskSettled(t));
      const hasDeposit = g.tasks.some((t: any) => t.status === 'ชำระมัดจำแล้ว');
      const isOverdue = !allSettled && g.tasks.some((t: any) => isTaskOverdue(t, now));

      const recon = evaluateAccountingAmountReconciliation({
        accountingVerifiedBeforeVat: g.job?.accountingVerifiedBeforeVat,
        accountingClosedAt: g.job?.accountingClosedAt,
        quotation: g.job?.quotation,
      });

      // 1. Status Tab Filter
      if (activeStatusTab === 'PENDING' && allCompleted) return false;
      if (activeStatusTab === 'COMPLETED' && !allCompleted) return false;
      if (activeStatusTab === 'DEPOSIT' && !hasDeposit) return false;
      if (activeStatusTab === 'OVERDUE' && !isOverdue) return false;
      if (activeStatusTab === 'MISMATCH' && !recon.hasMismatch) return false;

      // 2. Company Filter
      if (companyFilter !== 'ALL' && g.job?.companyCode !== companyFilter) {
        return false;
      }

      // 3. Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qKey = getPersonIdentityKey(searchQuery);
        const jNum = (g.job?.jobNumber || '').toLowerCase();
        const cust = `${g.job?.project?.clientName || ''} ${g.job?.customerName || ''}`.toLowerCase();
        const item = `${g.job?.item || ''} ${g.job?.project?.name || ''}`.toLowerCase();
        const rawSeller = g.job?.sellerName || g.job?.project?.contractSignatory || g.job?.quotation?.salesperson?.fullName || '';
        const seller = rawSeller.toLowerCase();
        const sellerKey = getPersonIdentityKey(rawSeller);
        const sellerMatches = seller.includes(q) || Boolean(qKey && sellerKey && sellerKey.includes(qKey));

        if (!jNum.includes(q) && !cust.includes(q) && !item.includes(q) && !sellerMatches) {
          return false;
        }
      }

      // 4. Payment Method
      if (filterPaymentMethod) {
        const isInstallment = g.tasks.length > 1 || g.tasks.some((t: any) => t.installmentNo);
        if (filterPaymentMethod === 'ผ่อนชำระ' && !isInstallment) return false;
        if (filterPaymentMethod !== 'ผ่อนชำระ' && g.job?.paymentMethod !== filterPaymentMethod) return false;
      }

      // 5. Job Types
      if (selectedJobTypes.length > 0 && !selectedJobTypes.includes(g.job?.jobType)) {
        return false;
      }

      // 6. Month / Year
      if (filterMonth && g.job?.month !== parseInt(filterMonth, 10)) return false;
      if (filterYear && g.job?.yearBe !== parseInt(filterYear, 10)) return false;

      // 7. Salesperson
      if (filterSalesperson) {
        const seller = g.job?.sellerName || g.job?.project?.contractSignatory || g.job?.quotation?.salesperson?.fullName;
        if (!isSamePersonName(seller, filterSalesperson)) return false;
      }

      return true;
    });
  }, [groupedJobs, activeStatusTab, companyFilter, searchQuery, filterPaymentMethod, selectedJobTypes, filterMonth, filterYear, filterSalesperson]);

  // Sorting
  const sortedJobs = useMemo(() => {
    let sortableItems = [...filteredJobs];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        let aValue: any;
        let bValue: any;

        if (sortConfig.key === 'jobNumber') {
          aValue = a.job?.jobNumber || '';
          bValue = b.job?.jobNumber || '';
        } else if (sortConfig.key === 'customerName') {
          aValue = a.job?.project?.clientName || a.job?.customerName || '';
          bValue = b.job?.project?.clientName || b.job?.customerName || '';
        } else if (sortConfig.key === 'company') {
          aValue = a.job?.companyCode || '';
          bValue = b.job?.companyCode || '';
        }

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableItems;
  }, [filteredJobs, sortConfig]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(sortedJobs.length / pageSize));
  const paginatedJobs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedJobs.slice(start, start + pageSize);
  }, [sortedJobs, currentPage]);

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setCompanyFilter('ALL');
    setActiveStatusTab('ALL');
    setFilterPaymentMethod('');
    setFilterMonth('');
    setFilterYear('');
    setFilterSalesperson('');
    setSelectedJobTypes([]);
    setCurrentPage(1);
  };

  const hasActiveFilters =
    searchQuery !== '' ||
    companyFilter !== 'ALL' ||
    activeStatusTab !== 'ALL' ||
    filterPaymentMethod !== '' ||
    filterMonth !== '' ||
    filterYear !== '' ||
    filterSalesperson !== '' ||
    selectedJobTypes.length > 0;

  const exportToExcel = () => {
    const data = sortedJobs.flatMap((g: any) => {
      return g.tasks.map((t: any) => {
        const isSettled = isScheduleTaskSettled(t);
        let creditDaysLeft = '-';
        if (!isSettled && t.dueDate) {
          const dayDiff = getBangkokDayDiff(t.dueDate);
          if (dayDiff !== null) {
            creditDaysLeft = dayDiff.toString();
          }
        }

        const resolvedProj = resolveProjectAmounts(g.job?.project ? { ...g.job.project, job: { quotation: g.job?.quotation } } : null);
        const projectValueExclVat = resolvedProj.beforeVat > 0 ? resolvedProj.beforeVat : null;
        const totalValue = Number(projectValueExclVat || g.job?.quotation?.actualClosingAmount || g.job?.quotation?.totalAmountBeforeVat || 0);
        const amountDue = Number(t.installmentAmount) || ((t.installmentNo && g.tasks.length > 1) ? 0 : totalValue);

        return {
          'เลขที่งาน (Job No.)': g.job?.jobNumber || '-',
          'ชื่อลูกค้า (Customer)': g.job?.project?.clientName || g.job?.customerName || '-',
          'บริษัท (Company)': g.job?.companyCode || '-',
          'รูปแบบการชำระเงิน': g.job?.paymentMethod || '-',
          'ยอดรวมทั้งโครงการ': totalValue,
          'งวดที่': (t.installmentNo === 0 || t.creditType === 'DEPOSIT') ? 'เงินมัดจำ' : (t.installmentNo ? `${t.installmentNo}/${t.installmentTotal}` : '-'),
          'ยอดเงินงวดนี้': amountDue,
          'วันครบกำหนด': t.dueDate ? formatDate(t.dueDate) : '-',
          'เลขที่เอกสาร / ใบกำกับ / ใบแจ้งหนี้': t.invoiceNumber || '-',
          'วันที่ในเอกสาร': t.invoiceDate ? formatDate(t.invoiceDate) : '-',
          'วันเครดิตคงเหลือ (วัน)': creditDaysLeft,
          'สถานะการชำระเงิน': t.status || '-'
        };
      });
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Payment Tasks");
    XLSX.writeFile(workbook, `Accounting_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* Detail Modal */}
      {selectedJobId && (
        <JobDetailModal
          jobId={selectedJobId}
          onClose={() => setSelectedJobId(null)}
          onConfirmPayment={handleUpdate}
          onRecordDeposit={handleRecordDeposit}
          onUpdateCreditType={handleUpdateCreditType}
          onTasksUpdated={handleTasksUpdated}
          onAccountingVerified={handleAccountingVerified}
          isPending={isPending || isMutating || isSubmittingModal}
        />
      )}

      {/* Standalone Confirm Payment Modal */}
      {confirmPaymentModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl relative border border-slate-200 animate-in zoom-in-95">
            <button
              disabled={isSubmittingModal}
              onClick={() => {
                setConfirmPaymentModal(null);
                setPaymentNote('');
                setInvoiceNumber('');
                setInvoiceDate('');
                setOuterDepositAmount('');
                setOuterConfirmMode('FULL');
              }}
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 disabled:opacity-50"
            >
              <X size={20} />
            </button>
            <h3 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
              <CheckCircle2 size={18} className={outerConfirmMode === 'DEPOSIT' ? 'text-blue-600' : 'text-emerald-600'} />
              {outerConfirmMode === 'DEPOSIT' ? 'บันทึกรับเงินมัดจำ (ยังไม่ปิดจบงาน)' : 'ยืนยันการรับเงิน'}
            </h3>

            {/* Mode Selector: Full vs Deposit */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl mb-4 text-xs">
              <button
                type="button"
                onClick={() => setOuterConfirmMode('FULL')}
                className={`py-2 px-2.5 rounded-lg font-bold transition-all ${
                  outerConfirmMode === 'FULL'
                    ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รับชำระเต็มจำนวน / ปิดงวดนี้
              </button>
              <button
                type="button"
                onClick={() => setOuterConfirmMode('DEPOSIT')}
                className={`py-2 px-2.5 rounded-lg font-bold transition-all ${
                  outerConfirmMode === 'DEPOSIT'
                    ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รับเฉพาะมัดจำ (ไม่ปิดงาน)
              </button>
            </div>

            <div className="mb-4 space-y-3 text-xs">
              {outerConfirmMode === 'DEPOSIT' && (
                <div>
                  <label className="block font-semibold text-blue-800 mb-1">
                    ยอดเงินมัดจำที่ได้รับ (บาท) *
                  </label>
                  <input
                    type="number"
                    value={outerDepositAmount}
                    onChange={(e) => setOuterDepositAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-blue-200 bg-blue-50/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-sm font-bold"
                    placeholder="0.00"
                    autoFocus
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {outerConfirmMode === 'DEPOSIT'
                    ? 'เลขที่ใบเสร็จ / ใบกำกับมัดจำ (ถ้ามี)'
                    : 'เลขที่ใบกำกับภาษี / ใบเสร็จ'}
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs font-mono"
                  placeholder="เช่น INV-2026-001 (ห้ามกรอกยอดเงินในช่องนี้)"
                  autoFocus={outerConfirmMode === 'FULL'}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">วันที่ในเอกสาร</label>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">หมายเหตุ (ถ้ามี)</label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs"
                  placeholder={outerConfirmMode === 'DEPOSIT' ? 'เช่น รับเงินมัดจำงวดแรก...' : 'พิมพ์หมายเหตุ...'}
                />
              </div>
            </div>

            <div className="flex gap-2">
              <button
                disabled={isSubmittingModal}
                onClick={() => {
                  setConfirmPaymentModal(null);
                  setPaymentNote('');
                  setInvoiceNumber('');
                  setInvoiceDate('');
                  setOuterDepositAmount('');
                  setOuterConfirmMode('FULL');
                }}
                className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                onClick={async () => {
                  if (isSubmittingModal) return;
                  let normalizedInvoiceDate = invoiceDate;
                  if (normalizedInvoiceDate) {
                    const d = new Date(normalizedInvoiceDate);
                    if (!isNaN(d.getTime()) && d.getFullYear() >= 2500) {
                      d.setFullYear(d.getFullYear() - 543);
                      normalizedInvoiceDate = d.toISOString().slice(0, 10);
                    }
                  }

                  if (outerConfirmMode === 'DEPOSIT') {
                    const amt = Number(outerDepositAmount);
                    if (!(amt > 0)) {
                      Swal.fire({
                        icon: 'warning',
                        title: 'กรุณาระบุยอดเงินมัดจำ',
                        text: 'กรุณากรอกจำนวนเงินมัดจำที่ได้รับมากกว่า 0 บาท',
                        confirmButtonColor: '#2563eb',
                      });
                      return;
                    }
                    setIsSubmittingModal(true);
                    try {
                      const res = await handleRecordDeposit(
                        confirmPaymentModal.id,
                        amt,
                        paymentNote,
                        invoiceNumber,
                        normalizedInvoiceDate || null
                      );
                      if (res?.success) {
                        setConfirmPaymentModal(null);
                        setPaymentNote('');
                        setInvoiceNumber('');
                        setInvoiceDate('');
                        setOuterDepositAmount('');
                        setOuterConfirmMode('FULL');
                      }
                    } finally {
                      setIsSubmittingModal(false);
                    }
                    return;
                  }

                  // Guard against typing a pure numeric deposit amount into the invoice number field
                  const cleanInv = invoiceNumber.trim();
                  if (/^\d{3,}(\.\d{1,2})?$/.test(cleanInv)) {
                    const numericVal = Number(cleanInv);
                    const check = await Swal.fire({
                      icon: 'question',
                      title: 'ตัวเลขที่กรอกคือ "ยอดเงินมัดจำ" หรือไม่?',
                      html: `คุณกรอกตัวเลข <b>${numericVal.toLocaleString('th-TH')}</b> ในช่องเลขที่ใบกำกับภาษี/ใบเสร็จ<br/><span style="font-size:12px;color:#475569;">หากต้องการรับเฉพาะเงินมัดจำ กรุณาเลือก "บันทึกเป็นเงินมัดจำ" เพื่อไม่ให้ระบบปิดจบงานบัญชี</span>`,
                      showDenyButton: true,
                      showCancelButton: true,
                      confirmButtonColor: '#2563eb',
                      denyButtonColor: '#059669',
                      confirmButtonText: `บันทึกเป็นเงินมัดจำ ฿${numericVal.toLocaleString('th-TH')}`,
                      denyButtonText: 'ไม่ใช่ (ยืนยันเป็นเลขที่เอกสาร)',
                      cancelButtonText: 'กลับไปแก้ไข',
                    });
                    if (check.isDismissed) return;
                    if (check.isConfirmed) {
                      setIsSubmittingModal(true);
                      try {
                        const res = await handleRecordDeposit(
                          confirmPaymentModal.id,
                          numericVal,
                          paymentNote,
                          '',
                          normalizedInvoiceDate || null
                        );
                        if (res?.success) {
                          setConfirmPaymentModal(null);
                          setPaymentNote('');
                          setInvoiceNumber('');
                          setInvoiceDate('');
                          setOuterDepositAmount('');
                          setOuterConfirmMode('FULL');
                        }
                      } finally {
                        setIsSubmittingModal(false);
                      }
                      return;
                    }
                  }

                  setIsSubmittingModal(true);
                  try {
                    const res = await handleUpdate(
                      confirmPaymentModal.id,
                      confirmPaymentModal.status,
                      paymentNote,
                      invoiceNumber,
                      normalizedInvoiceDate
                    );
                    if (res?.success) {
                      setConfirmPaymentModal(null);
                      setPaymentNote('');
                      setInvoiceNumber('');
                      setInvoiceDate('');
                      setOuterDepositAmount('');
                      setOuterConfirmMode('FULL');
                    }
                  } finally {
                    setIsSubmittingModal(false);
                  }
                }}
                disabled={
                  isPending ||
                  isMutating ||
                  isSubmittingModal ||
                  (outerConfirmMode === 'DEPOSIT' && (!outerDepositAmount || Number(outerDepositAmount) <= 0))
                }
                className={`flex-1 px-4 py-2 text-white text-xs font-bold rounded-xl transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                  outerConfirmMode === 'DEPOSIT'
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {isSubmittingModal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{outerConfirmMode === 'DEPOSIT' ? 'บันทึกมัดจำ' : 'ยืนยันรับเงิน'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1. Header & Navigation Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200/80">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1.5">
            <Receipt className="w-3.5 h-3.5" />
            <span>การเงินและบัญชี</span>
            <span>/</span>
            <span className="text-slate-800 font-semibold">รายการตรวจสอบการชำระเงิน (AR Collections)</span>
          </div>

          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </div>
            รายการตรวจสอบและบันทึกการชำระเงิน
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            ติดตามยอดค้างรับ บันทึกเงินมัดจำ ออกใบกำกับภาษี และตรวจสอบสถานะลูกหนี้การค้า
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/accounting/payables"
            className="flex items-center gap-1.5 px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-xl text-xs font-semibold border border-amber-300 shadow-sm transition-all"
          >
            <Package className="w-4 h-4 text-amber-600" />
            <span>จ่ายเงินเจ้าหนี้ (AP)</span>
          </Link>

          <Link
            href="/accounting/dashboard"
            className="flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold border border-slate-300 shadow-sm transition-all"
          >
            <BarChart3 className="w-4 h-4 text-blue-600" />
            <span>แดชบอร์ดภาพรวมการเงิน</span>
          </Link>

          <button
            onClick={exportToExcel}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-all"
          >
            <Download className="w-4 h-4" />
            <span>Export Excel</span>
          </button>

          <button
            onClick={() => window.location.reload()}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-all"
            title="รีเฟรชข้อมูล"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Top 4 High-Level Financial Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Pending Collections */}
        <div
          onClick={() => {
            setActiveStatusTab('PENDING');
            setCurrentPage(1);
          }}
          className={`cursor-pointer bg-white p-5 rounded-2xl border transition-all hover:shadow-md ${activeStatusTab === 'PENDING'
            ? 'border-amber-400 ring-2 ring-amber-100'
            : 'border-slate-200/80 hover:border-amber-300'
            }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">รอดำเนินการเรียกเก็บ</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              {metrics.pendingJobsCount} <span className="text-sm font-normal text-slate-500">งาน</span>
            </div>
            <div className="text-xs text-amber-700 mt-1 font-semibold truncate">
              ยอดรอรับ: {formatCurrency(metrics.pendingAmount)}
            </div>
          </div>
        </div>

        {/* Card 2: Overdue AR */}
        <div
          onClick={() => {
            setActiveStatusTab('OVERDUE');
            setCurrentPage(1);
          }}
          className={`cursor-pointer bg-white p-5 rounded-2xl border transition-all hover:shadow-md ${activeStatusTab === 'OVERDUE'
            ? 'border-rose-400 ring-2 ring-rose-100'
            : 'border-slate-200/80 hover:border-rose-300'
            }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-700 uppercase tracking-wider">เลยกำหนดชำระ (Overdue)</span>
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-rose-600 tracking-tight">
              {metrics.overdueJobsCount} <span className="text-sm font-normal text-rose-400">งาน</span>
            </div>
            <div className="text-xs text-rose-600 mt-1 font-semibold truncate">
              ยอดเกินกำหนด: {formatCurrency(metrics.overdueAmount)}
            </div>
          </div>
        </div>

        {/* Card 3: Deposit Paid */}
        <div
          onClick={() => {
            setActiveStatusTab('DEPOSIT');
            setCurrentPage(1);
          }}
          className={`cursor-pointer bg-white p-5 rounded-2xl border transition-all hover:shadow-md ${activeStatusTab === 'DEPOSIT'
            ? 'border-blue-400 ring-2 ring-blue-100'
            : 'border-slate-200/80 hover:border-blue-300'
            }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-blue-700 uppercase tracking-wider">ชำระมัดจำแล้ว</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ArrowDownRight className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              {metrics.depositJobsCount} <span className="text-sm font-normal text-slate-500">งาน</span>
            </div>
            <div className="text-xs text-blue-600 mt-1 font-semibold">
              ได้รับเงินมัดจำบางส่วนแล้ว
            </div>
          </div>
        </div>

        {/* Card 4: Completed Collections */}
        <div
          onClick={() => {
            setActiveStatusTab('COMPLETED');
            setCurrentPage(1);
          }}
          className={`cursor-pointer bg-white p-5 rounded-2xl border transition-all hover:shadow-md ${activeStatusTab === 'COMPLETED'
            ? 'border-emerald-400 ring-2 ring-emerald-100'
            : 'border-slate-200/80 hover:border-emerald-300'
            }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">ตรวจสอบและรับเงินแล้ว</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              {metrics.completedJobsCount} <span className="text-sm font-normal text-slate-500">งาน</span>
            </div>
            <div className="text-xs text-emerald-700 mt-1 font-semibold truncate">
              ยอดรับแล้ว: {formatCurrency(metrics.completedAmount)}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Toolbar: Status Tabs, Company Pills, and Search */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5 space-y-4">
        {/* Row 1: Company Pills & Status Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">บริษัท:</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'TE', 'TP', 'TG'] as const).map(comp => {
                const count = companyCounts[comp];
                const isSelected = companyFilter === comp;
                return (
                  <button
                    key={comp}
                    onClick={() => {
                      setCompanyFilter(comp);
                      setCurrentPage(1);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${isSelected
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                      }`}
                  >
                    <span>{comp === 'ALL' ? 'ทุกบริษัท' : comp}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] ${isSelected ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-700'
                        }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Status Tabs */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              onClick={() => { setActiveStatusTab('ALL'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeStatusTab === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              ทั้งหมด ({metrics.totalJobs})
            </button>
            <button
              onClick={() => { setActiveStatusTab('PENDING'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeStatusTab === 'PENDING' ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              รอดำเนินการ ({metrics.pendingJobsCount})
            </button>
            <button
              onClick={() => { setActiveStatusTab('OVERDUE'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeStatusTab === 'OVERDUE' ? 'bg-white text-rose-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              เลยกำหนด ({metrics.overdueJobsCount})
            </button>
            <button
              onClick={() => { setActiveStatusTab('COMPLETED'); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeStatusTab === 'COMPLETED' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              ตรวจสอบแล้ว ({metrics.completedJobsCount})
            </button>
            {metrics.mismatchJobsCount > 0 && (
              <button
                onClick={() => { setActiveStatusTab('MISMATCH'); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeStatusTab === 'MISMATCH' ? 'bg-white text-rose-700 shadow-sm' : 'text-rose-600 hover:text-rose-800'
                  }`}
              >
                ยอดไม่ตรงกับเซลล์ ({metrics.mismatchJobsCount})
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Search & Granular Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-3">
          {/* Universal Search Box */}
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาเลขที่งาน, ลูกค้า, รายการ หรือเซลส์..."
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-8 py-2.5 bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Job Types Multi-select Dropdown */}
          <div className="md:col-span-2 relative">
            <button
              onClick={() => setIsJobTypeDropdownOpen(prev => !prev)}
              className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <span className="truncate">
                {selectedJobTypes.length === 0 ? "ทุกประเภทงาน" : `เลือก ${selectedJobTypes.length} ประเภท`}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
            </button>
            {isJobTypeDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-56 bg-white border border-slate-200 shadow-xl rounded-xl p-2 z-50 max-h-60 overflow-y-auto">
                <div className="flex flex-col gap-1 text-xs">
                  {uniqueJobTypes.map(type => (
                    <label key={type as string} className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-50 rounded-lg cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedJobTypes.includes(type as string)}
                        onChange={() => {
                          const val = type as string;
                          setSelectedJobTypes(prev =>
                            prev.includes(val) ? prev.filter(t => t !== val) : [...prev, val]
                          );
                          setCurrentPage(1);
                        }}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-slate-700 truncate">{type as string}</span>
                    </label>
                  ))}
                  {selectedJobTypes.length > 0 && (
                    <button
                      onClick={() => { setSelectedJobTypes([]); setCurrentPage(1); }}
                      className="mt-1 text-[11px] text-center text-rose-600 font-bold hover:underline py-1 w-full border-t border-slate-100"
                    >
                      ล้างตัวเลือก
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Salesperson Filter */}
          <div className="md:col-span-2">
            <select
              value={filterSalesperson}
              onChange={e => {
                setFilterSalesperson(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">ทุกเซลส์ผู้ดูแล</option>
              {uniqueSalespersons.map(s => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </div>

          {/* Payment Method Filter */}
          <div className="md:col-span-2">
            <select
              value={filterPaymentMethod}
              onChange={e => {
                setFilterPaymentMethod(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">ทุกรูปแบบชำระเงิน</option>
              <option value="ผ่อนชำระ">ผ่อนชำระ</option>
              {uniquePaymentMethods.map(p => p !== 'ผ่อนชำระ' && p ? (
                <option key={p as string} value={p as string}>{p as string}</option>
              ) : null)}
            </select>
          </div>

          {/* Month / Year Filter */}
          <div className="md:col-span-2">
            <select
              value={filterMonth}
              onChange={e => {
                setFilterMonth(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">ทุกเดือน</option>
              {[
                { v: '1', l: 'มกราคม' }, { v: '2', l: 'กุมภาพันธ์' }, { v: '3', l: 'มีนาคม' }, { v: '4', l: 'เมษายน' },
                { v: '5', l: 'พฤษภาคม' }, { v: '6', l: 'มิถุนายน' }, { v: '7', l: 'กรกฎาคม' }, { v: '8', l: 'สิงหาคม' },
                { v: '9', l: 'กันยายน' }, { v: '10', l: 'ตุลาคม' }, { v: '11', l: 'พฤศจิกายน' }, { v: '12', l: 'ธันวาคม' }
              ].map(m => (
                <option key={m.v} value={m.v}>{m.l}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Active Filters Row & Reset Button */}
        {hasActiveFilters && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-500 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700">กำลังกรองข้อมูล:</span>
              {searchQuery && (
                <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md border border-blue-200">
                  ค้นหา: &quot;{searchQuery}&quot;
                </span>
              )}
              {companyFilter !== 'ALL' && (
                <span className="px-2 py-0.5 bg-purple-50 text-purple-700 rounded-md border border-purple-200">
                  บริษัท: {companyFilter}
                </span>
              )}
              {activeStatusTab !== 'ALL' && (
                <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded-md border border-amber-200">
                  สถานะ: {activeStatusTab === 'PENDING' ? 'รอดำเนินการ' : activeStatusTab === 'OVERDUE' ? 'เลยกำหนด' : activeStatusTab === 'COMPLETED' ? 'ตรวจสอบแล้ว' : activeStatusTab === 'MISMATCH' ? 'ยอดไม่ตรงกับเซลล์' : 'ชำระมัดจำ'}
                </span>
              )}
              {filterSalesperson && (
                <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md border border-slate-300">
                  เซลส์: {filterSalesperson}
                </span>
              )}
            </div>
            <button
              onClick={handleResetFilters}
              className="flex items-center gap-1 text-xs text-rose-600 hover:text-rose-700 font-medium transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ล้างตัวกรองทั้งหมด</span>
            </button>
          </div>
        )}
      </div>

      {/* 4. Main Content: Jobs Table with Pagination */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="text-xs font-semibold text-slate-700 flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-500" />
            <span>รายการงาน ({sortedJobs.length} งาน)</span>
          </div>
          <div className="text-xs text-slate-500">
            แสดง {sortedJobs.length > 0 ? (currentPage - 1) * pageSize + 1 : 0} -{' '}
            {Math.min(currentPage * pageSize, sortedJobs.length)} จาก {sortedJobs.length} งาน
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th onClick={() => requestSort('jobNumber')} className="py-3 px-4 cursor-pointer hover:bg-slate-100 transition-colors">
                  <div className="flex items-center gap-1">เลขที่งาน {sortConfig?.key === 'jobNumber' && (sortConfig.direction === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}</div>
                </th>
                <th onClick={() => requestSort('customerName')} className="py-3 px-4 cursor-pointer hover:bg-slate-100 transition-colors">
                  <div className="flex items-center gap-1">ลูกค้า / รายการ {sortConfig?.key === 'customerName' && (sortConfig.direction === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}</div>
                </th>
                <th className="py-3 px-4">บริษัท & เซลส์</th>
                <th className="py-3 px-4">รูปแบบ & ยอดเงิน</th>
                <th className="py-3 px-4 text-center">สถานะการชำระเงิน</th>
                <th className="py-3 px-4 text-right">ดำเนินการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedJobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-400">
                    <Receipt className="w-10 h-10 mx-auto text-slate-300 stroke-1 mb-2" />
                    <span className="text-sm font-semibold text-slate-600">ไม่พบรายการงานที่ตรงกับเงื่อนไข</span>
                    <p className="text-xs text-slate-400 mt-1">ลองเปลี่ยนคำค้นหาหรือล้างตัวกรองด้านบน</p>
                  </td>
                </tr>
              ) : (
                paginatedJobs.map(group => {
                  const resolvedProj = resolveProjectAmounts(group.job?.project ? { ...group.job.project, job: { quotation: group.job?.quotation } } : null);
                  const projectVal = resolvedProj.beforeVat > 0 ? resolvedProj.beforeVat : null;
                  const expectedBeforeVat = projectVal || resolveQuotationAmountBeforeVat(group.job?.quotation);
                  const allCompleted = areAllPaymentTasksFullyCompleted(group.tasks, expectedBeforeVat);
                  const settledCount = group.tasks.filter((t: any) => isScheduleTaskSettled(t)).length;
                  const hasInstallments = group.tasks.length > 1 || group.tasks.some((t: any) => t.installmentNo !== null && t.installmentNo !== undefined);
                  const overdueTasks = group.tasks.filter((t: any) => isTaskOverdue(t));
                  const isOverdue = !allCompleted && overdueTasks.length > 0;
                  const nextPendingTask = getNextPendingScheduleTask(group.tasks);
                  const singlePendingTask = nextPendingTask;

                  const totalJobVal = Number(projectVal || group.job?.quotation?.actualClosingAmount || group.job?.quotation?.totalAmountBeforeVat || group.tasks[0]?.installmentAmount || 0);
                  const recon = evaluateAccountingAmountReconciliation({
                    accountingVerifiedBeforeVat: group.job?.accountingVerifiedBeforeVat,
                    accountingClosedAt: group.job?.accountingClosedAt,
                    quotation: group.job?.quotation,
                  });
                  const acctDocsList = parseAccountingTaxDocuments(group.job?.accountingTaxDocuments);

                  return (
                    <tr key={group.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Job Number */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-0.5">
                          <Link
                            href={`/jobs?highlight=${group.job?.id}`}
                            className="font-mono font-bold text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            {group.job?.jobNumber || '-'}
                          </Link>
                          {group.job?.salesOrderDate && (
                            <span className="text-[10px] text-slate-400">
                              สั่งซื้อ: {formatDate(group.job.salesOrderDate)}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Customer / Item */}
                      <td className="py-3.5 px-4 max-w-[220px]">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-slate-900 truncate" title={group.job?.project?.clientName || group.job?.customerName}>
                            {group.job?.project?.clientName || group.job?.customerName || '-'}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate" title={group.job?.item || group.job?.project?.name}>
                            {group.job?.item || group.job?.project?.name || '-'}
                          </span>
                          {group.job?.jobType && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded text-[10px] font-bold w-fit">
                              {group.job.jobType}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Company & Sales */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-1">
                          <CompanyBadge code={group.job?.companyCode || '-'} />
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate" title={group.job?.sellerName}>
                            <User className="w-3 h-3 text-slate-400 flex-shrink-0" />
                            <span className="truncate">{group.job?.sellerName || group.job?.project?.contractSignatory || '-'}</span>
                          </div>
                        </div>
                      </td>

                      {/* Payment & Amount */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-0.5">
                          {hasInstallments ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 w-fit">
                              ผ่อนชำระ ({group.tasks.length} งวด)
                            </span>
                          ) : (
                            <span className="text-slate-700 font-medium">
                              {group.job?.paymentMethod || '-'}
                            </span>
                          )}
                          <span className="font-bold text-slate-900 text-xs tabular-nums">
                            {formatCurrency(totalJobVal)}
                          </span>
                          {recon.hasAccountingVerifiedAmount && recon.accountingBeforeVat !== null && (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border w-fit mt-0.5 tabular-nums ${
                                recon.hasMismatch
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {recon.hasMismatch ? (
                                <>
                                  <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                  <span>บัญชี: {formatCurrency(recon.accountingBeforeVat)} (ไม่ตรงเซลล์)</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                                  <span>บัญชีตรงเซลล์: {formatCurrency(recon.accountingBeforeVat)}</span>
                                </>
                              )}
                            </span>
                          )}
                          {acctDocsList.length > 0 && (
                            <span className="text-[10px] text-slate-500 font-mono truncate max-w-[180px]" title={acctDocsList.map(d => d.docNumber).join(', ')}>
                              เอกสาร: {acctDocsList.map(d => d.docNumber).join(', ')}
                            </span>
                          )}
                          {isOverdue && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 w-fit mt-0.5">
                              <AlertTriangle className="w-2.5 h-2.5 flex-shrink-0" />
                              <span>
                                {hasInstallments
                                  ? `เลยกำหนด: ${formatTaskRoundLabel(overdueTasks[0], { short: true })}${overdueTasks[0]?.dueDate ? ` (${formatDate(overdueTasks[0].dueDate)})` : ''}${overdueTasks.length > 1 ? ` +${overdueTasks.length - 1}` : ''}`
                                  : `เลยกำหนดชำระ${overdueTasks[0]?.dueDate ? ` (${formatDate(overdueTasks[0].dueDate)})` : '!'}`}
                              </span>
                            </span>
                          )}
                          {!allCompleted && !isOverdue && nextPendingTask?.dueDate && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 w-fit mt-0.5">
                              <Calendar className="w-2.5 h-2.5 text-slate-500 flex-shrink-0" />
                              <span>
                                {hasInstallments
                                  ? `รอบถัดไป ${formatTaskRoundLabel(nextPendingTask, { short: true })}: ${formatDate(nextPendingTask.dueDate)}`
                                  : `ครบกำหนด: ${formatDate(nextPendingTask.dueDate)}`}
                              </span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="inline-flex flex-col items-center gap-1">
                          {allCompleted ? (
                            <>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>ตรวจสอบแล้ว</span>
                              </span>
                              {group.tasks[group.tasks.length - 1]?.paidDate && (
                                <span className="text-[10px] text-slate-400">
                                  {formatDate(group.tasks[group.tasks.length - 1].paidDate)}
                                </span>
                              )}
                            </>
                          ) : group.tasks.some((t: any) => t.status === 'ชำระมัดจำแล้ว') ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                              <span>ชำระมัดจำแล้ว {hasInstallments ? `(${settledCount}/${group.tasks.length})` : ''}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              <Clock className="w-3 h-3 text-amber-600" />
                              <span>รอดำเนินการ {hasInstallments ? `(${settledCount}/${group.tasks.length})` : ''}</span>
                            </span>
                          )}
                          {(() => {
                            const rowPaymentLink = evaluatePaymentTasksLinkState({
                              paymentTasks: group.tasks,
                              paymentMethod: group.job?.paymentMethod,
                              creditTerms: group.job?.creditTerms,
                              expectedBeforeVat,
                            });
                            const isRowAcctClosed =
                              rowPaymentLink.canCloseAccounting &&
                              Boolean(group.job?.accountingClosedAt);
                            if (isRowAcctClosed) {
                              return (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <FileCheck className="w-2.5 h-2.5" />
                                  <span>จบงานบัญชีแล้ว</span>
                                </span>
                              );
                            }
                            if (
                              group.job?.accountingVerifiedBeforeVat !== null &&
                              group.job?.accountingVerifiedBeforeVat !== undefined
                            ) {
                              return (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  <span>
                                    {rowPaymentLink.canCloseAccounting
                                      ? 'บันทึกร่าง (รอปิดงานบัญชี)'
                                      : 'บันทึกร่าง (รอรับชำระครบ)'}
                                  </span>
                                </span>
                              );
                            }
                            if (!rowPaymentLink.canCloseAccounting && rowPaymentLink.isCreditOrInstallment) {
                              return (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  <span>ยังไม่ปิดงานบัญชี (รอชำระครบ)</span>
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedJobId(group.job?.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
                          >
                            <Eye size={13} />
                            <span>ดูรายละเอียด</span>
                          </button>

                          {!hasInstallments && !allCompleted && singlePendingTask?.id && (
                            <>
                              {(!singlePendingTask.paidAmount || Number(singlePendingTask.paidAmount) === 0) && (
                                <button
                                  disabled={isPending || isMutating || isSubmittingModal}
                                  onClick={() => {
                                    if (singlePendingTask.id) {
                                      setOuterConfirmMode('DEPOSIT');
                                      setOuterDepositAmount('');
                                      setInvoiceNumber('');
                                      setInvoiceDate('');
                                      setPaymentNote('');
                                      setConfirmPaymentModal({ id: singlePendingTask.id, status: 'ชำระมัดจำแล้ว' });
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-300 text-xs font-semibold rounded-lg shadow-xs transition-all disabled:opacity-50"
                                >
                                  <DollarSign size={13} />
                                  <span>รับมัดจำ</span>
                                </button>
                              )}
                              <button
                                disabled={isPending || isMutating || isSubmittingModal}
                                onClick={() => {
                                  if (singlePendingTask.id) {
                                    const prefill = getPrefillInvoiceFromTaskAndJob(
                                      singlePendingTask,
                                      group.job,
                                      group.tasks.length,
                                      group.job?.stepLogs
                                    );
                                    setOuterConfirmMode('FULL');
                                    setOuterDepositAmount(singlePendingTask.paidAmount ? String(singlePendingTask.paidAmount) : '');
                                    setInvoiceNumber(prefill.invoiceNumber);
                                    setInvoiceDate(prefill.invoiceDate);
                                    setPaymentNote('');
                                    setConfirmPaymentModal({ id: singlePendingTask.id, status: 'ตรวจสอบและบันทึกแล้ว' });
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-all disabled:opacity-50"
                              >
                                <CheckCircle2 size={13} />
                                <span>ยืนยันรับเงิน</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {sortedJobs.length > 0 && (
          <div className="px-6 py-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-50/50">
            <div className="text-xs text-slate-500">
              หน้า <span className="font-semibold text-slate-800">{currentPage}</span> จาก{' '}
              <span className="font-semibold text-slate-800">{totalPages}</span> (ทั้งหมด {sortedJobs.length} งาน)
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>ก่อนหน้า</span>
              </button>
              <div className="text-xs font-bold px-2 text-slate-700">
                {currentPage} / {totalPages}
              </div>
              <button
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                <span>ถัดไป</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
