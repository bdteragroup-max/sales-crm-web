"use client";

import React, { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Swal from "sweetalert2";
import * as XLSX from "xlsx";
import {
  FileCheck2,
  Search,
  FileText,
  CheckCircle2,
  Clock,
  Printer,
  Edit2,
  X,
  Plus,
  Trash2,
  RotateCcw,
  Download,
  List,
  LayoutGrid,
  Building2,
  User,
  Calendar,
  Check,
  Copy,
  Eye,
  ArrowUpDown,
  Wrench,
  GraduationCap,
  Hammer,
  HelpCircle,
  MapPin,
  Phone,
  FileSignature,
  SlidersHorizontal,
  ChevronDown,
  Camera,
} from "lucide-react";
import { deleteRepairDelivery } from "@/app/actions/repairDeliveries";
import SignaturePadModal from "./SignaturePadModal";
import MobileSafeSelect from "@/app/components/MobileSafeSelect";

interface RepairDeliveryItem {
  id: string;
  deliveryNumber: string;
  note?: string | null;
  comments?: string | null;
  photosBefore?: any;
  photosAfter?: any;
  createdAt: string | Date;
  updatedAt: string | Date;
  address?: string | null;
  company?: string | null;
  customer?: string | null;
  customerPosition?: string | null;
  deliveryDate?: string | Date | null;
  jobId?: string | null;
  jobName?: string | null;
  nameReceiver?: string | null;
  nameSender?: string | null;
  pdfUrl?: string | null;
  quotationNo?: string | null;
  sender?: string | null;
  senderPhone?: string | null;
  sigReceiverUrl?: string | null;
  sigSenderUrl?: string | null;
  siteAddress?: string | null;
  technician?: string | null;
  technicianPhone?: string | null;
  workInspect: boolean;
  workInstall: boolean;
  workOther?: string | null;
  workRepair: boolean;
  workTraining: boolean;
  status: string;
  workInspectDetails?: string | null;
  workInstallDetails?: string | null;
  workRepairDetails?: string | null;
  workTrainingDetails?: string | null;
  internalCompany?: string | null;
  salesAckStatus?: string | null;
  salesAckAt?: string | Date | null;
  salesAckByName?: string | null;
  accountingStatus?: string | null;
  accountingAckAt?: string | Date | null;
  accountingAckByName?: string | null;
  accountingInvoiceNo?: string | null;
  accountingNote?: string | null;
  job?: {
    id: string;
    jobNumber?: string | null;
    customerName?: string | null;
    companyCode?: string | null;
    sellerName?: string | null;
  } | null;
}

interface Props {
  initialDeliveries: RepairDeliveryItem[];
  currentUser: any;
}

export default function RepairDeliveriesClientPage({
  initialDeliveries,
  currentUser,
}: Props) {
  const router = useRouter();
  const [deliveries, setDeliveries] = useState<RepairDeliveryItem[]>(
    initialDeliveries || []
  );

  // Filter & Search States
  const [searchTerm, setSearchTerm] = useState("");
  const [statusTab, setStatusTab] = useState<"ALL" | "Draft" | "Completed">("ALL");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [datePeriod, setDatePeriod] = useState("ALL");

  // Sort State
  const [sortField, setSortField] = useState<
    "deliveryDate" | "deliveryNumber" | "customer" | "status"
  >("deliveryDate");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");

  // View Mode: Table vs Grid
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");

  // Drawer (Quick View)
  const [drawerItem, setDrawerItem] = useState<RepairDeliveryItem | null>(null);

  // Signature Pad Modal
  const [signingItem, setSigningItem] = useState<RepairDeliveryItem | null>(null);

  // Copy to clipboard indicator
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Mobile collapsible filter state
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const normalizePhotos = (val: any): string[] => {
    if (!val) return [];
    if (Array.isArray(val)) {
      return val
        .map((v: any) => (typeof v === "string" ? v : v?.url || ""))
        .filter(Boolean);
    }
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) {
          return parsed
            .map((v: any) => (typeof v === "string" ? v : v?.url || ""))
            .filter(Boolean);
        }
      } catch {
        return [val];
      }
    }
    return [];
  };

  // Unique list of internal companies for filter
  const uniqueCompanies = useMemo(() => {
    const set = new Set<string>();
    deliveries.forEach((d) => {
      if (d.internalCompany) set.add(d.internalCompany);
    });
    return Array.from(set).sort();
  }, [deliveries]);

  // KPI Calculations
  const totalCount = deliveries.length;
  const draftCount = useMemo(
    () => deliveries.filter((d) => d.status === "Draft").length,
    [deliveries]
  );
  const completedCount = useMemo(
    () => deliveries.filter((d) => d.status === "Completed").length,
    [deliveries]
  );

  const thisMonthCount = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    return deliveries.filter((d) => {
      const targetDate = d.deliveryDate ? new Date(d.deliveryDate) : new Date(d.createdAt);
      return (
        targetDate.getFullYear() === curYear && targetDate.getMonth() === curMonth
      );
    }).length;
  }, [deliveries]);

  // Copy Handler
  const handleCopy = (text: string, id: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // Filter Logic
  const filteredData = useMemo(() => {
    return deliveries.filter((item) => {
      // 1. Status Filter
      if (statusTab !== "ALL" && item.status !== statusTab) {
        return false;
      }

      // 2. Company Filter
      if (companyFilter !== "ALL" && item.internalCompany !== companyFilter) {
        return false;
      }

      // 3. Date Period Filter
      if (datePeriod !== "ALL") {
        const itemDate = item.deliveryDate ? new Date(item.deliveryDate) : new Date(item.createdAt);
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();

        if (datePeriod === "THIS_MONTH") {
          if (
            itemDate.getFullYear() !== currentYear ||
            itemDate.getMonth() !== currentMonth
          )
            return false;
        } else if (datePeriod === "LAST_MONTH") {
          const lastMonthDate = new Date(currentYear, currentMonth - 1, 1);
          if (
            itemDate.getFullYear() !== lastMonthDate.getFullYear() ||
            itemDate.getMonth() !== lastMonthDate.getMonth()
          )
            return false;
        } else if (datePeriod === "THIS_YEAR") {
          if (itemDate.getFullYear() !== currentYear) return false;
        }
      }

      // 4. Universal Search
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const match =
          (item.deliveryNumber || "").toLowerCase().includes(term) ||
          (item.customer || "").toLowerCase().includes(term) ||
          (item.company || "").toLowerCase().includes(term) ||
          (item.jobName || "").toLowerCase().includes(term) ||
          (item.job?.jobNumber || "").toLowerCase().includes(term) ||
          (item.nameReceiver || "").toLowerCase().includes(term) ||
          (item.technician || "").toLowerCase().includes(term) ||
          (item.quotationNo || "").toLowerCase().includes(term);

        if (!match) return false;
      }

      return true;
    });
  }, [deliveries, statusTab, companyFilter, datePeriod, searchTerm]);

  // Sort Logic
  const sortedData = useMemo(() => {
    return [...filteredData].sort((a, b) => {
      let valA: any = a[sortField];
      let valB: any = b[sortField];

      if (sortField === "deliveryDate") {
        valA = a.deliveryDate
          ? new Date(a.deliveryDate).getTime()
          : new Date(a.createdAt).getTime();
        valB = b.deliveryDate
          ? new Date(b.deliveryDate).getTime()
          : new Date(b.createdAt).getTime();
      } else {
        valA = (valA || "").toString().toLowerCase();
        valB = (valB || "").toString().toLowerCase();
      }

      if (valA < valB) return sortDirection === "asc" ? -1 : 1;
      if (valA > valB) return sortDirection === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredData, sortField, sortDirection]);

  // Toggle Sort Header
  const handleSort = (
    field: "deliveryDate" | "deliveryNumber" | "customer" | "status"
  ) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("desc");
    }
  };

  // Reset all filters
  const handleClearFilters = () => {
    setSearchTerm("");
    setStatusTab("ALL");
    setCompanyFilter("ALL");
    setDatePeriod("ALL");
  };

  const hasActiveFilters =
    Boolean(searchTerm) ||
    statusTab !== "ALL" ||
    companyFilter !== "ALL" ||
    datePeriod !== "ALL";

  // Excel Export Handler
  const handleExportExcel = () => {
    if (sortedData.length === 0) {
      Swal.fire({
        icon: "info",
        title: "ไม่มีข้อมูลสำหรับส่งออก",
        text: "ไม่พบรายการใบส่งมอบงานตามเงื่อนไขที่เลือก",
        confirmButtonColor: "#ff2301",
      });
      return;
    }

    const exportRows = sortedData.map((item, index) => {
      const works = [
        item.workInspect ? "ตรวจเช็ค" : null,
        item.workInstall ? "ติดตั้ง" : null,
        item.workRepair ? "งานซ่อม" : null,
        item.workTraining ? "อบรม" : null,
        item.workOther ? `อื่นๆ (${item.workOther})` : null,
      ]
        .filter(Boolean)
        .join(", ");

      return {
        ลำดับ: index + 1,
        เลขที่ใบส่งมอบ: item.deliveryNumber || "-",
        เลขที่งานSales: item.job?.jobNumber || "-",
        ลูกค้า: item.customer || "-",
        บริษัทลูกค้า: item.company || "-",
        สังกัดบริษัท: item.internalCompany || "-",
        ชื่องาน: item.jobName || "-",
        ประเภทงานบริการ: works || "-",
        วันที่ส่งมอบ: item.deliveryDate
          ? new Date(item.deliveryDate).toLocaleDateString("th-TH")
          : new Date(item.createdAt).toLocaleDateString("th-TH"),
        ผู้รับมอบ: item.nameReceiver || "-",
        ตำแหน่งผู้รับมอบ: item.customerPosition || "-",
        ช่างเทคนิค: item.technician || "-",
        สถานะ: item.status === "Completed" ? "ส่งมอบแล้ว" : "ร่าง / รอส่งมอบ",
        หมายเหตุ: item.note || "-",
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "ใบส่งมอบงาน");

    const dateStr = new Date().toISOString().split("T")[0];
    XLSX.writeFile(workbook, `ใบส่งมอบงาน_${dateStr}.xlsx`);
  };

  // Delete Handler with SweetAlert2
  const handleDelete = async (id: string, deliveryNumber: string) => {
    const confirm = await Swal.fire({
      title: "ยืนยันการลบใบส่งมอบงาน?",
      text: `คุณต้องการลบเอกสารเลขที่ ${deliveryNumber || id} ใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#ff2301",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "ลบเอกสาร",
      cancelButtonText: "ยกเลิก",
    });

    if (confirm.isConfirmed) {
      const res = await deleteRepairDelivery(id);
      if (res.success) {
        setDeliveries((prev) => prev.filter((d) => d.id !== id));
        Swal.fire({
          icon: "success",
          title: "ลบสำเร็จ",
          text: "ลบใบส่งมอบงานเรียบร้อยแล้ว",
          timer: 1500,
          showConfirmButton: false,
        });
      } else {
        Swal.fire({
          icon: "error",
          title: "เกิดข้อผิดพลาด",
          text: res.error || "ไม่สามารถลบเอกสารได้",
          confirmButtonColor: "#ff2301",
        });
      }
    }
  };

  return (
    <div className="space-y-4 sm:space-y-8">
      {/* ── Top Header Card (Symmetrical & Modern Red/White/Gray) ── */}
      <div className="bg-white border border-gray-200/90 rounded-2xl sm:rounded-3xl p-4 sm:p-7 shadow-sm transition-all relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 sm:gap-6">
          {/* Left: Red Squircle Badge + Title + Subtitle */}
          <div className="flex items-center gap-3.5 sm:gap-5">
            <div className="relative group shrink-0">
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-[#ff2301] to-[#d81900] flex items-center justify-center text-white shadow-lg shadow-red-500/25 transition-transform duration-300 group-hover:scale-105">
                <FileCheck2 className="w-5 h-5 sm:w-7 sm:h-7" />
              </div>
              <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white flex items-center justify-center border-2 border-white shadow-sm">
                <span className="w-2 h-2 rounded-full bg-[#ff2301] animate-ping" />
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <h1 className="text-xl sm:text-3xl font-black text-gray-900 tracking-tight">
                  ใบส่งมอบงาน
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 bg-red-50 text-[#ff2301] border border-red-200/80 rounded-full text-[11px] sm:text-xs font-bold tracking-wide">
                  {totalCount} รายการ
                </span>
              </div>

              <p className="text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider mt-0.5 sm:mt-1 flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="hidden sm:inline">REPAIR DELIVERIES & SERVICE REPORTS</span>
                <span className="text-gray-300 hidden sm:inline">•</span>
                <span className="text-gray-500 sm:text-gray-400 font-normal normal-case">
                  ระบบบันทึกและติดตามการส่งมอบงานบริการ
                </span>
              </p>
            </div>
          </div>

          {/* Right: Mobile-First & Desktop Action Cluster */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 shrink-0 w-full md:w-auto justify-end">
            {/* Primary CTA Button (First & Full-width on Mobile, Last on Desktop) */}
            <Link
              href="/repair-deliveries/new"
              className="sm:order-last inline-flex items-center justify-center gap-2 px-5 h-11 sm:h-10 rounded-xl bg-gradient-to-r from-[#ff2301] to-[#e01f01] hover:from-[#e01f01] hover:to-[#c81900] text-white font-bold text-sm tracking-wide shadow-md shadow-red-500/25 hover:shadow-lg hover:shadow-red-500/35 transition-all active:scale-95 shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>สร้างใบส่งมอบงาน</span>
            </Link>

            <div className="flex items-center gap-2 sm:gap-2.5">
              {/* Refresh Button */}
              <button
                type="button"
                onClick={() => router.refresh()}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 transition-all shadow-sm active:scale-95 shrink-0"
                title="รีเฟรชข้อมูลล่าสุด"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              {/* Export to Excel */}
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-10 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 hover:text-gray-900 transition-all shadow-sm active:scale-95 shrink-0 whitespace-nowrap"
                title="ส่งออก Excel"
              >
                <Download className="w-4 h-4 text-gray-500" />
                <span className="hidden sm:inline">ส่งออก Excel</span>
                <span className="sm:hidden">Excel</span>
              </button>

              {/* View Mode Toggle (Desktop/Tablet Only - Mobile uses dedicated Card View) */}
              <div className="hidden md:inline-flex items-center p-1 h-10 bg-gray-100 rounded-xl border border-gray-200/80 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`p-1.5 rounded-lg transition-all ${
                    viewMode === "table"
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-500 hover:text-gray-900"
                  }`}
                  title="มุมมองตาราง"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={`p-1.5 rounded-lg transition-all ${
                    viewMode === "grid"
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-500 hover:text-gray-900"
                  }`}
                  title="มุมมองการ์ด"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>

              {/* Link to Sales Delivery Acknowledgement Page */}
              <Link
                href="/sales/delivery-acknowledgements"
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 h-10 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 transition-all shadow-sm whitespace-nowrap min-w-0"
                title="เปิดหน้าใบส่งมอบงานที่เซ็นแล้วสำหรับเซลล์รับทราบ"
              >
                <FileSignature className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="hidden sm:inline">หน้าเซลล์รับทราบใบส่งมอบ</span>
                <span className="sm:hidden truncate">รายการที่เซ็นแล้ว</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* ── KPI Summary Strip (4 Symmetrical Interactive Cards) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-6">
        {/* Card 1: Total Deliveries */}
        <div
          onClick={() => setStatusTab("ALL")}
          className={`cursor-pointer rounded-2xl p-3.5 sm:p-5 border transition-all duration-200 shadow-sm hover:shadow-md active:scale-[0.98] ${
            statusTab === "ALL"
              ? "bg-gray-900 text-white border-gray-900 ring-2 ring-gray-900/20"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <div className="flex items-center justify-between mb-2 sm:mb-3">
            <span
              className={`text-[11px] sm:text-xs font-bold uppercase tracking-wider ${
                statusTab === "ALL" ? "text-gray-300" : "text-gray-500"
              }`}
            >
              เอกสารทั้งหมด
            </span>
            <div
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${
                statusTab === "ALL"
                  ? "bg-gray-800 text-white"
                  : "bg-gray-100 text-gray-700"
              }`}
            >
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black tracking-tight">
            {totalCount}
          </div>
          <div
            className={`text-[11px] sm:text-xs mt-1 sm:mt-1.5 font-medium line-clamp-1 ${
              statusTab === "ALL" ? "text-gray-400" : "text-gray-400"
            }`}
          >
            รายการส่งมอบงานทั้งหมดในระบบ
          </div>
          <div className="w-full bg-gray-200/50 h-1.5 rounded-full mt-2 sm:mt-3 overflow-hidden">
            <div className="bg-[#ff2301] h-full w-full rounded-full" />
          </div>
        </div>

        {/* Card 2: Draft / Pending Deliveries */}
        <div
          onClick={() => setStatusTab("Draft")}
          className={`cursor-pointer rounded-2xl p-3.5 sm:p-5 border transition-all duration-200 shadow-sm hover:shadow-md active:scale-[0.98] ${
            statusTab === "Draft"
              ? "bg-red-50 text-red-950 border-red-300 ring-2 ring-red-500/20"
              : "bg-white text-gray-800 border-gray-200 hover:border-red-200"
          }`}
        >
          <div className="flex items-center justify-between mb-2 sm:mb-3">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-red-700">
              ร่าง / รอส่งมอบ
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-red-100 text-[#ff2301] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black tracking-tight text-[#ff2301]">
            {draftCount}
          </div>
          <div className="text-[11px] sm:text-xs mt-1 sm:mt-1.5 font-medium text-red-600/80 line-clamp-1">
            {totalCount > 0 ? Math.round((draftCount / totalCount) * 100) : 0}% ของรายการทั้งหมด
          </div>
          <div className="w-full bg-red-100 h-1.5 rounded-full mt-2 sm:mt-3 overflow-hidden">
            <div
              className="bg-[#ff2301] h-full rounded-full transition-all duration-300"
              style={{
                width: `${totalCount > 0 ? (draftCount / totalCount) * 100 : 0}%`,
              }}
            />
          </div>
        </div>

        {/* Card 3: Completed Deliveries */}
        <div
          onClick={() => setStatusTab("Completed")}
          className={`cursor-pointer rounded-2xl p-3.5 sm:p-5 border transition-all duration-200 shadow-sm hover:shadow-md active:scale-[0.98] ${
            statusTab === "Completed"
              ? "bg-gray-100 text-gray-900 border-gray-400 ring-2 ring-gray-900/10"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <div className="flex items-center justify-between mb-2 sm:mb-3">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-gray-600">
              ส่งมอบเรียบร้อย
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gray-100 text-gray-800 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black tracking-tight text-gray-900">
            {completedCount}
          </div>
          <div className="text-[11px] sm:text-xs mt-1 sm:mt-1.5 font-medium text-gray-500 line-clamp-1">
            {totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}% ปิดงานส่งมอบแล้ว
          </div>
          <div className="w-full bg-gray-200 h-1.5 rounded-full mt-2 sm:mt-3 overflow-hidden">
            <div
              className="bg-gray-800 h-full rounded-full transition-all duration-300"
              style={{
                width: `${totalCount > 0 ? (completedCount / totalCount) * 100 : 0}%`,
              }}
            />
          </div>
        </div>

        {/* Card 4: Delivered This Month */}
        <div
          onClick={() => setDatePeriod(datePeriod === "THIS_MONTH" ? "ALL" : "THIS_MONTH")}
          className={`cursor-pointer rounded-2xl p-3.5 sm:p-5 border transition-all duration-200 shadow-sm hover:shadow-md active:scale-[0.98] ${
            datePeriod === "THIS_MONTH"
              ? "bg-red-50 text-red-950 border-red-300 ring-2 ring-red-500/20"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <div className="flex items-center justify-between mb-2 sm:mb-3">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-gray-500">
              ส่งมอบเดือนนี้
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-3xl font-black tracking-tight text-gray-900">
            {thisMonthCount}{" "}
            <span className="text-xs sm:text-sm font-semibold text-gray-400">ใบ</span>
          </div>
          <div className="text-[11px] sm:text-xs mt-1 sm:mt-1.5 font-medium text-gray-400 line-clamp-1">
            งานที่ส่งมอบในเดือนปัจจุบัน
          </div>
          <div className="w-full bg-gray-100 h-1.5 rounded-full mt-2 sm:mt-3 overflow-hidden">
            <div
              className="bg-gray-800 h-full rounded-full transition-all duration-300"
              style={{
                width: `${totalCount > 0 ? Math.min(100, (thisMonthCount / totalCount) * 100) : 0}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* ── Symmetrical Toolbar (Status Tabs + Filter Dropdowns + Search) ── */}
      <div className="bg-white border border-gray-200 rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 shadow-sm space-y-3 sm:space-y-4">
        {/* Row 1: Status Tabs & Quick Counters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 pb-3 sm:pb-4 border-b border-gray-100">
          <div className="flex items-center gap-2 overflow-x-auto flex-nowrap pb-1 sm:pb-0 [&::-webkit-scrollbar]:hidden">
            {[
              { id: "ALL", label: "ทั้งหมด", count: totalCount },
              {
                id: "Draft",
                label: "ร่าง / รอส่งมอบ",
                count: draftCount,
                dot: "bg-[#ff2301]",
              },
              {
                id: "Completed",
                label: "ส่งมอบแล้ว",
                count: completedCount,
                dot: "bg-gray-800",
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id as any)}
                className={`inline-flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold border transition-all shrink-0 whitespace-nowrap ${
                  statusTab === tab.id
                    ? "bg-gray-900 text-white border-gray-900 shadow-sm"
                    : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                {tab.dot && <span className={`w-2 h-2 rounded-full ${tab.dot}`} />}
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    statusTab === tab.id
                      ? "bg-gray-800 text-white"
                      : "bg-white text-gray-600 border border-gray-200"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#ff2301] hover:underline self-start sm:self-auto"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ล้างตัวกรองทั้งหมด</span>
            </button>
          )}
        </div>

        {/* Row 2: Search Input & Multi-Drop Filters (12 Columns Grid) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 sm:gap-3.5">
          {/* Universal Search + Mobile Filter Toggle (md:col-span-5) */}
          <div className="md:col-span-5 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                placeholder="ค้นหาเลขที่ส่งมอบ, ลูกค้า, ชื่องาน..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full text-base sm:text-sm bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-9 py-2.5 focus:bg-white focus:outline-none focus:ring-4 focus:ring-red-500/10 focus:border-[#ff2301] transition-all text-gray-900 placeholder:text-gray-400"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Mobile Filter Drawer Toggle */}
            <button
              type="button"
              onClick={() => setShowMobileFilters((prev) => !prev)}
              className={`md:hidden inline-flex items-center justify-center gap-1.5 px-3 h-11 rounded-xl border text-xs font-bold transition-all shrink-0 ${
                showMobileFilters || companyFilter !== "ALL" || datePeriod !== "ALL"
                  ? "bg-red-50 text-[#ff2301] border-red-200"
                  : "bg-gray-50 text-gray-700 border-gray-200"
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>ตัวกรอง</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showMobileFilters ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {/* Internal Company Filter (md:col-span-3) */}
          <div className={`${showMobileFilters ? "block" : "hidden"} md:block md:col-span-3`}>
            <MobileSafeSelect
              size="sm"
              value={companyFilter}
              onChange={(val) => setCompanyFilter(val)}
              options={[
                {
                  value: "ALL",
                  label: `สังกัดบริษัททั้งหมด (${uniqueCompanies.length} บริษัท)`,
                },
                ...uniqueCompanies.map((c) => ({
                  value: c,
                  label: c,
                })),
              ]}
            />
          </div>

          {/* Date Period Filter (md:col-span-2) */}
          <div className={`${showMobileFilters ? "block" : "hidden"} md:block md:col-span-2`}>
            <MobileSafeSelect
              size="sm"
              value={datePeriod}
              onChange={(val) => setDatePeriod(val)}
              options={[
                { value: "ALL", label: "ช่วงเวลาทั้งหมด" },
                { value: "THIS_MONTH", label: "ส่งมอบเดือนนี้" },
                { value: "LAST_MONTH", label: "ส่งมอบเดือนก่อน" },
                { value: "THIS_YEAR", label: "ส่งมอบปีนี้" },
              ]}
            />
          </div>

          {/* Sort By (md:col-span-2) */}
          <div className={`${showMobileFilters ? "block" : "hidden"} md:block md:col-span-2`}>
            <MobileSafeSelect
              size="sm"
              value={`${sortField}-${sortDirection}`}
              onChange={(val) => {
                const [f, d] = val.split("-") as any;
                setSortField(f);
                setSortDirection(d);
              }}
              options={[
                { value: "deliveryDate-desc", label: "วันที่ล่าสุดก่อน" },
                { value: "deliveryDate-asc", label: "วันที่เก่าสุดก่อน" },
                { value: "deliveryNumber-asc", label: "เลขที่เอกสาร A-Z" },
                { value: "customer-asc", label: "ลูกค้า A-Z" },
              ]}
            />
          </div>
        </div>
      </div>

      {/* ── Dedicated Mobile Card List (< md) ── */}
      <div className="md:hidden space-y-3">
        {sortedData.length > 0 ? (
          <>
            {sortedData.map((item) => {
              const workBadges = [
                item.workInspect
                  ? { label: "ตรวจเช็ค", color: "bg-blue-50 text-blue-700 border-blue-200" }
                  : null,
                item.workInstall
                  ? { label: "ติดตั้ง", color: "bg-emerald-50 text-emerald-700 border-emerald-200" }
                  : null,
                item.workRepair
                  ? { label: "งานซ่อม", color: "bg-red-50 text-[#ff2301] border-red-200" }
                  : null,
                item.workTraining
                  ? { label: "อบรม", color: "bg-purple-50 text-purple-700 border-purple-200" }
                  : null,
                item.workOther
                  ? { label: "อื่นๆ", color: "bg-gray-100 text-gray-700 border-gray-200" }
                  : null,
              ].filter(Boolean);

              const bothSigned = Boolean(item.sigReceiverUrl && item.sigSenderUrl);
              const anySigned = Boolean(item.sigReceiverUrl || item.sigSenderUrl);

              return (
                <div
                  key={`mobile-${item.id}`}
                  className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-sm space-y-3"
                >
                  {/* Row 1: Delivery Number + Date + Primary Status */}
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-gray-100">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleCopy(item.deliveryNumber, item.id)}
                          className="font-mono font-black text-gray-900 active:text-[#ff2301] text-sm inline-flex items-center gap-1"
                        >
                          <span>{item.deliveryNumber}</span>
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-[#ff2301]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-gray-400" />
                          )}
                        </button>

                        {item.internalCompany && (
                          <span className="px-2 py-0.5 bg-red-50 text-[#ff2301] text-[10px] font-bold rounded-md border border-red-200/80">
                            {item.internalCompany}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] text-gray-500">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-gray-400" />
                          <span>
                            {item.deliveryDate
                              ? new Date(item.deliveryDate).toLocaleDateString("th-TH")
                              : item.createdAt
                              ? new Date(item.createdAt).toLocaleDateString("th-TH")
                              : "-"}
                          </span>
                        </span>

                        {item.job?.jobNumber ? (
                          <span className="font-mono px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-200 font-semibold">
                            Job: {item.job.jobNumber}
                          </span>
                        ) : item.quotationNo ? (
                          <span className="font-mono px-1.5 py-0.5 rounded bg-gray-50 text-gray-600 border border-gray-200">
                            QT: {item.quotationNo}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${
                        item.status === "Completed"
                          ? "bg-gray-900 text-white border-gray-900"
                          : "bg-red-50 text-[#ff2301] border-red-200"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          item.status === "Completed"
                            ? "bg-white"
                            : "bg-[#ff2301] animate-pulse"
                        }`}
                      />
                      <span>
                        {item.status === "Completed" ? "ส่งมอบแล้ว" : "รอส่งมอบ"}
                      </span>
                    </span>
                  </div>

                  {/* Workflow Badges Row (if signed / sales ack / accounting billed) */}
                  {(anySigned ||
                    item.salesAckStatus === "ACKNOWLEDGED" ||
                    item.accountingStatus === "BILLED") && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {anySigned && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                          <Check className="w-2.5 h-2.5" />
                          {bothSigned ? "เซ็นครบทั้ง 2 ฝ่าย" : "มีลายเซ็นบางส่วน"}
                        </span>
                      )}
                      {item.salesAckStatus === "ACKNOWLEDGED" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <Check className="w-2.5 h-2.5" />
                          เซลล์รับทราบแล้ว
                        </span>
                      )}
                      {item.accountingStatus === "BILLED" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          บัญชีวางบิลแล้ว
                          {item.accountingInvoiceNo
                            ? `: ${item.accountingInvoiceNo}`
                            : ""}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Customer & Job Details */}
                  <div
                    onClick={() => setDrawerItem(item)}
                    className="p-3 bg-gray-50/80 rounded-xl border border-gray-100 space-y-1.5 active:bg-gray-100 transition-colors cursor-pointer"
                  >
                    <div className="font-bold text-gray-900 text-sm flex items-start gap-1.5">
                      <Building2 className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                      <span className="leading-snug">
                        {item.customer || item.company || "-"}
                      </span>
                    </div>
                    {item.company &&
                      item.customer &&
                      item.company !== item.customer && (
                        <div className="text-xs text-gray-500 pl-5.5">
                          {item.company}
                        </div>
                      )}

                    {item.jobName && (
                      <div className="text-xs font-semibold text-gray-700 pt-1 border-t border-gray-200/60 line-clamp-2">
                        งาน: {item.jobName}
                      </div>
                    )}

                    {workBadges.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {workBadges.map((w: any, idx) => (
                          <span
                            key={idx}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${w.color}`}
                          >
                            {w.label}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1.5 text-[11px] text-gray-500">
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="w-3 h-3 text-gray-400 shrink-0" />
                        <span className="truncate">
                          ผู้รับ: <strong className="text-gray-800">{item.nameReceiver || "—"}</strong>
                        </span>
                      </span>
                      {(item.technician || item.sender) && (
                        <span className="truncate text-right">
                          ช่าง: <strong className="text-gray-700">{item.technician || item.sender}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Touch-Friendly Action Buttons Row */}
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSigningItem(item)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                        bothSigned
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                          : "bg-gradient-to-r from-[#ff2301] to-[#e01f01] text-white shadow-sm shadow-red-500/20"
                      }`}
                    >
                      <FileSignature className="w-4 h-4 shrink-0" />
                      <span>{bothSigned ? "ดู/แก้ลายเซ็น" : "เซ็นส่งมอบ"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDrawerItem(item)}
                      className="inline-flex items-center justify-center gap-1 h-10 px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 active:scale-95 transition-all"
                      title="ดูรายละเอียด"
                    >
                      <Eye className="w-4 h-4 text-gray-500" />
                      <span>ดู</span>
                    </button>

                    <Link
                      href={`/repair-deliveries/${item.id}/pdf`}
                      className="inline-flex items-center justify-center gap-1 h-10 px-3 rounded-xl border border-gray-200 bg-white hover:bg-red-50 text-xs font-bold text-gray-700 hover:text-[#ff2301] active:scale-95 transition-all"
                      title="เปิดใบส่งมอบ PDF"
                    >
                      <Printer className="w-4 h-4 text-gray-500" />
                      <span>PDF</span>
                    </Link>

                    <Link
                      href={`/repair-deliveries/${item.id}/edit`}
                      className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 active:scale-95 transition-all shrink-0"
                      title="แก้ไขเอกสาร"
                    >
                      <Edit2 className="w-4 h-4" />
                    </Link>

                    <button
                      type="button"
                      onClick={() => handleDelete(item.id, item.deliveryNumber)}
                      className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-gray-200 bg-white hover:bg-red-50 text-gray-400 hover:text-red-600 active:scale-95 transition-all shrink-0"
                      title="ลบเอกสาร"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="py-3 px-4 bg-white border border-gray-200/80 rounded-2xl flex items-center justify-between text-xs text-gray-500">
              <span>
                แสดง <strong className="text-gray-900">{sortedData.length}</strong> จาก{" "}
                {totalCount} รายการ
              </span>
              <span className="text-[11px] text-gray-400">
                แตะการ์ดเพื่อดูรายละเอียด
              </span>
            </div>
          </>
        ) : (
          <div className="py-14 px-4 text-center bg-white border border-gray-200 rounded-2xl space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center text-gray-400 mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-gray-600">
              {hasActiveFilters
                ? "ไม่พบข้อมูลที่ตรงกับตัวกรอง"
                : "ยังไม่มีรายการใบส่งมอบงานในระบบ"}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="text-xs font-semibold text-[#ff2301] hover:underline"
              >
                ล้างตัวกรองทั้งหมด
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Desktop Content View (Table or Grid, >= md) ── */}
      <div className="hidden md:block">
      {viewMode === "table" ? (
        /* ──── Symmetrical Table View ──── */
        <div className="bg-white border border-gray-200/90 rounded-3xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="text-xs text-gray-500 uppercase bg-gray-50/90 border-b border-gray-200 sticky top-0 z-10 font-bold select-none">
                <tr>
                  <th
                    onClick={() => handleSort("deliveryDate")}
                    className="px-4 py-4 text-center cursor-pointer hover:text-gray-900 transition-colors min-w-[130px] whitespace-nowrap"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>วันที่ส่งมอบ</span>
                      <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("deliveryNumber")}
                    className="px-5 py-4 text-left cursor-pointer hover:text-gray-900 transition-colors min-w-[170px] whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>เลขที่ส่งมอบ / Job</span>
                      <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("customer")}
                    className="px-5 py-4 text-left cursor-pointer hover:text-gray-900 transition-colors min-w-[210px] whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>ลูกค้าและบริษัท</span>
                      <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                    </div>
                  </th>
                  <th className="px-5 py-4 text-left min-w-[200px] whitespace-nowrap">
                    ชื่องานและบริการ
                  </th>
                  <th className="px-5 py-4 text-left min-w-[160px] whitespace-nowrap">
                    ผู้รับมอบ
                  </th>
                  <th
                    onClick={() => handleSort("status")}
                    className="px-4 py-4 text-center cursor-pointer hover:text-gray-900 transition-colors min-w-[130px] whitespace-nowrap"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>สถานะ</span>
                      <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                    </div>
                  </th>
                  <th className="px-4 py-4 text-center min-w-[150px] whitespace-nowrap">
                    จัดการ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {sortedData.length > 0 ? (
                  sortedData.map((item) => {
                    const workBadges = [
                      item.workInspect ? { label: "ตรวจเช็ค", color: "bg-blue-50 text-blue-700 border-blue-200" } : null,
                      item.workInstall ? { label: "ติดตั้ง", color: "bg-emerald-50 text-emerald-700 border-emerald-200" } : null,
                      item.workRepair ? { label: "งานซ่อม", color: "bg-red-50 text-[#ff2301] border-red-200" } : null,
                      item.workTraining ? { label: "อบรม", color: "bg-purple-50 text-purple-700 border-purple-200" } : null,
                      item.workOther ? { label: "อื่นๆ", color: "bg-gray-100 text-gray-700 border-gray-200" } : null,
                    ].filter(Boolean);

                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-red-50/20 transition-colors group"
                      >
                        {/* วันที่ส่งมอบ */}
                        <td className="px-4 py-4 text-center align-middle whitespace-nowrap min-w-[130px]">
                          <div className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-gray-800">
                            <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                            <span>
                              {item.deliveryDate
                                ? new Date(item.deliveryDate).toLocaleDateString("th-TH")
                                : item.createdAt
                                ? new Date(item.createdAt).toLocaleDateString("th-TH")
                                : "-"}
                            </span>
                          </div>
                        </td>

                        {/* เลขที่ส่งมอบ / Job No */}
                        <td className="px-5 py-4 text-left align-middle">
                          <div className="flex flex-col gap-1 items-start">
                            <button
                              type="button"
                              onClick={() => handleCopy(item.deliveryNumber, item.id)}
                              className="font-mono font-bold text-gray-900 hover:text-[#ff2301] transition-colors flex items-center gap-1.5 text-sm whitespace-nowrap"
                              title="คลิกเพื่อคัดลอกเลขเอกสาร"
                            >
                              <span>{item.deliveryNumber}</span>
                              {copiedId === item.id ? (
                                <Check className="w-3.5 h-3.5 text-[#ff2301]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                              )}
                            </button>

                            {item.job?.jobNumber ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 border border-gray-200 whitespace-nowrap">
                                Job: {item.job.jobNumber}
                              </span>
                            ) : item.quotationNo ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-gray-50 text-gray-500 border border-gray-200 whitespace-nowrap">
                                QT: {item.quotationNo}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        {/* ลูกค้าและบริษัท */}
                        <td className="px-5 py-4 text-left align-middle min-w-[210px]">
                          <div className="font-bold text-gray-900 flex items-start gap-1.5">
                            <Building2 className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                            <span className="leading-snug">
                              {item.customer || item.company || "-"}
                            </span>
                          </div>
                          {item.company && item.customer && item.company !== item.customer && (
                            <div className="text-xs text-gray-400 pl-5.5 mt-0.5">
                              {item.company}
                            </div>
                          )}
                          {item.internalCompany && (
                            <div className="mt-1 pl-5.5">
                              <span className="inline-block px-2 py-0.5 bg-red-50 text-[#ff2301] text-[10px] font-bold rounded-md border border-red-200/80">
                                {item.internalCompany}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* ชื่องานและรายการบริการ */}
                        <td className="px-5 py-4 text-left align-middle min-w-[200px]">
                          <div className="font-semibold text-gray-800 text-xs leading-snug line-clamp-2">
                            {item.jobName || "—"}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 mt-1.5">
                            {workBadges.map((w: any, idx) => (
                              <span
                                key={idx}
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${w.color}`}
                              >
                                {w.label}
                              </span>
                            ))}
                          </div>
                        </td>

                        {/* ผู้รับมอบ */}
                        <td className="px-5 py-4 text-left align-middle min-w-[160px]">
                          <div className="font-semibold text-gray-900 text-xs flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                            <span>{item.nameReceiver || "—"}</span>
                          </div>
                          {item.customerPosition && (
                            <div className="text-[11px] text-gray-400 pl-5 mt-0.5">
                              {item.customerPosition}
                            </div>
                          )}
                          {(item.sigReceiverUrl || item.sigSenderUrl) && (
                            <div className="pl-5 mt-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                <Check className="w-2.5 h-2.5" /> มีลายเซ็นแล้ว
                              </span>
                            </div>
                          )}
                        </td>

                        {/* สถานะ */}
                        <td className="px-4 py-4 text-center align-middle whitespace-nowrap min-w-[130px]">
                          <div className="flex flex-col items-center gap-1">
                            <span
                              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shadow-xs whitespace-nowrap shrink-0 ${
                                item.status === "Completed"
                                  ? "bg-gray-900 text-white border-gray-900"
                                  : "bg-red-50 text-[#ff2301] border-red-200"
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  item.status === "Completed"
                                    ? "bg-white"
                                    : "bg-[#ff2301] animate-pulse"
                                }`}
                              />
                              <span>
                                {item.status === "Completed"
                                  ? "ส่งมอบแล้ว"
                                  : "ร่าง / รอส่งมอบ"}
                              </span>
                            </span>

                            {item.salesAckStatus === "ACKNOWLEDGED" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <Check className="w-2.5 h-2.5" />
                                เซลล์รับทราบแล้ว
                              </span>
                            )}

                            {item.accountingStatus === "BILLED" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                บัญชีวางบิลแล้ว
                                {item.accountingInvoiceNo
                                  ? `: ${item.accountingInvoiceNo}`
                                  : ""}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* จัดการ */}
                        <td className="px-4 py-4 text-center align-middle whitespace-nowrap min-w-[180px]">
                          <div className="flex items-center justify-center gap-1">
                            {/* Quick View Drawer */}
                            <button
                              type="button"
                              onClick={() => setDrawerItem(item)}
                              className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-colors"
                              title="ดูรายละเอียดฉบับย่อ"
                            >
                              <Eye className="w-4 h-4" />
                            </button>

                            {/* Sign Delivery Note */}
                            <button
                              type="button"
                              onClick={() => setSigningItem(item)}
                              className={`p-2 rounded-xl transition-colors ${
                                item.sigReceiverUrl && item.sigSenderUrl
                                  ? "text-emerald-600 hover:bg-emerald-50"
                                  : "text-[#ff2301] bg-red-50/70 hover:bg-red-100"
                              }`}
                              title="เซ็นลายมือชื่อส่งมอบงาน"
                            >
                              <FileSignature className="w-4 h-4" />
                            </button>

                            {/* Print PDF */}
                            <Link
                              href={`/repair-deliveries/${item.id}/pdf`}
                              target="_blank"
                              className="p-2 text-gray-500 hover:text-[#ff2301] hover:bg-red-50 rounded-xl transition-colors"
                              title="พิมพ์ใบส่งมอบ (PDF)"
                            >
                              <Printer className="w-4 h-4" />
                            </Link>

                            {/* Edit */}
                            <Link
                              href={`/repair-deliveries/${item.id}/edit`}
                              className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-colors"
                              title="แก้ไขเอกสาร"
                            >
                              <Edit2 className="w-4 h-4" />
                            </Link>

                            {/* Delete */}
                            <button
                              type="button"
                              onClick={() =>
                                handleDelete(item.id, item.deliveryNumber)
                              }
                              className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                              title="ลบเอกสาร"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="py-20 text-center">
                      <div className="flex flex-col items-center gap-3 text-gray-400 max-w-sm mx-auto">
                        <div className="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center text-gray-400">
                          <FileText className="w-6 h-6" />
                        </div>
                        <span className="text-sm font-bold text-gray-600">
                          {hasActiveFilters
                            ? "ไม่พบข้อมูลที่ตรงกับตัวกรอง"
                            : "ยังไม่มีรายการใบส่งมอบงานในระบบ"}
                        </span>
                        {hasActiveFilters && (
                          <button
                            type="button"
                            onClick={handleClearFilters}
                            className="text-xs font-semibold text-[#ff2301] hover:underline"
                          >
                            ล้างตัวกรองทั้งหมด
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Table Footer info */}
          <div className="p-4 bg-gray-50/80 border-t border-gray-200/90 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-500">
            <span>
              แสดงข้อมูลทั้งหมด <strong className="text-gray-900">{sortedData.length}</strong> จาก{" "}
              {totalCount} รายการ
            </span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#ff2301]" />
                <span>ร่าง / รอส่งมอบ: {draftCount}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-gray-900" />
                <span>ส่งมอบแล้ว: {completedCount}</span>
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* ──── Symmetrical Grid Cards View ──── */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sortedData.length > 0 ? (
            sortedData.map((item) => {
              const workBadges = [
                item.workInspect ? { label: "ตรวจเช็ค", color: "bg-blue-50 text-blue-700 border-blue-200" } : null,
                item.workInstall ? { label: "ติดตั้ง", color: "bg-emerald-50 text-emerald-700 border-emerald-200" } : null,
                item.workRepair ? { label: "งานซ่อม", color: "bg-red-50 text-[#ff2301] border-red-200" } : null,
                item.workTraining ? { label: "อบรม", color: "bg-purple-50 text-purple-700 border-purple-200" } : null,
                item.workOther ? { label: "อื่นๆ", color: "bg-gray-100 text-gray-700 border-gray-200" } : null,
              ].filter(Boolean);

              return (
                <div
                  key={item.id}
                  className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm hover:shadow-md transition-all flex flex-col justify-between group relative overflow-hidden"
                >
                  <div>
                    {/* Header: Delivery Number & Status */}
                    <div className="flex items-center justify-between pb-4 mb-4 border-b border-gray-100">
                      <button
                        type="button"
                        onClick={() => handleCopy(item.deliveryNumber, item.id)}
                        className="font-mono font-bold text-gray-900 hover:text-[#ff2301] text-sm flex items-center gap-1.5"
                        title="คัดลอกเลขที่เอกสาร"
                      >
                        <span>{item.deliveryNumber}</span>
                        {copiedId === item.id ? (
                          <Check className="w-3.5 h-3.5 text-[#ff2301]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-gray-400" />
                        )}
                      </button>

                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border shadow-xs ${
                          item.status === "Completed"
                            ? "bg-gray-900 text-white border-gray-900"
                            : "bg-red-50 text-[#ff2301] border-red-200"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            item.status === "Completed" ? "bg-white" : "bg-[#ff2301]"
                          }`}
                        />
                        {item.status === "Completed" ? "ส่งมอบแล้ว" : "ร่าง / รอส่งมอบ"}
                      </span>
                    </div>

                    {/* Customer & Company Info */}
                    <div className="space-y-3 mb-4">
                      <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200/80">
                        <span className="text-[11px] font-semibold text-gray-400 uppercase block mb-0.5">
                          ลูกค้า / บริษัท
                        </span>
                        <div className="font-bold text-gray-900 text-sm flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span className="truncate">
                            {item.customer || item.company || "-"}
                          </span>
                        </div>
                        {item.internalCompany && (
                          <div className="mt-1">
                            <span className="inline-block px-2 py-0.5 bg-red-50 text-[#ff2301] text-[10px] font-bold rounded-md border border-red-200/80">
                              {item.internalCompany}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Job & Work Details */}
                      <div className="p-3 bg-gray-50/50 rounded-2xl border border-gray-100">
                        <span className="text-[11px] font-semibold text-gray-400 uppercase block mb-0.5">
                          ชื่องาน / รายละเอียด
                        </span>
                        <div className="font-semibold text-gray-800 text-xs line-clamp-2">
                          {item.jobName || "—"}
                        </div>
                        {item.job?.jobNumber && (
                          <div className="mt-1 font-mono text-[11px] text-[#ff2301] font-bold">
                            Job: {item.job.jobNumber}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1 mt-2">
                          {workBadges.map((w: any, idx) => (
                            <span
                              key={idx}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${w.color}`}
                            >
                              {w.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Dates & Receiver */}
                    <div className="pt-3 border-t border-gray-100 space-y-2 text-xs">
                      <div className="flex items-center justify-between text-gray-600">
                        <span className="flex items-center gap-1 text-gray-400">
                          <User className="w-3.5 h-3.5" />
                          <span>ผู้รับมอบ:</span>
                        </span>
                        <span className="font-bold text-gray-800">
                          {item.nameReceiver || "—"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-gray-600">
                        <span className="flex items-center gap-1 text-gray-400">
                          <Calendar className="w-3.5 h-3.5" />
                          <span>วันที่ส่งมอบ:</span>
                        </span>
                        <span className="font-medium text-gray-800">
                          {item.deliveryDate
                            ? new Date(item.deliveryDate).toLocaleDateString("th-TH")
                            : item.createdAt
                            ? new Date(item.createdAt).toLocaleDateString("th-TH")
                            : "-"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions Footer */}
                  <div className="pt-4 mt-4 border-t border-gray-100 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setDrawerItem(item)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 hover:text-[#ff2301] transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>ดูรายละเอียด</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSigningItem(item)}
                        className={`p-1.5 rounded-lg transition-colors ${
                          item.sigReceiverUrl && item.sigSenderUrl
                            ? "text-emerald-600 hover:bg-emerald-50"
                            : "text-[#ff2301] bg-red-50/70 hover:bg-red-100"
                        }`}
                        title="เซ็นลายมือชื่อส่งมอบงาน"
                      >
                        <FileSignature className="w-4 h-4" />
                      </button>

                      <Link
                        href={`/repair-deliveries/${item.id}/pdf`}
                        target="_blank"
                        className="p-1.5 text-gray-400 hover:text-[#ff2301] hover:bg-red-50 rounded-lg transition-colors"
                        title="พิมพ์ใบส่งมอบ (PDF)"
                      >
                        <Printer className="w-4 h-4" />
                      </Link>

                      <Link
                        href={`/repair-deliveries/${item.id}/edit`}
                        className="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
                        title="แก้ไขเอกสาร"
                      >
                        <Edit2 className="w-4 h-4" />
                      </Link>

                      <button
                        type="button"
                        onClick={() => handleDelete(item.id, item.deliveryNumber)}
                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="ลบเอกสาร"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="col-span-full py-16 text-center bg-white border border-gray-200 rounded-3xl">
              <FileText className="w-8 h-8 text-gray-400 mx-auto mb-2" />
              <p className="text-sm font-bold text-gray-600">
                {hasActiveFilters ? "ไม่พบข้อมูลที่ค้นหา" : "ยังไม่มีรายการใบส่งมอบงาน"}
              </p>
            </div>
          )}
        </div>
      )}
      </div>

      {/* ── Slide-Over Quick Detail Drawer ── */}
      {drawerItem && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
            onClick={() => setDrawerItem(null)}
          />

          {/* Drawer Container */}
          <div className="relative w-full max-w-xl bg-white h-[100dvh] shadow-2xl z-10 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 py-3.5 sm:p-6 border-b border-gray-200 bg-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-red-50 text-[#ff2301] flex items-center justify-center border border-red-200 shrink-0">
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-bold text-gray-900 font-mono truncate">
                      {drawerItem.deliveryNumber}
                    </h2>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
                        drawerItem.status === "Completed"
                          ? "bg-gray-900 text-white border-gray-900"
                          : "bg-red-50 text-[#ff2301] border-red-200"
                      }`}
                    >
                      {drawerItem.status === "Completed"
                        ? "ส่งมอบแล้ว"
                        : "ร่าง / รอส่งมอบ"}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400">รายละเอียดใบส่งมอบงานบริการ</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDrawerItem(null)}
                className="p-2.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-6">
              {/* Sales Ack & Accounting Billing Status Banner (if applicable) */}
              {(drawerItem.salesAckStatus === "ACKNOWLEDGED" ||
                drawerItem.accountingStatus === "BILLED") && (
                <div className="flex flex-wrap items-center gap-2">
                  {drawerItem.salesAckStatus === "ACKNOWLEDGED" && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <Check className="w-3.5 h-3.5" />
                      เซลล์รับทราบแล้ว
                      {drawerItem.salesAckByName
                        ? ` (${drawerItem.salesAckByName})`
                        : ""}
                    </span>
                  )}
                  {drawerItem.accountingStatus === "BILLED" && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      ฝ่ายบัญชีวางบิลแล้ว
                      {drawerItem.accountingInvoiceNo
                        ? ` • เลขบิล: ${drawerItem.accountingInvoiceNo}`
                        : ""}
                    </span>
                  )}
                </div>
              )}

              {/* Job Reference */}
              {drawerItem.job?.jobNumber && (
                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs text-gray-400 block font-semibold">
                      เชื่อมโยงงานขาย (Sales Job)
                    </span>
                    <span className="text-sm font-bold font-mono text-gray-900">
                      {drawerItem.job.jobNumber}
                    </span>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 bg-white rounded-lg border border-gray-200 text-gray-700">
                    {drawerItem.job.companyCode || drawerItem.internalCompany || "TERA"}
                  </span>
                </div>
              )}

              {/* Customer & Site Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200">
                  <span className="text-xs font-bold text-gray-400 uppercase block mb-1">
                    ลูกค้า / บริษัท
                  </span>
                  <div className="font-bold text-gray-900 text-sm">
                    {drawerItem.customer || drawerItem.company || "-"}
                  </div>
                  {drawerItem.company && drawerItem.customer && (
                    <div className="text-xs text-gray-500 mt-1">
                      {drawerItem.company}
                    </div>
                  )}
                  {drawerItem.address && (
                    <div className="text-xs text-gray-400 mt-1 leading-relaxed">
                      {drawerItem.address}
                    </div>
                  )}
                </div>

                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200">
                  <span className="text-xs font-bold text-gray-400 uppercase block mb-1">
                    สถานที่ส่งมอบ / ไซต์งาน
                  </span>
                  <div className="font-bold text-gray-900 text-sm">
                    {drawerItem.siteAddress || drawerItem.address || "ตามที่อยู่บริษัท"}
                  </div>
                  {drawerItem.quotationNo && (
                    <div className="text-xs font-mono text-gray-500 mt-1">
                      QT: {drawerItem.quotationNo}
                    </div>
                  )}
                </div>
              </div>

              {/* Work Types Checklist */}
              <div>
                <span className="text-xs font-bold text-gray-700 block mb-2">
                  ขอบเขตงานบริการที่ส่งมอบ
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: "ตรวจเช็ค", active: drawerItem.workInspect, icon: Wrench },
                    { label: "ติดตั้ง", active: drawerItem.workInstall, icon: Hammer },
                    { label: "งานซ่อม", active: drawerItem.workRepair, icon: CheckCircle2 },
                    { label: "อบรม", active: drawerItem.workTraining, icon: GraduationCap },
                  ].map((w, i) => {
                    const Icon = w.icon;
                    return (
                      <div
                        key={i}
                        className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold ${
                          w.active
                            ? "bg-red-50 text-[#ff2301] border-red-200"
                            : "bg-gray-50 text-gray-400 border-gray-200 opacity-60"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{w.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Work Details Text */}
              <div className="space-y-3">
                {drawerItem.workInspectDetails && (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
                    <span className="font-bold text-gray-700 block mb-1">
                      รายละเอียดการตรวจเช็ค:
                    </span>
                    <p className="text-gray-600 whitespace-pre-wrap">
                      {drawerItem.workInspectDetails}
                    </p>
                  </div>
                )}
                {drawerItem.workInstallDetails && (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
                    <span className="font-bold text-gray-700 block mb-1">
                      รายละเอียดการติดตั้ง:
                    </span>
                    <p className="text-gray-600 whitespace-pre-wrap">
                      {drawerItem.workInstallDetails}
                    </p>
                  </div>
                )}
                {drawerItem.workRepairDetails && (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
                    <span className="font-bold text-gray-700 block mb-1">
                      รายละเอียดงานซ่อม:
                    </span>
                    <p className="text-gray-600 whitespace-pre-wrap">
                      {drawerItem.workRepairDetails}
                    </p>
                  </div>
                )}
                {drawerItem.workTrainingDetails && (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
                    <span className="font-bold text-gray-700 block mb-1">
                      รายละเอียดการอบรม:
                    </span>
                    <p className="text-gray-600 whitespace-pre-wrap">
                      {drawerItem.workTrainingDetails}
                    </p>
                  </div>
                )}
                {drawerItem.workOther && (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
                    <span className="font-bold text-gray-700 block mb-1">
                      บริการอื่นๆ:
                    </span>
                    <p className="text-gray-600 whitespace-pre-wrap">
                      {drawerItem.workOther}
                    </p>
                  </div>
                )}
              </div>

              {/* Note / Remarks */}
              {drawerItem.note && (
                <div>
                  <span className="text-xs font-bold text-gray-700 block mb-1">
                    หมายเหตุเพิ่มเติม
                  </span>
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs text-gray-600 whitespace-pre-wrap leading-relaxed">
                    {drawerItem.note}
                  </div>
                </div>
              )}

              {/* Before / After Photos Preview (if uploaded) */}
              {(normalizePhotos(drawerItem.photosBefore).length > 0 ||
                normalizePhotos(drawerItem.photosAfter).length > 0) && (
                <div className="space-y-2.5">
                  <span className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#ff2301]" />
                    <span>รูปภาพก่อน - หลังดำเนินงาน</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {normalizePhotos(drawerItem.photosBefore).map((url, idx) => (
                      <a
                        key={`drawer-before-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="relative aspect-[4/3] rounded-xl overflow-hidden border border-gray-200 bg-gray-50 block"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`Before ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-bold">
                          ก่อนทำ #{idx + 1}
                        </span>
                      </a>
                    ))}
                    {normalizePhotos(drawerItem.photosAfter).map((url, idx) => (
                      <a
                        key={`drawer-after-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="relative aspect-[4/3] rounded-xl overflow-hidden border border-gray-200 bg-gray-50 block"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`After ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-emerald-700/85 text-white text-[10px] font-bold">
                          หลังทำ #{idx + 1}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Responsible Personnel & Signatures */}
              <div className="p-3.5 sm:p-4 bg-gray-50 rounded-2xl border border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-gray-400 block font-semibold">ผู้ส่งมอบ / ช่าง</span>
                  <span className="font-bold text-gray-900 mt-0.5 block">
                    {drawerItem.nameSender || drawerItem.technician || drawerItem.sender || "—"}
                  </span>
                  {drawerItem.technicianPhone && (
                    <a
                      href={`tel:${drawerItem.technicianPhone}`}
                      className="text-[#ff2301] sm:text-gray-500 text-[11px] inline-flex items-center gap-1 mt-0.5 font-medium"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{drawerItem.technicianPhone}</span>
                    </a>
                  )}
                  {drawerItem.sigSenderUrl ? (
                    <div className="mt-2 p-2 bg-white rounded-xl border border-gray-200 flex items-center justify-center h-16">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={drawerItem.sigSenderUrl}
                        alt="ลายเซ็นผู้ส่งมอบ"
                        className="max-h-12 max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSigningItem(drawerItem)}
                      className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-[11px] font-bold text-[#ff2301] hover:bg-red-100"
                    >
                      <FileSignature className="w-3.5 h-3.5" /> + เซ็นผู้ส่งมอบ
                    </button>
                  )}
                </div>

                <div className="pt-3 sm:pt-0 border-t sm:border-t-0 border-gray-200/80">
                  <span className="text-gray-400 block font-semibold">ผู้รับมอบ (ลูกค้า)</span>
                  <span className="font-bold text-gray-900 mt-0.5 block">
                    {drawerItem.nameReceiver || "—"}
                  </span>
                  {drawerItem.customerPosition && (
                    <span className="text-gray-500 text-[11px] block mt-0.5">
                      ตำแหน่ง: {drawerItem.customerPosition}
                    </span>
                  )}
                  {drawerItem.sigReceiverUrl ? (
                    <div className="mt-2 p-2 bg-white rounded-xl border border-gray-200 flex items-center justify-center h-16">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={drawerItem.sigReceiverUrl}
                        alt="ลายเซ็นผู้รับมอบ"
                        className="max-h-12 max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSigningItem(drawerItem)}
                      className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-[11px] font-bold text-[#ff2301] hover:bg-red-100"
                    >
                      <FileSignature className="w-3.5 h-3.5" /> + เซ็นผู้รับมอบ
                    </button>
                  )}
                </div>
              </div>

              {/* Dates */}
              <div className="p-3.5 sm:p-4 bg-gray-50 rounded-2xl border border-gray-200 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-gray-400 block font-semibold">วันที่ส่งมอบ</span>
                  <span className="font-bold text-gray-900 mt-0.5 block">
                    {drawerItem.deliveryDate
                      ? new Date(drawerItem.deliveryDate).toLocaleDateString("th-TH")
                      : "-"}
                  </span>
                </div>
                <div>
                  <span className="text-gray-400 block font-semibold">วันที่สร้างเอกสาร</span>
                  <span className="font-bold text-gray-900 mt-0.5 block">
                    {drawerItem.createdAt
                      ? new Date(drawerItem.createdAt).toLocaleDateString("th-TH")
                      : "-"}
                  </span>
                </div>
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:p-4 border-t border-gray-200 bg-gray-50 grid grid-cols-3 sm:flex sm:flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSigningItem(drawerItem)}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-11 sm:h-auto sm:py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-bold text-[#ff2301] transition-colors shadow-2xs"
              >
                <FileSignature className="w-4 h-4 shrink-0" />
                <span>เซ็นชื่อ</span>
              </button>

              <Link
                href={`/repair-deliveries/${drawerItem.id}/pdf`}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 h-11 sm:h-auto sm:py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-xs font-bold text-gray-700 transition-colors shadow-sm"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>ดู PDF</span>
              </Link>

              <Link
                href={`/repair-deliveries/${drawerItem.id}/edit`}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-5 h-11 sm:h-auto sm:py-2.5 rounded-xl bg-gradient-to-r from-[#ff2301] to-[#e01f01] hover:from-[#e01f01] hover:to-[#c81900] text-white text-xs font-bold shadow-md shadow-red-500/20 transition-all"
              >
                <Edit2 className="w-4 h-4 shrink-0" />
                <span>แก้ไข</span>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ── Signature Pad Modal ── */}
      <SignaturePadModal
        isOpen={!!signingItem}
        item={signingItem}
        onClose={() => setSigningItem(null)}
        onSaved={(updated) => {
          const nextIsoDate =
            updated.deliveryDate !== undefined
              ? updated.deliveryDate
                ? `${updated.deliveryDate}T12:00:00+07:00`
                : null
              : undefined;
          setDeliveries((prev) =>
            prev.map((d) =>
              d.id === updated.id
                ? {
                    ...d,
                    sigSenderUrl: updated.sigSenderUrl,
                    nameSender: updated.nameSender,
                    sigReceiverUrl: updated.sigReceiverUrl,
                    nameReceiver: updated.nameReceiver,
                    customerPosition: updated.customerPosition,
                    status: updated.status,
                    ...(nextIsoDate !== undefined
                      ? { deliveryDate: nextIsoDate }
                      : {}),
                  }
                : d
            )
          );
          if (drawerItem?.id === updated.id) {
            setDrawerItem((prev) =>
              prev
                ? {
                    ...prev,
                    sigSenderUrl: updated.sigSenderUrl,
                    nameSender: updated.nameSender,
                    sigReceiverUrl: updated.sigReceiverUrl,
                    nameReceiver: updated.nameReceiver,
                    customerPosition: updated.customerPosition,
                    status: updated.status,
                    ...(nextIsoDate !== undefined
                      ? { deliveryDate: nextIsoDate }
                      : {}),
                  }
                : null
            );
          }
          router.refresh();
        }}
      />
    </div>
  );
}
