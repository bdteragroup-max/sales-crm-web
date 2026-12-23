"use client";

import React, { useState, useMemo, useRef } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  Clock,
  AlertCircle,
  Trash2,
  Loader2,
  Sparkles,
  RefreshCw,
  Send,
  LayoutDashboard,
  Check,
  Info,
  Activity,
  X,
} from 'lucide-react';
import {
  generateBDIntakeExcelTemplate,
  createBulkBDProjects,
  type BulkBDProjectInput,
} from '@/app/actions/bd';

interface ParsedBDRow {
  uid: string;
  rowNumber: number;
  selected: boolean;
  isSample: boolean;
  name: string;
  objective: string;
  workTypeName: string;
  urgency: 'Normal' | 'High' | 'Urgent';
  status: 'PENDING_REVIEW' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED';
  intakeDate: string;
  deadline: string;
  completedAt: string;
  parentName: string;
  color: string;
}

interface Props {
  workTypes: any[];
  parentProjects: any[];
  onWorkTypesChanged?: () => void;
}

const COLOR_NAME_TO_HEX: Record<string, string> = {
  'แดงแบรนด์': '#ff2301',
  'แดง': '#ff2301',
  'น้ำเงิน': '#3b82f6',
  'เขียวมรกต': '#10b981',
  'เขียว': '#10b981',
  'ม่วง': '#8b5cf6',
  'ส้มอำพัน': '#f59e0b',
  'ส้ม': '#f59e0b',
  'คราม': '#6366f1',
  'ฟ้าไซแอน': '#06b6d4',
  'ฟ้า': '#06b6d4',
};

function toLocalYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseFlexibleDateToYMD(raw: any): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return '';
    let y = raw.getFullYear();
    if (y > 2400) y -= 543;
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw === 'number') {
    if (raw > 30000 && raw < 75000) {
      const excelEpoch = new Date(Date.UTC(1899, 11, 30));
      const parsed = new Date(excelEpoch.getTime() + Math.round(raw * 86400000));
      if (!isNaN(parsed.getTime())) {
        let y = parsed.getUTCFullYear();
        if (y > 2400) y -= 543;
        const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
        const d = String(parsed.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    return '';
  }

  const str = String(raw).trim();
  if (!str || str === '-' || str === '--' || str.toLowerCase() === 'n/a') return '';

  // Numeric Excel serial as string
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = parseFloat(str);
    if (num > 30000 && num < 75000) {
      return parseFlexibleDateToYMD(num);
    }
    return '';
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const ymdMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymdMatch) {
    let y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);
    if (y > 2400) y -= 543;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    let y = parseInt(dmyMatch[3], 10);
    if (y < 100) {
      // Handle 2-digit CE or Thai BE (e.g. 69 -> 2569 -> 2026, 26 -> 2026)
      y = y >= 50 ? 2500 + y - 543 : 2000 + y;
    } else if (y > 2400) {
      y -= 543;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const fallback = new Date(str);
  if (!isNaN(fallback.getTime())) {
    let y = fallback.getFullYear();
    if (y > 2400) y -= 543;
    return `${y}-${String(fallback.getMonth() + 1).padStart(2, '0')}-${String(fallback.getDate()).padStart(2, '0')}`;
  }

  return '';
}

function normalizeUrgency(raw: string): 'Normal' | 'High' | 'Urgent' {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return 'Normal';
  if (s.includes('ด่วนมาก') || s.includes('urgent') || s.includes('วิกฤต') || s.includes('critical')) {
    return 'Urgent';
  }
  if (s.includes('ด่วน') || s.includes('high') || s.includes('สูง')) {
    return 'High';
  }
  return 'Normal';
}

function normalizeStatus(raw: string, hasCompletedDate: boolean): 'PENDING_REVIEW' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED' {
  if (hasCompletedDate) return 'COMPLETED';
  const s = (raw || '').trim().toLowerCase();
  if (!s) return 'PENDING_REVIEW';
  if (s.includes('ยังไม่เสร็จ') || s.includes('รอพิจารณา') || s.includes('รอการพิจารณา') || s.includes('pending')) {
    return 'PENDING_REVIEW';
  }
  if (s.includes('เสร็จ') || s.includes('เรียบร้อย') || s.includes('completed') || s === 'done' || s.includes('finish')) {
    return 'COMPLETED';
  }
  if (s.includes('กำลัง') || s.includes('ดำเนินการ') || s.includes('in_progress') || s.includes('in progress') || s.includes('doing')) {
    return 'IN_PROGRESS';
  }
  if (s.includes('ระงับ') || s.includes('พัก') || s.includes('hold') || s.includes('on_hold')) {
    return 'ON_HOLD';
  }
  return 'PENDING_REVIEW';
}

function normalizeColor(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '#ff2301';
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  return COLOR_NAME_TO_HEX[s] || '#ff2301';
}

export default function BulkExcelIntakeSection({
  workTypes,
  parentProjects,
  onWorkTypesChanged,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [rows, setRows] = useState<ParsedBDRow[]>([]);
  const [filterTab, setFilterTab] = useState<'ALL' | 'READY' | 'COMPLETED' | 'UNFINISHED' | 'INVALID'>('ALL');

  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [importResult, setImportResult] = useState<{
    createdCount: number;
    completedCount: number;
    pendingOrActiveCount: number;
    errors: string[];
  } | null>(null);

  const knownWorkTypeSet = useMemo(() => {
    const set = new Set<string>();
    workTypes.forEach((wt) => {
      if (wt.name) set.add(wt.name.trim().toLowerCase());
    });
    return set;
  }, [workTypes]);

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    setErrorMsg('');
    try {
      const res = await generateBDIntakeExcelTemplate();
      if (!res.success || !res.base64) {
        setErrorMsg(res.error || 'ไม่สามารถสร้างไฟล์เทมเพลตได้');
        return;
      }

      const byteCharacters = atob(res.base64);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `BD_Intake_Template_${toLocalYMD(new Date())}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'เกิดข้อผิดพลาดในการดาวน์โหลดเทมเพลต');
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const processExcelFile = async (file: File) => {
    setParsingFile(true);
    setErrorMsg('');
    setImportResult(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('ไม่พบชีตข้อมูลในไฟล์ Excel');
      }

      const worksheet = workbook.Sheets[firstSheetName];
      const rawJson: Record<string, any>[] = XLSX.utils.sheet_to_json(worksheet, {
        defval: '',
      });

      if (rawJson.length === 0) {
        throw new Error('ไม่พบข้อมูลในไฟล์ กรุณากรอกรายการอย่างน้อย 1 แถว');
      }

      const todayStr = toLocalYMD(new Date());
      const defaultWtName = workTypes[0]?.name || '';

      const parsed: ParsedBDRow[] = [];

      rawJson.forEach((rawRow, idx) => {
        const cleanMap = new Map<string, any>();
        for (const [k, v] of Object.entries(rawRow)) {
          const normKey = String(k)
            .toLowerCase()
            .replace(/[\*\s\/\-\_\.\:\(\)\[\]\{\}\\\#\u00A0\u200B\uFEFF]/g, '')
            .trim();
          if (normKey) {
            cleanMap.set(normKey, v);
          }
        }

        const findField = (pred: (key: string) => boolean): any => {
          for (const [k, v] of cleanMap.entries()) {
            if (pred(k) && v !== undefined && v !== null && String(v).trim() !== '') {
              return v;
            }
          }
          return '';
        };

        // Project Name (exclude parent project column)
        const isParentKey = (k: string) =>
          k.includes('โครงการหลัก') || k.includes('โครงการแม่') || k.includes('parent');

        const nameRaw = String(
          findField(
            (k) =>
              !isParentKey(k) &&
              (k.includes('ชื่อโครงการ') ||
                k.includes('คำร้องขอ') ||
                k.includes('ชื่องาน') ||
                k.includes('หัวข้อ') ||
                k === 'ชื่อ' ||
                k === 'name' ||
                k === 'project' ||
                k === 'projectname' ||
                k === 'title')
          )
        ).trim();

        const objectiveRaw = String(
          findField(
            (k) =>
              k.includes('วัตถุประสงค์') ||
              k.includes('รายละเอียด') ||
              k.includes('ขอบเขต') ||
              k.includes('objective') ||
              k.includes('description') ||
              k.includes('detail') ||
              k.includes('หมายเหตุ')
          )
        ).trim();

        const workTypeRaw = String(
          findField(
            (k) =>
              k.includes('ประเภทงาน') ||
              k.includes('หมวดหมู่') ||
              k.includes('ประเภท') ||
              k.includes('worktype') ||
              k.includes('category') ||
              k === 'type'
          )
        ).trim();

        const urgencyRaw = String(
          findField(
            (k) =>
              k.includes('ความเร่งด่วน') ||
              k.includes('เร่งด่วน') ||
              k.includes('ความสำคัญ') ||
              k.includes('urgency') ||
              k.includes('priority')
          )
        ).trim();

        const statusRaw = String(
          findField((k) => k.includes('สถานะ') || k.includes('status'))
        ).trim();

        const intakeDateVal = findField(
          (k) =>
            k.includes('วันที่เปิด') ||
            k.includes('วันที่รับ') ||
            k.includes('วันรับเรื่อง') ||
            k.includes('intakedate') ||
            k.includes('startdate') ||
            k === 'intake'
        );

        const deadlineVal = findField(
          (k) =>
            k.includes('กำหนดส่ง') ||
            k.includes('deadline') ||
            k.includes('duedate') ||
            k.includes('วันส่งมอบ')
        );

        const completedAtVal = findField(
          (k) =>
            k.includes('วันที่เสร็จ') ||
            k.includes('วันเสร็จ') ||
            k.includes('เสร็จสิ้น') ||
            k.includes('completedat') ||
            k.includes('completeddate') ||
            k.includes('finishdate')
        );

        const parentNameRaw = String(findField((k) => isParentKey(k))).trim();

        const colorRaw = String(
          findField((k) => k.includes('สีการ์ด') || k.includes('ธีมสี') || k === 'สี' || k.includes('color'))
        ).trim();

        // Skip completely blank rows
        if (!nameRaw && !objectiveRaw && !workTypeRaw) {
          return;
        }

        const intakeDate = parseFlexibleDateToYMD(intakeDateVal) || todayStr;
        const deadline = parseFlexibleDateToYMD(deadlineVal);
        let completedAt = parseFlexibleDateToYMD(completedAtVal);

        const status = normalizeStatus(statusRaw, Boolean(completedAt));
        if (status === 'COMPLETED' && !completedAt) {
          completedAt = intakeDate || todayStr;
        }

        const isSample = nameRaw.startsWith('[ตัวอย่าง]');

        parsed.push({
          uid: `row_${idx}_${Date.now()}`,
          rowNumber: idx + 2,
          selected: !isSample && Boolean(nameRaw),
          isSample,
          name: nameRaw,
          objective: objectiveRaw,
          workTypeName: workTypeRaw || (nameRaw ? defaultWtName : ''),
          urgency: normalizeUrgency(urgencyRaw),
          status,
          intakeDate,
          deadline,
          completedAt,
          parentName: parentNameRaw,
          color: normalizeColor(colorRaw),
        });
      });

      if (parsed.length === 0) {
        throw new Error(
          'ไม่พบแถวข้อมูลที่อ่านได้ กรุณาใช้ไฟล์จากปุ่ม "ดาวน์โหลดเทมเพลต Excel" หรือตรวจชื่อหัวคอลัมน์'
        );
      }

      setUploadedFileName(file.name);
      setRows(parsed);
      setFilterTab('ALL');
    } catch (err: any) {
      setErrorMsg(err?.message || 'ไม่สามารถอ่านไฟล์ Excel ได้');
      setRows([]);
      setUploadedFileName('');
    } finally {
      setParsingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processExcelFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processExcelFile(file);
  };

  const isRowValid = (r: ParsedBDRow) => Boolean(r.name.trim() && r.workTypeName.trim());

  const updateRow = (uid: string, patch: Partial<ParsedBDRow>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const updated = { ...r, ...patch };

        // Keep status & completedAt neatly synchronized
        if ('completedAt' in patch) {
          if (patch.completedAt) {
            updated.status = 'COMPLETED';
          } else if (r.status === 'COMPLETED') {
            updated.status = 'PENDING_REVIEW';
          }
        } else if ('status' in patch) {
          if (patch.status === 'COMPLETED' && !updated.completedAt) {
            updated.completedAt = updated.intakeDate || toLocalYMD(new Date());
          } else if (patch.status !== 'COMPLETED') {
            updated.completedAt = '';
          }
        }

        // If user edited a sample row's [ตัวอย่าง] prefix away, unset isSample
        if ('name' in patch && !updated.name.startsWith('[ตัวอย่าง]')) {
          updated.isSample = false;
        }

        return updated;
      })
    );
  };

  const removeRow = (uid: string) => {
    setRows((prev) => prev.filter((r) => r.uid !== uid));
  };

  const addBlankRow = () => {
    const todayStr = toLocalYMD(new Date());
    setRows((prev) => [
      ...prev,
      {
        uid: `manual_${Date.now()}`,
        rowNumber: prev.length + 2,
        selected: true,
        isSample: false,
        name: '',
        objective: '',
        workTypeName: workTypes[0]?.name || '',
        urgency: 'Normal',
        status: 'PENDING_REVIEW',
        intakeDate: todayStr,
        deadline: '',
        completedAt: '',
        parentName: '',
        color: '#ff2301',
      },
    ]);
  };

  const selectAllRealValidRows = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected: !r.isSample && isRowValid(r),
      }))
    );
  };

  const deselectAllRows = () => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const summary = useMemo(() => {
    const total = rows.length;
    const selectedRows = rows.filter((r) => r.selected && isRowValid(r));
    const selectedCompleted = selectedRows.filter((r) => r.status === 'COMPLETED' || Boolean(r.completedAt)).length;
    const selectedUnfinished = selectedRows.length - selectedCompleted;
    const invalidCount = rows.filter((r) => !r.isSample && !isRowValid(r)).length;
    const sampleCount = rows.filter((r) => r.isSample).length;

    return {
      total,
      readyCount: selectedRows.length,
      selectedCompleted,
      selectedUnfinished,
      invalidCount,
      sampleCount,
    };
  }, [rows]);

  const visibleRows = useMemo(() => {
    return rows.filter((r) => {
      if (filterTab === 'READY') return r.selected && isRowValid(r);
      if (filterTab === 'COMPLETED') return r.status === 'COMPLETED' || Boolean(r.completedAt);
      if (filterTab === 'UNFINISHED') return r.status !== 'COMPLETED' && !r.completedAt;
      if (filterTab === 'INVALID') return !isRowValid(r) || r.isSample;
      return true;
    });
  }, [rows, filterTab]);

  const handleConfirmImport = async () => {
    const readyRows = rows.filter((r) => r.selected && isRowValid(r));
    if (readyRows.length === 0) {
      setErrorMsg('กรุณาเลือกรายการที่มีชื่อโครงการและประเภทงานครบถ้วนอย่างน้อย 1 รายการ');
      return;
    }

    setImporting(true);
    setErrorMsg('');

    try {
      const payload: BulkBDProjectInput[] = readyRows.map((r) => ({
        name: r.name.trim(),
        objective: r.objective.trim() || undefined,
        workTypeName: r.workTypeName.trim(),
        urgency: r.urgency,
        status: r.status,
        intakeDate: r.intakeDate || null,
        deadline: r.deadline || null,
        completedAt: r.completedAt || null,
        parentName: r.parentName || null,
        color: r.color,
      }));

      const res = await createBulkBDProjects(payload);
      if (!res.success) {
        setErrorMsg(res.error || 'เกิดข้อผิดพลาดในการนำเข้าข้อมูล');
        return;
      }

      setImportResult({
        createdCount: res.createdCount || 0,
        completedCount: res.completedCount || 0,
        pendingOrActiveCount: res.pendingOrActiveCount || 0,
        errors: res.errors || [],
      });
      setRows([]);
      setUploadedFileName('');
      if (onWorkTypesChanged) onWorkTypesChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Error Alert */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3.5 rounded-xl text-sm flex items-start gap-3 shadow-xs">
          <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
          <div className="flex-1 font-medium">{errorMsg}</div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-rose-400 hover:text-rose-700 p-0.5 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Import Success Summary Banner */}
      {importResult && (
        <div className="bg-white rounded-2xl border border-emerald-200 p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  นำเข้าข้อมูลโครงการ BD สำเร็จ {importResult.createdCount} รายการ
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  บันทึกเข้าสู่ระบบแดชบอร์ดและกระดานงาน BD เรียบร้อยแล้ว
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setImportResult(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                นำเข้าไฟล์ชุดถัดไป
              </button>
              <Link
                href="/bd/dashboard"
                className="px-5 py-2 text-xs font-bold text-white bg-[#ff2301] hover:bg-[#e01f01] rounded-xl transition-colors shadow-xs flex items-center gap-1.5"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                ไปที่แดชบอร์ด BD
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-semibold text-slate-500">นำเข้าทั้งหมด</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">
                {importResult.createdCount}{' '}
                <span className="text-xs font-normal text-slate-500">โครงการ</span>
              </div>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
              <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                งานที่เสร็จสิ้นแล้ว (COMPLETED)
              </div>
              <div className="text-2xl font-bold text-emerald-900 mt-1">
                {importResult.completedCount}{' '}
                <span className="text-xs font-normal text-emerald-700">โครงการ</span>
              </div>
            </div>
            <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200/80">
              <div className="text-xs font-semibold text-amber-700 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                งานรอดำเนินการ / กำลังทำ
              </div>
              <div className="text-2xl font-bold text-amber-900 mt-1">
                {importResult.pendingOrActiveCount}{' '}
                <span className="text-xs font-normal text-amber-700">โครงการ</span>
              </div>
            </div>
          </div>

          {importResult.errors.length > 0 && (
            <div className="mt-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 space-y-1">
              <div className="font-bold">รายการที่ไม่สามารถนำเข้าได้ ({importResult.errors.length}):</div>
              <ul className="list-disc pl-5 space-y-0.5">
                {importResult.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Step 1: Download Template & Upload Dropzone */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Card: Template Download & Instructions */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">1. ดาวน์โหลดเทมเพลต Excel</h2>
                <p className="text-xs text-slate-500">ไฟล์มาตรฐานพร้อม Dropdown ประเภทงานและตัวอย่าง</p>
              </div>
            </div>

            <div className="space-y-2.5 text-xs text-slate-600">
              <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/70 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-emerald-900">กรณีงานเสร็จแล้ว:</span>{' '}
                  <span className="text-emerald-800">
                    ใส่วันที่ในช่อง <strong>&quot;วันที่เสร็จสิ้น&quot;</strong> (หรือเลือกสถานะ{' '}
                    <strong>&quot;เสร็จสิ้นแล้ว&quot;</strong>) ระบบจะบันทึกเป็นสถานะ{' '}
                    <span className="underline font-semibold">COMPLETED</span> ให้อัตโนมัติ
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/70 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-amber-900">กรณีงานยังไม่เสร็จ:</span>{' '}
                  <span className="text-amber-800">
                    เว้นว่างช่อง <strong>&quot;วันที่เสร็จสิ้น&quot;</strong> ระบบจะเปิดงานในสถานะ{' '}
                    <span className="underline font-semibold">รอการพิจารณา</span> หรือ{' '}
                    <span className="underline font-semibold">กำลังดำเนินการ</span> ตามที่เลือก
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <div className="text-slate-600 leading-relaxed">
                  ลงงานย้อนหลังพร้อมกันได้ไม่จำกัดจำนวนแถว ผสมทั้งงานที่เสร็จแล้วและยังไม่เสร็จในไฟล์เดียวกันได้เลย
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            disabled={downloadingTemplate}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-xs sm:text-sm font-bold shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {downloadingTemplate ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                กำลังสร้างไฟล์เทมเพลต...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                ดาวน์โหลดเทมเพลต Excel (.xlsx)
              </>
            )}
          </button>
        </div>

        {/* Right Card: File Upload Dropzone */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-red-50 text-[#ff2301] border border-red-100 flex items-center justify-center">
                <Upload className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">2. อัปโหลดไฟล์ Excel เพื่อตรวจสอบก่อนบันทึก</h2>
                <p className="text-xs text-slate-500">รองรับไฟล์ .xlsx, .xls และ .csv (สามารถแก้ไขข้อมูลในตารางตัวอย่างก่อนกดยืนยันได้)</p>
              </div>
            </div>

            {uploadedFileName && (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 truncate max-w-[200px]">
                {uploadedFileName}
              </span>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileInputChange}
            className="hidden"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex-1 min-h-[210px] rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
              isDraggingOver
                ? 'border-[#ff2301] bg-red-50/40'
                : 'border-slate-300 hover:border-[#ff2301]/70 bg-slate-50/50 hover:bg-red-50/20'
            }`}
          >
            {parsingFile ? (
              <div className="space-y-2 flex flex-col items-center">
                <Loader2 className="w-9 h-9 text-[#ff2301] animate-spin" />
                <p className="text-sm font-semibold text-slate-700">กำลังอ่านข้อมูลจากไฟล์ Excel...</p>
              </div>
            ) : (
              <>
                <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 shadow-2xs text-[#ff2301] flex items-center justify-center mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-800">
                  คลิกเพื่อเลือกไฟล์ Excel หรือลากไฟล์มาวางที่นี่
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  รองรับวันที่รูปแบบ 2026-12-23, 23/12/2026, ปี พ.ศ. 23/12/2569 และเซลล์วันที่ของ Excel
                </p>
                <div className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  เลือกไฟล์จากเครื่อง (.xlsx / .xls / .csv)
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Step 3: Interactive Review & Inline Edit Table */}
      {rows.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-5">
          {/* datalist for WorkType autocomplete + free text */}
          <datalist id="bd-worktypes-datalist">
            {workTypes.map((wt) => (
              <option key={wt.id} value={wt.name} />
            ))}
          </datalist>
          <datalist id="bd-parents-datalist">
            {parentProjects.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>

          {/* Header & Summary Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#ff2301]" />
                3. ตรวจสอบและปรับแก้ไขรายการก่อนนำเข้า ({rows.length} แถว)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ตรวจสอบสถานะและวันที่เสร็จสิ้นของแต่ละงาน สามารถแก้ไขข้อมูลในตารางได้โดยตรงก่อนกดยืนยัน
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={addBlankRow}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                + เพิ่มแถวว่าง
              </button>
              <button
                type="button"
                onClick={selectAllRealValidRows}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
              >
                เลือกงานจริงทั้งหมด
              </button>
              <button
                type="button"
                onClick={deselectAllRows}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors"
              >
                ยกเลิกเลือกทั้งหมด
              </button>
              <button
                type="button"
                onClick={() => {
                  setRows([]);
                  setUploadedFileName('');
                }}
                className="px-3 py-1.5 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                ล้างตาราง
              </button>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterTab('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  filterTab === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                ทั้งหมด ({summary.total})
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('READY')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  filterTab === 'READY'
                    ? 'bg-[#ff2301] text-white'
                    : 'bg-red-50 text-red-700 border border-red-200/70 hover:bg-red-100'
                }`}
              >
                พร้อมนำเข้า ({summary.readyCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('COMPLETED')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1 ${
                  filterTab === 'COMPLETED'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                งานเสร็จแล้ว ({summary.selectedCompleted})
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('UNFINISHED')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1 ${
                  filterTab === 'UNFINISHED'
                    ? 'bg-amber-500 text-white'
                    : 'bg-amber-50 text-amber-700 border border-amber-200/70 hover:bg-amber-100'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                งานยังไม่เสร็จ ({summary.selectedUnfinished})
              </button>
              {(summary.invalidCount > 0 || summary.sampleCount > 0) && (
                <button
                  type="button"
                  onClick={() => setFilterTab('INVALID')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    filterTab === 'INVALID'
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  แถวตัวอย่าง / ข้อมูลไม่ครบ ({summary.sampleCount + summary.invalidCount})
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={importing || summary.readyCount === 0}
              className="px-5 py-2.5 rounded-xl bg-[#ff2301] hover:bg-[#e01f01] active:scale-[0.98] text-white text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center gap-2 disabled:opacity-50"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  กำลังบันทึก {summary.readyCount} โครงการ...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  ยืนยันนำเข้า {summary.readyCount} รายการ
                </>
              )}
            </button>
          </div>

          {/* Editable Preview Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse min-w-[1060px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-3 w-10 text-center">เลือก</th>
                  <th className="py-3 px-3 min-w-[230px]">ชื่อโครงการ * &amp; วัตถุประสงค์</th>
                  <th className="py-3 px-3 w-44">ประเภทงาน *</th>
                  <th className="py-3 px-3 w-32">ความเร่งด่วน</th>
                  <th className="py-3 px-3 w-40">สถานะงาน</th>
                  <th className="py-3 px-3 w-36">วันที่รับเรื่อง</th>
                  <th className="py-3 px-3 w-36">กำหนดส่ง</th>
                  <th className="py-3 px-3 w-40 bg-emerald-50/60 text-emerald-800">
                    วันที่เสร็จสิ้น (ถ้าเสร็จแล้ว)
                  </th>
                  <th className="py-3 px-3 w-12 text-center">ลบ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleRows.map((row) => {
                  const valid = isRowValid(row);
                  const isCompleted = row.status === 'COMPLETED' || Boolean(row.completedAt);
                  const isNewWorkType =
                    Boolean(row.workTypeName.trim()) &&
                    !knownWorkTypeSet.has(row.workTypeName.trim().toLowerCase());

                  return (
                    <tr
                      key={row.uid}
                      className={`transition-colors ${
                        !row.selected
                          ? 'bg-slate-50/70 opacity-65'
                          : isCompleted
                            ? 'bg-emerald-50/20 hover:bg-emerald-50/40'
                            : 'hover:bg-slate-50/60'
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3 px-3 text-center align-top pt-4">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) => updateRow(row.uid, { selected: e.target.checked })}
                          className="w-4 h-4 rounded accent-[#ff2301] cursor-pointer"
                        />
                      </td>

                      {/* Name & Objective */}
                      <td className="py-2.5 px-3 align-top space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          {row.isSample && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold shrink-0">
                              ตัวอย่าง
                            </span>
                          )}
                          {!valid && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold shrink-0">
                              ข้อมูลไม่ครบ
                            </span>
                          )}
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) => updateRow(row.uid, { name: e.target.value })}
                            placeholder="ระบุชื่อโครงการ *"
                            className={`w-full text-xs font-semibold border rounded-lg px-2.5 py-1.5 bg-white outline-none ${
                              !row.name.trim()
                                ? 'border-rose-300 focus:border-rose-500'
                                : 'border-slate-200 focus:border-[#ff2301]'
                            }`}
                          />
                        </div>
                        <input
                          type="text"
                          value={row.objective}
                          onChange={(e) => updateRow(row.uid, { objective: e.target.value })}
                          placeholder="วัตถุประสงค์ / รายละเอียดเพิ่มเติม (ไม่บังคับ)"
                          className="w-full text-[11px] text-slate-600 border border-slate-200 rounded-lg px-2.5 py-1 bg-white focus:border-[#ff2301] outline-none"
                        />
                        {row.parentName && (
                          <div className="text-[10px] text-slate-500">
                            โครงการหลัก: <span className="font-semibold">{row.parentName}</span>
                          </div>
                        )}
                      </td>

                      {/* Work Type */}
                      <td className="py-2.5 px-3 align-top">
                        <input
                          type="text"
                          list="bd-worktypes-datalist"
                          value={row.workTypeName}
                          onChange={(e) => updateRow(row.uid, { workTypeName: e.target.value })}
                          placeholder="ประเภทงาน *"
                          className={`w-full text-xs border rounded-lg px-2.5 py-1.5 bg-white outline-none ${
                            !row.workTypeName.trim()
                              ? 'border-rose-300 focus:border-rose-500'
                              : 'border-slate-200 focus:border-[#ff2301]'
                          }`}
                        />
                        {isNewWorkType && (
                          <span className="inline-block mt-1 text-[10px] font-medium text-violet-700 bg-violet-50 border border-violet-200 px-1.5 py-0.5 rounded">
                            + สร้างประเภทใหม่
                          </span>
                        )}
                      </td>

                      {/* Urgency */}
                      <td className="py-2.5 px-3 align-top">
                        <select
                          value={row.urgency}
                          onChange={(e) =>
                            updateRow(row.uid, {
                              urgency: e.target.value as 'Normal' | 'High' | 'Urgent',
                            })
                          }
                          className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white focus:border-[#ff2301] outline-none"
                        >
                          <option value="Normal">ปกติ (Normal)</option>
                          <option value="High">ด่วน (High)</option>
                          <option value="Urgent">ด่วนมาก (Urgent)</option>
                        </select>
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3 align-top">
                        <select
                          value={row.status}
                          onChange={(e) =>
                            updateRow(row.uid, {
                              status: e.target.value as
                                | 'PENDING_REVIEW'
                                | 'IN_PROGRESS'
                                | 'ON_HOLD'
                                | 'COMPLETED',
                            })
                          }
                          className={`w-full text-xs font-semibold border rounded-lg px-2 py-1.5 outline-none ${
                            isCompleted
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : row.status === 'IN_PROGRESS'
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : 'bg-amber-50/70 text-amber-800 border-amber-200'
                          }`}
                        >
                          <option value="PENDING_REVIEW">รอพิจารณา (ยังไม่เสร็จ)</option>
                          <option value="IN_PROGRESS">กำลังดำเนินการ</option>
                          <option value="ON_HOLD">ระงับชั่วคราว</option>
                          <option value="COMPLETED">เสร็จสิ้นแล้ว</option>
                        </select>
                      </td>

                      {/* Intake Date */}
                      <td className="py-2.5 px-3 align-top">
                        <input
                          type="date"
                          value={row.intakeDate}
                          onChange={(e) => updateRow(row.uid, { intakeDate: e.target.value })}
                          className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white focus:border-[#ff2301] outline-none"
                        />
                      </td>

                      {/* Deadline */}
                      <td className="py-2.5 px-3 align-top">
                        <input
                          type="date"
                          value={row.deadline}
                          onChange={(e) => updateRow(row.uid, { deadline: e.target.value })}
                          className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white focus:border-[#ff2301] outline-none"
                        />
                      </td>

                      {/* Completed Date */}
                      <td className="py-2.5 px-3 align-top bg-emerald-50/20">
                        <input
                          type="date"
                          value={row.completedAt}
                          onChange={(e) => updateRow(row.uid, { completedAt: e.target.value })}
                          className={`w-full text-xs border rounded-lg px-2 py-1.5 bg-white outline-none ${
                            row.completedAt
                              ? 'border-emerald-400 text-emerald-900 font-semibold'
                              : 'border-slate-200 text-slate-500'
                          }`}
                        />
                        {row.completedAt ? (
                          <button
                            type="button"
                            onClick={() => updateRow(row.uid, { completedAt: '' })}
                            className="mt-1 text-[10px] text-rose-500 hover:underline"
                          >
                            ล้างเป็นยังไม่เสร็จ
                          </button>
                        ) : (
                          <span className="block mt-1 text-[10px] text-slate-400">
                            เว้นว่าง = ยังไม่เสร็จ
                          </span>
                        )}
                      </td>

                      {/* Remove row */}
                      <td className="py-2.5 px-3 text-center align-top pt-3.5">
                        <button
                          type="button"
                          onClick={() => removeRow(row.uid)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="ลบแถวนี้"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Bottom Sticky Confirm Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                เลือกนำเข้า <strong className="text-slate-900">{summary.readyCount}</strong> รายการ
              </span>
              <span className="text-emerald-700 font-medium flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                เสร็จสิ้นแล้ว {summary.selectedCompleted} รายการ
              </span>
              <span className="text-amber-700 font-medium flex items-center gap-1">
                <Activity className="w-3.5 h-3.5" />
                ยังไม่เสร็จ {summary.selectedUnfinished} รายการ
              </span>
            </div>

            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={importing || summary.readyCount === 0}
              className="px-6 py-2.5 rounded-xl bg-[#ff2301] hover:bg-[#e01f01] active:scale-[0.98] text-white text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  กำลังบันทึก {summary.readyCount} โครงการ...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  ยืนยันนำเข้า {summary.readyCount} รายการเข้าสู่ระบบ
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
