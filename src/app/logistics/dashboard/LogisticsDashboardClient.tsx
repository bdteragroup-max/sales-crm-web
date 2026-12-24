'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer,
  ComposedChart,
  Line,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  MapPin,
  MonitorPlay,
  Package,
  PackageCheck,
  PackageX,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Users,
  X,
} from 'lucide-react';
import {
  getLogisticsDashboardData,
  upsertLogisticsDeliveryRemark,
} from '@/app/actions/logisticsDashboard';
import {
  getDelayCategoryLabel,
  LOGISTICS_DAMAGE_TYPES,
  LOGISTICS_DELAY_CATEGORIES,
  type LogisticsDashboardData,
  type UnifiedDeliverySourceType,
  type UnifiedLogisticsDeliveryItem,
} from '@/app/lib/logisticsDashboardTypes';
import { formatThaiDateSlash } from '@/app/lib/logisticsTypes';

const THAI_MONTHS = [
  { value: 1, label: 'มกราคม' },
  { value: 2, label: 'กุมภาพันธ์' },
  { value: 3, label: 'มีนาคม' },
  { value: 4, label: 'เมษายน' },
  { value: 5, label: 'พฤษภาคม' },
  { value: 6, label: 'มิถุนายน' },
  { value: 7, label: 'กรกฎาคม' },
  { value: 8, label: 'สิงหาคม' },
  { value: 9, label: 'กันยายน' },
  { value: 10, label: 'ตุลาคม' },
  { value: 11, label: 'พฤศจิกายน' },
  { value: 12, label: 'ธันวาคม' },
];

const SOURCE_BADGE_META: Record<
  UnifiedDeliverySourceType,
  { short: string; label: string; badge: string }
> = {
  JOB: {
    short: 'JOB',
    label: 'งานส่งสินค้า (Job)',
    badge: 'bg-red-50 text-red-700 border-red-200',
  },
  REQUISITION: {
    short: 'REQ',
    label: 'ใบเบิกส่งหน้างาน',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  REPAIR_DELIVERY: {
    short: 'DN',
    label: 'ใบส่งมอบงานซ่อม',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  MANUAL: {
    short: 'TRIP',
    label: 'จุดส่งทริปขนส่ง',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const CustomChartTooltip = ({ active, payload, label, labelPrefix = '' }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white/95 backdrop-blur-sm px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-xl text-xs space-y-1.5 z-50">
        {label && (
          <div className="font-bold text-slate-800 pb-1 border-b border-slate-100">
            {labelPrefix}
            {label}
          </div>
        )}
        {payload.map((entry: any, idx: number) => (
          <div key={idx} className="flex items-center justify-between gap-4 text-slate-600">
            <span className="flex items-center gap-1.5 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || entry.fill || entry.stroke }}
              />
              {entry.name}:
            </span>
            <span className="font-bold text-slate-900">{entry.value} งาน</span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

interface RemarkModalProps {
  item: UnifiedLogisticsDeliveryItem;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

function DeliveryRemarkModal({ item, onClose, onSaved }: RemarkModalProps) {
  const initialMode: 'AUTO' | 'FORCE_LATE' | 'FORCE_ONTIME' =
    item.isLateOverride === true
      ? 'FORCE_LATE'
      : item.isLateOverride === false
        ? 'FORCE_ONTIME'
        : 'AUTO';

  const [timelinessMode, setTimelinessMode] = useState<'AUTO' | 'FORCE_LATE' | 'FORCE_ONTIME'>(
    initialMode
  );
  const [delayCategory, setDelayCategory] = useState<string>(item.delayCategory || '');
  const [delayReason, setDelayReason] = useState<string>(item.delayReason || '');
  const [hasDamage, setHasDamage] = useState<boolean>(item.hasDamage);
  const [damageType, setDamageType] = useState<string>(
    item.damageType || LOGISTICS_DAMAGE_TYPES[0]
  );
  const [damageNote, setDamageNote] = useState<string>(item.damageNote || '');
  const [damageCaseNo, setDamageCaseNo] = useState<string>(item.damageReportCaseNo || '');
  const [saving, setSaving] = useState(false);

  const isCurrentlyLate =
    timelinessMode === 'FORCE_LATE' ||
    (timelinessMode === 'AUTO' &&
      (item.timeliness === 'LATE_DELIVERED' || item.timeliness === 'LATE_PENDING'));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (timelinessMode === 'FORCE_LATE' && !delayCategory && !delayReason.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'กรุณาเลือกหรือระบุสาเหตุการจัดส่งล่าช้า',
      });
      return;
    }

    setSaving(true);
    try {
      const clearDelay = timelinessMode === 'FORCE_ONTIME';
      const res = await upsertLogisticsDeliveryRemark({
        deliveryKey: item.deliveryKey,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        stopId: item.stopId,
        jobId: item.jobId,
        requisitionId: item.requisitionId,
        repairDeliveryId: item.repairDeliveryId,
        referenceNumber: item.referenceNumber,
        isLateOverride:
          timelinessMode === 'FORCE_LATE'
            ? true
            : timelinessMode === 'FORCE_ONTIME'
              ? false
              : null,
        delayCategory: clearDelay ? null : delayCategory || null,
        delayReason: clearDelay ? null : delayReason.trim() || null,
        hasDamage,
        damageType: hasDamage ? damageType : null,
        damageNote: hasDamage ? damageNote.trim() || null : null,
        damageReportCaseNo: hasDamage ? damageCaseNo.trim() || null : null,
      });

      if (!res.success) {
        Swal.fire({
          icon: 'error',
          title: 'บันทึกไม่สำเร็จ',
          text: res.error || 'กรุณาลองใหม่อีกครั้ง',
        });
        return;
      }

      await onSaved();
      onClose();
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'บันทึกสาเหตุการจัดส่งและสภาพสินค้าเรียบร้อย',
        showConfirmButton: false,
        timer: 2200,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={() => !saving && onClose()} />
      <form
        onSubmit={handleSave}
        className="relative z-10 bg-white w-full max-w-xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-black text-orange-700 bg-orange-100 px-2 py-0.5 rounded-md">
                {item.referenceNumber}
              </span>
              {item.tripNumber && (
                <span className="font-mono text-xs font-bold text-slate-500">
                  ({item.tripNumber})
                </span>
              )}
            </div>
            <h3 className="text-base font-extrabold text-slate-900 mt-1">
              ระบุสาเหตุจัดส่งล่าช้า &amp; ตรวจสอบสินค้าเสียหาย
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {/* Summary Box */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <span className="text-[11px] text-slate-400 block">ลูกค้า / ปลายทาง</span>
              <span className="font-bold text-slate-800">{item.customerName}</span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">ผู้ส่ง / ขนส่ง</span>
              <span className="font-bold text-slate-800">
                {item.driverOrCarrier}
                {item.vehiclePlate ? ` (${item.vehiclePlate})` : ''}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">กำหนดส่งเป้าหมาย</span>
              <span className="font-semibold text-slate-700">
                {formatThaiDateSlash(item.targetDate)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">วันที่ส่งมอบจริง</span>
              <span className="font-semibold text-slate-700">
                {item.deliveredAt ? formatThaiDateSlash(item.deliveredAt) : 'ยังไม่ได้ส่งมอบ'}
              </span>
            </div>
          </div>

          {/* 1. Timeliness Status & Delay Reason */}
          <div className="space-y-3">
            <label className="block text-xs font-extrabold text-slate-800">
              1. สถานะความตรงต่อเวลา &amp; สาเหตุการจัดส่งล่าช้า
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setTimelinessMode('AUTO')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  timelinessMode === 'AUTO'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                คำนวณตามวันนัดส่ง
              </button>
              <button
                type="button"
                onClick={() => setTimelinessMode('FORCE_LATE')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  timelinessMode === 'FORCE_LATE'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50'
                }`}
              >
                ระบุว่าส่งไม่ทันเวลา
              </button>
              <button
                type="button"
                onClick={() => setTimelinessMode('FORCE_ONTIME')}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  timelinessMode === 'FORCE_ONTIME'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                }`}
              >
                ส่งทันเวลา (ยกเว้น)
              </button>
            </div>

            {timelinessMode !== 'FORCE_ONTIME' && (
              <div
                className={`p-4 rounded-xl border space-y-3 ${
                  isCurrentlyLate
                    ? 'bg-amber-50/60 border-amber-200'
                    : 'bg-slate-50/60 border-slate-200'
                }`}
              >
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                    เลือกหมวดสาเหตุที่จัดส่งล่าช้า
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {LOGISTICS_DELAY_CATEGORIES.map((cat) => {
                      const active = delayCategory === cat.key;
                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => setDelayCategory(active ? '' : cat.key)}
                          className={`text-left px-3 py-2 rounded-xl border text-[11px] font-bold transition-all flex items-center justify-between gap-1.5 cursor-pointer ${
                            active
                              ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300'
                          }`}
                        >
                          <span className="truncate">{cat.shortLabel}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    ระบุรายละเอียดสาเหตุจัดส่งล่าช้าเพิ่มเติม
                  </label>
                  <textarea
                    rows={2}
                    value={delayReason}
                    onChange={(e) => setDelayReason(e.target.value)}
                    placeholder="เช่น รถติดหนักเส้นบางนา-ตราด, ลูกค้าขอเลื่อนรับสินค้าเป็นวันรุ่งขึ้น, รอสินค้าจากฝ่ายผลิต..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Damaged Goods Check */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <label className="block text-xs font-extrabold text-slate-800">
              2. สินค้าเสียหายไหม? (ตรวจสอบสภาพสินค้าจากการขนส่ง)
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setHasDamage(false)}
                className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  !hasDamage
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-400 ring-2 ring-emerald-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>ไม่เสียหาย (สภาพสมบูรณ์)</span>
              </button>
              <button
                type="button"
                onClick={() => setHasDamage(true)}
                className={`h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  hasDamage
                    ? 'bg-rose-50 text-rose-800 border-rose-400 ring-2 ring-rose-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <PackageX className="w-4 h-4 text-rose-600" />
                <span>พบสินค้าเสียหาย / ชำรุด</span>
              </button>
            </div>

            {hasDamage && (
              <div className="p-4 rounded-xl bg-rose-50/60 border border-rose-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-rose-900 mb-1">
                      ลักษณะความเสียหาย
                    </label>
                    <select
                      value={damageType}
                      onChange={(e) => setDamageType(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-rose-300 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                    >
                      {LOGISTICS_DAMAGE_TYPES.map((dt) => (
                        <option key={dt} value={dt}>
                          {dt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-rose-900 mb-1">
                      เลขเคสใบแจ้งสินค้าชำรุด (ถ้ามี)
                    </label>
                    <input
                      type="text"
                      value={damageCaseNo}
                      onChange={(e) => setDamageCaseNo(e.target.value)}
                      placeholder="เช่น DMG-TG-6912-001"
                      className="w-full h-9 px-3 bg-white border border-rose-300 rounded-xl text-xs font-mono text-slate-900 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-rose-900 mb-1">
                    รายละเอียดสินค้าที่เสียหายและแนวทางแก้ไข
                  </label>
                  <textarea
                    rows={2}
                    value={damageNote}
                    onChange={(e) => setDamageNote(e.target.value)}
                    placeholder="ระบุชื่อสินค้า จำนวนที่เสียหาย และสาเหตุความเสียหายเบื้องต้น..."
                    className="w-full px-3 py-2 bg-white border border-rose-300 rounded-xl text-xs text-slate-900 outline-none"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-rose-800 pt-1">
                  <span>ต้องการเปิดใบแจ้งสินค้าชำรุดเข้าระบบสืบสวนกลาง?</span>
                  <Link
                    href="/damage-reports/new"
                    target="_blank"
                    className="font-bold underline inline-flex items-center gap-1 hover:text-rose-950"
                  >
                    <span>เปิดฟอร์ม Damage Report</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-9 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>บันทึกข้อมูล</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default function LogisticsDashboardClient({
  initialData,
}: {
  initialData: LogisticsDashboardData;
}) {
  const [data, setData] = useState<LogisticsDashboardData>(initialData);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialData.month);
  const [selectedYearCe, setSelectedYearCe] = useState<number>(initialData.yearCe);
  const [loading, setLoading] = useState<boolean>(false);

  // Filters
  const [sourceFilter, setSourceFilter] = useState<'ALL' | UnifiedDeliverySourceType>('ALL');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'ON_TIME' | 'LATE' | 'LATE_NO_REASON' | 'DAMAGED' | 'PENDING'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Remark Edit Modal
  const [editingItem, setEditingItem] = useState<UnifiedLogisticsDeliveryItem | null>(null);

  const yearOptions = useMemo(() => {
    const base = initialData.yearCe;
    return [base - 2, base - 1, base, base + 1];
  }, [initialData.yearCe]);

  const fetchMonthData = async (yearCe: number, month: number) => {
    setLoading(true);
    try {
      const res = await getLogisticsDashboardData({ yearCe, month });
      if (res.success && res.data) {
        setData(res.data);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleMonthChange = (newMonth: number) => {
    setSelectedMonth(newMonth);
    void fetchMonthData(selectedYearCe, newMonth);
  };

  const handleYearChange = (newYearCe: number) => {
    setSelectedYearCe(newYearCe);
    void fetchMonthData(newYearCe, selectedMonth);
  };

  const jumpToOffsetMonth = (offset: 0 | -1) => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    setSelectedYearCe(y);
    setSelectedMonth(m);
    void fetchMonthData(y, m);
  };

  const { kpis, dailyTrend, delayReasonsBreakdown, driverBreakdown, deliveries, transportDamageCases } =
    data;

  const deliveryConditionDonut = useMemo(() => {
    const items = [
      { name: 'ส่งทันเวลา', value: kpis.onTimeCount, fill: '#10b981' },
      { name: 'ส่งไม่ทันเวลา', value: kpis.lateTotalCount, fill: '#f43f5e' },
      { name: 'รอจัดส่งตามแผน', value: kpis.pendingOnScheduleCount, fill: '#3b82f6' },
    ].filter((x) => x.value > 0);
    return items;
  }, [kpis]);

  const filteredDeliveries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (sourceFilter !== 'ALL' && d.sourceType !== sourceFilter) return false;

      if (statusFilter === 'ON_TIME' && d.timeliness !== 'ON_TIME') return false;
      if (
        statusFilter === 'LATE' &&
        d.timeliness !== 'LATE_DELIVERED' &&
        d.timeliness !== 'LATE_PENDING'
      )
        return false;
      if (statusFilter === 'LATE_NO_REASON') {
        const isLate = d.timeliness === 'LATE_DELIVERED' || d.timeliness === 'LATE_PENDING';
        if (!isLate || Boolean(d.delayCategory || d.delayReason)) return false;
      }
      if (statusFilter === 'DAMAGED' && !d.hasDamage) return false;
      if (statusFilter === 'PENDING' && d.timeliness !== 'PENDING') return false;

      if (!q) return true;
      const hay = [
        d.referenceNumber,
        d.tripNumber,
        d.customerName,
        d.destination,
        d.itemSummary,
        d.driverOrCarrier,
        d.vehiclePlate,
        getDelayCategoryLabel(d.delayCategory),
        d.delayReason,
        d.damageType,
        d.damageNote,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [deliveries, sourceFilter, statusFilter, searchQuery]);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: KPI Summary
    const summaryRows = [
      {
        'หัวข้อรายงาน': `สรุปผลงานจัดส่งแผนกขนส่ง ประจำเดือน ${data.monthLabelTh}`,
      },
      {},
      { 'ตัวชี้วัด (KPI)': 'งานขนส่งทั้งหมดในเดือน', 'จำนวน': kpis.totalDeliveries },
      { 'ตัวชี้วัด (KPI)': 'ส่งมอบเสร็จแล้ว', 'จำนวน': kpis.completedDeliveries },
      { 'ตัวชี้วัด (KPI)': 'รอจัดส่งตามแผน', 'จำนวน': kpis.pendingOnScheduleCount },
      { 'ตัวชี้วัด (KPI)': 'ส่งทันเวลา (On-Time)', 'จำนวน': kpis.onTimeCount },
      { 'ตัวชี้วัด (KPI)': 'อัตราส่งทันเวลา (%)', 'จำนวน': `${kpis.onTimeRatePct}%` },
      { 'ตัวชี้วัด (KPI)': 'ส่งไม่ทันเวลา / ล่าช้า (รวม)', 'จำนวน': kpis.lateTotalCount },
      { 'ตัวชี้วัด (KPI)': '  - ส่งแล้วแต่ล่าช้ากว่ากำหนด', 'จำนวน': kpis.lateDeliveredCount },
      { 'ตัวชี้วัด (KPI)': '  - ค้างส่งเกินกำหนดนัด', 'จำนวน': kpis.overduePendingCount },
      { 'ตัวชี้วัด (KPI)': '  - ระบุสาเหตุล่าช้าแล้ว', 'จำนวน': kpis.lateWithReasonCount },
      { 'ตัวชี้วัด (KPI)': '  - ยังไม่ระบุสาเหตุล่าช้า', 'จำนวน': kpis.lateMissingReasonCount },
      { 'ตัวชี้วัด (KPI)': 'รายการจัดส่งที่พบสินค้าเสียหาย', 'จำนวน': kpis.damagedDeliveriesCount },
      { 'ตัวชี้วัด (KPI)': 'อัตราขนส่งสินค้าสภาพสมบูรณ์ (%)', 'จำนวน': `${kpis.intactRatePct}%` },
      { 'ตัวชี้วัด (KPI)': 'ใบแจ้งของเสีย (Damage Report) ที่เกี่ยวกับขนส่ง', 'จำนวน': kpis.transportDamageCasesCount },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'สรุปภาพรวมเดือน');

    // Sheet 2: All Delivery Jobs
    const deliveryRows = deliveries.map((d, idx) => ({
      'ลำดับ': idx + 1,
      'ประเภทงาน': SOURCE_BADGE_META[d.sourceType]?.label || d.sourceType,
      'เลขที่เอกสาร': d.referenceNumber,
      'เลขทริป': d.tripNumber || '-',
      'ชื่อลูกค้า': d.customerName,
      'ปลายทางจัดส่ง': d.destination,
      'รายการสินค้า': d.itemSummary,
      'คนขับ / บริษัทขนส่ง': d.driverOrCarrier,
      'ทะเบียนรถ': d.vehiclePlate || '-',
      'กำหนดส่ง': d.targetDate ? formatThaiDateSlash(d.targetDate) : '-',
      'วันที่ส่งจริง': d.deliveredAt ? formatThaiDateSlash(d.deliveredAt) : 'ยังไม่ส่งมอบ',
      'สถานะความตรงเวลา':
        d.timeliness === 'ON_TIME'
          ? 'ส่งทันเวลา'
          : d.timeliness === 'LATE_DELIVERED'
            ? `ส่งไม่ทันเวลา (ล่าช้า ${d.daysLate} วัน)`
            : d.timeliness === 'LATE_PENDING'
              ? `ค้างส่งเกินกำหนด (${d.daysLate} วัน)`
              : 'รอจัดส่งตามแผน',
      'หมวดสาเหตุล่าช้า': getDelayCategoryLabel(d.delayCategory) || '-',
      'รายละเอียดสาเหตุล่าช้า': d.delayReason || '-',
      'สินค้าเสียหายไหม': d.hasDamage ? 'พบความเสียหาย' : 'ปกติ / ไม่เสียหาย',
      'ลักษณะความเสียหาย': d.damageType || '-',
      'รายละเอียดความเสียหาย': d.damageNote || '-',
      'เลขเคส Damage Report': d.damageReportCaseNo || '-',
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        deliveryRows.length > 0 ? deliveryRows : [{ 'ข้อความ': 'ไม่มีรายการจัดส่งในเดือนนี้' }]
      ),
      'รายการงานขนส่งทั้งหมด'
    );

    // Sheet 3: Delay Reasons Summary
    if (delayReasonsBreakdown.length > 0) {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          delayReasonsBreakdown.map((r) => ({
            'สาเหตุการจัดส่งล่าช้า': r.label,
            'จำนวนงาน': r.count,
            'สัดส่วน (%)': r.pct,
          }))
        ),
        'สรุปสาเหตุล่าช้า'
      );
    }

    // Sheet 4: Driver / Carrier Performance
    if (driverBreakdown.length > 0) {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          driverBreakdown.map((dr) => ({
            'คนขับ / ขนส่ง': dr.name,
            'งานทั้งหมด': dr.total,
            'ส่งทันเวลา': dr.onTime,
            'ส่งไม่ทันเวลา': dr.late,
            'รอจัดส่ง': dr.pending,
            'พบสินค้าเสียหาย': dr.damaged,
            'อัตราส่งทันเวลา (%)': dr.onTimeRatePct,
          }))
        ),
        'ผลงานรายคนขับ'
      );
    }

    const mm = String(data.month).padStart(2, '0');
    XLSX.writeFile(wb, `Logistics_Monthly_Dashboard_${data.yearCe}_${mm}.xlsx`);
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 pb-16">
      {/* ================================================================ */}
      {/* 1. SYMMETRICAL FULL-WIDTH TOP HERO HEADER                        */}
      {/* ================================================================ */}
      <header className="bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Left Wing */}
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-500 to-[#ff2301] shadow-md shadow-orange-500/20 text-white flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                  <Link href="/logistics" className="hover:text-orange-600 transition-colors">
                    แผนกขนส่ง (Logistics)
                  </Link>
                  <ChevronRight className="w-3 h-3" />
                  <span className="text-slate-700 font-semibold">แดชบอร์ดสรุปงานขนส่งประจำเดือน</span>
                </div>
                <div className="flex items-center gap-2.5 mt-0.5 flex-wrap">
                  <h1 className="text-xl md:text-2xl font-bold tracking-tight text-slate-900">
                    สรุปผลงานจัดส่งแผนกขนส่ง · {data.monthLabelTh}
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                      kpis.slaPassed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        kpis.slaPassed ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'
                      }`}
                    />
                    {kpis.slaPassed
                      ? `SLA ผ่านเกณฑ์ (ล่าช้า ${kpis.lateRatePct}% ≤ 5%)`
                      : `ล่าช้า ${kpis.lateRatePct}% (เกินเกณฑ์ 5%)`}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Wing: Uniform h-9 Action Cluster */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="h-9 inline-flex items-center p-1 bg-slate-100/90 rounded-xl border border-slate-200/60 text-xs font-medium text-slate-600">
                <Link
                  href="/logistics"
                  className="h-7 px-3 rounded-lg hover:bg-white hover:text-slate-900 transition-all flex items-center gap-1.5"
                >
                  <Truck className="w-3.5 h-3.5 text-orange-600" />
                  <span>จัดคิวรถ &amp; ทริป</span>
                </Link>
                <Link
                  href="/damage-reports"
                  className="h-7 px-3 rounded-lg hover:bg-white hover:text-slate-900 transition-all flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
                  <span>ใบแจ้งของเสีย</span>
                </Link>
                <Link
                  href="/tv-views/supply-chain"
                  target="_blank"
                  className="h-7 px-3 rounded-lg hover:bg-white hover:text-slate-900 transition-all flex items-center gap-1.5"
                >
                  <MonitorPlay className="w-3.5 h-3.5 text-indigo-500" />
                  <span>TV Mode</span>
                </Link>
              </div>

              <button
                type="button"
                onClick={() => void fetchMonthData(selectedYearCe, selectedMonth)}
                disabled={loading}
                title="รีเฟรชข้อมูล"
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl text-slate-600 bg-slate-100/90 hover:bg-slate-200/80 border border-slate-200/60 transition-all cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-orange-600' : ''}`} />
              </button>

              <button
                type="button"
                onClick={handleExportExcel}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-500/20 transition-all active:scale-95 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ================================================================ */}
      {/* CENTERED MAX-W-7XL SYMMETRICAL MAIN CONTAINER                    */}
      {/* ================================================================ */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* 2. SYMMETRICAL FILTER BAR (Month/Year Left | Source Type Right) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-3.5 sm:px-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Left Wing: Month & Year Pickers */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative h-9 inline-flex items-center">
              <Calendar className="w-3.5 h-3.5 text-orange-600 absolute left-3 pointer-events-none" />
              <select
                value={selectedMonth}
                onChange={(e) => handleMonthChange(Number(e.target.value))}
                className="h-9 pl-8 pr-7 text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-orange-500 appearance-none cursor-pointer"
              >
                {THAI_MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    เดือน{m.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
            </div>

            <div className="relative h-9 inline-flex items-center">
              <select
                value={selectedYearCe}
                onChange={(e) => handleYearChange(Number(e.target.value))}
                className="h-9 pl-3 pr-7 text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-orange-500 appearance-none cursor-pointer"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    พ.ศ. {yr + 543}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
            </div>

            <div className="h-9 inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70">
              <button
                type="button"
                onClick={() => jumpToOffsetMonth(0)}
                className="h-7 px-3 text-xs font-bold rounded-lg text-slate-700 hover:bg-white hover:text-orange-600 transition-all cursor-pointer"
              >
                เดือนปัจจุบัน
              </button>
              <button
                type="button"
                onClick={() => jumpToOffsetMonth(-1)}
                className="h-7 px-3 text-xs font-bold rounded-lg text-slate-700 hover:bg-white hover:text-orange-600 transition-all cursor-pointer"
              >
                เดือนที่แล้ว
              </button>
            </div>
          </div>

          {/* Right Wing: Source Filter Pills */}
          <div className="h-9 inline-flex items-center flex-wrap p-1 bg-slate-100 rounded-xl border border-slate-200/70">
            {(
              [
                { id: 'ALL', label: 'ทุกประเภทงานส่ง' },
                { id: 'JOB', label: 'Jobs ส่งสินค้า' },
                { id: 'REQUISITION', label: 'ใบเบิกหน้างาน (Req)' },
                { id: 'REPAIR_DELIVERY', label: 'ใบส่งมอบซ่อม (DN)' },
                { id: 'MANUAL', label: 'จุดส่งทริปอื่นๆ' },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourceFilter(src.id)}
                className={`h-7 px-2.5 text-xs rounded-lg transition-all cursor-pointer ${
                  sourceFilter === src.id
                    ? 'bg-white text-orange-600 shadow-2xs font-bold'
                    : 'font-semibold text-slate-600 hover:text-slate-900'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>
        </div>

        {/* ================================================================ */}
        {/* ROW 1: SYMMETRICAL 4-COLUMN KPI SUMMARY (ALL h-36)               */}
        {/* ================================================================ */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {/* Card 1: งานขนส่งทั้งหมดในเดือน */}
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className={`text-left bg-white p-5 rounded-2xl border shadow-2xs flex flex-col justify-between h-36 transition-all cursor-pointer ${
              statusFilter === 'ALL'
                ? 'border-slate-400 ring-2 ring-slate-400/15'
                : 'border-slate-200/80 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                งานขนส่งทั้งหมดในเดือน
              </span>
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <Package className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                {kpis.totalDeliveries}
              </span>
              <span className="text-xs font-medium text-slate-400">รายการจัดส่ง</span>
            </div>
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between w-full text-xs">
              <span className="text-emerald-700 font-semibold">
                ส่งเสร็จ {kpis.completedDeliveries}
              </span>
              <span className="text-blue-700 font-semibold">
                รอส่งตามแผน {kpis.pendingOnScheduleCount}
              </span>
            </div>
          </button>

          {/* Card 2: ส่งทันเวลา (On-Time) */}
          <button
            type="button"
            onClick={() => setStatusFilter('ON_TIME')}
            className={`text-left bg-white p-5 rounded-2xl border shadow-2xs flex flex-col justify-between h-36 transition-all cursor-pointer ${
              statusFilter === 'ON_TIME'
                ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                : 'border-slate-200/80 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                ส่งทันเวลา (On-Time)
              </span>
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-emerald-700 tabular-nums">
                {kpis.onTimeCount}
              </span>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                {kpis.onTimeRatePct}%
              </span>
            </div>
            <div className="pt-2.5 border-t border-slate-100 w-full">
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, kpis.onTimeRatePct)}%` }}
                />
              </div>
            </div>
          </button>

          {/* Card 3: ส่งไม่ทันเวลา / ล่าช้า */}
          <button
            type="button"
            onClick={() =>
              setStatusFilter(kpis.lateMissingReasonCount > 0 ? 'LATE_NO_REASON' : 'LATE')
            }
            className={`text-left bg-white p-5 rounded-2xl border shadow-2xs flex flex-col justify-between h-36 transition-all cursor-pointer ${
              statusFilter === 'LATE' || statusFilter === 'LATE_NO_REASON'
                ? 'border-rose-500 ring-2 ring-rose-500/20'
                : 'border-slate-200/80 hover:border-rose-300'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-bold text-rose-700 uppercase tracking-wider">
                ส่งไม่ทันเวลา / ล่าช้า
              </span>
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-rose-600 tabular-nums">
                {kpis.lateTotalCount}
              </span>
              <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                {kpis.lateRatePct}%
              </span>
            </div>
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between w-full text-xs">
              <span className="text-slate-600 font-semibold">
                ระบุสาเหตุแล้ว {kpis.lateWithReasonCount}
              </span>
              {kpis.lateMissingReasonCount > 0 ? (
                <span className="text-rose-600 font-extrabold underline">
                  รอระบุสาเหตุ {kpis.lateMissingReasonCount}
                </span>
              ) : (
                <span className="text-emerald-600 font-semibold">ระบุครบแล้ว</span>
              )}
            </div>
          </button>

          {/* Card 4: สินค้าเสียหายไหม */}
          <button
            type="button"
            onClick={() => setStatusFilter('DAMAGED')}
            className={`text-left bg-white p-5 rounded-2xl border shadow-2xs flex flex-col justify-between h-36 transition-all cursor-pointer ${
              statusFilter === 'DAMAGED'
                ? 'border-amber-500 ring-2 ring-amber-500/20'
                : 'border-slate-200/80 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">
                สินค้าเสียหายไหม?
              </span>
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                  kpis.damagedDeliveriesCount === 0
                    ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                    : 'bg-rose-50 text-rose-600 border-rose-100'
                }`}
              >
                {kpis.damagedDeliveriesCount === 0 ? (
                  <ShieldCheck className="w-4 h-4" />
                ) : (
                  <PackageX className="w-4 h-4" />
                )}
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              {kpis.damagedDeliveriesCount === 0 ? (
                <>
                  <span className="text-2xl font-extrabold text-emerald-700">ไม่พบเสียหาย</span>
                  <span className="text-xs font-semibold text-emerald-600">(0 งาน)</span>
                </>
              ) : (
                <>
                  <span className="text-3xl font-extrabold text-rose-600 tabular-nums">
                    {kpis.damagedDeliveriesCount}
                  </span>
                  <span className="text-xs font-bold text-rose-700">รายการพบชำรุด</span>
                </>
              )}
            </div>
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between w-full text-xs">
              <span className="text-emerald-700 font-semibold">
                สมบูรณ์ {kpis.intactRatePct}%
              </span>
              <span className="text-slate-500 font-semibold">
                ใบแจ้งของเสีย {kpis.transportDamageCasesCount} เคส
              </span>
            </div>
          </button>
        </div>

        {/* ================================================================ */}
        {/* ROW 2: SYMMETRICAL 50% / 50% CHARTS (Daily Trend & Delay Causes) */}
        {/* ================================================================ */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Left 50%: Daily Delivery Volume (On-Time vs Late vs Damaged) */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 border border-orange-100 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    สถิติการจัดส่งรายวันประจำเดือน {data.monthLabelTh}
                  </h3>
                  <p className="text-xs text-slate-500">
                    เปรียบเทียบจำนวนงานส่งทันเวลา ส่งไม่ทันเวลา และงานที่พบสินค้าเสียหาย
                  </p>
                </div>
              </div>
            </div>

            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={dailyTrend}
                  margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="dayLabel"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10.5, fill: '#64748b' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                  />
                  <RechartsTooltip content={<CustomChartTooltip labelPrefix="วันที่ " />} />
                  <Legend
                    verticalAlign="top"
                    height={32}
                    wrapperStyle={{ fontSize: '11.5px' }}
                    iconType="circle"
                  />
                  <Bar
                    dataKey="onTime"
                    name="ส่งทันเวลา"
                    stackId="day"
                    fill="#10b981"
                    barSize={14}
                  />
                  <Bar
                    dataKey="late"
                    name="ส่งไม่ทันเวลา"
                    stackId="day"
                    fill="#f43f5e"
                    radius={[4, 4, 0, 0]}
                    barSize={14}
                  />
                  <Line
                    type="monotone"
                    dataKey="damaged"
                    name="สินค้าเสียหาย"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={{ r: 2.5, fill: '#f59e0b' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>รวมงานจัดส่งทั้งเดือน {kpis.totalDeliveries} รายการ</span>
              <span>
                ส่งตรงเวลา <strong className="text-emerald-700">{kpis.onTimeCount} งาน</strong> · ล่าช้า{' '}
                <strong className="text-rose-600">{kpis.lateTotalCount} งาน</strong>
              </span>
            </div>
          </div>

          {/* Right 50%: Root Causes of Late Deliveries (สาเหตุจัดส่งล่าช้า) */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    สรุปสาเหตุการจัดส่งล่าช้า (Late Delivery Reasons)
                  </h3>
                  <p className="text-xs text-slate-500">
                    จำแนกสาเหตุของงานที่ส่งไม่ทันกำหนดเพื่อวางแผนแก้ไขคอขวด
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                ล่าช้ารวม {kpis.lateTotalCount} งาน
              </span>
            </div>

            <div className="h-72">
              {delayReasonsBreakdown.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={delayReasonsBreakdown}
                    layout="vertical"
                    margin={{ top: 8, right: 24, left: 10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={135}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }}
                    />
                    <RechartsTooltip content={<CustomChartTooltip />} />
                    <Bar dataKey="count" name="จำนวนงานล่าช้า" radius={[0, 6, 6, 0]} barSize={22}>
                      {delayReasonsBreakdown.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
                    <PackageCheck className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-emerald-800">
                    ไม่มีงานจัดส่งล่าช้าในเดือนนี้!
                  </p>
                  <p className="text-xs text-slate-400">
                    ทุกงานส่งมอบได้ทันตามกำหนดเวลา 100%
                  </p>
                </div>
              )}
            </div>

            <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                สาเหตุหลัก:{' '}
                <strong className="text-slate-800">
                  {delayReasonsBreakdown[0] ? delayReasonsBreakdown[0].label : 'ไม่มีงานล่าช้า'}
                </strong>
              </span>
              {kpis.lateMissingReasonCount > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('LATE_NO_REASON')}
                  className="text-rose-600 font-bold hover:underline cursor-pointer"
                >
                  คลิกเพื่อระบุสาเหตุที่ค้าง ({kpis.lateMissingReasonCount} งาน) →
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ================================================================ */}
        {/* ROW 3: SYMMETRICAL 50% / 50% DRIVER PERFORMANCE & DAMAGE SUMMARY */}
        {/* ================================================================ */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Left 50%: Driver / Carrier On-Time vs Late Chart */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    ผลงานจัดส่งรายคนขับ &amp; ขนส่งเอกชน
                  </h3>
                  <p className="text-xs text-slate-500">
                    เปรียบเทียบจำนวนงานที่ส่งทันเวลาและล่าช้าของผู้ส่งแต่ละราย
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                {driverBreakdown.length} รายชื่อ
              </span>
            </div>

            <div className="h-72">
              {driverBreakdown.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={driverBreakdown.slice(0, 8).map((d) => ({
                      ...d,
                      shortName: d.name.length > 12 ? `${d.name.slice(0, 12)}…` : d.name,
                    }))}
                    margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis
                      dataKey="shortName"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                    />
                    <RechartsTooltip content={<CustomChartTooltip />} />
                    <Legend
                      verticalAlign="top"
                      height={32}
                      wrapperStyle={{ fontSize: '11.5px' }}
                      iconType="circle"
                    />
                    <Bar
                      dataKey="onTime"
                      name="ส่งทันเวลา"
                      stackId="drv"
                      fill="#10b981"
                      barSize={28}
                    />
                    <Bar
                      dataKey="late"
                      name="ส่งไม่ทันเวลา"
                      stackId="drv"
                      fill="#f43f5e"
                      barSize={28}
                    />
                    <Bar
                      dataKey="pending"
                      name="รอจัดส่ง"
                      stackId="drv"
                      fill="#94a3b8"
                      radius={[6, 6, 0, 0]}
                      barSize={28}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  ไม่มีข้อมูลผู้ส่งในเดือนนี้
                </div>
              )}
            </div>

            <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                จัดส่งสูงสุด:{' '}
                <strong className="text-slate-800">
                  {driverBreakdown[0] ? driverBreakdown[0].name : '-'}
                </strong>
              </span>
              <span>
                {driverBreakdown[0]
                  ? `${driverBreakdown[0].total} งาน (ตรงเวลา ${driverBreakdown[0].onTimeRatePct}%)`
                  : ''}
              </span>
            </div>
          </div>

          {/* Right 50%: Quality Donut & Damaged Goods Report Check */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    สัดส่วนการส่งมอบ &amp; รายงานสินค้าเสียหาย
                  </h3>
                  <p className="text-xs text-slate-500">
                    สรุปคุณภาพการขนส่งและเคสแจ้งสินค้าชำรุดที่เกี่ยวข้องกับงานขนส่ง
                  </p>
                </div>
              </div>
              <Link
                href="/damage-reports/new"
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0"
              >
                + แจ้งของเสีย
              </Link>
            </div>

            <div className="h-72 grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
              {/* Left Half: Timeliness Donut */}
              <div className="h-56 sm:h-full">
                {deliveryConditionDonut.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={deliveryConditionDonut}
                        cx="50%"
                        cy="48%"
                        innerRadius={48}
                        outerRadius={76}
                        paddingAngle={4}
                        dataKey="value"
                        nameKey="name"
                      >
                        {deliveryConditionDonut.map((entry, idx) => (
                          <Cell key={idx} fill={entry.fill} />
                        ))}
                      </Pie>
                      <RechartsTooltip content={<CustomChartTooltip />} />
                      <Legend
                        verticalAlign="bottom"
                        height={36}
                        wrapperStyle={{ fontSize: '11px' }}
                        iconType="circle"
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    ไม่มีข้อมูลงานขนส่งในเดือนนี้
                  </div>
                )}
              </div>

              {/* Right Half: Goods Damage Inspection Summary */}
              <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                <div
                  className={`p-3.5 rounded-xl border ${
                    kpis.damagedDeliveriesCount === 0
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-rose-50/70 border-rose-200'
                  }`}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    สรุปสภาพสินค้าจากการขนส่ง
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span
                      className={`text-sm font-extrabold ${
                        kpis.damagedDeliveriesCount === 0 ? 'text-emerald-800' : 'text-rose-800'
                      }`}
                    >
                      {kpis.damagedDeliveriesCount === 0
                        ? 'สินค้าปลอดภัย 100%'
                        : `พบเสียหาย ${kpis.damagedDeliveriesCount} งาน`}
                    </span>
                    <span className="text-xs font-bold text-slate-700">
                      สมบูรณ์ {kpis.intactDeliveriesCount}/{kpis.totalDeliveries}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-600 flex items-center justify-between">
                    <span>เคส Damage Report ขนส่ง</span>
                    <span className="text-slate-500">{transportDamageCases.length} เคส</span>
                  </div>
                  {transportDamageCases.length === 0 ? (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-500">
                      ไม่พบใบแจ้งสินค้าชำรุดของแผนกขนส่งในเดือนนี้
                    </div>
                  ) : (
                    transportDamageCases.slice(0, 3).map((dc) => (
                      <Link
                        key={dc.id}
                        href={`/damage-reports/${dc.id}`}
                        className="block p-2.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50/40 transition-colors text-[11px]"
                      >
                        <div className="flex items-center justify-between font-bold text-rose-700">
                          <span className="font-mono">{dc.caseNumber}</span>
                          <span>
                            {dc.damagedQuantity} {dc.unit}
                          </span>
                        </div>
                        <div className="text-slate-800 font-semibold truncate">{dc.itemName}</div>
                        <div className="text-slate-500 truncate">{dc.damageType}</div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>อัตราขนส่งสินค้าสภาพสมบูรณ์</span>
              <strong className="text-emerald-700 font-bold">{kpis.intactRatePct}%</strong>
            </div>
          </div>
        </div>

        {/* ================================================================ */}
        {/* ROW 4: FULL-WIDTH SYMMETRICAL DELIVERY TABLE + DELAY/DAMAGE EDIT */}
        {/* ================================================================ */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Truck className="w-4 h-4 text-orange-600" />
                <span>ทะเบียนงานขนส่งประจำเดือน &amp; บันทึกสาเหตุล่าช้า / สินค้าเสียหาย</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                กดปุ่ม &ldquo;ระบุสาเหตุ / สินค้า&rdquo; ท้ายแถวเพื่อบันทึกสาเหตุที่ส่งไม่ทันเวลาหรือรายงานความเสียหายของสินค้า
              </p>
            </div>

            <button
              type="button"
              onClick={handleExportExcel}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors self-start sm:self-auto cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export รายการเดือนนี้ (.xlsx)</span>
            </button>
          </div>

          {/* Filter Sub-bar */}
          <div className="px-5 py-3.5 bg-slate-50/60 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `ทั้งหมด (${deliveries.length})` },
                  { id: 'ON_TIME', label: `ส่งทันเวลา (${kpis.onTimeCount})` },
                  { id: 'LATE', label: `ส่งไม่ทันเวลา (${kpis.lateTotalCount})` },
                  {
                    id: 'LATE_NO_REASON',
                    label: `ล่าช้า-รอระบุสาเหตุ (${kpis.lateMissingReasonCount})`,
                  },
                  { id: 'DAMAGED', label: `สินค้าเสียหาย (${kpis.damagedDeliveriesCount})` },
                  { id: 'PENDING', label: `รอจัดส่งตามแผน (${kpis.pendingOnScheduleCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`h-8 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : tab.id === 'LATE_NO_REASON' && kpis.lateMissingReasonCount > 0
                        ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                        : 'bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative h-9 flex items-center w-full lg:w-72 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาเลข Job, ลูกค้า, คนขับ, สาเหตุ..."
                className="h-9 w-full pl-8 pr-7 text-xs border border-slate-200 rounded-xl bg-white outline-none focus:border-orange-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1080px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  <th className="px-4 py-3">เอกสาร / ทริป</th>
                  <th className="px-4 py-3 min-w-[200px]">ลูกค้า &amp; ปลายทาง</th>
                  <th className="px-3 py-3">คนขับ / ขนส่ง</th>
                  <th className="px-3 py-3">กำหนดส่ง / ส่งจริง</th>
                  <th className="px-3 py-3">ความตรงเวลา</th>
                  <th className="px-4 py-3 min-w-[210px]">สาเหตุจัดส่งล่าช้า</th>
                  <th className="px-3 py-3 min-w-[160px]">สินค้าเสียหายไหม</th>
                  <th className="px-4 py-3 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredDeliveries.length > 0 ? (
                  filteredDeliveries.map((item) => {
                    const srcMeta =
                      SOURCE_BADGE_META[item.sourceType] || SOURCE_BADGE_META.MANUAL;
                    const isLate =
                      item.timeliness === 'LATE_DELIVERED' || item.timeliness === 'LATE_PENDING';
                    const hasDelayReason = Boolean(item.delayCategory || item.delayReason);

                    return (
                      <tr
                        key={item.deliveryKey}
                        className={`transition-colors ${
                          item.hasDamage
                            ? 'bg-rose-50/25 hover:bg-rose-50/50'
                            : isLate && !hasDelayReason
                              ? 'bg-amber-50/30 hover:bg-amber-50/60'
                              : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {/* Doc & Trip */}
                        <td className="px-4 py-3.5 align-top whitespace-nowrap space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[10px] font-extrabold ${srcMeta.badge}`}
                          >
                            {srcMeta.short}
                          </span>
                          <div className="font-mono font-extrabold text-slate-900">
                            {item.referenceNumber}
                          </div>
                          {item.tripId && item.tripNumber && (
                            <Link
                              href={`/logistics/trips/${item.tripId}`}
                              className="text-[11px] font-mono font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1"
                            >
                              <Truck className="w-3 h-3" />
                              {item.tripNumber}
                            </Link>
                          )}
                        </td>

                        {/* Customer & Destination */}
                        <td className="px-4 py-3.5 align-top space-y-1">
                          <div className="font-bold text-slate-900">{item.customerName}</div>
                          {item.destination && item.destination !== '-' && (
                            <div className="text-[11px] text-slate-500 flex items-start gap-1 line-clamp-2">
                              <MapPin className="w-3 h-3 text-rose-500 shrink-0 mt-0.5" />
                              <span>{item.destination}</span>
                            </div>
                          )}
                          <div className="text-[11px] text-slate-400 line-clamp-1">
                            {item.itemSummary}
                          </div>
                        </td>

                        {/* Driver / Carrier */}
                        <td className="px-3 py-3.5 align-top whitespace-nowrap">
                          <div className="font-semibold text-slate-800">{item.driverOrCarrier}</div>
                          {item.vehiclePlate && (
                            <span className="inline-block mt-0.5 font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {item.vehiclePlate}
                            </span>
                          )}
                        </td>

                        {/* Dates */}
                        <td className="px-3 py-3.5 align-top whitespace-nowrap space-y-0.5">
                          <div className="text-[11px] text-slate-500">
                            นัดส่ง:{' '}
                            <strong className="text-slate-800">
                              {formatThaiDateSlash(item.targetDate)}
                            </strong>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            ส่งจริง:{' '}
                            <strong
                              className={
                                item.deliveredAt ? 'text-emerald-700' : 'text-slate-400 font-normal'
                              }
                            >
                              {item.deliveredAt
                                ? formatThaiDateSlash(item.deliveredAt)
                                : 'ยังไม่ส่งมอบ'}
                            </strong>
                          </div>
                        </td>

                        {/* Timeliness Badge */}
                        <td className="px-3 py-3.5 align-top whitespace-nowrap">
                          {item.timeliness === 'ON_TIME' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              ส่งทันเวลา
                            </span>
                          )}
                          {item.timeliness === 'LATE_DELIVERED' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <Clock className="w-3 h-3" />
                              ส่งช้า {item.daysLate > 0 ? `${item.daysLate} วัน` : ''}
                            </span>
                          )}
                          {item.timeliness === 'LATE_PENDING' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-rose-700 border border-rose-300">
                              <AlertTriangle className="w-3 h-3" />
                              ค้างส่งเกินนัด {item.daysLate > 0 ? `${item.daysLate} วัน` : ''}
                            </span>
                          )}
                          {item.timeliness === 'PENDING' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              <Truck className="w-3 h-3" />
                              รอจัดส่งตามแผน
                            </span>
                          )}
                        </td>

                        {/* Delay Reason */}
                        <td className="px-4 py-3.5 align-top">
                          {hasDelayReason ? (
                            <div className="space-y-1">
                              {item.delayCategory && (
                                <span className="inline-block px-2 py-0.5 rounded-md bg-amber-100/80 text-amber-900 border border-amber-200 text-[10.5px] font-bold">
                                  {getDelayCategoryLabel(item.delayCategory)}
                                </span>
                              )}
                              {item.delayReason && (
                                <p className="text-[11px] text-slate-700 leading-snug">
                                  {item.delayReason}
                                </p>
                              )}
                            </div>
                          ) : isLate ? (
                            data.canEditRemarks ? (
                              <button
                                type="button"
                                onClick={() => setEditingItem(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                <span>+ ระบุสาเหตุล่าช้า</span>
                              </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-rose-500">
                                ยังไม่ระบุสาเหตุ
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400 text-[11px]">-</span>
                          )}
                        </td>

                        {/* Goods Damage Check */}
                        <td className="px-3 py-3.5 align-top">
                          {item.hasDamage ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[10.5px] font-extrabold">
                                <PackageX className="w-3 h-3" />
                                {item.damageType || 'พบสินค้าเสียหาย'}
                              </span>
                              {item.damageNote && (
                                <p className="text-[11px] text-rose-700 leading-snug">
                                  {item.damageNote}
                                </p>
                              )}
                              {item.damageReportCaseNo && (
                                <span className="block font-mono text-[10px] font-bold text-slate-600">
                                  เคส: {item.damageReportCaseNo}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                              ไม่เสียหาย
                            </span>
                          )}
                        </td>

                        {/* Action */}
                        <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                          {data.canEditRemarks && (
                            <button
                              type="button"
                              onClick={() => setEditingItem(item)}
                              className="h-8 px-3 rounded-xl border border-slate-200 bg-white hover:bg-orange-50 hover:border-orange-300 hover:text-orange-700 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>ระบุสาเหตุ / สินค้า</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-xs text-slate-400">
                      ไม่พบรายการขนส่งในเดือนนี้ตามเงื่อนไขที่กรอง
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Symmetrical Table Footer */}
          <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              แสดง <strong className="text-slate-800">{filteredDeliveries.length}</strong> จากทั้งหมด{' '}
              {deliveries.length} งานขนส่งในเดือน {data.monthLabelTh}
            </span>
            <span>
              ทันเวลา <strong className="text-emerald-700">{kpis.onTimeCount}</strong> · ไม่ทันเวลา{' '}
              <strong className="text-rose-600">{kpis.lateTotalCount}</strong> · เสียหาย{' '}
              <strong className="text-amber-700">{kpis.damagedDeliveriesCount}</strong>
            </span>
          </div>
        </div>
      </main>

      {editingItem && (
        <DeliveryRemarkModal
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSaved={() => fetchMonthData(selectedYearCe, selectedMonth)}
        />
      )}
    </div>
  );
}
