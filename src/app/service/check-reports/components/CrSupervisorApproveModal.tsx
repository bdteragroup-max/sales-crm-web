"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import SignatureCanvas from "react-signature-canvas";
import {
  CheckCircle2,
  Eraser,
  FileSignature,
  Loader2,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import Swal from "sweetalert2";
import { approveInverterCheckReport } from "@/app/actions/inverterCheckReports";
import {
  ensureUploadedMediaUrl,
  uploadRequisitionPhotoFile,
} from "@/app/lib/requisitionPhotoUpload";
import {
  calibrateSignaturePad,
  extractSignatureDataUrlFromPad,
  readCachedUserSignature,
  useIsPortalClientReady,
} from "@/app/requisitions/components/signaturePadHelper";
import { rememberSignatureInStorage } from "@/app/sales/surveys/components/SurveySignatureBox";
import {
  extractCheckReportApprovalMeta,
  stripRoleSuffixFromSignerName,
} from "@/app/lib/checkReportApproval";
import { EQUIPMENT_TYPE_CONFIG } from "../lib/crConstants";

export interface CrApproveSuccessPayload {
  reportId: string;
  approvedByName: string;
  approvedDate: string;
  approverSignature: string;
}

interface CrSupervisorApproveModalProps {
  report: any | null;
  isOpen: boolean;
  onClose: () => void;
  currentUserName?: string;
  currentUserRole?: string;
  savedSupervisorSignatureUrl?: string | null;
  onApproved?: (payload: CrApproveSuccessPayload) => void;
}

function readCachedSigByName(name?: string | null): string | null {
  if (typeof window === "undefined") return null;
  try {
    const clean = stripRoleSuffixFromSignerName(name);
    if (clean) {
      const byClean = window.localStorage.getItem(`crm_saved_signature_${clean}`);
      if (byClean) return byClean;
    }
    if (name?.trim()) {
      const byExact = window.localStorage.getItem(
        `crm_saved_signature_${name.trim()}`
      );
      if (byExact) return byExact;
    }
    return readCachedUserSignature();
  } catch {
    return null;
  }
}

function CrSupervisorApproveModalInner({
  report,
  onClose,
  currentUserName = "",
  currentUserRole = "",
  savedSupervisorSignatureUrl = null,
  onApproved,
}: {
  report: any;
  onClose: () => void;
  currentUserName?: string;
  currentUserRole?: string;
  savedSupervisorSignatureUrl?: string | null;
  onApproved?: (payload: CrApproveSuccessPayload) => void;
}) {
  const router = useRouter();
  const sigPadRef = useRef<SignatureCanvas | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const meta = extractCheckReportApprovalMeta(report);
  const defaultApproverName =
    meta.approvedByName ||
    (currentUserName
      ? currentUserRole
        ? `${currentUserName} (${currentUserRole})`
        : currentUserName
      : "");

  const todayIso = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Bangkok",
  });
  const defaultApprovedDate = (() => {
    if (!meta.approvedDate) return todayIso;
    try {
      const d = new Date(meta.approvedDate);
      if (!isNaN(d.getTime())) return d.toISOString().split("T")[0];
    } catch {
      // fallback to today
    }
    return todayIso;
  })();

  const [approvedByName, setApprovedByName] = useState<string>(defaultApproverName);
  const [approvedDate, setApprovedDate] = useState<string>(defaultApprovedDate);
  const [sigImageUrl, setSigImageUrl] = useState<string | null>(
    meta.approverSignature || null
  );
  const [cachedSig, setCachedSig] = useState<string | null>(() =>
    readCachedSigByName(currentUserName || defaultApproverName)
  );
  const [isUploadingSig, setIsUploadingSig] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const effectiveSavedSig = savedSupervisorSignatureUrl || cachedSig || null;

  const recalibrate = useCallback(() => {
    calibrateSignaturePad(sigPadRef);
  }, []);

  useEffect(() => {
    if (sigImageUrl) return;
    const t1 = setTimeout(recalibrate, 60);
    const t2 = setTimeout(recalibrate, 240);
    window.addEventListener("resize", recalibrate);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", recalibrate);
    };
  }, [sigImageUrl, recalibrate]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      Swal.fire({
        icon: "warning",
        title: "รูปแบบไฟล์ไม่ถูกต้อง",
        text: "กรุณาเลือกไฟล์รูปภาพลายเซ็น (PNG หรือ JPG)",
      });
      return;
    }

    setIsUploadingSig(true);
    try {
      const url = await uploadRequisitionPhotoFile(file, "cr-approver-sig", {
        maxDimension: 1000,
        quality: 0.88,
        preserveAlpha: true,
      });
      setSigImageUrl(url);
    } catch {
      // Graceful dataURL fallback if storage bucket upload fails
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (typeof ev.target?.result === "string") {
          setSigImageUrl(ev.target.result);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingSig(false);
    }
  };

  const clearSignature = () => {
    if (sigImageUrl) {
      setSigImageUrl(null);
    } else {
      sigPadRef.current?.clear();
    }
  };

  const handleApproveSubmit = async () => {
    const cleanApprover = approvedByName.trim();
    if (!cleanApprover) {
      Swal.fire({
        icon: "warning",
        title: "กรุณาระบุชื่อผู้ตรวจสอบ / หัวหน้างาน",
        confirmButtonColor: "#ff2301",
      });
      return;
    }

    if (isUploadingSig) {
      Swal.fire({
        icon: "info",
        title: "กำลังอัปโหลดรูปลายเซ็น",
        text: "กรุณารอสักครู่ก่อนกดอนุมัติ",
      });
      return;
    }

    const rawSig = sigImageUrl || extractSignatureDataUrlFromPad(sigPadRef);
    if (!rawSig) {
      Swal.fire({
        icon: "warning",
        title: "กรุณาลงลายเซ็นผู้อนุมัติ",
        text: "วาดลายเซ็นในกรอบ กดดึงลายเซ็นเดิมจากระบบ หรืออัปโหลดรูปลายเซ็นก่อนกดอนุมัติ",
        confirmButtonColor: "#ff2301",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      let finalSigUrl = rawSig;
      try {
        finalSigUrl = await ensureUploadedMediaUrl(
          rawSig,
          "cr-approver-sig",
          200_000,
          {
            maxDimension: 1000,
            quality: 0.88,
            preserveAlpha: true,
          }
        );
      } catch {
        finalSigUrl = rawSig;
      }

      const res = await approveInverterCheckReport(report.id, {
        approverSignature: finalSigUrl,
        approvedByName: cleanApprover,
        approvedDate: approvedDate || todayIso,
      });

      if (!res.success) {
        Swal.fire({
          icon: "error",
          title: "อนุมัติไม่สำเร็จ",
          text: res.error || "ไม่สามารถบันทึกลายเซ็นอนุมัติได้",
          confirmButtonColor: "#ff2301",
        });
        setIsSubmitting(false);
        return;
      }

      // Cache signature for instant 1-click reuse next time
      rememberSignatureInStorage(currentUserName || cleanApprover, finalSigUrl);
      rememberSignatureInStorage(
        stripRoleSuffixFromSignerName(cleanApprover),
        finalSigUrl
      );
      setCachedSig(finalSigUrl);

      onApproved?.({
        reportId: report.id,
        approvedByName: cleanApprover,
        approvedDate: approvedDate || todayIso,
        approverSignature: finalSigUrl,
      });

      Swal.fire({
        toast: true,
        position: "top-end",
        icon: "success",
        title: `อนุมัติและฝังลายเซ็นในรายงาน ${report.crNumber || "CR"} เรียบร้อยแล้ว`,
        showConfirmButton: false,
        timer: 2400,
      });

      onClose();
      router.refresh();
    } catch (err: any) {
      Swal.fire({
        icon: "error",
        title: "เกิดข้อผิดพลาด",
        text: err?.message || "ไม่สามารถบันทึกลายเซ็นอนุมัติได้",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const eqConfig =
    EQUIPMENT_TYPE_CONFIG[report?.equipmentType || "INVERTER"] ||
    EQUIPMENT_TYPE_CONFIG.INVERTER;
  const partsList = Array.isArray(report?.requireParts)
    ? report.requireParts.filter((p: any) => p?.partName?.trim())
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-2xl rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-gradient-to-r from-slate-900 to-slate-800 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <ShieldCheck size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold truncate">
                  อนุมัติรายงานตรวจเช็ค (CR Approval)
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-[#ff2301] text-white font-mono text-xs font-bold">
                  {report?.crNumber || "-"}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate mt-0.5">
                ลงลายมือชื่อผู้ตรวจสอบ / หัวหน้างาน เพื่อฝังลงในเอกสาร Report อัตโนมัติ (เหมือนใบเบิกภายใน)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto custom-scrollbar text-xs">
          {/* CR Summary Box */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <span className="text-slate-500 font-semibold">ลูกค้า / บริษัท:</span>
                <div className="font-bold text-slate-900 mt-0.5 truncate">
                  {report?.customerCompany || report?.customerName || "-"}
                </div>
              </div>
              <div>
                <span className="text-slate-500 font-semibold">อุปกรณ์ / รุ่น / S/N:</span>
                <div className="font-bold text-slate-900 mt-0.5 truncate">
                  [{eqConfig.shortLabel}] {report?.inverterBrand || ""}{" "}
                  {report?.inverterModel || "-"}
                  {report?.serialNumber ? ` (S/N: ${report.serialNumber})` : ""}
                </div>
              </div>
            </div>

            {(report?.symptoms || report?.causeOfFault) && (
              <div className="pt-2 border-t border-slate-200/80 space-y-1">
                {report?.symptoms && (
                  <div>
                    <span className="text-slate-500 font-semibold">อาการเสีย: </span>
                    <span className="text-slate-800 font-medium">{report.symptoms}</span>
                  </div>
                )}
                {report?.causeOfFault && (
                  <div>
                    <span className="text-slate-500 font-semibold">
                      สาเหตุความเสียหาย / ข้อวินิจฉัย:{" "}
                    </span>
                    <span className="text-slate-900 font-semibold">
                      {report.causeOfFault}
                    </span>
                  </div>
                )}
                {partsList.length > 0 && (
                  <div>
                    <span className="text-slate-500 font-semibold">อะไหล่ที่ต้องเปลี่ยน: </span>
                    <span className="text-slate-800">
                      {partsList
                        .map((p: any) => `${p.partName} (${p.qty || 1} ชิ้น)`)
                        .join(", ")}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2-Column Signatures Comparison (Inspector vs Supervisor) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {/* Left: Technician / Inspector Signature (Read-only preview) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 flex flex-col justify-between gap-2">
              <div className="font-bold text-slate-700 flex items-center gap-1.5">
                <UserCheck size={15} className="text-slate-500" />
                <span>ผู้ทำรายงาน / ช่างผู้ตรวจเช็ค</span>
              </div>

              <div className="h-[120px] rounded-xl border border-slate-200 bg-white flex items-center justify-center p-2">
                {meta.inspectorSignature ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={meta.inspectorSignature}
                    alt="ลายเซ็นช่างผู้ตรวจเช็ค"
                    className="max-h-[96px] max-w-full object-contain"
                  />
                ) : (
                  <span className="text-slate-400 text-[11px]">
                    ช่างยังไม่ได้แนบรูปลายเซ็น
                  </span>
                )}
              </div>

              <div className="text-center pt-1">
                <div className="font-bold text-slate-900">
                  ( {report?.inspectorName || "-"} )
                </div>
                <div className="text-[11px] text-slate-500">
                  วันที่ตรวจเช็ค:{" "}
                  {report?.checkDate
                    ? new Date(report.checkDate).toLocaleDateString("th-TH")
                    : "-"}
                </div>
              </div>
            </div>

            {/* Right: Supervisor / Approver Signature Pad */}
            <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50/30 p-3.5 flex flex-col justify-between gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                  <FileSignature size={15} className="text-emerald-600" />
                  <span>ลายมือชื่อผู้ตรวจสอบ / หัวหน้างาน</span>
                </div>

                {effectiveSavedSig && sigImageUrl !== effectiveSavedSig && (
                  <button
                    type="button"
                    onClick={() => setSigImageUrl(effectiveSavedSig)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-bold transition cursor-pointer"
                    title="ดึงลายเซ็นเดิมที่เคยเซ็นอนุมัติใบเบิกภายในหรือรายงานก่อนหน้า"
                  >
                    <Sparkles size={12} />
                    <span>ดึงลายเซ็นเดิม</span>
                  </button>
                )}
              </div>

              <div className="relative h-[120px] rounded-xl border-2 border-dashed border-emerald-300 bg-white overflow-hidden flex items-center justify-center">
                {sigImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={sigImageUrl}
                    alt="ลายเซ็นหัวหน้างานผู้อนุมัติ"
                    className="max-h-[98px] max-w-full object-contain p-1"
                  />
                ) : (
                  <SignatureCanvas
                    ref={sigPadRef}
                    penColor="#0f172a"
                    canvasProps={{
                      className: "w-full h-[120px] cursor-crosshair touch-none",
                    }}
                  />
                )}

                <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingSig}
                    className="p-1.5 bg-white/95 hover:bg-slate-50 shadow-2xs border border-slate-200 rounded-lg text-slate-600 hover:text-blue-600 transition cursor-pointer"
                    title="อัปโหลดไฟล์รูปลายเซ็น"
                  >
                    {isUploadingSig ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={clearSignature}
                    className="p-1.5 bg-white/95 hover:bg-red-50 shadow-2xs border border-slate-200 rounded-lg text-slate-600 hover:text-red-600 transition cursor-pointer"
                    title="ล้างลายเซ็นเพื่อเซ็นใหม่"
                  >
                    <Eraser size={13} />
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <div className="sm:col-span-3">
                  <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                    ชื่อหัวหน้างาน (แสดงใต้ลายเซ็น):
                  </label>
                  <input
                    type="text"
                    value={approvedByName}
                    onChange={(e) => setApprovedByName(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-xs text-slate-900 focus:outline-none focus:border-emerald-500"
                    placeholder="ระบุชื่อหัวหน้างาน..."
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                    วันที่อนุมัติ:
                  </label>
                  <input
                    type="date"
                    value={approvedDate}
                    onChange={(e) => setApprovedDate(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer"
          >
            ยกเลิก
          </button>

          <button
            type="button"
            disabled={isSubmitting || isUploadingSig}
            onClick={handleApproveSubmit}
            className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>กำลังบันทึกอนุมัติ...</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={15} />
                <span>อนุมัติรายการ &amp; ฝังลายเซ็นใน Report</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CrSupervisorApproveModal(
  props: CrSupervisorApproveModalProps
) {
  const isClientReady = useIsPortalClientReady();
  if (!isClientReady || !props.isOpen || !props.report) return null;

  return createPortal(
    <CrSupervisorApproveModalInner
      report={props.report}
      onClose={props.onClose}
      currentUserName={props.currentUserName}
      currentUserRole={props.currentUserRole}
      savedSupervisorSignatureUrl={props.savedSupervisorSignatureUrl}
      onApproved={props.onApproved}
    />,
    document.body
  );
}
