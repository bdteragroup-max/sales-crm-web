"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ClipboardCheck,
  Save,
  ArrowLeft,
  ArrowRight,
  Search,
  Building2,
  User,
  Phone,
  Calendar,
  Sparkles,
  Printer,
  Plus,
  Trash2,
  Upload,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Wrench,
  X,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  UserCheck,
  Users,
  Check,
  MapPin,
  Zap,
  Layers,
  Cog,
  Droplets,
  SlidersHorizontal,
  ExternalLink,
  Activity,
  ShieldCheck,
  LayoutList,
  ScrollText,
  Sliders,
  Star,
  Copy,
  Package,
} from "lucide-react";
import Swal from "sweetalert2";
import {
  createInverterCheckReport,
  createBatchInverterCheckReports,
  updateInverterCheckReport,
  generateCrNumber,
  searchCompaniesForCheckReport,
  getRecentCompaniesForCheckReport,
  searchRepairOrdersForCheckReport,
  getRepairOrderForCheckReport,
  InverterCheckReportFormData,
  CheckReportPhotos,
  PanelComponentItem,
  DiodeMeasurement,
  PowerVoltageCheck,
  MotorMeasurement,
} from "@/app/actions/inverterCheckReports";
import DiodeMeasurementCard from "./DiodeMeasurementCard";
import PowerVoltageCard from "./PowerVoltageCard";
import PanelComponentsCard from "./PanelComponentsCard";
import MotorMeasurementCard from "./MotorMeasurementCard";
import ConvertToRoModal from "./ConvertToRoModal";
import SurveySignatureBox, {
  rememberSignatureInStorage,
} from "@/app/sales/surveys/components/SurveySignatureBox";
import {
  canUserApproveCheckReport,
  stripRoleSuffixFromSignerName,
} from "@/app/lib/checkReportApproval";
import {
  DEFAULT_PANEL_COMPONENTS,
  COMPANY_OPTIONS,
  WARRANTY_STATUS_OPTIONS,
  normalizeWarrantyStatusCode,
  STATUS_CONFIG,
  EquipmentType,
  EQUIPMENT_TYPE_CONFIG,
  EQUIPMENT_TYPE_OPTIONS,
} from "../lib/crConstants";
import {
  BatchCrItemDraft,
  createEmptyBatchCrItem,
  buildBatchItemsFromRepairOrder,
  buildPreviewBatchCrNumbers,
  CHECK_REPORT_PHOTO_KEYS,
  splitCrPhotosAcrossUnits,
  extractRoPhotoPool,
  resolveAutoPhotosForCheckReport,
  RoPhotoPoolEntry,
  CheckReportPhotoKey,
} from "../lib/multiItemCrHelpers";

export type PhotoKey =
  | "front"
  | "left"
  | "right"
  | "top"
  | "fan"
  | "inside"
  | "damage"
  | "terminal"
  | "nameplate"
  | "other";

export const PHOTO_SLOTS: {
  key: PhotoKey;
  title: string;
  enTitle: string;
  desc: string;
}[] = [
  { key: "front", title: "1. ด้านหน้า", enTitle: "Front", desc: "รูปถ่ายด้านหน้าเครื่องตรง" },
  { key: "left", title: "2. ด้านซ้าย", enTitle: "Left", desc: "รูปถ่ายฝั่งซ้ายของเครื่อง" },
  { key: "right", title: "3. ด้านขวา", enTitle: "Right", desc: "รูปถ่ายฝั่งขวาของเครื่อง" },
  { key: "top", title: "4. ด้านบน", enTitle: "Top", desc: "รูปถ่ายด้านบนตัวเครื่อง" },
  { key: "fan", title: "5. พัดลม", enTitle: "Fan", desc: "รูปถ่ายพัดลมระบายความร้อน" },
  { key: "inside", title: "6. ด้านใน", enTitle: "Inside", desc: "รูปถ่ายบอร์ดและอุปกรณ์ด้านในตัวเครื่อง" },
  { key: "terminal", title: "7. บล็อคเทอร์มินอล", enTitle: "Terminal Block", desc: "รูปถ่ายบล็อคต่อสายไฟ" },
  { key: "nameplate", title: "8. เนมเพลท", enTitle: "Nameplate", desc: "รูปถ่ายป้ายชื่อและสเปกเครื่อง" },
  { key: "damage", title: "9. จุดชำรุดเสียหาย", enTitle: "Damage", desc: "รูปถ่ายจุดชำรุดเสียหายหรืออุปกรณ์ไหม้" },
  { key: "other", title: "10. รูปภาพอื่นๆ", enTitle: "Others", desc: "รูปภาพประกอบเพิ่มเติมอื่นๆ" },
];

export const PUMP_PHOTO_SLOTS: {
  key: PhotoKey;
  title: string;
  enTitle: string;
  desc: string;
  badge?: string;
}[] = [
  {
    key: "nameplate",
    title: "1. ป้ายเนมเพลทปั๊มน้ำ",
    enTitle: "Pump Nameplate",
    desc: "แสดงหน้าแรก ใต้ตาราง 11 คอลัมน์ (PUMP FAULTY REPORT)",
    badge: "หน้า 1",
  },
  {
    key: "front",
    title: "2. ภาพรวมตัวปั๊มน้ำทั้งตัว",
    enTitle: "Pump Body / Full View",
    desc: "แสดงในเอกสารแนบ หน้า 2 ด้านซ้าย (Full Assembly)",
    badge: "หน้า 2 (ตัวปั๊ม)",
  },
  {
    key: "inside",
    title: "3. เสื้อปั๊ม / เบ้าใบพัด",
    enTitle: "Diffuser / Stage Bowl",
    desc: "ภาพชิ้นส่วนที่เสีย เช่น เสื้อปั๊ม, เบ้าใบพัด, แหวนกันสึก",
    badge: "จุดเสีย 1",
  },
  {
    key: "left",
    title: "4. ใบพัดปั๊มน้ำ",
    enTitle: "Pump Impeller",
    desc: "ภาพใบพัดที่แตกหัก หรือรอยสึกกร่อน",
    badge: "จุดเสีย 2",
  },
  {
    key: "right",
    title: "5. บูช / ปลอกเพลา / ซีล",
    enTitle: "Bushing / Sleeve / Shaft / Seal",
    desc: "ภาพบูช, ปลอกเพลา, แบริ่ง, หรือแมคคานิคอลซีล",
    badge: "จุดเสีย 3",
  },
  {
    key: "top",
    title: "6. เศษชิ้นส่วน / อื่นๆ",
    enTitle: "Broken Fragments / Others",
    desc: "ภาพเศษชิ้นส่วนที่แตกหัก หรือชิ้นส่วนอื่นๆ ที่ชำรุด",
    badge: "จุดเสีย 4",
  },
  {
    key: "damage",
    title: "7. จุดชำรุดเสียหายเพิ่มเติม",
    enTitle: "Additional Damage",
    desc: "ภาพถ่ายจุดชำรุดเสียหายอื่นๆ ของปั๊มน้ำ",
    badge: "จุดเสียเพิ่มเติม",
  },
  {
    key: "other",
    title: "8. รูปภาพอื่นๆ",
    enTitle: "Other Photos",
    desc: "รูปภาพประกอบเพิ่มเติมอื่นๆ",
    badge: "รูปภาพเพิ่มเติม",
  },
];

export const MOTOR_PHOTO_SLOTS: {
  key: PhotoKey;
  title: string;
  enTitle: string;
  desc: string;
  badge?: string;
}[] = [
  {
    key: "nameplate",
    title: "1. ป้ายเนมเพลทมอเตอร์",
    enTitle: "Motor Nameplate",
    desc: "แสดงใต้ตาราง 11 คอลัมน์ (MOTOR FAULTY REPORT)",
    badge: "เนมเพลท",
  },
  {
    key: "left",
    title: "2. ความเสียหายของมอเตอร์ (สายสี น้ำตาล กับ ดำ)",
    enTitle: "Motor Damage (Brown - Black)",
    desc: "ภาพถ่ายจุดชำรุดเสียหายขดลวด ระหว่างสายสีน้ำตาลกับดำ",
    badge: "น้ำตาล - ดำ",
  },
  {
    key: "front",
    title: "3. ความเสียหายของมอเตอร์ (สายสี ดำ กับ เทา)",
    enTitle: "Motor Damage (Black - Grey)",
    desc: "ภาพถ่ายจุดชำรุดเสียหายขดลวด ระหว่างสายสีดำกับเทา",
    badge: "ดำ - เทา",
  },
  {
    key: "right",
    title: "4. ความเสียหายของมอเตอร์ (สายสี น้ำตาล กับ เทา)",
    enTitle: "Motor Damage (Brown - Grey)",
    desc: "ภาพถ่ายจุดชำรุดเสียหายขดลวด ระหว่างสายสีน้ำตาลกับเทา",
    badge: "น้ำตาล - เทา",
  },
  {
    key: "inside",
    title: "5. ภาพรวมตัวมอเตอร์ / อื่นๆ",
    enTitle: "Motor Assembly / Others",
    desc: "ภาพถ่ายตัวมอเตอร์ทั้งตัว หรืออุปกรณ์ส่วนประกอบอื่นๆ",
    badge: "ตัวมอเตอร์",
  },
  {
    key: "damage",
    title: "6. จุดชำรุดเสียหายเพิ่มเติม",
    enTitle: "Additional Damage",
    desc: "ภาพถ่ายจุดชำรุดเสียหายอื่นๆ ของมอเตอร์",
    badge: "จุดเสียเพิ่มเติม",
  },
  {
    key: "other",
    title: "7. รูปภาพอื่นๆ",
    enTitle: "Other Photos",
    desc: "รูปภาพประกอบเพิ่มเติมอื่นๆ",
    badge: "รูปภาพเพิ่มเติม",
  },
];

export const INVERTER_PHOTO_SLOTS: {
  key: PhotoKey;
  title: string;
  enTitle: string;
  desc: string;
  badge?: string;
}[] = [
  {
    key: "front",
    title: "1. ด้านหน้า (Front)",
    enTitle: "Front View",
    desc: "รูปถ่ายด้านหน้าเครื่องตรง แสดงใน INVERTER & SOFTSTATER FAULT REPORT",
    badge: "ด้านหน้า (หน้า 1)",
  },
  {
    key: "nameplate",
    title: "2. เนมเพลท (Nameplate)",
    enTitle: "Nameplate & S/N",
    desc: "รูปถ่ายป้ายชื่อและสเปกเครื่อง แสดงใน INVERTER & SOFTSTATER FAULT REPORT",
    badge: "เนมเพลท (หน้า 1)",
  },
  {
    key: "inside",
    title: "3. ด้านใน (Inside)",
    enTitle: "Inside / Internal View",
    desc: "รูปถ่ายบอร์ดและอุปกรณ์ด้านในตัวเครื่อง",
    badge: "ด้านใน (รูปสินค้า 8 ด้าน)",
  },
  {
    key: "damage",
    title: "4. ความเสียหายของบอร์ด (Board Damage)",
    enTitle: "Board / IGBT Damage",
    desc: "รูปถ่ายจุดชำรุดเสียหาย บอร์ดไหม้ Module IGBT หรืออุปกรณ์ชำรุด",
    badge: "ความเสียหายบอร์ด (หน้า 1)",
  },
  {
    key: "left",
    title: "5. ด้านซ้าย",
    enTitle: "Left",
    desc: "รูปถ่ายฝั่งซ้ายของตัวเครื่องอินเวอร์เตอร์",
    badge: "ด้านซ้าย",
  },
  {
    key: "right",
    title: "6. ด้านขวา",
    enTitle: "Right",
    desc: "รูปถ่ายฝั่งขวาของตัวเครื่องอินเวอร์เตอร์",
    badge: "ด้านขวา",
  },
  {
    key: "top",
    title: "7. ด้านบน",
    enTitle: "Top",
    desc: "รูปถ่ายด้านบนตัวเครื่องอินเวอร์เตอร์",
    badge: "ด้านบน",
  },
  {
    key: "fan",
    title: "8. พัดลมระบายความร้อน",
    enTitle: "Cooling Fan",
    desc: "รูปถ่ายพัดลมระบายความร้อนตัวเครื่อง",
    badge: "พัดลม",
  },
  {
    key: "terminal",
    title: "9. บล็อคเทอร์มินอล",
    enTitle: "Terminal Block",
    desc: "รูปถ่ายบล็อคต่อสายไฟและสายคอนโทรล",
    badge: "บล็อคเทอร์มินอล",
  },
  {
    key: "other",
    title: "10. รูปภาพอื่นๆ เพิ่มเติม",
    enTitle: "Additional Photos",
    desc: "รูปภาพประกอบเพิ่มเติมอื่นๆ นอกเหนือจากมุมมาตรฐาน",
    badge: "รูปภาพเพิ่มเติม",
  },
];

export const CABINET_PHOTO_SLOTS: {
  key: PhotoKey;
  title: string;
  enTitle: string;
  desc: string;
  badge?: string;
}[] = [
  {
    key: "front",
    title: "1. ด้านหน้า",
    enTitle: "Front",
    desc: "รูปถ่ายด้านหน้าตู้ควบคุมระบบไฟฟ้า",
    badge: "ด้านหน้า",
  },
  {
    key: "left",
    title: "2. ด้านซ้าย",
    enTitle: "Left",
    desc: "รูปถ่ายฝั่งซ้ายของตู้ควบคุม",
    badge: "ด้านซ้าย",
  },
  {
    key: "right",
    title: "3. ด้านขวา",
    enTitle: "Right",
    desc: "รูปถ่ายฝั่งขวาของตู้ควบคุม",
    badge: "ด้านขวา",
  },
  {
    key: "top",
    title: "4. ด้านบน",
    enTitle: "Top",
    desc: "รูปถ่ายด้านบนตัวตู้ควบคุม",
    badge: "ด้านบน",
  },
  {
    key: "fan",
    title: "5. พัดลม",
    enTitle: "Fan",
    desc: "รูปถ่ายพัดลมระบายความร้อนตู้ควบคุม",
    badge: "พัดลม",
  },
  {
    key: "inside",
    title: "6. ด้านใน",
    enTitle: "Inside",
    desc: "รูปถ่ายอุปกรณ์และแผงวงจรด้านในตู้ควบคุม",
    badge: "ด้านใน",
  },
  {
    key: "terminal",
    title: "7. น็อตเทอร์มินอล",
    enTitle: "Terminal Screws / Nuts",
    desc: "รูปถ่ายน็อตเทอร์มินอลและจุดต่อสายไฟ",
    badge: "น็อตเทอร์มินอล",
  },
  {
    key: "nameplate",
    title: "8. เนมเพลท",
    enTitle: "Nameplate",
    desc: "รูปถ่ายป้ายเนมเพลทตู้ควบคุมระบบไฟฟ้า",
    badge: "เนมเพลท",
  },
  {
    key: "damage",
    title: "9. จุดชำรุดเสียหาย",
    enTitle: "Damaged Parts",
    desc: "รูปถ่ายจุดชำรุดเสียหายในตู้ควบคุม",
    badge: "จุดชำรุด",
  },
  {
    key: "other",
    title: "10. รูปภาพอื่นๆ",
    enTitle: "Others",
    desc: "รูปภาพประกอบเพิ่มเติมอื่นๆ",
    badge: "รูปภาพเพิ่มเติม",
  },
];

function generateUploadSuffix(): string {
  return `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
}

export function normalizeWarrantyStatus(val?: string | null): string {
  if (!val || !String(val).trim()) return "IN_WARRANTY";
  return normalizeWarrantyStatusCode(val);
}

function normalizeCheckReportPhotos(rawInput: any): CheckReportPhotos {
  const raw = rawInput || {};
  const normalized: CheckReportPhotos = {};
  const allKeys: PhotoKey[] = [
    "front",
    "left",
    "right",
    "top",
    "fan",
    "inside",
    "damage",
    "terminal",
    "nameplate",
    "other",
  ];
  allKeys.forEach((key) => {
    const existing = raw[key];
    if (Array.isArray(existing)) {
      normalized[key] = existing.filter(Boolean);
    } else if (typeof existing === "string" && existing) {
      normalized[key] = [existing];
    } else {
      normalized[key] = [];
    }
  });
  if (Array.isArray(raw.side)) normalized.side = raw.side.filter(Boolean);
  return normalized;
}

function countItemPhotos(p?: CheckReportPhotos): number {
  if (!p) return 0;
  return Object.values(p).reduce(
    (sum, arr) => sum + (Array.isArray(arr) ? arr.filter(Boolean).length : 0),
    0
  );
}

interface CheckReportFormProps {
  initialData?: any;
  initialRepairOrder?: Record<string, unknown> | null;
  initialBatchItems?: BatchCrItemDraft[];
  initialActiveBatchIdx?: number;
  users?: any[];
  companies?: any[];
  currentUserId?: string;
  currentUserName?: string;
  currentUserRole?: string;
  isEdit?: boolean;
}

export default function CheckReportForm({
  initialData,
  initialRepairOrder,
  initialBatchItems,
  initialActiveBatchIdx = 0,
  users = [],
  companies = [],
  currentUserId = "",
  currentUserName = "",
  currentUserRole = "",
  isEdit = false,
}: CheckReportFormProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<PhotoKey | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState<Record<string, number>>({});
  const [previewModal, setPreviewModal] = useState<{
    url: string;
    title: string;
    category?: string;
    index?: number;
  } | null>(null);
  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [linkedRoOrder, setLinkedRoOrder] = useState<Record<string, unknown> | null>(
    initialRepairOrder || null
  );
  const [isLoadingRoPhotos, setIsLoadingRoPhotos] = useState(false);
  const [roPhotoModal, setRoPhotoModal] = useState<{
    entries: RoPhotoPoolEntry[];
    recommendedUrls: Set<string>;
    selectedIds: Set<string>;
    applyMode: "merge" | "replace";
    matchedUnitLabel: string;
  } | null>(null);

  // Equipment Type Selection
  const [equipmentType, setEquipmentType] = useState<EquipmentType>(
    (initialData?.equipmentType as EquipmentType) || "INVERTER"
  );

  // Tabbed view mode to avoid overwhelming long scroll
  const [activeTab, setActiveTab] = useState<string>("customer");
  const [viewMode, setViewMode] = useState<"tabbed" | "all">("tabbed");

  // Linked Repair Order (RO) State
  const [convertedJobNumber, setConvertedJobNumber] = useState(
    initialData?.convertedJobNumber || ""
  );
  const [convertedJobId, setConvertedJobId] = useState(
    initialData?.convertedJobId || ""
  );
  const [convertedRepairOrderId, setConvertedRepairOrderId] = useState(
    initialData?.convertedRepairOrderId || ""
  );
  const [roSearchQuery, setRoSearchQuery] = useState("");
  const [roSearchResults, setRoSearchResults] = useState<any[]>([]);
  const [isSearchingRo, setIsSearchingRo] = useState(false);
  const [isRoDropdownOpen, setIsRoDropdownOpen] = useState(false);
  const roSearchRef = useRef<HTMLDivElement>(null);
  const roSearchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Approver / Reviewer (Typed name - no signature required)
  const [approvedByName, setApprovedByName] = useState(
    initialData?.approvedByName ||
      initialData?.reportBy ||
      (initialData?.diodeMeasurement as any)?.approvedByName ||
      ""
  );
  const [approvedDate, setApprovedDate] = useState(() => {
    const rawDate =
      initialData?.approvedDate ||
      (initialData?.diodeMeasurement as any)?.approvedDate;
    if (!rawDate) return "";
    try {
      return new Date(rawDate).toISOString().split("T")[0];
    } catch {
      return "";
    }
  });
  const [isApproverDropdownOpen, setIsApproverDropdownOpen] = useState(false);
  const approverDropdownRef = useRef<HTMLDivElement>(null);
  const [inspectorSignature, setInspectorSignature] = useState<string | null>(
    initialData?.inspectorSignature ||
      (initialData?.diodeMeasurement as any)?.inspectorSignature ||
      null
  );
  const [approverSignature, setApproverSignature] = useState<string | null>(
    initialData?.approverSignature ||
      (initialData?.diodeMeasurement as any)?.approverSignature ||
      null
  );

  // Only Supervisors / Managers / Designated Approver can sign the Supervisor approval box (matching /requisitions)
  const canSignSupervisorSlot = useMemo(
    () =>
      canUserApproveCheckReport(
        {
          id: currentUserId,
          fullName: currentUserName,
          role: currentUserRole,
        },
        {
          approvedByName,
          diodeMeasurement: initialData?.diodeMeasurement || null,
        }
      ),
    [currentUserId, currentUserName, currentUserRole, approvedByName, initialData?.diodeMeasurement]
  );

  // Form State
  const [crNumber, setCrNumber] = useState(initialData?.crNumber || "");
  const [checkDate, setCheckDate] = useState(
    initialData?.checkDate
      ? new Date(initialData.checkDate).toISOString().split("T")[0]
      : new Date().toISOString().split("T")[0]
  );
  const [companyCode, setCompanyCode] = useState(initialData?.companyCode || "TG");

  // Customer Info
  const [customerCompany, setCustomerCompany] = useState(initialData?.customerCompany || "");
  const [customerName, setCustomerName] = useState(initialData?.customerName || "");
  const [customerPhone, setCustomerPhone] = useState(initialData?.customerPhone || "");
  const [customerAddress, setCustomerAddress] = useState(initialData?.customerAddress || "");

  // Sales Person Searchable Dropdown State
  const [salesPerson, setSalesPerson] = useState(initialData?.salesPerson || "");
  const [salesSearchQuery, setSalesSearchQuery] = useState(initialData?.salesPerson || "");
  const [isSalesDropdownOpen, setIsSalesDropdownOpen] = useState(false);
  const salesDropdownRef = useRef<HTMLDivElement>(null);

  // Inspector Searchable Dropdown State
  const [inspectorName, setInspectorName] = useState(
    initialData?.inspectorName || currentUserName || ""
  );
  const [isInspectorDropdownOpen, setIsInspectorDropdownOpen] = useState(false);
  const inspectorDropdownRef = useRef<HTMLDivElement>(null);

  // Customer Autocomplete Search
  const [companySearchQuery, setCompanySearchQuery] = useState(initialData?.customerCompany || "");
  const [recentCompanies, setRecentCompanies] = useState<any[]>(companies || []);
  const [searchResults, setSearchResults] = useState<any[]>(companies || []);
  const [isSearchingCompany, setIsSearchingCompany] = useState(false);
  const [isCompanyDropdownOpen, setIsCompanyDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (companies && companies.length > 0) {
      setRecentCompanies(companies);
      setSearchResults(companies);
    } else {
      getRecentCompaniesForCheckReport()
        .then((res) => {
          if (res && res.length > 0) {
            setRecentCompanies(res);
            setSearchResults(res);
          }
        })
        .catch((err) => console.error("Error loading recent companies:", err));
    }
  }, [companies]);

  // Available contacts for selected company
  const [availableContacts, setAvailableContacts] = useState<any[]>([]);
  const [selectedCompanyMeta, setSelectedCompanyMeta] = useState<{
    id?: string;
    companyName?: string;
    assignedSales?: string;
    contactsCount?: number;
  } | null>(null);

  const handleEquipmentTypeChange = (type: EquipmentType) => {
    setEquipmentType(type);
    if (type === "INVERTER") {
      if (!inverterBrand || inverterBrand === "TERA GROUP") setInverterBrand("INVT");
    } else if (type === "CONTROL_CABINET") {
      if (!inverterBrand || inverterBrand === "INVT") setInverterBrand("TERA GROUP");
    } else if (type === "MOTOR" || type === "PUMP") {
      if (inverterBrand === "INVT" || inverterBrand === "TERA GROUP") setInverterBrand("");
    }
    // If on voltage tab but switched to MOTOR/PUMP which has no voltage tab, fallback
    if ((type === "MOTOR" || type === "PUMP") && activeTab === "voltage") {
      setActiveTab(type === "PUMP" ? "specs" : "inspection");
    }
    if (type === "PUMP" && (activeTab === "inspection" || activeTab === "inverter_check")) {
      setActiveTab("specs");
    }
    if (type !== "CONTROL_CABINET" && activeTab === "inverter_check") {
      setActiveTab("inspection");
    }
  };

  // Control Cabinet Inverter Configuration: Does this cabinet have an Inverter / Soft Starter?
  const [hasInverterInCabinet, setHasInverterInCabinet] = useState<boolean>(() => {
    if (initialData?.equipmentType === "CONTROL_CABINET") {
      if (initialData?.diodeMeasurement?.hasInverter !== undefined) {
        return Boolean(initialData.diodeMeasurement.hasInverter);
      }
      const dm = initialData?.diodeMeasurement || {};
      if (
        dm.igbtStatus ||
        dm.inverterModel ||
        dm.meterPhotoDiode ||
        dm.pos_to_r_black ||
        dm.phaseShortCheck
      ) {
        return true;
      }
      return true;
    }
    return true;
  });

  // Equipment Spec
  const [inverterBrand, setInverterBrand] = useState(
    initialData?.inverterBrand ||
      (initialData?.equipmentType === "CONTROL_CABINET"
        ? "TERA GROUP"
        : initialData?.equipmentType === "PUMP" || initialData?.equipmentType === "MOTOR"
        ? ""
        : "INVT")
  );
  const [inverterModel, setInverterModel] = useState(initialData?.inverterModel || "");
  const [serialNumber, setSerialNumber] = useState(initialData?.serialNumber || "");
  const [motorKw, setMotorKw] = useState(initialData?.motorKw || "");
  const [applicationLoad, setApplicationLoad] = useState(initialData?.applicationLoad || "");
  const [purchaseDate, setPurchaseDate] = useState(
    initialData?.purchaseDate
      ? new Date(initialData.purchaseDate).toISOString().split("T")[0]
      : ""
  );
  const [saleDate, setSaleDate] = useState(
    initialData?.saleDate
      ? new Date(initialData.saleDate).toISOString().split("T")[0]
      : ""
  );
  const [faultDate, setFaultDate] = useState(
    initialData?.faultDate
      ? new Date(initialData.faultDate).toISOString().split("T")[0]
      : ""
  );
  const [warrantyStatus, setWarrantyStatus] = useState<string>(() =>
    normalizeWarrantyStatus(initialData?.warrantyStatus || "IN_WARRANTY")
  );

  // Diagnosis & Symptoms
  const [symptoms, setSymptoms] = useState(initialData?.symptoms || "");
  const [causeOfFault, setCauseOfFault] = useState(initialData?.causeOfFault || "");
  const [recommendations, setRecommendations] = useState(initialData?.recommendations || "");

  // Required Parts
  const [requireParts, setRequireParts] = useState<{ partName: string; qty: number }[]>(
    initialData?.requireParts?.length ? initialData.requireParts : [{ partName: "", qty: 1 }]
  );

  // Technical Measurements
  const [diodeMeasurement, setDiodeMeasurement] = useState<DiodeMeasurement>(
    initialData?.diodeMeasurement || {}
  );
  const [powerInputVoltage, setPowerInputVoltage] = useState<Partial<PowerVoltageCheck>>(
    initialData?.powerInputVoltage || {}
  );
  const [powerOutputVoltage, setPowerOutputVoltage] = useState<Partial<PowerVoltageCheck>>(
    initialData?.powerOutputVoltage || {}
  );
  const [panelComponentsCheck, setPanelComponentsCheck] = useState<PanelComponentItem[]>(
    initialData?.panelComponentsCheck?.length
      ? initialData.panelComponentsCheck
      : DEFAULT_PANEL_COMPONENTS
  );
  const [motorMeasurement, setMotorMeasurement] = useState<MotorMeasurement>(
    initialData?.motorMeasurement || {}
  );

  // Photos: supports multiple photos per slot
  const [photos, setPhotos] = useState<CheckReportPhotos>(() =>
    normalizeCheckReportPhotos(initialData?.photos)
  );

  // ── Multi-Item Batch State (for creating multiple CRs from one Repair Order) ──
  const [batchItems, setBatchItems] = useState<BatchCrItemDraft[]>(() => {
    if (!isEdit && initialBatchItems && initialBatchItems.length > 0) {
      return initialBatchItems;
    }
    return [
      createEmptyBatchCrItem(0, {
        roItemKey: (initialData?.diodeMeasurement as any)?.roItemKey || "item-0-unit-0",
        equipmentType: (initialData?.equipmentType as EquipmentType) || "INVERTER",
        hasInverterInCabinet: initialData?.hasInverterInCabinet ?? true,
        inverterBrand:
          initialData?.inverterBrand ??
          (initialData?.equipmentType === "CONTROL_CABINET"
            ? "TERA GROUP"
            : initialData?.equipmentType === "PUMP" || initialData?.equipmentType === "MOTOR"
            ? ""
            : "INVT"),
        inverterModel: initialData?.inverterModel || "",
        serialNumber: initialData?.serialNumber || "",
        motorKw: initialData?.motorKw || "",
        applicationLoad: initialData?.applicationLoad || "",
        purchaseDate: initialData?.purchaseDate
          ? new Date(initialData.purchaseDate).toISOString().split("T")[0]
          : "",
        saleDate: initialData?.saleDate
          ? new Date(initialData.saleDate).toISOString().split("T")[0]
          : "",
        faultDate: initialData?.faultDate
          ? new Date(initialData.faultDate).toISOString().split("T")[0]
          : "",
        warrantyStatus: normalizeWarrantyStatus(initialData?.warrantyStatus || "IN_WARRANTY"),
        symptoms: initialData?.symptoms || "",
        causeOfFault: initialData?.causeOfFault || "",
        recommendations: initialData?.recommendations || "",
        requireParts: initialData?.requireParts?.length
          ? initialData.requireParts
          : [{ partName: "", qty: 1 }],
        diodeMeasurement: initialData?.diodeMeasurement || {},
        powerInputVoltage: initialData?.powerInputVoltage || {},
        powerOutputVoltage: initialData?.powerOutputVoltage || {},
        panelComponentsCheck: initialData?.panelComponentsCheck?.length
          ? initialData.panelComponentsCheck
          : DEFAULT_PANEL_COMPONENTS,
        motorMeasurement: initialData?.motorMeasurement || {},
        photos: normalizeCheckReportPhotos(initialData?.photos),
      }),
    ];
  });
  const [activeBatchIdx, setActiveBatchIdx] = useState<number>(() => {
    if (!isEdit && initialBatchItems && initialBatchItems.length > 0) {
      return Math.min(Math.max(0, initialActiveBatchIdx), initialBatchItems.length - 1);
    }
    return 0;
  });

  const getCurrentItemSnapshot = (baseItem?: BatchCrItemDraft): BatchCrItemDraft => {
    const base =
      baseItem ||
      batchItems[activeBatchIdx] ||
      createEmptyBatchCrItem(activeBatchIdx);
    return {
      ...base,
      equipmentType,
      hasInverterInCabinet,
      inverterBrand,
      inverterModel,
      serialNumber,
      motorKw,
      applicationLoad,
      purchaseDate,
      saleDate,
      faultDate,
      warrantyStatus,
      symptoms,
      causeOfFault,
      recommendations,
      requireParts: requireParts.map((p) => ({ ...p })),
      diodeMeasurement: { ...diodeMeasurement },
      powerInputVoltage: { ...powerInputVoltage },
      powerOutputVoltage: { ...powerOutputVoltage },
      panelComponentsCheck: panelComponentsCheck.map((c) => ({ ...c })),
      motorMeasurement: { ...motorMeasurement },
      photos: normalizeCheckReportPhotos(photos),
    };
  };

  const loadItemIntoForm = (item: BatchCrItemDraft) => {
    const nextType = item.equipmentType || "INVERTER";
    setEquipmentType(nextType);
    setHasInverterInCabinet(item.hasInverterInCabinet ?? true);
    setInverterBrand(item.inverterBrand || "");
    setInverterModel(item.inverterModel || "");
    setSerialNumber(item.serialNumber || "");
    setMotorKw(item.motorKw || "");
    setApplicationLoad(item.applicationLoad || "");
    setPurchaseDate(item.purchaseDate || "");
    setSaleDate(item.saleDate || "");
    setFaultDate(item.faultDate || "");
    setWarrantyStatus(normalizeWarrantyStatus(item.warrantyStatus || "IN_WARRANTY"));
    setSymptoms(item.symptoms || "");
    setCauseOfFault(item.causeOfFault || "");
    setRecommendations(item.recommendations || "");
    setRequireParts(
      item.requireParts?.length
        ? item.requireParts.map((p) => ({ ...p }))
        : [{ partName: "", qty: 1 }]
    );
    setDiodeMeasurement({ ...(item.diodeMeasurement || {}) });
    setPowerInputVoltage({ ...(item.powerInputVoltage || {}) });
    setPowerOutputVoltage({ ...(item.powerOutputVoltage || {}) });
    setPanelComponentsCheck(
      item.panelComponentsCheck?.length
        ? item.panelComponentsCheck.map((c) => ({ ...c }))
        : DEFAULT_PANEL_COMPONENTS.map((c) => ({ ...c }))
    );
    setMotorMeasurement({ ...(item.motorMeasurement || {}) });
    setPhotos(normalizeCheckReportPhotos(item.photos));
    setSelectedPhotoIndex({});

    // Keep activeTab valid for the loaded equipmentType
    if ((nextType === "MOTOR" || nextType === "PUMP") && activeTab === "voltage") {
      setActiveTab(nextType === "PUMP" ? "specs" : "inspection");
    } else if (nextType === "PUMP" && (activeTab === "inspection" || activeTab === "inverter_check")) {
      setActiveTab("specs");
    } else if (nextType !== "CONTROL_CABINET" && activeTab === "inverter_check") {
      setActiveTab("inspection");
    }
  };

  const switchBatchItem = (targetIdx: number) => {
    if (isEdit) return;
    if (targetIdx === activeBatchIdx || targetIdx < 0 || targetIdx >= batchItems.length) return;
    const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
    const nextList = batchItems.map((it, idx) => (idx === activeBatchIdx ? currentSnap : it));
    setBatchItems(nextList);
    loadItemIntoForm(nextList[targetIdx]);
    setActiveBatchIdx(targetIdx);
  };

  const toggleBatchItemSelected = (idx: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
    setBatchItems((prev) =>
      prev.map((it, i) => {
        const base = i === activeBatchIdx ? currentSnap : it;
        return i === idx ? { ...base, selectedForSave: !base.selectedForSave } : base;
      })
    );
  };

  const addBatchItem = () => {
    const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
    const nextIdx = batchItems.length;
    const newItem = createEmptyBatchCrItem(nextIdx, {
      roItemKey: `manual-${nextIdx}`,
      equipmentType: currentSnap.equipmentType,
      warrantyStatus: currentSnap.warrantyStatus,
      purchaseDate: currentSnap.purchaseDate,
      saleDate: currentSnap.saleDate,
      faultDate: currentSnap.faultDate,
      symptoms: currentSnap.symptoms,
    });
    const nextList = [
      ...batchItems.map((it, i) => (i === activeBatchIdx ? currentSnap : it)),
      newItem,
    ];
    setBatchItems(nextList);
    loadItemIntoForm(newItem);
    setActiveBatchIdx(nextIdx);
    if (activeTab === "customer") {
      setActiveTab("specs");
    }
  };

  const removeBatchItem = (removeIdx: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (batchItems.length <= 1) return;
    const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
    const synced = batchItems.map((it, i) => (i === activeBatchIdx ? currentSnap : it));
    const nextList = synced.filter((_, i) => i !== removeIdx);
    let nextActive = activeBatchIdx;
    if (removeIdx === activeBatchIdx) {
      nextActive = Math.min(removeIdx, nextList.length - 1);
      loadItemIntoForm(nextList[nextActive]);
    } else if (removeIdx < activeBatchIdx) {
      nextActive = activeBatchIdx - 1;
    }
    setBatchItems(nextList);
    setActiveBatchIdx(nextActive);
  };

  const copyCommonDiagnosisToAllItems = () => {
    if (batchItems.length <= 1) return;
    const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
    setBatchItems((prev) =>
      prev.map((it, idx) => {
        if (idx === activeBatchIdx) return currentSnap;
        return {
          ...it,
          warrantyStatus: currentSnap.warrantyStatus,
          purchaseDate: currentSnap.purchaseDate || it.purchaseDate,
          saleDate: currentSnap.saleDate || it.saleDate,
          faultDate: currentSnap.faultDate || it.faultDate,
          applicationLoad: currentSnap.applicationLoad || it.applicationLoad,
          symptoms: currentSnap.symptoms || it.symptoms,
          causeOfFault: currentSnap.causeOfFault || it.causeOfFault,
          recommendations: currentSnap.recommendations || it.recommendations,
        };
      })
    );
    Swal.fire({
      icon: "success",
      title: "คัดลอกอาการเสีย/สาเหตุ/ประกัน เรียบร้อย",
      text: `คัดลอกข้อมูลจากรายการที่ ${activeBatchIdx + 1} ไปยังทั้ง ${batchItems.length} รายการแล้ว (ไม่ทับรุ่น/S/N หรือค่าที่วัดรายเครื่อง)`,
      timer: 1800,
      showConfirmButton: false,
    });
  };

  // Live-merged view of batchItems so the active pill reflects keystrokes immediately
  const displayBatchItems = useMemo(() => {
    return batchItems.map((it, idx) => {
      if (idx !== activeBatchIdx) return it;
      return {
        ...it,
        equipmentType,
        hasInverterInCabinet,
        inverterBrand,
        inverterModel,
        serialNumber,
        motorKw,
        symptoms,
        causeOfFault,
        photos,
      };
    });
  }, [
    batchItems,
    activeBatchIdx,
    equipmentType,
    hasInverterInCabinet,
    inverterBrand,
    inverterModel,
    serialNumber,
    motorKw,
    symptoms,
    causeOfFault,
    photos,
  ]);

  const selectedBatchIndices = useMemo(
    () =>
      displayBatchItems
        .map((it, idx) => (it.selectedForSave ? idx : -1))
        .filter((idx) => idx >= 0),
    [displayBatchItems]
  );

  const previewCrNumbersList = useMemo(
    () =>
      buildPreviewBatchCrNumbers(
        crNumber,
        selectedBatchIndices.length,
        displayBatchItems.length > 1
      ),
    [crNumber, selectedBatchIndices.length, displayBatchItems.length]
  );

  const previewCrByBatchIdx = useMemo(() => {
    const map: Record<number, string> = {};
    selectedBatchIndices.forEach((batchIdx, orderIdx) => {
      map[batchIdx] = previewCrNumbersList[orderIdx] || "";
    });
    return map;
  }, [selectedBatchIndices, previewCrNumbersList]);

  // Dynamic Tabs based on Equipment Type
  const tabs = useMemo(() => {
    if (equipmentType === "INVERTER") {
      return [
        { id: "customer", label: "1. เอกสาร & ลูกค้า", icon: Building2 },
        { id: "specs", label: "2. ข้อมูล Inverter & อาการเสีย", icon: Zap },
        { id: "inspection", label: "3. ตรวจเช็ค 6 รายการ & พารามิเตอร์", icon: CheckCircle2 },
        { id: "voltage", label: "4. แรงดันไฟ (Power Voltage)", icon: Activity },
        { id: "diagnosis", label: "5. สาเหตุ & อะไหล่", icon: AlertCircle },
        { id: "photos", label: "6. รูปถ่ายสินค้า 8 ด้าน", icon: ImageIcon },
        { id: "signatures", label: "7. ผู้ตรวจสอบ & อนุมัติ", icon: UserCheck },
      ];
    } else if (equipmentType === "CONTROL_CABINET") {
      if (hasInverterInCabinet) {
        return [
          { id: "customer", label: "1. เอกสาร & ลูกค้า", icon: Building2 },
          { id: "specs", label: "2. ข้อมูลตู้ & อินเวอร์เตอร์", icon: Layers },
          { id: "inspection", label: "3. เช็คอุปกรณ์ในตู้ 13 รายการ", icon: CheckCircle2 },
          { id: "inverter_check", label: "4. ตรวจเช็ค Inverter (Diode / IGBT)", icon: Zap },
          { id: "voltage", label: "5. แรงดันไฟ (Power Voltage)", icon: Activity },
          { id: "diagnosis", label: "6. สาเหตุ & อะไหล่", icon: AlertCircle },
          { id: "photos", label: "7. รูปถ่ายตู้คอนโทรล 8 ด้าน", icon: ImageIcon },
          { id: "signatures", label: "8. ผู้ตรวจสอบ & อนุมัติ", icon: UserCheck },
        ];
      } else {
        return [
          { id: "customer", label: "1. เอกสาร & ลูกค้า", icon: Building2 },
          { id: "specs", label: "2. ข้อมูลตู้คอนโทรล & อาการเสีย", icon: Layers },
          { id: "inspection", label: "3. เช็คอุปกรณ์ในตู้ 13 รายการ", icon: CheckCircle2 },
          { id: "voltage", label: "4. แรงดันไฟ (Power Voltage)", icon: Activity },
          { id: "diagnosis", label: "5. สาเหตุ & อะไหล่", icon: AlertCircle },
          { id: "photos", label: "6. รูปถ่ายตู้คอนโทรล 8 ด้าน", icon: ImageIcon },
          { id: "signatures", label: "7. ผู้ตรวจสอบ & อนุมัติ", icon: UserCheck },
        ];
      }
    } else if (equipmentType === "MOTOR") {
      return [
        { id: "customer", label: "1. เอกสาร & ลูกค้า", icon: Building2 },
        { id: "specs", label: "2. ข้อมูลมอเตอร์ & สาเหตุเสีย (11 คอลัมน์)", icon: Cog },
        { id: "inspection", label: "3. วัดขดลวด (3 สายสี) & ฉนวน", icon: CheckCircle2 },
        { id: "diagnosis", label: "4. สาเหตุ & อะไหล่", icon: AlertCircle },
        { id: "photos", label: "5. รูปเนมเพลท & ความเสียหายขดลวด", icon: ImageIcon },
        { id: "signatures", label: "6. ผู้ทำรายงาน", icon: UserCheck },
      ];
    } else {
      return [
        { id: "customer", label: "1. เอกสาร & ลูกค้า", icon: Building2 },
        { id: "specs", label: "2. ข้อมูลปั๊มน้ำ & สาเหตุเสีย (11 คอลัมน์)", icon: Droplets },
        { id: "diagnosis", label: "3. ข้อเสนอแนะ & อะไหล่", icon: AlertCircle },
        { id: "photos", label: "4. รูปถ่ายปั๊มน้ำ & เนมเพลท", icon: ImageIcon },
        { id: "signatures", label: "5. ผู้ทำรายงาน & อนุมัติ", icon: UserCheck },
      ];
    }
  }, [equipmentType, hasInverterInCabinet]);

  const currentTabIndex = tabs.findIndex((t) => t.id === activeTab);
  const prevTab = currentTabIndex > 0 ? tabs[currentTabIndex - 1] : null;
  const nextTab = currentTabIndex < tabs.length - 1 ? tabs[currentTabIndex + 1] : null;

  // Auto-generate CR Number for new records
  useEffect(() => {
    if (!isEdit && !crNumber) {
      generateCrNumber()
        .then((num) => setCrNumber(num))
        .catch((err) => console.error("Failed to generate CR number:", err));
    }
  }, [isEdit, crNumber]);

  // Click outside listener for dropdowns
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsCompanyDropdownOpen(false);
      }
      if (
        salesDropdownRef.current &&
        !salesDropdownRef.current.contains(event.target as Node)
      ) {
        setIsSalesDropdownOpen(false);
      }
      if (
        inspectorDropdownRef.current &&
        !inspectorDropdownRef.current.contains(event.target as Node)
      ) {
        setIsInspectorDropdownOpen(false);
      }
      if (
        approverDropdownRef.current &&
        !approverDropdownRef.current.contains(event.target as Node)
      ) {
        setIsApproverDropdownOpen(false);
      }
      if (
        roSearchRef.current &&
        !roSearchRef.current.contains(event.target as Node)
      ) {
        setIsRoDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Filter Sales Users
  const filteredSalesUsers = useMemo(() => {
    const q = salesSearchQuery.toLowerCase().trim();
    if (!q) return users;
    return users.filter((u) => {
      const name = (u.fullName || "").toLowerCase();
      const nickname = (u.employeeSale?.nickname || "").toLowerCase();
      const role = (u.role || "").toLowerCase();
      const phone = (u.phoneNumber || "").toLowerCase();
      return (
        name.includes(q) ||
        nickname.includes(q) ||
        role.includes(q) ||
        phone.includes(q)
      );
    });
  }, [users, salesSearchQuery]);

  const selectSalesRep = (u: any) => {
    const repName = u.employeeSale?.nickname
      ? `${u.fullName} (${u.employeeSale.nickname})`
      : u.fullName;
    setSalesPerson(repName);
    setSalesSearchQuery(repName);
    setIsSalesDropdownOpen(false);
  };

  // Helper function to strip Thai prefixes
  const stripThaiPrefix = (name: string) => {
    return name
      .replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|mr\.|mrs\.|ms\.)\s*/i, "")
      .trim();
  };

  // Filter Inspector Users
  const filteredInspectors = useMemo(() => {
    const q = inspectorName.toLowerCase().trim();
    if (!q) return users;
    const cleanQ = stripThaiPrefix(q);
    return users.filter((u) => {
      const rawName = (u.fullName || "").toLowerCase();
      const cleanName = stripThaiPrefix(rawName).toLowerCase();
      const role = (u.role || "").toLowerCase();
      return (
        rawName.includes(q) ||
        cleanName.includes(cleanQ) ||
        role.includes(q)
      );
    });
  }, [users, inspectorName]);

  const selectInspector = (u: any) => {
    const nameWithRole = u.role ? `${u.fullName} (${u.role})` : u.fullName;
    setInspectorName(nameWithRole);
    setIsInspectorDropdownOpen(false);
  };

  // Filter Approver Users
  const filteredApprovers = useMemo(() => {
    const q = approvedByName.toLowerCase().trim();
    if (!q) return users;
    const cleanQ = stripThaiPrefix(q);
    return users.filter((u) => {
      const rawName = (u.fullName || "").toLowerCase();
      const cleanName = stripThaiPrefix(rawName).toLowerCase();
      const role = (u.role || "").toLowerCase();
      return (
        rawName.includes(q) ||
        cleanName.includes(cleanQ) ||
        role.includes(q)
      );
    });
  }, [users, approvedByName]);

  const selectApprover = (u: any) => {
    const nameWithRole = u.role ? `${u.fullName} (${u.role})` : u.fullName;
    setApprovedByName(nameWithRole);
    setIsApproverDropdownOpen(false);
  };

  // Debounced search for Repair Orders
  const handleRoSearchChange = (val: string) => {
    setRoSearchQuery(val);
    setIsRoDropdownOpen(true);

    if (roSearchTimeoutRef.current) {
      clearTimeout(roSearchTimeoutRef.current);
    }

    if (val.trim().length >= 1) {
      setIsSearchingRo(true);
      roSearchTimeoutRef.current = setTimeout(async () => {
        try {
          const results = await searchRepairOrdersForCheckReport(val.trim());
          setRoSearchResults(results || []);
        } catch (err) {
          console.error("Failed to search repair orders:", err);
        } finally {
          setIsSearchingRo(false);
        }
      }, 300);
    } else {
      setRoSearchResults([]);
      setIsSearchingRo(false);
    }
  };

  // Sync Voltage from QC Data (matches activeBatchIdx when multiple items exist)
  const syncQcVoltage = (qcData: any, unitIdx: number = activeBatchIdx) => {
    if (!qcData) return;
    const itemQc = Array.isArray(qcData.itemsQc)
      ? qcData.itemsQc[unitIdx] || qcData.itemsQc[0] || qcData
      : qcData;
    if (itemQc?.inputVoltage) {
      setPowerInputVoltage({
        inputDc: itemQc.inputVoltage?.dcSinglePhase?.value || "",
        input1PhaseAc: itemQc.inputVoltage?.acSinglePhase?.value || "",
        input3PhaseRs: itemQc.inputVoltage?.acThreePhase?.rs || "",
        input3PhaseRt: itemQc.inputVoltage?.acThreePhase?.rt || "",
        input3PhaseSt: itemQc.inputVoltage?.acThreePhase?.st || "",
      });
    }
    if (itemQc?.outputVoltage) {
      setPowerOutputVoltage({
        output1PhaseLn:
          itemQc.outputVoltage?.singlePhaseLN?.value ||
          itemQc.outputVoltage?.singlePhase220?.ln ||
          "",
        output3Phase220Uv: itemQc.outputVoltage?.threePhase220?.uv || "",
        output3Phase220Uw: itemQc.outputVoltage?.threePhase220?.uw || "",
        output3Phase220Vw: itemQc.outputVoltage?.threePhase220?.vw || "",
        output3Phase380Uv: itemQc.outputVoltage?.threePhase380?.uv || "",
        output3Phase380Uw: itemQc.outputVoltage?.threePhase380?.uw || "",
        output3Phase380Vw: itemQc.outputVoltage?.threePhase380?.vw || "",
      });
    }
  };

  const handleSyncQc = async () => {
    if (!convertedRepairOrderId) {
      Swal.fire({
        icon: "info",
        title: "ยังไม่ได้เชื่อมโยงกับใบรับซ่อม",
        text: "กรุณาเลือกค้นหาหรือเชื่อมโยงกับใบรับซ่อม (RO) ในแท็บเอกสารก่อนเพื่อดึงค่าแรงดันจากการตรวจ QC",
      });
      return;
    }
    try {
      const res = await getRepairOrderForCheckReport(convertedRepairOrderId);
      const ro: any = res?.data;
      if (!res?.success || !ro || !ro.inverterQc) {
        Swal.fire({
          icon: "warning",
          title: "ไม่พบข้อมูล QC ในใบรับซ่อมนี้",
          text: "ใบรับซ่อมนี้ยังไม่มีการบันทึกผลการทดสอบแรงดัน QC หลังซ่อม",
        });
        return;
      }
      syncQcVoltage(ro.inverterQc, activeBatchIdx);
      Swal.fire({
        icon: "success",
        title: "ดึงข้อมูลแรงดัน QC สำเร็จ",
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err: any) {
      console.error("Failed to sync QC voltage:", err);
      Swal.fire({
        icon: "error",
        title: "เกิดข้อผิดพลาด",
        text: err.message || "ไม่สามารถดึงข้อมูล QC ได้",
      });
    }
  };

  const selectRepairOrder = (order: any) => {
    setLinkedRoOrder(order || null);
    setConvertedJobNumber(order.job?.jobNumber || "");
    setConvertedJobId(order.jobId || "");
    setConvertedRepairOrderId(order.id || "");

    if (order.customerCompany) {
      setCustomerCompany(order.customerCompany);
      setCompanySearchQuery(order.customerCompany);
    }
    if (order.customerAddress) setCustomerAddress(order.customerAddress);
    if (order.phoneNumber) setCustomerPhone(order.phoneNumber);
    if (order.senderName || order.receiverName) {
      setCustomerName(order.senderName || order.receiverName || "");
    }
    if (order.salesPerson) {
      setSalesPerson(order.salesPerson);
      setSalesSearchQuery(order.salesPerson);
    }

    const rawComp = (order.company || "").toUpperCase();
    if (rawComp === "TP" || rawComp.includes("POWER")) setCompanyCode("TP");
    else if (rawComp === "TE" || rawComp.includes("ELECTRIC") || rawComp.includes("ENERGY")) setCompanyCode("TE");
    else setCompanyCode("TG");

    if (!isEdit) {
      const builtItems = buildBatchItemsFromRepairOrder(order, order.existingReports || []);
      const firstPending = builtItems.findIndex((it) => it.selectedForSave);
      const targetIdx = firstPending >= 0 ? firstPending : 0;
      setBatchItems(builtItems);
      setActiveBatchIdx(targetIdx);
      if (builtItems[targetIdx]) {
        loadItemIntoForm(builtItems[targetIdx]);
      }

      setIsRoDropdownOpen(false);
      setRoSearchQuery("");

      Swal.fire({
        icon: "success",
        title: "เชื่อมโยงใบรับซ่อมเรียบร้อย",
        text:
          builtItems.length > 1
            ? `ดึงข้อมูลจากใบรับซ่อม ${order.job?.jobNumber || ""} ทั้งหมด ${builtItems.length} รายการเครื่อง`
            : `ดึงข้อมูลจากใบรับซ่อมเลขที่ ${order.job?.jobNumber || ""}`,
        timer: 1800,
        showConfirmButton: false,
      });
      return;
    }

    if (order.symptoms) setSymptoms(order.symptoms);
    const items = Array.isArray(order.items) ? (order.items as any[]) : [];
    if (items.length > 0) {
      const firstItem = items[0] || {};
      if (firstItem.brand) setInverterBrand(firstItem.brand);
      if (firstItem.model) setInverterModel(firstItem.model);
      if (firstItem.serial) setSerialNumber(firstItem.serial);
      if (firstItem.size) setMotorKw(firstItem.size);

      const itemType = (firstItem.type || "").toUpperCase();
      if (itemType.includes("ตู้") || itemType.includes("CABINET") || itemType.includes("PANEL")) {
        setEquipmentType("CONTROL_CABINET");
      } else if (itemType.includes("มอเตอร์") || itemType.includes("MOTOR")) {
        setEquipmentType("MOTOR");
      } else if (itemType.includes("ปั๊ม") || itemType.includes("PUMP")) {
        setEquipmentType("PUMP");
      } else {
        setEquipmentType("INVERTER");
      }
    }

    if (order.inverterQc) {
      syncQcVoltage(order.inverterQc, 0);
    }

    setIsRoDropdownOpen(false);
    setRoSearchQuery("");

    Swal.fire({
      icon: "success",
      title: "เชื่อมโยงใบรับซ่อมเรียบร้อย",
      text: `ดึงข้อมูลจากใบรับซ่อมเลขที่ ${order.job?.jobNumber || ""}`,
      timer: 1600,
      showConfirmButton: false,
    });
  };

  // Search company debounce with searchCompaniesForCheckReport & instant local cache
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const latestSearchRequestIdRef = useRef<number>(0);

  const handleCompanySearchChange = (val: string) => {
    setCompanySearchQuery(val);
    setCustomerCompany(val);
    setIsCompanyDropdownOpen(true);

    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    const trimmed = val.trim();
    if (!trimmed) {
      setSearchResults(recentCompanies);
      setIsSearchingCompany(false);
      return;
    }

    // 1. Instant client-side match against preloaded recent companies (0ms response!)
    if (recentCompanies.length > 0) {
      const qLower = trimmed.toLowerCase();
      const localMatches = recentCompanies.filter((c: any) => {
        const name = (c.companyName || "").toLowerCase();
        const tax = (c.taxId || "").toLowerCase();
        const contact = c.contacts?.some(
          (ct: any) =>
            (ct.contactName || "").toLowerCase().includes(qLower) ||
            (ct.mobilePhone || "").includes(trimmed)
        );
        return name.includes(qLower) || tax.includes(qLower) || contact;
      });
      if (localMatches.length > 0) {
        setSearchResults(localMatches);
      }
    }

    // 2. Concurrently fetch fresh server results with request tracking
    const requestId = ++latestSearchRequestIdRef.current;
    setIsSearchingCompany(true);

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await searchCompaniesForCheckReport(trimmed);
        if (requestId === latestSearchRequestIdRef.current) {
          setSearchResults(res || []);
        }
      } catch (err) {
        console.error("Search company error:", err);
      } finally {
        if (requestId === latestSearchRequestIdRef.current) {
          setIsSearchingCompany(false);
        }
      }
    }, 200);
  };

  const selectCompany = (comp: any) => {
    const name = comp.companyName || "";
    setCustomerCompany(name);
    setCompanySearchQuery(name);

    const addressParts = [
      comp.address,
      comp.subDistrict
        ? comp.subDistrict.startsWith("ต.") || comp.subDistrict.startsWith("แขวง")
          ? comp.subDistrict
          : `ต.${comp.subDistrict}`
        : "",
      comp.district
        ? comp.district.startsWith("อ.") || comp.district.startsWith("เขต")
          ? comp.district
          : `อ.${comp.district}`
        : "",
      comp.province
        ? comp.province.startsWith("จ.")
          ? comp.province
          : `จ.${comp.province}`
        : "",
      comp.postalCode || "",
    ].filter(Boolean);
    const fullAddr = addressParts.join(" ").trim();
    setCustomerAddress(fullAddr || comp.address || "");

    const contacts = (comp.contacts || []).map((c: any) => ({
      ...c,
      contactName: (c.contactName || "").replace(/[\t\r\n]+/g, " ").trim(),
      mobilePhone: (c.mobilePhone || "").trim(),
    }));
    setAvailableContacts(contacts);

    if (contacts.length > 0) {
      const first = contacts[0];
      setCustomerName(first.contactName);
      setCustomerPhone(first.mobilePhone || "");
    }

    if (comp.assignedUser?.fullName) {
      const repName = comp.assignedUser.employeeSale?.nickname
        ? `${comp.assignedUser.fullName} (${comp.assignedUser.employeeSale.nickname})`
        : comp.assignedUser.fullName;
      setSalesPerson(repName);
      setSalesSearchQuery(repName);
    }

    setSelectedCompanyMeta({
      id: comp.id,
      companyName: comp.companyName,
      assignedSales: comp.assignedUser?.fullName,
      contactsCount: contacts.length,
    });

    setSearchResults([]);
    setIsCompanyDropdownOpen(false);
  };

  // Add/Remove parts
  const addPartRow = () => {
    setRequireParts([...requireParts, { partName: "", qty: 1 }]);
  };

  const removePartRow = (idx: number) => {
    setRequireParts(requireParts.filter((_, i) => i !== idx));
  };

  const updatePartRow = (idx: number, field: "partName" | "qty", val: string | number) => {
    const next = [...requireParts];
    next[idx] = { ...next[idx], [field]: val };
    setRequireParts(next);
  };

  // Image Upload handler to Supabase (supports multiple photos per slot)
  const handlePhotoUpload = async (category: PhotoKey, files: FileList | null) => {
    if (!files || files.length === 0) return;

    const fileArray = Array.from(files);
    const oversized = fileArray.filter((f) => f.size > 20 * 1024 * 1024);
    if (oversized.length > 0) {
      Swal.fire({
        icon: "warning",
        title: "มีไฟล์ขนาดใหญ่เกิน 20MB",
        text: `ไฟล์ ${oversized.map((f) => f.name).join(", ")} มีขนาดเกิน 20MB ระบบจะข้ามไฟล์เหล่านี้`,
      });
    }

    const validFiles = fileArray.filter((f) => f.size <= 20 * 1024 * 1024);
    if (validFiles.length === 0) return;

    setIsUploading(true);
    setUploadingSlot(category);
    setUploadProgress({ current: 0, total: validFiles.length });

    try {
      const { createClient } = await import("@/utils/supabase/client");
      const supabase = createClient();

      const uploadedUrls: string[] = [];

      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        const uniqueSuffix = generateUploadSuffix();
        const filename = `cr-${category}-${uniqueSuffix}-${file.name.replace(/[^a-zA-Z0-9.]/g, "_")}`;

        const { data, error } = await supabase.storage
          .from("uploadsService")
          .upload(filename, file, {
            contentType: file.type,
            upsert: true,
          });

        if (error) {
          console.error(`Upload error for ${file.name}:`, error);
          continue;
        }

        const {
          data: { publicUrl },
        } = supabase.storage.from("uploadsService").getPublicUrl(data.path);

        uploadedUrls.push(publicUrl);
        setUploadProgress({ current: i + 1, total: validFiles.length });
      }

      if (uploadedUrls.length > 0) {
        setPhotos((prev) => {
          const existing = prev[category] || [];
          const updated = [...existing, ...uploadedUrls];
          // Set newly added image as active thumbnail
          setSelectedPhotoIndex((p) => ({
            ...p,
            [category]: updated.length - 1,
          }));
          return {
            ...prev,
            [category]: updated,
          };
        });
      }
    } catch (err: any) {
      console.error("Upload failed:", err);
      Swal.fire({
        icon: "error",
        title: "อัปโหลดรูปไม่สำเร็จ",
        text: err.message,
      });
    } finally {
      setIsUploading(false);
      setUploadingSlot(null);
      setUploadProgress(null);
    }
  };

  const removePhoto = (category: PhotoKey, index?: number) => {
    setPhotos((prev) => {
      const currentList = prev[category] || [];
      if (index === undefined) {
        return {
          ...prev,
          [category]: [],
        };
      }
      const updated = currentList.filter((_, i) => i !== index);
      return {
        ...prev,
        [category]: updated,
      };
    });

    // Adjust selected index if it is now out of range
    setSelectedPhotoIndex((prev) => {
      const currentIdx = prev[category] || 0;
      if (index === undefined) {
        return { ...prev, [category]: 0 };
      }
      const newLen = (photos[category]?.length || 1) - 1;
      if (currentIdx >= newLen) {
        return { ...prev, [category]: Math.max(0, newLen - 1) };
      }
      return prev;
    });
  };

  const setAsPrimaryPhoto = (category: PhotoKey, index: number) => {
    if (index <= 0) return;
    setPhotos((prev) => {
      const list = [...(prev[category] || [])];
      if (index >= list.length) return prev;
      const [picked] = list.splice(index, 1);
      list.unshift(picked);
      return {
        ...prev,
        [category]: list,
      };
    });
    setSelectedPhotoIndex((prev) => ({
      ...prev,
      [category]: 0,
    }));
  };

  const transferPhotoToBatchItem = (
    category: PhotoKey,
    photoIdx: number,
    targetIdx: number,
    mode: "move" | "copy" = "move"
  ) => {
    if (isEdit || targetIdx === activeBatchIdx || targetIdx < 0 || targetIdx >= batchItems.length) {
      return;
    }
    const sourceList = photos[category] || [];
    const targetUrl = sourceList[photoIdx];
    if (!targetUrl) return;

    const updatedActiveList =
      mode === "move" ? sourceList.filter((_, i) => i !== photoIdx) : sourceList;
    const nextActivePhotos: CheckReportPhotos = {
      ...photos,
      [category]: updatedActiveList,
    };

    if (mode === "move") {
      setPhotos(nextActivePhotos);
      setSelectedPhotoIndex((prev) => ({
        ...prev,
        [category]: Math.max(0, Math.min(prev[category] || 0, updatedActiveList.length - 1)),
      }));
    }

    setBatchItems((prev) =>
      prev.map((it, i) => {
        if (i === activeBatchIdx) {
          return {
            ...getCurrentItemSnapshot(it),
            photos: normalizeCheckReportPhotos(nextActivePhotos),
          };
        }
        if (i === targetIdx) {
          const targetExisting = it.photos?.[category] || [];
          const nextTargetList = targetExisting.includes(targetUrl)
            ? targetExisting
            : [...targetExisting, targetUrl];
          return {
            ...it,
            photos: {
              ...(it.photos || {}),
              [category]: nextTargetList,
            },
          };
        }
        return it;
      })
    );

    Swal.fire({
      toast: true,
      position: "top-end",
      icon: "success",
      title: `${mode === "move" ? "ย้ายรูป" : "คัดลอกรูป"}ไปเครื่องที่ ${targetIdx + 1} แล้ว`,
      timer: 1400,
      showConfirmButton: false,
    });
  };

  const distributePhotosFromSourceBatchItem = (sourceIdx: number) => {
    if (isEdit || batchItems.length <= 1 || sourceIdx < 0 || sourceIdx >= batchItems.length) {
      return;
    }
    const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
    const synced = batchItems.map((it, i) => (i === activeBatchIdx ? currentSnap : it));
    const sourcePhotos = synced[sourceIdx]?.photos;
    if (countItemPhotos(sourcePhotos) === 0) return;

    const splitPerUnit = splitCrPhotosAcrossUnits(sourcePhotos, synced.length);
    const nextItems = synced.map((it, idx) => {
      const assigned = splitPerUnit[idx] || {};
      const merged: CheckReportPhotos = {};
      CHECK_REPORT_PHOTO_KEYS.forEach((k) => {
        const splitUrls = assigned[k] || [];
        if (idx === sourceIdx) {
          merged[k] = splitUrls;
        } else {
          const existing = it.photos?.[k] || [];
          merged[k] = Array.from(new Set([...existing, ...splitUrls]));
        }
      });
      return { ...it, photos: merged };
    });

    setBatchItems(nextItems);
    setPhotos(normalizeCheckReportPhotos(nextItems[activeBatchIdx]?.photos));
    setSelectedPhotoIndex({});

    Swal.fire({
      icon: "success",
      title: "กระจายรูปไปยังทุกเครื่องเรียบร้อย",
      text: `แบ่งรูปจากเครื่องที่ ${sourceIdx + 1} ไปยังเครื่องที่มีหลายรูปต่อช่องเรียบร้อยแล้ว`,
      timer: 1600,
      showConfirmButton: false,
    });
  };

  const openRoPhotoPicker = async () => {
    const targetRo = convertedRepairOrderId || convertedJobNumber;
    if (!targetRo) {
      Swal.fire({
        icon: "info",
        title: "ยังไม่ได้เชื่อมโยงกับใบรับซ่อม",
        text: "กรุณาเลือกอ้างอิงใบรับซ่อม (RO) ในแท็บข้อมูลลูกค้าก่อน",
      });
      return;
    }

    let orderData = linkedRoOrder;
    if (
      !orderData ||
      (convertedRepairOrderId && orderData.id !== convertedRepairOrderId)
    ) {
      setIsLoadingRoPhotos(true);
      try {
        const res = await getRepairOrderForCheckReport(targetRo);
        if (!res?.success || !res.data) {
          Swal.fire({
            icon: "error",
            title: "ไม่พบข้อมูลใบรับซ่อม",
            text: res?.error || "ไม่สามารถโหลดรูปจากใบรับซ่อมได้",
          });
          return;
        }
        orderData = res.data as Record<string, unknown>;
        setLinkedRoOrder(orderData);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "ไม่สามารถโหลดรูปจากใบรับซ่อมได้";
        Swal.fire({
          icon: "error",
          title: "เกิดข้อผิดพลาด",
          text: message,
        });
        return;
      } finally {
        setIsLoadingRoPhotos(false);
      }
    }

    const entries = extractRoPhotoPool(orderData);
    if (entries.length === 0) {
      Swal.fire({
        icon: "info",
        title: "ไม่พบรูปภาพในใบรับซ่อม",
        text: "ใบรับซ่อมนี้ยังไม่มีการแนบรูปภาพสินค้าไว้",
      });
      return;
    }

    const dm = (diodeMeasurement || {}) as Record<string, unknown>;
    const initDm = (initialData?.diodeMeasurement || {}) as Record<string, unknown>;
    const currentRoItemKey =
      (!isEdit ? batchItems[activeBatchIdx]?.roItemKey : undefined) ||
      (typeof dm.roItemKey === "string" ? dm.roItemKey : undefined) ||
      (typeof initDm.roItemKey === "string" ? initDm.roItemKey : undefined);

    const autoMatch = resolveAutoPhotosForCheckReport(orderData, {
      roItemKey: currentRoItemKey,
      serialNumber,
      fallbackIndex: activeBatchIdx,
    });

    const recommendedUrls = new Set<string>();
    CHECK_REPORT_PHOTO_KEYS.forEach((k) => {
      (autoMatch.photos[k] || []).forEach((u) => {
        if (u) recommendedUrls.add(u);
      });
    });

    const preselectedIds = new Set<string>();
    entries.forEach((entry) => {
      if (recommendedUrls.has(entry.url)) {
        preselectedIds.add(entry.id);
      }
    });
    if (preselectedIds.size === 0) {
      entries.forEach((entry) => preselectedIds.add(entry.id));
    }

    setRoPhotoModal({
      entries,
      recommendedUrls,
      selectedIds: preselectedIds,
      applyMode: countItemPhotos(photos) > 0 ? "merge" : "replace",
      matchedUnitLabel:
        autoMatch.totalUnits > 1
          ? `เครื่องที่ ${autoMatch.matchedIndex + 1} / ${autoMatch.totalUnits}`
          : "เครื่องที่ 1",
    });
  };

  const applySelectedRoPhotos = () => {
    if (!roPhotoModal) return;
    const selectedEntries = roPhotoModal.entries.filter((e) =>
      roPhotoModal.selectedIds.has(e.id)
    );
    if (selectedEntries.length === 0) {
      Swal.fire({
        icon: "warning",
        title: "กรุณาเลือกรูปภาพอย่างน้อย 1 รูป",
      });
      return;
    }

    const byKey: Partial<Record<CheckReportPhotoKey, string[]>> = {};
    selectedEntries.forEach((entry) => {
      if (!byKey[entry.crKey]) byKey[entry.crKey] = [];
      if (!byKey[entry.crKey]!.includes(entry.url)) {
        byKey[entry.crKey]!.push(entry.url);
      }
    });

    const nextPhotos: CheckReportPhotos = { ...photos };
    CHECK_REPORT_PHOTO_KEYS.forEach((k) => {
      const incoming = byKey[k] || [];
      if (roPhotoModal.applyMode === "replace") {
        if (incoming.length > 0) {
          nextPhotos[k] = incoming;
        }
      } else if (incoming.length > 0) {
        const existing = nextPhotos[k] || [];
        nextPhotos[k] = Array.from(new Set([...existing, ...incoming]));
      }
    });

    setPhotos(nextPhotos);
    setSelectedPhotoIndex({});
    if (!isEdit && batchItems.length > 0) {
      setBatchItems((prev) =>
        prev.map((it, i) =>
          i === activeBatchIdx
            ? { ...getCurrentItemSnapshot(it), photos: normalizeCheckReportPhotos(nextPhotos) }
            : it
        )
      );
    }

    const importedCount = selectedEntries.length;
    setRoPhotoModal(null);
    Swal.fire({
      icon: "success",
      title: `นำเข้ารูปจากใบรับซ่อม ${importedCount} รูปแล้ว`,
      timer: 1500,
      showConfirmButton: false,
    });
  };

  // Submit Handler
  const handleSubmit = async (e?: React.FormEvent, skipRedirect = false): Promise<boolean> => {
    if (e) e.preventDefault();

    if (!crNumber.trim()) {
      Swal.fire({
        icon: "warning",
        title: "กรุณาระบุเลขที่เอกสาร CR",
        confirmButtonColor: "#ff2301",
      });
      setActiveTab("customer");
      return false;
    }

    if (!customerCompany.trim() && !customerName.trim()) {
      Swal.fire({
        icon: "warning",
        title: "กรุณาระบุชื่อลูกค้าหรือบริษัท",
        confirmButtonColor: "#ff2301",
      });
      setActiveTab("customer");
      return false;
    }

    // Multi-item batch submission path (when !isEdit && batchItems.length > 1)
    if (!isEdit && batchItems.length > 1) {
      const currentSnap = getCurrentItemSnapshot(batchItems[activeBatchIdx]);
      const syncedItems = batchItems.map((it, idx) =>
        idx === activeBatchIdx ? currentSnap : it
      );
      setBatchItems(syncedItems);

      const selectedEntries = syncedItems
        .map((item, idx) => ({ item, idx }))
        .filter((x) => x.item.selectedForSave);

      if (selectedEntries.length === 0) {
        Swal.fire({
          icon: "warning",
          title: "ยังไม่ได้เลือกรายการบันทึก",
          text: "กรุณาติ๊กเลือกรายการเครื่องที่ต้องการออกรายงาน CR อย่างน้อย 1 รายการ",
          confirmButtonColor: "#ff2301",
        });
        return false;
      }

      for (const { item, idx } of selectedEntries) {
        if (!item.symptoms.trim()) {
          loadItemIntoForm(item);
          setActiveBatchIdx(idx);
          setActiveTab("specs");
          const itemLabel =
            [item.inverterBrand, item.inverterModel].filter(Boolean).join(" ") ||
            EQUIPMENT_TYPE_CONFIG[item.equipmentType]?.shortLabel ||
            `เครื่องที่ ${idx + 1}`;
          Swal.fire({
            icon: "warning",
            title: `กรุณาระบุอาการเสีย (รายการที่ ${idx + 1})`,
            text: `ยังไม่ได้ระบุอาการเสียของ ${itemLabel}${item.serialNumber ? ` (S/N: ${item.serialNumber})` : ""}`,
            confirmButtonColor: "#ff2301",
          });
          return false;
        }
      }

      setIsSubmitting(true);
      try {
        const batchPayloads: InverterCheckReportFormData[] = selectedEntries.map(({ item }) => ({
          equipmentType: item.equipmentType,
          crNumber: crNumber.trim(),
          checkDate,
          companyCode,
          customerCompany: customerCompany.trim(),
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerAddress: customerAddress.trim(),
          salesPerson: salesPerson.trim(),
          inspectorName: inspectorName.trim(),
          approvedByName: approvedByName.trim() || undefined,
          approvedDate: approvedDate || undefined,
          inspectorSignature: inspectorSignature || null,
          approverSignature: canSignSupervisorSlot
            ? approverSignature || null
            : undefined,
          convertedJobId: convertedJobId || undefined,
          convertedJobNumber: convertedJobNumber || undefined,
          convertedRepairOrderId: convertedRepairOrderId || undefined,
          inverterBrand: item.inverterBrand.trim(),
          inverterModel: item.inverterModel.trim(),
          serialNumber: item.serialNumber.trim(),
          motorKw: item.motorKw.trim(),
          applicationLoad: item.applicationLoad.trim(),
          purchaseDate: item.purchaseDate || undefined,
          saleDate: item.saleDate || undefined,
          faultDate: item.faultDate || undefined,
          warrantyStatus: item.warrantyStatus,
          symptoms: item.symptoms.trim(),
          causeOfFault: item.causeOfFault.trim(),
          recommendations: item.recommendations.trim(),
          requireParts: item.requireParts.filter((p) => p.partName.trim()),
          hasInverterInCabinet: item.hasInverterInCabinet,
          diodeMeasurement: {
            ...item.diodeMeasurement,
            roItemKey: item.roItemKey,
            hasInverter:
              item.equipmentType === "CONTROL_CABINET"
                ? item.hasInverterInCabinet
                : item.equipmentType === "INVERTER",
          },
          powerInputVoltage: item.powerInputVoltage,
          powerOutputVoltage: item.powerOutputVoltage,
          panelComponentsCheck: item.panelComponentsCheck,
          motorMeasurement: item.motorMeasurement,
          photos: item.photos,
          reportBy: approvedByName.trim() || currentUserName,
        }));

        const res = await createBatchInverterCheckReports(
          batchPayloads,
          crNumber.trim(),
          { forceSequenceSuffix: true }
        );

        if (!res.success) {
          Swal.fire({
            icon: "error",
            title: "บันทึกไม่สำเร็จ",
            text: res.error || "เกิดข้อผิดพลาดในการบันทึกรายงานหลายรายการ",
            confirmButtonColor: "#ff2301",
          });
          setIsSubmitting(false);
          return false;
        }

        if (inspectorSignature) {
          rememberSignatureInStorage(inspectorName.trim() || "inspector", inspectorSignature);
        }
        if (approverSignature) {
          rememberSignatureInStorage(approvedByName.trim() || "approver", approverSignature);
        }

        const createdNums = (res.data || []).map((r: any) => r.crNumber).filter(Boolean);
        if (!skipRedirect) {
          await Swal.fire({
            icon: "success",
            title: `บันทึกรายงานตรวจเช็คสำเร็จ (${createdNums.length} ใบ)`,
            text:
              createdNums.length > 1
                ? `ออกเลขที่: ${createdNums.join(", ")}`
                : `ออกเลขที่: ${createdNums[0] || ""}`,
            timer: 2400,
            showConfirmButton: false,
          });
          router.push("/service/check-reports");
          router.refresh();
        }
        return true;
      } catch (err: any) {
        console.error("Batch submit error:", err);
        Swal.fire({
          icon: "error",
          title: "เกิดข้อผิดพลาด",
          text: err.message,
        });
        return false;
      } finally {
        setIsSubmitting(false);
      }
    }

    if (!symptoms.trim()) {
      Swal.fire({
        icon: "warning",
        title: "กรุณาระบุอาการเสีย",
        text: "กรุณาระบุอาการเสียของอุปกรณ์เพื่อประกอบการวินิจฉัย",
        confirmButtonColor: "#ff2301",
      });
      setActiveTab("specs");
      return false;
    }

    setIsSubmitting(true);
    try {
      const payload: InverterCheckReportFormData = {
        equipmentType,
        crNumber: crNumber.trim(),
        checkDate,
        companyCode,
        customerCompany: customerCompany.trim(),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        salesPerson: salesPerson.trim(),
        inspectorName: inspectorName.trim(),
        approvedByName: approvedByName.trim() || undefined,
        approvedDate: approvedDate || undefined,
        inspectorSignature: inspectorSignature || null,
        approverSignature: approverSignature || null,
        convertedJobId: convertedJobId || undefined,
        convertedJobNumber: convertedJobNumber || undefined,
        convertedRepairOrderId: convertedRepairOrderId || undefined,
        inverterBrand: inverterBrand.trim(),
        inverterModel: inverterModel.trim(),
        serialNumber: serialNumber.trim(),
        motorKw: motorKw.trim(),
        applicationLoad: applicationLoad.trim(),
        purchaseDate: purchaseDate || undefined,
        saleDate: saleDate || undefined,
        faultDate: faultDate || undefined,
        warrantyStatus,
        symptoms: symptoms.trim(),
        causeOfFault: causeOfFault.trim(),
        recommendations: recommendations.trim(),
        requireParts: requireParts.filter((p) => p.partName.trim()),
        hasInverterInCabinet,
        diodeMeasurement: {
          ...diodeMeasurement,
          ...(!isEdit && batchItems[0]?.roItemKey
            ? { roItemKey: batchItems[0].roItemKey }
            : {}),
          hasInverter:
            equipmentType === "CONTROL_CABINET"
              ? hasInverterInCabinet
              : equipmentType === "INVERTER",
        },
        powerInputVoltage,
        powerOutputVoltage,
        panelComponentsCheck,
        motorMeasurement,
        photos,
        reportBy: approvedByName.trim() || currentUserName,
      };

      let res;
      if (isEdit && initialData?.id) {
        res = await updateInverterCheckReport(initialData.id, payload);
      } else {
        res = await createInverterCheckReport(payload);
      }

      if (!res.success) {
        Swal.fire({
          icon: "error",
          title: "บันทึกไม่สำเร็จ",
          text: res.error || "เกิดข้อผิดพลาดในการบันทึก",
          confirmButtonColor: "#ff2301",
        });
        setIsSubmitting(false);
        return false;
      }

      if (inspectorSignature) {
        rememberSignatureInStorage(inspectorName.trim() || "inspector", inspectorSignature);
      }
      if (approverSignature) {
        rememberSignatureInStorage(approvedByName.trim() || "approver", approverSignature);
      }

      if (!skipRedirect) {
        Swal.fire({
          icon: "success",
          title: isEdit ? "แก้ไขรายงานเรียบร้อยแล้ว" : "บันทึกรายงานตรวจเช็คเรียบร้อยแล้ว",
          timer: 1500,
          showConfirmButton: false,
        });

        router.push("/service/check-reports");
        router.refresh();
      }
      return true;
    } catch (err: any) {
      console.error("Submit error:", err);
      Swal.fire({
        icon: "error",
        title: "เกิดข้อผิดพลาด",
        text: err.message,
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAndPrint = async () => {
    if (!initialData?.id) return;
    const ok = await handleSubmit(undefined, true);
    if (ok) {
      const targetTab =
        equipmentType === "PUMP"
          ? "pump_th"
          : equipmentType === "MOTOR"
          ? "motor_th"
          : equipmentType === "INVERTER"
          ? "check_list"
          : "cr";
      window.open(
        `/service/check-reports/${initialData.id}/print?tab=${targetTab}`,
        "_blank"
      );
    }
  };

  // Helper renderer for Tab Footer
  const renderTabFooter = () => {
    if (viewMode === "all") return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4 mt-6">
        <button
          type="button"
          disabled={!prevTab}
          onClick={() => prevTab && setActiveTab(prevTab.id)}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{prevTab ? `ย้อนกลับ: ${prevTab.label}` : "ย้อนกลับ"}</span>
        </button>

        <div className="text-xs text-slate-500 font-medium">
          หัวข้อ {currentTabIndex + 1} จาก {tabs.length}
        </div>

        <div className="flex items-center gap-2">
          {nextTab ? (
            <button
              type="button"
              onClick={() => setActiveTab(nextTab.id)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
            >
              <span>ถัดไป: {nextTab.label}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSubmit()}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff2301] to-[#e01f01] hover:from-[#e01f01] hover:to-[#bf1a01] text-white font-bold text-xs flex items-center gap-2 shadow-md shadow-red-500/25 transition-all cursor-pointer"
            >
              <Save className="w-4 h-4 text-white" />
              <span>บันทึกรายงานตรวจเช็ค</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Bar Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/service/check-reports"
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors shadow-2xs"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                {isEdit ? `แก้ไขรายงานตรวจเช็ค (${crNumber})` : "สร้างรายงานตรวจเช็ค & Fault Report ใหม่ (CR)"}
              </h1>
              {initialData?.status && (
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                    STATUS_CONFIG[initialData.status]?.badge || "bg-slate-100 text-slate-600"
                  }`}
                >
                  {STATUS_CONFIG[initialData.status]?.label || initialData.status}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              บันทึกผลการตรวจวัดทางเทคนิคและวิเคราะห์สาเหตุชำรุด แยกตามประเภทอุปกรณ์อย่างชัดเจน
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          {isEdit && initialData && (
            <>
              <button
                type="button"
                onClick={handleSaveAndPrint}
                disabled={isSubmitting}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                title="บันทึกข้อมูลและเปิดหน้าพิมพ์รายงานทันที"
              >
                <Printer className="w-4 h-4 text-slate-500" />
                <span>พิมพ์รายงาน ({EQUIPMENT_TYPE_CONFIG[equipmentType]?.shortLabel || "CR"})</span>
              </button>

              {convertedJobNumber ? (
                <Link
                  href={`/repair-orders/${convertedRepairOrderId || convertedJobId}/edit`}
                  target="_blank"
                  className="px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-[#ff2301] font-bold text-xs flex items-center gap-1.5 border border-red-200 transition-colors"
                >
                  <Wrench className="w-4 h-4" />
                  <span>ใบรับซ่อม: {convertedJobNumber}</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              ) : initialData.status !== "CONVERTED_TO_RO" ? (
                <button
                  type="button"
                  onClick={() => setIsConvertModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#ff2301] to-[#e01f01] hover:from-[#e01f01] hover:to-[#bf1a01] text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-red-500/25 transition-all cursor-pointer"
                >
                  <Wrench className="w-4 h-4" />
                  แปลงเป็นใบรับซ่อม (Convert to RO)
                </button>
              ) : null}
            </>
          )}

          <button
            type="button"
            disabled={isSubmitting || isUploading}
            onClick={() => handleSubmit()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                กำลังบันทึก...
              </>
            ) : (
              <>
                <Save className="w-4 h-4 text-emerald-400" />
                <span>
                  {!isEdit && displayBatchItems.length > 1
                    ? `บันทึก ${selectedBatchIndices.length} รายการ (แยกเลข CR)`
                    : "บันทึกข้อมูล"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* ================= MULTI-ITEM INSPECTION BAR (WHEN CREATING NEW CR) ================= */}
        {!isEdit && (
          <div className="bg-white rounded-2xl border-2 border-indigo-100 shadow-sm p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 flex items-center justify-center font-bold shrink-0">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-slate-800">
                      {displayBatchItems.length > 1
                        ? `รายการเครื่องที่ตรวจเช็ค (${displayBatchItems.length} รายการ)`
                        : "รายการเครื่องที่ตรวจเช็ค (1 รายการ)"}
                    </h3>
                    {displayBatchItems.length > 1 && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        เลือกออกรายงาน {selectedBatchIndices.length} / {displayBatchItems.length} เครื่อง
                      </span>
                    )}
                    {convertedJobNumber && (
                      <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-red-50 text-[#ff2301] border border-red-200">
                        RO: {convertedJobNumber}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {displayBatchItems.length > 1
                      ? "คลิกสลับเครื่องเพื่อกรอกประเภทอุปกรณ์/ค่าที่วัด/รูปถ่ายแยกแต่ละเครื่อง ระบบจะบันทึกแยกเลข CR (-01, -02, ...) ผูกกับใบรับซ่อมเดียวกันให้อัตโนมัติ"
                      : "หากใบรับซ่อมหรือการตรวจเช็คครั้งนี้มีหลายเครื่อง สามารถกดปุ่มเพิ่มรายการเครื่องเพื่อกรอกพร้อมกันในฟอร์มเดียวได้"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {displayBatchItems.length > 1 && (
                  <button
                    type="button"
                    onClick={copyCommonDiagnosisToAllItems}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="คัดลอกอาการเสีย สาเหตุ ข้อเสนอแนะ และสถานะประกันจากเครื่องนี้ไปทุกเครื่อง"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>คัดลอกอาการเสีย/สาเหตุ ไปทุกรายการ</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={addBatchItem}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>เพิ่มรายการเครื่อง</span>
                </button>
              </div>
            </div>

            {displayBatchItems.length > 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                {displayBatchItems.map((it, idx) => {
                  const isActive = idx === activeBatchIdx;
                  const eqCfg = EQUIPMENT_TYPE_CONFIG[it.equipmentType];
                  const previewCr = previewCrByBatchIdx[idx];
                  const photoCount = countItemPhotos(it.photos);
                  const hasSymptoms = Boolean(it.symptoms?.trim());

                  return (
                    <div
                      key={it.uid}
                      onClick={() => switchBatchItem(idx)}
                      className={`relative rounded-xl p-3.5 border text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                        isActive
                          ? "bg-indigo-50/70 border-indigo-600 ring-2 ring-indigo-500/25 shadow-sm"
                          : it.selectedForSave
                          ? "bg-white border-slate-200 hover:border-indigo-300 hover:bg-slate-50/60"
                          : "bg-slate-50/80 border-slate-200/70 opacity-75 hover:opacity-100"
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <label
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer select-none"
                            title="ติ๊กเลือกเพื่อบันทึกออกเลข CR สำหรับเครื่องนี้"
                          >
                            <input
                              type="checkbox"
                              checked={it.selectedForSave}
                              onChange={() => toggleBatchItemSelected(idx)}
                              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                            <span>เครื่องที่ {idx + 1}</span>
                          </label>

                          <div className="flex items-center gap-1">
                            {it.selectedForSave && previewCr ? (
                              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-50 text-[#ff2301] border border-red-200">
                                {previewCr}
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-600">
                                ข้ามบันทึก
                              </span>
                            )}
                            {displayBatchItems.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => removeBatchItem(idx, e)}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                title="ลบรายการเครื่องนี้ออกจากชุดตรวจเช็ค"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-900 text-white">
                            {eqCfg?.shortLabel || it.equipmentType}
                          </span>
                          {it.motorKw && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {it.motorKw}
                            </span>
                          )}
                        </div>

                        <div className="text-xs font-bold text-slate-900 truncate">
                          {[it.inverterBrand, it.inverterModel].filter(Boolean).join(" ") ||
                            "ยังไม่ระบุยี่ห้อ/รุ่น"}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          S/N: {it.serialNumber || "-"}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-1 text-[10px]">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              hasSymptoms ? "text-emerald-600" : "text-amber-600"
                            }`}
                          >
                            {hasSymptoms ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>พร้อมบันทึก</span>
                              </>
                            ) : (
                              <>
                                <AlertCircle className="w-3 h-3" />
                                <span>รอระบุอาการ</span>
                              </>
                            )}
                          </span>
                          {photoCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 font-bold">
                              รูป {photoCount}
                            </span>
                          )}
                        </div>

                        {it.existingCr ? (
                          <Link
                            href={`/service/check-reports/${it.existingCr.id}/edit`}
                            target="_blank"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-bold transition-colors"
                            title={`เครื่องนี้เคยออกใบ ${it.existingCr.crNumber} แล้ว คลิกเพื่อเปิดดู/แก้ไข`}
                          >
                            <span>ออกแล้ว: {it.existingCr.crNumber}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </Link>
                        ) : isActive ? (
                          <span className="font-bold text-indigo-700">กำลังกรอกข้อมูล</span>
                        ) : (
                          <span className="text-slate-400">คลิกเพื่อกรอก</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 1: EQUIPMENT TYPE SELECTION (TOP PRIORITY) ================= */}
        <div className="bg-white rounded-2xl border-2 border-red-100 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 text-[#ff2301] flex items-center justify-center font-bold shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2 flex-wrap">
                  <span>
                    ขั้นตอนที่ 1: เลือกประเภทอุปกรณ์ที่ตรวจเช็ค (Equipment Type){" "}
                    <span className="text-red-500">*</span>
                  </span>
                  {!isEdit && displayBatchItems.length > 1 && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-600 text-white">
                      กำลังกรอกเครื่องที่ {activeBatchIdx + 1} / {displayBatchItems.length}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  เลือกประเภทอุปกรณ์ก่อน เพื่อแยกหัวข้อและแสดงเฉพาะแบบฟอร์มของอุปกรณ์นั้นๆ ทันที
                </p>
              </div>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-red-50 text-[#ff2301] border border-red-200">
              ปัจจุบันเลือก: <b>{EQUIPMENT_TYPE_CONFIG[equipmentType]?.label}</b>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                type: "INVERTER" as const,
                title: "อินเวอร์เตอร์ / Soft Starter",
                sub: "Inverter & Drive System",
                desc: "ตรวจวัดไดโอด Module IGBT, บอร์ดคอนโทรล 24V/10V, ค่าพารามิเตอร์",
                icon: <Zap className="w-5 h-5" />,
              },
              {
                type: "CONTROL_CABINET" as const,
                title: "ตู้คอนโทรลระบบไฟฟ้า",
                sub: "Control Cabinet & Panel",
                desc: "ตรวจวัดแรงดันไฟ Power In/Out และเช็คสภาพอุปกรณ์ในตู้ 13 รายการ",
                icon: <Layers className="w-5 h-5" />,
              },
              {
                type: "MOTOR" as const,
                title: "มอเตอร์ไฟฟ้า (Motor)",
                sub: "Electric Motor Inspection",
                desc: "ตรวจวัดความต้านทานขดลวด (Ω), ค่าฉนวน Megger (MΩ) และสาเหตุชำรุด",
                icon: <Cog className="w-5 h-5" />,
              },
              {
                type: "PUMP" as const,
                title: "ปั๊มน้ำ (Water Pump)",
                sub: "Water Pump Inspection",
                desc: "ตรวจวัดสภาพปั๊มน้ำ ขนาด kW/HP อัตราสูบส่ง Head และสาเหตุชำรุด",
                icon: <Droplets className="w-5 h-5" />,
              },
            ].map((item) => {
              const isSelected = equipmentType === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => handleEquipmentTypeChange(item.type)}
                  className={`relative p-4 rounded-xl text-left border transition-all duration-200 cursor-pointer flex flex-col justify-between group ${
                    isSelected
                      ? "bg-red-50/60 border-[#ff2301] shadow-md shadow-red-500/10 ring-2 ring-red-500/30"
                      : "bg-white border-slate-200/90 hover:border-slate-300 hover:bg-slate-50/60 shadow-2xs"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2.5">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center transition-all ${
                          isSelected
                            ? "bg-[#ff2301] text-white shadow-xs"
                            : "bg-slate-100 text-slate-500 group-hover:bg-slate-200"
                        }`}
                      >
                        {item.icon}
                      </div>
                      {isSelected ? (
                        <span className="flex items-center gap-1 text-[11px] font-bold text-[#ff2301] bg-white px-2 py-0.5 rounded-full border border-red-200 shadow-2xs">
                          <Check className="w-3 h-3 stroke-[2.5]" />
                          เลือกแล้ว
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 group-hover:text-slate-600 font-medium">
                          คลิกเพื่อเลือก
                        </span>
                      )}
                    </div>
                    <div className="font-bold text-xs text-slate-900 mb-0.5">
                      {item.title}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      {item.sub}
                    </div>
                    <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Control Cabinet Configuration (Has Inverter / Soft Starter or Not) */}
          {equipmentType === "CONTROL_CABINET" && (
            <div className="mt-4 pt-4 border-t border-slate-200/80 space-y-2.5 animate-fadeIn">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-bold shadow-xs">
                    <Zap className="w-3.5 h-3.5" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                      <span>โครงสร้างตู้คอนโทรล: ตู้นี้มี อินเวอร์เตอร์ / Soft Starter หรือไม่?</span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          hasInverterInCabinet
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        {hasInverterInCabinet
                          ? <><Check size={11} /> มี อินเวอร์เตอร์ / Soft Starter</>
                          : <><X size={11} /> ไม่มี อินเวอร์เตอร์</>}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      ระบุว่าตู้ควบคุมนี้มี Inverter หรือ Soft Starter หรือไม่ เพื่อเปิดส่วนตรวจวัดไดโอด Module IGBT และบอร์ดคอนโทรล
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setHasInverterInCabinet(true)}
                  className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 cursor-pointer ${
                    hasInverterInCabinet
                      ? "bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/20 shadow-xs"
                      : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60"
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center mt-0.5 shrink-0 transition-colors ${
                      hasInverterInCabinet
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {hasInverterInCabinet && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-blue-600" />
                      <span>มี อินเวอร์เตอร์ / Soft Starter (With Inverter / Soft Starter)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      ตู้ควบคุมที่ขับเคลื่อนด้วย Inverter หรือ Soft Starter: จะมีแท็บตรวจเช็คไดโอด Module IGBT, บอร์ดคอนโทรล 24V/10V, สเปก Inverter เพิ่มเข้ามา
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setHasInverterInCabinet(false);
                    if (activeTab === "inverter_check") {
                      setActiveTab("inspection");
                    }
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 cursor-pointer ${
                    !hasInverterInCabinet
                      ? "bg-slate-50 border-slate-700 ring-2 ring-slate-700/20 shadow-xs"
                      : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60"
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center mt-0.5 shrink-0 transition-colors ${
                      !hasInverterInCabinet
                        ? "border-slate-800 bg-slate-800 text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {!hasInverterInCabinet && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-slate-700" />
                      <span>ไม่มี อินเวอร์เตอร์ / Soft Starter (Without Inverter / Soft Starter)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      ตู้ควบคุมทั่วไป เช่น ตู้สตาร์ทเตอร์ตรง (DOL), Star-Delta, หรือตู้รีเลย์คอนโทรล: ตรวจเช็คเฉพาะ 13 รายการและแรงดันไฟ
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ================= STEP 2: SECTION NAVIGATION TABS & VIEW MODE ================= */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3 flex flex-wrap items-center justify-between gap-3 sticky top-2 z-20">
          {/* Section Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto custom-scrollbar py-0.5">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isActive
                      ? "bg-slate-900 text-white shadow-sm"
                      : "bg-slate-100 hover:bg-slate-200/80 text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? "text-amber-400" : "text-slate-400"}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* View Mode Toggle: Tabbed vs All */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-semibold shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("tabbed")}
              className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                viewMode === "tabbed"
                  ? "bg-white text-slate-900 font-bold shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="แสดงทีละหัวข้อเพื่อความสะดวก ไม่งง"
            >
              <LayoutList className="w-3.5 h-3.5 text-slate-700" />
              <span>ดูทีละหัวข้อ</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("all")}
              className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                viewMode === "all"
                  ? "bg-white text-slate-900 font-bold shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="แสดงทุกหัวข้อในหน้าเดียว"
            >
              <ScrollText className="w-3.5 h-3.5 text-slate-700" />
              <span>แสดงทั้งหมด</span>
            </button>
          </div>
        </div>

        {/* ================= TAB 1: HEADER & CUSTOMER DETAILS ================= */}
        {(viewMode === "all" || activeTab === "customer") && (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/10 text-red-600 flex items-center justify-center font-bold">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    ข้อมูลเอกสารและลูกค้า (Document & Customer)
                  </h3>
                  <p className="text-xs text-slate-500">
                    เลขที่ CR และข้อมูลทั่วไปของการตรวจเช็ค (ออกรายงานหลังใบรับซ่อม)
                  </p>
                </div>
              </div>

              {/* Company Selector */}
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600">สังกัดบริษัท:</span>
                <select
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-red-500"
                >
                  {COMPANY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Linked Repair Order (RO) Block */}
            {convertedJobNumber ? (
              <div className="bg-red-50/70 border border-red-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-red-100 text-[#ff2301] flex items-center justify-center font-bold shrink-0">
                    <Wrench className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-2 flex-wrap">
                      <span>อ้างอิงใบรับซ่อม (Repair Order):</span>
                      <span className="font-mono text-sm text-[#ff2301] font-bold">
                        {convertedJobNumber}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      รายงานนี้ออกหลังจากรับซ่อมและเชื่อมโยงกับใบรับซ่อมเรียบร้อยแล้ว
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/repair-orders/${convertedRepairOrderId || convertedJobId}/edit`}
                    target="_blank"
                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-[#ff2301] bg-white border border-red-200 hover:bg-red-50 transition-colors flex items-center gap-1 shadow-2xs"
                  >
                    <span>เปิดดูใบรับซ่อม</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setConvertedJobNumber("");
                      setConvertedJobId("");
                      setConvertedRepairOrderId("");
                      setLinkedRoOrder(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-red-600 bg-white border border-slate-200 hover:border-red-200 transition-colors cursor-pointer"
                    title="เปลี่ยนการเชื่อมโยงใบรับซ่อม"
                  >
                    เปลี่ยน
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="bg-slate-50/80 border border-dashed border-slate-300 rounded-xl p-3.5 space-y-2 relative"
                ref={roSearchRef}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-slate-600" />
                    <span className="text-xs font-bold text-slate-800">
                      เลือกและอ้างอิงใบรับซ่อม (Select Repair Order)
                    </span>
                    <span className="text-[10px] text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                      แนะนำ: รายงานออกหลังใบรับซ่อม
                    </span>
                  </div>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={roSearchQuery}
                    onChange={(e) => handleRoSearchChange(e.target.value)}
                    onFocus={() => {
                      if (roSearchResults.length > 0) setIsRoDropdownOpen(true);
                    }}
                    placeholder="พิมพ์ค้นหาเลขที่ใบรับซ่อม (เช่น RO67-001) หรือชื่อลูกค้า..."
                    className="w-full text-xs px-3 py-2 pl-9 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-medium"
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  {isSearchingRo && (
                    <Loader2 className="w-4 h-4 text-red-500 animate-spin absolute right-3 top-2.5" />
                  )}
                </div>

                {isRoDropdownOpen && roSearchResults.length > 0 && (
                  <div className="absolute left-3.5 right-3.5 top-full mt-1 bg-white rounded-xl shadow-2xl border border-slate-200 max-h-56 overflow-y-auto z-40 custom-scrollbar p-1.5">
                    <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase">
                      พบใบรับซ่อม ({roSearchResults.length})
                    </div>
                    {roSearchResults.map((order) => {
                      const orderItems = Array.isArray(order.items) ? order.items : [];
                      const firstItem = orderItems[0] || null;
                      return (
                        <div
                          key={order.id}
                          onClick={() => selectRepairOrder(order)}
                          className="p-2 text-xs rounded-lg hover:bg-red-50/60 cursor-pointer border-b border-slate-100 last:border-none flex items-center justify-between transition-colors"
                        >
                          <div>
                            <div className="font-bold text-slate-800 flex items-center gap-2 flex-wrap">
                              <span className="text-[#ff2301] font-mono">{order.job?.jobNumber || "RO"}</span>
                              <span>•</span>
                              <span>{order.customerCompany || order.job?.customerName || "ไม่ระบุชื่อ"}</span>
                              {orderItems.length > 1 && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  {orderItems.length} รายการเครื่อง
                                </span>
                              )}
                              {Array.isArray(order.existingReports) && order.existingReports.length > 0 && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  ออก CR แล้ว {order.existingReports.length} ใบ
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {firstItem
                                ? `${firstItem.brand || ""} ${firstItem.model || ""} (S/N: ${firstItem.serial || "-"})${
                                    orderItems.length > 1 ? ` และอีก ${orderItems.length - 1} รายการ` : ""
                                  }`
                                : "ไม่มีข้อมูลสินค้า"}
                            </div>
                          </div>
                          <span className="text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 px-2 py-1 rounded shrink-0">
                            เลือกใบนี้
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              {/* CR Number */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {!isEdit && displayBatchItems.length > 1
                    ? "เลขที่เอกสาร CR หลัก (รันแยกอัตโนมัติ)"
                    : "เลขที่เอกสาร CR"}{" "}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={crNumber}
                  onChange={(e) => setCrNumber(e.target.value)}
                  placeholder="เช่น CR69-1019"
                  className="w-full text-xs font-mono font-bold px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 text-red-600"
                />
                {!isEdit && displayBatchItems.length > 1 && previewCrNumbersList.length > 0 && (
                  <p className="text-[10px] font-semibold text-indigo-700 mt-1 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-indigo-500 shrink-0" />
                    <span>
                      จะบันทึกเป็น:{" "}
                      <b className="font-mono">
                        {previewCrNumbersList.length > 1
                          ? `${previewCrNumbersList[0]} ถึง ${previewCrNumbersList[previewCrNumbersList.length - 1]}`
                          : previewCrNumbersList[0]}
                      </b>{" "}
                      ({previewCrNumbersList.length} ใบ)
                    </span>
                  </p>
                )}
              </div>

              {/* Check Date */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">วันที่ตรวจเช็ค</label>
                <input
                  type="date"
                  value={checkDate}
                  onChange={(e) => setCheckDate(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                />
              </div>

              {/* Sales Person Searchable Dropdown */}
              <div className="relative" ref={salesDropdownRef}>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700 block">เซลล์ผู้ดูแล (Sales Rep)</label>
                  {salesPerson && (
                    <button
                      type="button"
                      onClick={() => {
                        setSalesPerson("");
                        setSalesSearchQuery("");
                      }}
                      className="text-[10px] text-slate-400 hover:text-red-500 flex items-center gap-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" /> ล้างค่า
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={salesSearchQuery}
                    onChange={(e) => {
                      setSalesSearchQuery(e.target.value);
                      setIsSalesDropdownOpen(true);
                    }}
                    onFocus={() => setIsSalesDropdownOpen(true)}
                    placeholder="พิมพ์ชื่อเซลล์หรือค้นหา..."
                    className="w-full text-xs px-3 py-2 pr-7 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-medium"
                  />
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5 transition-transform cursor-pointer ${
                      isSalesDropdownOpen ? "rotate-180" : ""
                    }`}
                    onClick={() => setIsSalesDropdownOpen(!isSalesDropdownOpen)}
                  />
                </div>

                {isSalesDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-xl border border-slate-200 max-h-56 overflow-y-auto z-40 custom-scrollbar p-1">
                    {filteredSalesUsers.slice(0, 20).map((u) => (
                      <div
                        key={u.id}
                        onClick={() => selectSalesRep(u)}
                        className="px-2.5 py-1.5 text-xs rounded-lg hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                      >
                        <span className="font-medium text-slate-800">{u.fullName}</span>
                        {u.employeeSale?.nickname && (
                          <span className="text-[10px] text-slate-500">({u.employeeSale.nickname})</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Customer & Company Details with Database Search & Auto-Fill */}
            <div className="border-t border-slate-100 pt-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                {/* Customer Company Search */}
                <div className="relative md:col-span-2 lg:col-span-3" ref={searchContainerRef}>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-red-500" />
                      ชื่อบริษัทลูกค้า / ลูกค้า <span className="text-red-500">*</span>
                    </label>
                    {customerCompany && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerCompany("");
                          setCompanySearchQuery("");
                          setSelectedCompanyMeta(null);
                          setAvailableContacts([]);
                        }}
                        className="text-[10px] text-slate-400 hover:text-red-500 flex items-center gap-0.5 cursor-pointer"
                      >
                        <X className="w-3 h-3" /> ล้างข้อมูล
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={companySearchQuery}
                      onChange={(e) => handleCompanySearchChange(e.target.value)}
                      onFocus={() => {
                        setIsCompanyDropdownOpen(true);
                        if (!companySearchQuery.trim() && searchResults.length === 0) {
                          setSearchResults(recentCompanies);
                        }
                      }}
                      placeholder="พิมพ์ชื่อบริษัท, ชื่อผู้ติดต่อ, เลขผู้เสียภาษี หรือเบอร์โทร เพื่อดึงข้อมูลอัตโนมัติ..."
                      className="w-full text-xs px-3 py-2 pr-9 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-medium"
                    />
                    <div className="absolute right-2.5 top-2.5 flex items-center gap-1">
                      {isSearchingCompany ? (
                        <Loader2 className="w-4 h-4 text-red-500 animate-spin" />
                      ) : (
                        <Search className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </div>

                  {isCompanyDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-2xl border border-slate-200 max-h-72 overflow-y-auto z-40 custom-scrollbar p-1.5 divide-y divide-slate-100">
                      <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                        <span>
                          {companySearchQuery.trim()
                            ? `ผลการค้นหา (${searchResults.length})`
                            : `ลูกค้าล่าสุด / แนะนำ (${searchResults.length})`}
                        </span>
                        {isSearchingCompany && (
                          <span className="text-red-500 flex items-center gap-1 font-normal text-[10px]">
                            <Loader2 className="w-3 h-3 animate-spin" /> ค้นหา...
                          </span>
                        )}
                      </div>
                      {searchResults.length > 0 ? (
                        searchResults.map((c) => (
                          <div
                            key={c.id}
                            onClick={() => selectCompany(c)}
                            className="p-2.5 hover:bg-red-50/70 rounded-xl cursor-pointer transition-colors group"
                          >
                            <div className="flex items-center justify-between">
                              <div className="font-bold text-slate-800 group-hover:text-red-600 text-xs">
                                {c.companyName}
                              </div>
                              {c.taxId && (
                                <span className="text-[10px] text-slate-400 font-mono">
                                  Tax: {c.taxId}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {[c.address, c.subDistrict, c.district, c.province].filter(Boolean).join(" ")}
                            </div>
                            {Array.isArray(c.contacts) && c.contacts[0] && (
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                ผู้ติดต่อ: {c.contacts[0].contactName || "-"}{" "}
                                {c.contacts[0].mobilePhone ? `(${c.contacts[0].mobilePhone})` : ""}
                              </div>
                            )}
                          </div>
                        ))
                      ) : isSearchingCompany ? (
                        <div className="p-4 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                          <Loader2 className="w-4 h-4 text-red-500 animate-spin" />
                          กำลังค้นหา...
                        </div>
                      ) : companySearchQuery.trim() ? (
                        <div className="p-3 text-center text-xs text-slate-500">
                          ไม่พบข้อมูลบริษัทที่ตรงกับ &quot;{companySearchQuery}&quot; (สามารถพิมพ์ชื่อนี้ต่อได้เลย)
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* Contact Name */}
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">ผู้ติดต่อ / ลูกค้า:</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="ชื่อบุคคลผู้ติดต่อ"
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-medium"
                  />
                </div>

                {/* Phone */}
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">เบอร์โทรศัพท์:</label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="เช่น 081-234-5678"
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-medium"
                  />
                </div>

                {/* Address */}
                <div className="md:col-span-2 lg:col-span-3">
                  <label className="font-semibold text-slate-700 block mb-1">ที่อยู่ / สถานที่ตรวจเช็ค:</label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="ที่อยู่ลูกค้า หรือ ไซต์งานติดตั้ง"
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-medium"
                  />
                </div>
              </div>
            </div>

            {renderTabFooter()}
          </div>
        )}

        {/* ================= TAB 2: EQUIPMENT SPECS & SYMPTOMS ================= */}
        {(viewMode === "all" || activeTab === "specs") && (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold">
                <Wrench className="w-5 h-5 text-[#ff2301]" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  ข้อมูลสเปกอุปกรณ์ & อาการเสีย ({EQUIPMENT_TYPE_CONFIG[equipmentType]?.label})
                </h3>
                <p className="text-xs text-slate-500">
                  ยี่ห้อ, รุ่น, หมายเลขเครื่อง (S/N), ขนาดกำลัง และรายละเอียดอาการเสีย
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {equipmentType === "CONTROL_CABINET"
                    ? "แบรนด์ / ผู้ประกอบตู้"
                    : equipmentType === "MOTOR"
                    ? "ยี่ห้อมอเตอร์ (Brand)"
                    : equipmentType === "PUMP"
                    ? "ยี่ห้อปั๊มน้ำ (Brand)"
                    : "Inverter ยี่ห้อ (Brand)"} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={inverterBrand}
                  onChange={(e) => setInverterBrand(e.target.value)}
                  placeholder={
                    equipmentType === "CONTROL_CABINET"
                      ? "เช่น TERA GROUP, Schneider"
                      : equipmentType === "MOTOR"
                      ? "เช่น Mitsubishi, Toshiba, Siemens"
                      : equipmentType === "PUMP"
                      ? "เช่น Grundfos, Ebara, Calpeda"
                      : "เช่น INVT, VEICHI, ABB"
                  }
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] font-semibold"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {equipmentType === "CONTROL_CABINET"
                    ? "รุ่นตู้ / รหัสตู้ (Model)"
                    : equipmentType === "MOTOR"
                    ? "รุ่นมอเตอร์ (Model)"
                    : equipmentType === "PUMP"
                    ? "รุ่นปั๊มน้ำ (Model)"
                    : "Model (รุ่น)"} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={inverterModel}
                  onChange={(e) => setInverterModel(e.target.value)}
                  placeholder={
                    equipmentType === "PUMP"
                      ? "เช่น CDX 120/12, CHL 4-30"
                      : "เช่น GD20-011G-4, SI23-D3-2R2G-A"
                  }
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] font-semibold"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Serial No. (หมายเลขเครื่อง)
                </label>
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="S/N จาก Nameplate"
                  className="w-full text-xs font-mono px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301]"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  {EQUIPMENT_TYPE_CONFIG[equipmentType]?.powerUnitLabel || "ขนาดกำลัง (kW)"}:
                </label>
                <input
                  type="text"
                  value={motorKw}
                  onChange={(e) => setMotorKw(e.target.value)}
                  placeholder={
                    equipmentType === "PUMP"
                      ? "เช่น 3 HP / 2.2 kW, 5.5 kW"
                      : "เช่น 2.2 kW, 7.5 kW, 15 kW"
                  }
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301]"
                />
              </div>
            </div>

            {/* If Control Cabinet HAS Inverter / Soft Starter, show Inverter Specs inside Cabinet */}
            {equipmentType === "CONTROL_CABINET" && hasInverterInCabinet && (
              <div className="p-4 rounded-xl border border-blue-200/90 bg-blue-50/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/60 pb-2">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold text-slate-800">
                      สเปก อินเวอร์เตอร์ / Soft Starter ที่ติดตั้งภายในตู้
                    </h4>
                  </div>
                  <span className="text-[10.5px] font-semibold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded border border-blue-200">
                    Internal Inverter / Soft Starter
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      ยี่ห้อ Inverter (Brand):
                    </label>
                    <input
                      type="text"
                      value={diodeMeasurement.inverterBrand || ""}
                      onChange={(e) =>
                        setDiodeMeasurement({
                          ...diodeMeasurement,
                          inverterBrand: e.target.value,
                        })
                      }
                      placeholder="เช่น INVT, Schneider, ABB, Danfoss"
                      className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      รุ่น Inverter (Model):
                    </label>
                    <input
                      type="text"
                      value={diodeMeasurement.inverterModel || ""}
                      onChange={(e) =>
                        setDiodeMeasurement({
                          ...diodeMeasurement,
                          inverterModel: e.target.value,
                        })
                      }
                      placeholder="เช่น GD20-011G-4, ATS48"
                      className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Serial No. Inverter:
                    </label>
                    <input
                      type="text"
                      value={diodeMeasurement.inverterSerial || ""}
                      onChange={(e) =>
                        setDiodeMeasurement({
                          ...diodeMeasurement,
                          inverterSerial: e.target.value,
                        })
                      }
                      placeholder="S/N จาก Nameplate อินเวอร์เตอร์"
                      className="w-full text-xs font-mono px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      ขนาดกำลัง Inverter (kW/HP):
                    </label>
                    <input
                      type="text"
                      value={diodeMeasurement.inverterKw || ""}
                      onChange={(e) =>
                        setDiodeMeasurement({
                          ...diodeMeasurement,
                          inverterKw: e.target.value,
                        })
                      }
                      placeholder="เช่น 11 kW / 15 HP"
                      className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Dates & Warranty Row (Matching MOTOR FAULTY REPORT Excel table columns) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs pt-2 border-t border-slate-100">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  วันที่ซื้อมา (Purchase Date)
                </label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  วันที่ขาย (Sale Date)
                </label>
                <input
                  type="date"
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  วันที่เสีย (Fault Date)
                </label>
                <input
                  type="date"
                  value={faultDate}
                  onChange={(e) => setFaultDate(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  สถานะการรับประกัน (Warranty Status)
                </label>
                <select
                  value={normalizeWarrantyStatus(warrantyStatus)}
                  onChange={(e) => setWarrantyStatus(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] font-semibold"
                >
                  {WARRANTY_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* If INVERTER, show 'อธิบายลักษณะการใช้งาน โหลดของมอเตอร์ อายุการทำงาน' and 'อธิบายสาเหตุการเสีย ช่วงการใช้งานที่เสีย' matching Excel columns 9 & 10 */}
            {equipmentType === "INVERTER" && (
              <div className="space-y-3 pt-2">
                <div className="text-xs bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/90 space-y-2">
                  <label className="font-bold text-slate-800 block flex items-center justify-between">
                    <span>
                      อธิบายลักษณะการใช้งาน โหลดของมอเตอร์ อายุการทำงาน (ตามคอลัมน์ใน Excel) :
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      INVERTER FAULT REPORT — คอลัมน์ที่ 9
                    </span>
                  </label>
                  <textarea
                    rows={2}
                    value={applicationLoad}
                    onChange={(e) => setApplicationLoad(e.target.value)}
                    placeholder="เช่น ใช้งานขับพัดลมระบายอากาศในโรงงาน โหลดมอเตอร์ 11 kW ทำงานวันละ 12 ชม. ใช้งานมาประมาณ 2 ปี"
                    className="w-full text-xs p-3 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] leading-relaxed font-medium"
                  />
                </div>

                <div className="text-xs bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/90 space-y-2">
                  <label className="font-bold text-slate-800 block flex items-center justify-between">
                    <span>
                      อธิบายสาเหตุการเสีย ช่วงการใช้งานที่เสีย (ตามคอลัมน์ใน Excel) :
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      INVERTER FAULT REPORT — คอลัมน์ที่ 10
                    </span>
                  </label>
                  <textarea
                    rows={2}
                    value={causeOfFault}
                    onChange={(e) => {
                      setCauseOfFault(e.target.value);
                      if (!symptoms) setSymptoms(e.target.value);
                    }}
                    placeholder="เช่น เกิดฟ้าผ่าลงหม้อแปลงช่วงฝนตกหนัก ทำให้ Module IGBT ช็อตระเบิด, ไฟตกกระชากทำให้บอร์ดพาวเวอร์เสียหาย"
                    className="w-full text-xs p-3 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] leading-relaxed font-medium"
                  />
                </div>
              </div>
            )}

            {/* If PUMP or MOTOR, also show 'อธิบายสาเหตุการเสีย ช่วงการใช้งานที่เสีย' directly here */}
            {(equipmentType === "PUMP" || equipmentType === "MOTOR") && (
              <div className="text-xs bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/90 space-y-2">
                <label className="font-bold text-slate-800 block flex items-center justify-between">
                  <span>
                    อธิบายสาเหตุการเสีย ช่วงการใช้งานที่เสีย (ตามคอลัมน์ใน Excel) <span className="text-red-500">*</span>:
                  </span>
                  <span className="text-[10px] text-slate-400 font-normal">
                    {equipmentType === "MOTOR" ? "MOTOR FAULTY REPORT — คอลัมน์ที่ 9" : "PUMP FAULTY REPORT"}
                  </span>
                </label>
                <textarea
                  rows={3}
                  value={causeOfFault}
                  onChange={(e) => {
                    setCauseOfFault(e.target.value);
                    if (!symptoms) setSymptoms(e.target.value);
                  }}
                  placeholder="เช่น มอเตอร์ปั๊มน้ำไหม้ ขดลวดช็อตรอบจากการใช้งานต่อเนื่องในบ่อพักน้ำ, ซีลน้ำรั่วเข้าห้องขดลวด, ลูกปืนแตกหมุนติดขัดระหว่างเดินระบบปั๊ม"
                  className="w-full text-xs p-3 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] leading-relaxed font-medium"
                />
              </div>
            )}

            {/* Symptoms Field (matching Excel row) */}
            <div className="text-xs">
              <label className="font-bold text-slate-800 block mb-1.5 flex items-center justify-between">
                <span>อาการ : จากการตรวจเช็ค (Symptoms from Inspection) <span className="text-red-500">*</span>:</span>
                <span className="text-[11px] text-red-500 font-bold">
                  {equipmentType === "INVERTER" ? "INVERTER FAULT REPORT — แถวสีแดงใต้ตาราง" : "ระบุตามที่ลูกค้าแจ้งหรือช่างตรวจสอบพบ"}
                </span>
              </label>
              <textarea
                required
                rows={3}
                value={symptoms}
                onChange={(e) => setSymptoms(e.target.value)}
                placeholder="เช่น เปิดเครื่องไม่ติด ไฟแสดงสถานะไม่ขึ้น, หน้าจอขึ้นเตือน OC / SC, มอเตอร์ไม่หมุน"
                className="w-full text-xs p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] leading-relaxed font-medium"
              />
            </div>

            {/* Recommendations Field (matching Excel row 'ข้อเสนอแนะ : ') */}
            <div className="text-xs">
              <label className="font-bold text-slate-800 block mb-1.5 flex items-center justify-between">
                <span>ข้อเสนอแนะ : จากการตรวจเช็ค (Recommendations) :</span>
                <span className="text-[11px] text-slate-400">
                  ระบุแนวทางแก้ไข ข้อเสนอแนะ หรือการปรับปรุงตู้/อุปกรณ์
                </span>
              </label>
              <textarea
                rows={2}
                value={recommendations}
                onChange={(e) => setRecommendations(e.target.value)}
                placeholder="เช่น แนะนำให้เปลี่ยน Breaker AC, ตรวจเช็คจุดขันแน่นน็อตเทอร์มินอล, ปรับปรุงการระบายอากาศ"
                className="w-full text-xs p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-[#ff2301] leading-relaxed font-medium"
              />
            </div>

            {renderTabFooter()}
          </div>
        )}

        {/* ================= TAB 3: SPECIFIC INSPECTION BY EQUIPMENT TYPE ================= */}
        {(viewMode === "all" || activeTab === "inspection") && (
          <div className="space-y-6">
            {equipmentType === "INVERTER" && (
              <DiodeMeasurementCard
                value={diodeMeasurement}
                onChange={setDiodeMeasurement}
              />
            )}

            {equipmentType === "CONTROL_CABINET" && (
              <PanelComponentsCard
                items={panelComponentsCheck}
                onChange={setPanelComponentsCheck}
                hasInverter={hasInverterInCabinet}
                onNavigateToInverter={() => setActiveTab("inverter_check")}
              />
            )}

            {equipmentType === "MOTOR" && (
              <MotorMeasurementCard
                value={motorMeasurement}
                onChange={setMotorMeasurement}
              />
            )}

            <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
              {renderTabFooter()}
            </div>
          </div>
        )}

        {/* ================= TAB: INVERTER INSPECTION (FOR CONTROL CABINET WITH INVERTER) ================= */}
        {equipmentType === "CONTROL_CABINET" && hasInverterInCabinet &&
          (viewMode === "all" || activeTab === "inverter_check") && (
            <div className="space-y-6">
              <div className="bg-blue-50/90 border border-blue-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-800">
                      ตรวจเช็ค อินเวอร์เตอร์ / Soft Starter ในตู้คอนโทรล (Inverter Inspection)
                    </h3>
                    <p className="text-xs text-slate-500">
                      ตรวจวัดไดโอด Module IGBT, ไฟเลี้ยงบอร์ดคอนโทรล 24V/10V, คาปาซิเตอร์ และค่าพารามิเตอร์
                    </p>
                  </div>
                </div>
                {diodeMeasurement.inverterModel && (
                  <span className="text-xs font-bold px-3 py-1 rounded-full bg-white text-blue-700 border border-blue-200 shadow-2xs">
                    รุ่น Inverter: {diodeMeasurement.inverterBrand || "INVT"} {diodeMeasurement.inverterModel}
                  </span>
                )}
              </div>

              <DiodeMeasurementCard
                value={diodeMeasurement}
                onChange={setDiodeMeasurement}
              />

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
                {renderTabFooter()}
              </div>
            </div>
          )}

        {/* ================= TAB 4: POWER VOLTAGE MEASUREMENT (INVERTER & CABINET) ================= */}
        {(equipmentType === "INVERTER" || equipmentType === "CONTROL_CABINET") &&
          (viewMode === "all" || activeTab === "voltage") && (
            <div className="space-y-6">
              <PowerVoltageCard
                inputVoltage={powerInputVoltage}
                outputVoltage={powerOutputVoltage}
                onInputChange={setPowerInputVoltage}
                onOutputChange={setPowerOutputVoltage}
                onSyncQc={handleSyncQc}
                hasQcData={Boolean(convertedRepairOrderId)}
              />

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
                {renderTabFooter()}
              </div>
            </div>
          )}

        {/* ================= TAB 5: DIAGNOSIS, CAUSE & PARTS ================= */}
        {(viewMode === "all" || activeTab === "diagnosis") && (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  สาเหตุความเสียหายและรายการอะไหล่ที่ต้องใช้ (Diagnosis & Parts)
                </h3>
                <p className="text-xs text-slate-500">
                  ผลการวิเคราะห์สาเหตุ, ข้อเสนอแนะในการซ่อมแซม และรายการอะไหล่ที่ต้องเปลี่ยน
                </p>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    สาเหตุความเสียหาย / ข้อวินิจฉัย (Cause of Fault):
                  </label>
                  <textarea
                    rows={3}
                    value={causeOfFault}
                    onChange={(e) => setCauseOfFault(e.target.value)}
                    placeholder="เช่น Module IGBT ชำรุดเนื่องจากแรงดันกระชาก, คาปาซิเตอร์เสื่อมสภาพ, ความชื้นสะสม"
                    className="w-full text-xs p-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    ข้อเสนอแนะในการซ่อมแซม (Recommendations):
                  </label>
                  <textarea
                    rows={3}
                    value={recommendations}
                    onChange={(e) => setRecommendations(e.target.value)}
                    placeholder="เช่น เปลี่ยนโมดูล IGBT และ Drive Board, ตรวจเช็คระบบกราวด์, ติดตั้ง Surge Protection"
                    className="w-full text-xs p-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Required Parts List */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">
                    อะไหล่ที่ต้องเปลี่ยน (Require Parts):
                  </span>
                  <button
                    type="button"
                    onClick={addPartRow}
                    className="px-3 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่มรายการอะไหล่
                  </button>
                </div>

                <div className="space-y-2">
                  {requireParts.map((part, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={part.partName}
                        onChange={(e) => updatePartRow(idx, "partName", e.target.value)}
                        placeholder={`ชื่อชิ้นส่วนอะไหล่ที่ ${idx + 1} เช่น IGBT Module, Main Board, Capacitor, Fan`}
                        className="flex-1 text-xs px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-amber-500"
                      />
                      <div className="w-24 flex items-center gap-1">
                        <input
                          type="number"
                          min={1}
                          value={part.qty}
                          onChange={(e) =>
                            updatePartRow(idx, "qty", parseInt(e.target.value, 10) || 1)
                          }
                          className="w-16 text-center text-xs px-2 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                        <span className="text-[11px] text-slate-400">ชิ้น</span>
                      </div>
                      {requireParts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removePartRow(idx)}
                          className="p-2 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {renderTabFooter()}
          </div>
        )}

        {/* ================= TAB: PHOTOS ATTACHMENT ================= */}
        {(viewMode === "all" || activeTab === "photos") && (() => {
          const isInverter = equipmentType === "INVERTER";
          const isPump = equipmentType === "PUMP";
          const isMotor = equipmentType === "MOTOR";
          const isCabinet = equipmentType === "CONTROL_CABINET";
          const activeSlots = isInverter
            ? INVERTER_PHOTO_SLOTS
            : isPump
            ? PUMP_PHOTO_SLOTS
            : isMotor
            ? MOTOR_PHOTO_SLOTS
            : isCabinet
            ? CABINET_PHOTO_SLOTS
            : PHOTO_SLOTS;
          const uploadedCount = activeSlots.filter((s) => Boolean(photos[s.key]?.length)).length;
          const totalPhotosCount = activeSlots.reduce((sum, s) => sum + (photos[s.key]?.length || 0), 0);

          return (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                      isInverter
                        ? "bg-amber-500/10 text-amber-600"
                        : isPump
                        ? "bg-blue-500/10 text-blue-600"
                        : isMotor
                        ? "bg-amber-500/10 text-amber-600"
                        : isCabinet
                        ? "bg-blue-500/10 text-blue-600"
                        : "bg-teal-500/10 text-teal-600"
                    }`}
                  >
                    {isInverter ? (
                      <Zap className="w-5 h-5" />
                    ) : isPump ? (
                      <Droplets className="w-5 h-5" />
                    ) : isMotor ? (
                      <Cog className="w-5 h-5" />
                    ) : isCabinet ? (
                      <Layers className="w-5 h-5" />
                    ) : (
                      <ImageIcon className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-800">
                        {isInverter
                          ? "รูปถ่ายอินเวอร์เตอร์ & จุดชำรุดเสียหาย (INVERTER & SOFTSTATER FAULT REPORT)"
                          : isPump
                          ? "รูปถ่ายปั๊มน้ำ & แนบชิ้นส่วนที่เสียหาย (PUMP FAULTY REPORT & ATTACHMENT)"
                          : isMotor
                          ? "รูปถ่ายเนมเพลท & ความเสียหายขดลวดมอเตอร์ (MOTOR FAULTY REPORT)"
                          : isCabinet
                          ? "รูปถ่ายตู้คอนโทรลระบบไฟฟ้า 8 ด้าน (ด้านหน้า, ซ้าย, ขวา, บน, พัดลม, ด้านใน, น็อตเทอร์มินอล, เนมเพลท)"
                          : "รูปถ่ายสินค้าและความเสียหาย (Fault Photos & Nameplate)"}
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          isInverter
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : isPump
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : isMotor
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : isCabinet
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-teal-50 text-teal-700 border-teal-200"
                        }`}
                      >
                        ถ่ายแล้ว {uploadedCount}/{activeSlots.length} หมวด ({totalPhotosCount} รูป)
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {isInverter
                        ? "รูปถ่ายอินเวอร์เตอร์: ด้านหน้า, เนมเพลท, ด้านในตัวเครื่อง, ความเสียหายของบอร์ด และรูปประกอบทุกมุม (อัปโหลดได้หลายรูปต่อช่อง)"
                        : isPump
                        ? "มาตรฐานรายงานปั๊มน้ำ: ป้ายเนมเพลท, ภาพรวมตัวปั๊ม และชิ้นส่วนที่เสียหาย (อัปโหลดได้หลายรูปต่อช่อง)"
                        : isMotor
                        ? "มาตรฐานรายงานมอเตอร์ไฟฟ้า: ป้ายเนมเพลท และจุดชำรุดเสียหายขดลวด 3 สายสี (อัปโหลดได้หลายรูปต่อช่อง)"
                        : isCabinet
                        ? "รูปถ่ายตู้คอนโทรล: ด้านหน้า, ด้านซ้าย, ด้านขวา, ด้านบน, พัดลม, ด้านใน, น็อตเทอร์มินอล และเนมเพลท (อัปโหลดได้หลายรูปต่อช่อง)"
                        : "มาตรฐานรูปถ่ายตรวจเช็คอุปกรณ์ (อัปโหลดได้หลายรูปต่อช่อง)"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {(convertedRepairOrderId || convertedJobNumber) && (
                    <button
                      type="button"
                      onClick={openRoPhotoPicker}
                      disabled={isLoadingRoPhotos}
                      className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#ff2301] border border-red-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      title="เปิดดูและเลือกรูปภาพจากใบรับซ่อม (RO) ที่เชื่อมโยงไว้"
                    >
                      {isLoadingRoPhotos ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5" />
                      )}
                      <span>ดึงรูปจากใบรับซ่อม (RO)</span>
                    </button>
                  )}
                  {isUploading && (
                    <span className="text-xs font-semibold text-teal-600 flex items-center gap-1.5 bg-teal-50 px-3 py-1.5 rounded-lg border border-teal-200">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {uploadProgress
                        ? `กำลังอัปโหลดรูปภาพ (${uploadProgress.current}/${uploadProgress.total})...`
                        : "กำลังอัปโหลดรูปภาพ..."}
                    </span>
                  )}
                </div>
              </div>

              {/* Multi-Unit Photo Distribution Helper Banner */}
              {!isEdit && displayBatchItems.length > 1 && (() => {
                const otherSource = displayBatchItems
                  .map((it, idx) => ({
                    idx,
                    count: countItemPhotos(it.photos),
                    hasMultiPerSlot: CHECK_REPORT_PHOTO_KEYS.some(
                      (k) => (it.photos?.[k]?.length || 0) >= displayBatchItems.length
                    ),
                  }))
                  .find(
                    (x) =>
                      x.idx !== activeBatchIdx &&
                      (x.hasMultiPerSlot || (totalPhotosCount === 0 && x.count > 0))
                  );
                if (!otherSource) return null;

                return (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 text-indigo-900">
                      <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div>
                        <span className="font-bold">
                          เครื่องที่ {otherSource.idx + 1} มีรูปภาพอยู่ {otherSource.count} รูป
                        </span>
                        <span className="text-indigo-700 ml-1.5">
                          {otherSource.hasMultiPerSlot
                            ? "(พบหลายรูปในช่องเดียวกัน สามารถกดแบ่งไปทุกเครื่องอัตโนมัติ หรือย้ายทีละรูปที่มุมล่างของแต่ละช่องได้)"
                            : "(สามารถดึงรูปจากใบรับซ่อม หรือสลับไปที่เครื่องนั้นเพื่อกดย้ายมาเครื่องนี้ได้)"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {otherSource.hasMultiPerSlot && (
                        <button
                          type="button"
                          onClick={() => distributePhotosFromSourceBatchItem(otherSource.idx)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>กระจายรูปจากเครื่องที่ {otherSource.idx + 1} ไปทุกเครื่อง</span>
                        </button>
                      )}
                      {(convertedRepairOrderId || convertedJobNumber) && (
                        <button
                          type="button"
                          onClick={openRoPhotoPicker}
                          disabled={isLoadingRoPhotos}
                          className="px-3 py-1.5 rounded-lg bg-white hover:bg-red-50 text-[#ff2301] border border-red-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>เลือกรูปจาก RO</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Pump Special Callout Box Input */}
              {isPump && (
                <div className="bg-gradient-to-r from-blue-50/80 to-slate-50 border border-blue-200/90 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
                  <div className="space-y-1">
                    <span className="font-bold text-blue-900 flex items-center gap-1.5 text-xs">
                      <AlertCircle className="w-4 h-4 text-blue-600" />
                      <span>หัวข้อปัญหาที่แนบในรายงาน (Page 2 Callout):</span>
                    </span>
                    <span className="text-[11px] text-blue-700 block">
                      ข้อความนี้จะแสดงในกรอบสี่เหลี่ยมด้านบนของรูปชิ้นส่วนที่เสียหายในหน้า 2 (เช่น &quot;ใบพัดปั๊มได้รับการเสียหาย&quot;)
                    </span>
                  </div>
                  <div className="w-full sm:w-1/2">
                    <input
                      type="text"
                      value={causeOfFault}
                      onChange={(e) => {
                        setCauseOfFault(e.target.value);
                        if (!symptoms) setSymptoms(e.target.value);
                      }}
                      placeholder="เช่น ใบพัดปั๊มได้รับการเสียหาย, บูชแตกหักและเสื้อปั๊มสึกหรอ"
                      className="w-full px-3.5 py-2 bg-white border border-blue-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 shadow-2xs"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 text-xs">
                {activeSlots.map((slot) => {
                  const photoList = photos[slot.key] || [];
                  const hasPhotos = photoList.length > 0;
                  const activeIdx = Math.min(
                    selectedPhotoIndex[slot.key] || 0,
                    Math.max(0, photoList.length - 1)
                  );
                  const currentPhotoUrl = photoList[activeIdx];
                  const isSlotUploading = isUploading && uploadingSlot === slot.key;
                  const badge = (slot as any).badge;

                  return (
                    <div
                      key={slot.key}
                      className={`rounded-2xl border transition-all p-3 flex flex-col justify-between ${
                        hasPhotos
                          ? isPump
                            ? "border-blue-300 bg-blue-50/20 shadow-xs"
                            : isMotor
                            ? "border-amber-300 bg-amber-50/20 shadow-xs"
                            : "border-teal-300 bg-teal-50/20 shadow-xs"
                          : "border-slate-200 bg-slate-50/50 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-2">
                        <div className="min-w-0 pr-1">
                          <span className="font-bold text-slate-800 text-xs block truncate" title={slot.title}>
                            {slot.title}
                          </span>
                          <span className="text-[10px] text-slate-400 font-medium block truncate">
                            {slot.enTitle}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {badge && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                isPump
                                  ? "bg-blue-100 text-blue-700"
                                  : isMotor
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {badge}
                            </span>
                          )}
                          {hasPhotos ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                              <Check className="w-3 h-3" /> {photoList.length} รูป
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-200/70 text-slate-600">
                              0 รูป
                            </span>
                          )}
                        </div>
                      </div>

                      {hasPhotos ? (
                        <div className="space-y-2 flex-1 flex flex-col justify-between">
                          {/* Main Preview Container */}
                          <div className="relative group rounded-xl overflow-hidden border border-slate-200 bg-white h-44 flex items-center justify-center shadow-2xs">
                            <img
                              src={currentPhotoUrl}
                              alt={`${slot.title} #${activeIdx + 1}`}
                              className="w-full h-full object-contain p-1 cursor-pointer transition-transform group-hover:scale-102"
                              onClick={() =>
                                setPreviewModal({
                                  url: currentPhotoUrl,
                                  title: `${slot.title} (รูปที่ ${activeIdx + 1}/${photoList.length})`,
                                  category: slot.key,
                                  index: activeIdx,
                                })
                              }
                            />

                            {/* Photo Counter badge */}
                            {photoList.length > 1 && (
                              <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-mono font-semibold pointer-events-none">
                                {activeIdx + 1} / {photoList.length}
                              </div>
                            )}

                            {/* Hover Actions */}
                            <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewModal({
                                    url: currentPhotoUrl,
                                    title: `${slot.title} (รูปที่ ${activeIdx + 1}/${photoList.length})`,
                                    category: slot.key,
                                    index: activeIdx,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-white/95 hover:bg-white text-slate-800 text-xs font-bold transition-all shadow flex items-center gap-1 cursor-pointer"
                              >
                                <Search className="w-3.5 h-3.5" /> ดูรูปใหญ่
                              </button>
                              {photoList.length > 1 && activeIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setAsPrimaryPhoto(slot.key, activeIdx)}
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-all shadow flex items-center gap-1 cursor-pointer"
                                  title="ตั้งเป็นรูปหลักที่จะแสดงในหน้ารายงาน (รูปแรก)"
                                >
                                  <Star className="w-3.5 h-3.5 fill-current" /> ตั้งรูปหลัก
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => removePhoto(slot.key, activeIdx)}
                                className="p-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white transition-all shadow cursor-pointer"
                                title="ลบรูปนี้"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            {isSlotUploading && (
                              <div className="absolute inset-0 bg-white/80 flex flex-col items-center justify-center gap-1 text-teal-600">
                                <Loader2 className="w-5 h-5 animate-spin" />
                                <span className="text-[10px] font-bold">กำลังอัปโหลด...</span>
                              </div>
                            )}
                          </div>

                          {/* Thumbnails Row (if > 1 photo) or Add More Bar */}
                          <div className="space-y-1.5">
                            {photoList.length > 1 && (
                              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5 custom-scrollbar">
                                {photoList.map((url, pIdx) => (
                                  <div
                                    key={pIdx}
                                    onClick={() =>
                                      setSelectedPhotoIndex((prev) => ({ ...prev, [slot.key]: pIdx }))
                                    }
                                    className={`relative group/thumb w-12 h-12 rounded-lg border-2 overflow-hidden shrink-0 cursor-pointer bg-white transition-all ${
                                      pIdx === activeIdx
                                        ? "border-teal-500 ring-2 ring-teal-500/20"
                                        : "border-slate-200 hover:border-slate-400 opacity-70 hover:opacity-100"
                                    }`}
                                  >
                                    <img
                                      src={url}
                                      alt={`Thumb ${pIdx + 1}`}
                                      className="w-full h-full object-cover"
                                    />
                                    {pIdx === 0 && (
                                      <span
                                        className="absolute top-0.5 left-0.5 px-1 rounded bg-amber-500 text-white text-[7.5px] font-bold leading-none py-0.5 shadow-2xs z-10"
                                        title="รูปหลักที่จะแสดงในหน้ารายงาน"
                                      >
                                        หลัก
                                      </span>
                                    )}
                                    <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-black/60 text-white text-[8px] font-mono leading-none py-0.5">
                                      {pIdx + 1}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removePhoto(slot.key, pIdx);
                                      }}
                                      className="absolute top-0 right-0 p-0.5 bg-rose-600 text-white rounded-bl opacity-0 group-hover/thumb:opacity-100 transition-opacity hover:bg-rose-700"
                                      title="ลบรูปนี้"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}

                                {/* Inline Add More Button in Thumbnail Row */}
                                <label className="w-12 h-12 rounded-lg border-2 border-dashed border-teal-300 hover:border-teal-500 hover:bg-teal-50/50 flex flex-col items-center justify-center text-teal-600 shrink-0 cursor-pointer transition-colors" title="เพิ่มรูปภาพ">
                                  <Plus className="w-4 h-4" />
                                  <span className="text-[8px] font-bold leading-none mt-0.5">เพิ่ม</span>
                                  <input
                                    type="file"
                                    multiple
                                    accept="image/*"
                                    className="hidden"
                                    disabled={isUploading}
                                    onChange={(e) => handlePhotoUpload(slot.key, e.target.files)}
                                  />
                                </label>
                              </div>
                            )}

                            {/* Bottom Bar: Title & Action */}
                            <div className="flex items-center justify-between gap-1 py-1 px-2 rounded-lg border border-slate-200 bg-white text-xs">
                              <span className="font-semibold text-slate-700 truncate text-[11px]" title={slot.title}>
                                {slot.title.replace(/^\d+\.\s*/, "")}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                {!isEdit && displayBatchItems.length > 1 && (
                                  displayBatchItems.length === 2 ? (
                                    (() => {
                                      const otherIdx = activeBatchIdx === 0 ? 1 : 0;
                                      return (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            transferPhotoToBatchItem(slot.key, activeIdx, otherIdx, "move")
                                          }
                                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                                          title={`ย้ายรูปที่ ${activeIdx + 1} ในช่องนี้ไปเครื่องที่ ${otherIdx + 1}`}
                                        >
                                          <ArrowRight className="w-3 h-3" /> เครื่อง {otherIdx + 1}
                                        </button>
                                      );
                                    })()
                                  ) : (
                                    <select
                                      value=""
                                      onChange={(e) => {
                                        const targetIdx = parseInt(e.target.value, 10);
                                        if (!Number.isNaN(targetIdx)) {
                                          transferPhotoToBatchItem(slot.key, activeIdx, targetIdx, "move");
                                        }
                                      }}
                                      className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1 py-0.5 cursor-pointer focus:outline-none"
                                      title={`ย้ายรูปที่ ${activeIdx + 1} ในช่องนี้ไปเครื่องอื่น`}
                                    >
                                      <option value="">ย้าย → ...</option>
                                      {displayBatchItems.map((_, tIdx) =>
                                        tIdx !== activeBatchIdx ? (
                                          <option key={tIdx} value={tIdx}>
                                            เครื่อง {tIdx + 1}
                                          </option>
                                        ) : null
                                      )}
                                    </select>
                                  )
                                )}
                                <label className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-600 hover:text-teal-700 hover:underline cursor-pointer shrink-0">
                                  <Plus className="w-3 h-3" /> เพิ่มรูป
                                  <input
                                    type="file"
                                    multiple
                                    accept="image/*"
                                    className="hidden"
                                    disabled={isUploading}
                                    onChange={(e) => handlePhotoUpload(slot.key, e.target.files)}
                                  />
                                </label>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        /* Empty Slot Upload Box */
                        <label
                          className={`border-2 border-dashed rounded-xl h-48 flex flex-col items-center justify-center text-center p-3 cursor-pointer transition-all group ${
                            isPump
                              ? "border-slate-200 hover:border-blue-400 hover:bg-blue-50/30 text-slate-400 hover:text-blue-600"
                              : isMotor
                              ? "border-slate-200 hover:border-amber-400 hover:bg-amber-50/30 text-slate-400 hover:text-amber-600"
                              : "border-slate-200 hover:border-teal-400 hover:bg-teal-50/30 text-slate-400 hover:text-teal-600"
                          }`}
                        >
                          {isSlotUploading ? (
                            <div className="flex flex-col items-center justify-center gap-1 text-teal-600">
                              <Loader2 className="w-6 h-6 animate-spin" />
                              <span className="text-xs font-bold">กำลังอัปโหลด...</span>
                            </div>
                          ) : (
                            <>
                              <div
                                className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 transition-colors ${
                                  isPump
                                    ? "bg-slate-100 group-hover:bg-blue-100 text-slate-400 group-hover:text-blue-600"
                                    : isMotor
                                    ? "bg-slate-100 group-hover:bg-amber-100 text-slate-400 group-hover:text-amber-600"
                                    : "bg-slate-100 group-hover:bg-teal-100 text-slate-400 group-hover:text-teal-600"
                                }`}
                              >
                                <Upload className="w-5 h-5" />
                              </div>
                              <span
                                className={`font-bold text-xs mb-0.5 ${
                                  isPump
                                    ? "text-slate-700 group-hover:text-blue-700"
                                    : isMotor
                                    ? "text-slate-700 group-hover:text-amber-700"
                                    : "text-slate-700 group-hover:text-teal-700"
                                }`}
                              >
                                + อัปโหลดรูปภาพ
                              </span>
                              <span className="text-[10px] text-slate-400 line-clamp-2 px-1">
                                {slot.desc}
                              </span>
                              <span className="text-[9px] text-slate-500 mt-1 bg-white px-2 py-0.5 rounded border border-slate-200 font-medium">
                                เลือกได้หลายรูป
                              </span>
                              <input
                                type="file"
                                multiple
                                accept="image/*"
                                className="hidden"
                                disabled={isUploading}
                                onChange={(e) => handlePhotoUpload(slot.key, e.target.files)}
                              />
                            </>
                          )}
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>

              {renderTabFooter()}
            </div>
          );
        })()}

        {/* ================= TAB 7: SIGNATURES & REVIEW ================= */}
        {(viewMode === "all" || activeTab === "signatures") && (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold">
                <UserCheck className="w-5 h-5 text-[#ff2301]" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  ผู้ลงนามและตรวจสอบ (Signatures & Review)
                </h3>
                <p className="text-xs text-slate-500">
                  แนบลายเซ็นช่างผู้ตรวจเช็คและหัวหน้างานผู้อนุมัติ (วาดบนหน้าจอหรืออัปโหลดรูปลายเซ็นเพื่อแสดงในรีพอร์ต)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              {/* Technician / Inspector Box */}
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3.5 flex flex-col">
                <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                  <User className="w-4 h-4 text-slate-500" />
                  <span>ผู้ทำรายงาน / ช่างผู้ตรวจเช็ค (Inspector)</span>
                </div>

                <SurveySignatureBox
                  title="ลายเซ็นผู้ทำรายงาน / ช่างผู้ตรวจเช็ค"
                  subtitle="วาดลายเซ็นลงในช่อง หรือกดอัปโหลดรูปลายเซ็น"
                  signerName={inspectorName || undefined}
                  value={inspectorSignature}
                  savedKeyName={inspectorName.trim() || "inspector"}
                  accentColor="red"
                  onChange={(nextSig) => setInspectorSignature(nextSig)}
                />

                <div className="relative" ref={inspectorDropdownRef}>
                  <label className="font-semibold text-slate-600 block mb-1">
                    ชื่อผู้ลงนาม (แสดงใต้ลายเซ็นในรีพอร์ต):
                  </label>
                  <input
                    type="text"
                    value={inspectorName}
                    onChange={(e) => {
                      setInspectorName(e.target.value);
                      setIsInspectorDropdownOpen(true);
                    }}
                    onFocus={() => setIsInspectorDropdownOpen(true)}
                    placeholder="เลือกหรือพิมพ์ชื่อช่างผู้ตรวจเช็ค..."
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-bold"
                  />

                  {isInspectorDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-xl border border-slate-200 max-h-52 overflow-y-auto z-40 custom-scrollbar p-1">
                      {filteredInspectors.slice(0, 20).map((u) => (
                        <div
                          key={u.id}
                          onClick={() => selectInspector(u)}
                          className="px-2.5 py-1.5 text-xs rounded-lg hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                        >
                          <span className="font-medium text-slate-800">{u.fullName}</span>
                          <span className="text-[10px] text-slate-500">{u.role}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-600 block mb-1">วันที่ตรวจเช็ค:</label>
                  <input
                    type="date"
                    value={checkDate}
                    onChange={(e) => setCheckDate(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              </div>

              {/* Approver Box */}
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3.5 flex flex-col">
                <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>ผู้ตรวจสอบ / หัวหน้างาน (Approved By)</span>
                </div>

                {canSignSupervisorSlot ? (
                  <SurveySignatureBox
                    title="ลายเซ็นผู้ตรวจสอบ / หัวหน้างาน"
                    subtitle="วาดลายเซ็นลงในช่อง ดึงลายเซ็นเดิม หรือกดอัปโหลดรูปลายเซ็น"
                    signerName={approvedByName || currentUserName || undefined}
                    value={approverSignature}
                    savedKeyName={
                      stripRoleSuffixFromSignerName(
                        currentUserName || approvedByName
                      ) || "approver"
                    }
                    accentColor="slate"
                    onChange={(nextSig) => {
                      setApproverSignature(nextSig);
                      if (nextSig && !approvedDate) {
                        setApprovedDate(new Date().toISOString().split("T")[0]);
                      }
                    }}
                  />
                ) : (
                  <div className="bg-white border border-dashed border-amber-300 rounded-xl p-4 flex-1 min-h-[150px] flex flex-col items-center justify-center text-center gap-2">
                    {approverSignature ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={approverSignature}
                          alt="ลายเซ็นหัวหน้างาน"
                          className="max-h-20 max-w-full object-contain"
                        />
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          หัวหน้างานกดอนุมัติและลงลายเซ็นแล้ว
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="w-9 h-9 rounded-full bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div className="font-bold text-slate-800 text-xs">
                          รอหัวหน้างานกดอนุมัติและลงลายเซ็น (เหมือนใบเบิกภายใน)
                        </div>
                        <p className="text-[11px] text-slate-500 max-w-xs leading-relaxed">
                          ผู้ทำรายงานไม่สามารถใส่ลายเซ็นแทนหัวหน้างานได้ กรุณาเลือกชื่อหัวหน้างานด้านล่าง เมื่อบันทึกแล้วหัวหน้างานจะกดปุ่ม <b>&ldquo;อนุมัติ&rdquo;</b> เพื่อลงลายเซ็นใน Report ด้วยตนเอง
                        </p>
                      </>
                    )}
                  </div>
                )}

                <div className="relative" ref={approverDropdownRef}>
                  <label className="font-semibold text-slate-600 block mb-1">
                    ชื่อหัวหน้างานผู้อนุมัติ (แสดงใต้ลายเซ็นในรีพอร์ต):
                  </label>
                  <input
                    type="text"
                    value={approvedByName}
                    onChange={(e) => {
                      setApprovedByName(e.target.value);
                      setIsApproverDropdownOpen(true);
                    }}
                    onFocus={() => setIsApproverDropdownOpen(true)}
                    placeholder="เลือกหรือพิมพ์ชื่อหัวหน้างานผู้อนุมัติ..."
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 font-bold"
                  />

                  {isApproverDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-xl border border-slate-200 max-h-52 overflow-y-auto z-40 custom-scrollbar p-1">
                      {filteredApprovers.slice(0, 20).map((u) => (
                        <div
                          key={u.id}
                          onClick={() => selectApprover(u)}
                          className="px-2.5 py-1.5 text-xs rounded-lg hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                        >
                          <span className="font-medium text-slate-800">{u.fullName}</span>
                          <span className="text-[10px] text-slate-500">{u.role}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-600 block mb-1">วันที่อนุมัติ:</label>
                  <input
                    type="date"
                    value={approvedDate}
                    onChange={(e) => setApprovedDate(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              </div>
            </div>

            {renderTabFooter()}
          </div>
        )}

        {/* Bottom Sticky Action Bar */}
        <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/90 shadow-xl p-4 flex flex-wrap items-center justify-between gap-4 sticky bottom-4 z-10">
          <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
            <span className="font-bold text-slate-700">เลขที่ CR:</span>
            <span className="font-mono text-red-600 font-bold">
              {!isEdit && displayBatchItems.length > 1 && previewCrNumbersList.length > 0
                ? previewCrNumbersList.length > 1
                  ? `${previewCrNumbersList[0]} .. ${previewCrNumbersList[previewCrNumbersList.length - 1]}`
                  : previewCrNumbersList[0]
                : crNumber || "-"}
            </span>
            {!isEdit && displayBatchItems.length > 1 && (
              <>
                <span>•</span>
                <span className="font-bold text-indigo-700">
                  เครื่องที่ {activeBatchIdx + 1}/{displayBatchItems.length}
                </span>
              </>
            )}
            <span>•</span>
            <span className="font-bold text-slate-700">ประเภท:</span>
            <span className="font-bold text-slate-900">{EQUIPMENT_TYPE_CONFIG[equipmentType]?.shortLabel}</span>
            <span>•</span>
            <span className="font-bold text-slate-700">ลูกค้า:</span>
            <span className="text-slate-900 truncate max-w-xs">{customerCompany || customerName || "-"}</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.push("/service/check-reports")}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={isSubmitting || isUploading}
              onClick={() => handleSubmit()}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#ff2301] to-[#e01f01] hover:from-[#e01f01] hover:to-[#bf1a01] text-white font-bold text-xs flex items-center gap-2 shadow-md shadow-red-500/25 hover:shadow-lg transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  กำลังบันทึก...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 text-white" />
                  <span>
                    {!isEdit && displayBatchItems.length > 1
                      ? `บันทึก ${selectedBatchIndices.length} รายการ`
                      : "บันทึกข้อมูล"}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Convert to Repair Order Modal */}
      {isConvertModalOpen && initialData && (
        <ConvertToRoModal
          isOpen={isConvertModalOpen}
          onClose={() => setIsConvertModalOpen(false)}
          report={initialData}
          users={users}
          onConverted={() => {
            router.refresh();
          }}
        />
      )}

      {/* Fullscreen Photo Lightbox Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="relative max-w-4xl w-full flex flex-col items-center max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="w-full flex items-center justify-between text-white pb-3 px-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-teal-400" />
                <span className="font-bold text-sm sm:text-base">
                  {previewModal.title}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewModal.url}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors flex items-center gap-1.5 text-xs font-semibold"
                  title="เปิดรูปในแท็บใหม่"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span className="hidden sm:inline">เปิดแท็บใหม่</span>
                </a>
                {previewModal.category &&
                  (photos[previewModal.category as PhotoKey]?.length || 0) > 1 &&
                  previewModal.index !== undefined &&
                  previewModal.index > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAsPrimaryPhoto(previewModal.category as PhotoKey, previewModal.index!);
                        setPreviewModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                title: `${prev.title.split("(")[0].trim()} (รูปที่ 1/${photos[prev.category as PhotoKey]?.length || 1})`,
                                index: 0,
                              }
                            : null
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer shadow-xs"
                      title="ตั้งเป็นรูปหลักที่จะแสดงเป็นรูปแรกในรายงาน"
                    >
                      <Star className="w-3.5 h-3.5 fill-current" />
                      <span className="hidden sm:inline">ตั้งเป็นรูปหลัก</span>
                    </button>
                  )}
                {!isEdit &&
                  displayBatchItems.length > 1 &&
                  previewModal.category &&
                  previewModal.index !== undefined && (
                    <div className="flex items-center gap-1">
                      {displayBatchItems.length === 2 ? (
                        (() => {
                          const otherIdx = activeBatchIdx === 0 ? 1 : 0;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                transferPhotoToBatchItem(
                                  previewModal.category as PhotoKey,
                                  previewModal.index!,
                                  otherIdx,
                                  "move"
                                );
                                setPreviewModal(null);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors flex items-center gap-1 text-xs font-semibold cursor-pointer shadow-xs"
                              title={`ย้ายรูปนี้ไปเครื่องที่ ${otherIdx + 1}`}
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">ย้าย → เครื่อง {otherIdx + 1}</span>
                            </button>
                          );
                        })()
                      ) : (
                        <select
                          value=""
                          onChange={(e) => {
                            const tIdx = parseInt(e.target.value, 10);
                            if (!Number.isNaN(tIdx)) {
                              transferPhotoToBatchItem(
                                previewModal.category as PhotoKey,
                                previewModal.index!,
                                tIdx,
                                "move"
                              );
                              setPreviewModal(null);
                            }
                          }}
                          className="px-2 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          <option value="">ย้ายไปเครื่อง...</option>
                          {displayBatchItems.map((_, tIdx) =>
                            tIdx !== activeBatchIdx ? (
                              <option key={tIdx} value={tIdx} className="text-slate-900">
                                เครื่อง {tIdx + 1}
                              </option>
                            ) : null
                          )}
                        </select>
                      )}
                    </div>
                  )}
                {previewModal.category && previewModal.index !== undefined && (
                  <button
                    type="button"
                    onClick={() => {
                      removePhoto(previewModal.category as PhotoKey, previewModal.index);
                      setPreviewModal(null);
                    }}
                    className="p-2 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                    title="ลบรูปนี้"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span className="hidden sm:inline">ลบรูป</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewModal(null)}
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                  title="ปิด"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Image with Navigation */}
            <div className="relative w-full flex items-center justify-center bg-black/40 rounded-2xl overflow-hidden p-2">
              <img
                src={previewModal.url}
                alt={previewModal.title}
                className="max-h-[75vh] max-w-full object-contain rounded-lg shadow-2xl"
              />

              {/* Prev / Next controls if category has multiple photos */}
              {previewModal.category &&
                (photos[previewModal.category as PhotoKey]?.length || 0) > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const list = photos[previewModal.category as PhotoKey] || [];
                        const prevIdx =
                          (previewModal.index! - 1 + list.length) % list.length;
                        setPreviewModal({
                          url: list[prevIdx],
                          title: `${previewModal.title.split("(")[0].trim()} (รูปที่ ${prevIdx + 1}/${list.length})`,
                          category: previewModal.category,
                          index: prevIdx,
                        });
                      }}
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/90 text-white transition-all cursor-pointer shadow-lg"
                      title="รูปก่อนหน้า"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const list = photos[previewModal.category as PhotoKey] || [];
                        const nextIdx = (previewModal.index! + 1) % list.length;
                        setPreviewModal({
                          url: list[nextIdx],
                          title: `${previewModal.title.split("(")[0].trim()} (รูปที่ ${nextIdx + 1}/${list.length})`,
                          category: previewModal.category,
                          index: nextIdx,
                        });
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/90 text-white transition-all cursor-pointer shadow-lg"
                      title="รูปถัดไป"
                    >
                      <ArrowRight className="w-5 h-5" />
                    </button>
                  </>
                )}
            </div>
          </div>
        </div>
      )}

      {/* ================= RO PHOTO PICKER MODAL ================= */}
      {roPhotoModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRoPhotoModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 text-[#ff2301] flex items-center justify-center shrink-0">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                    <span>ดึงรูปภาพจากใบรับซ่อม ({convertedJobNumber || "RO"})</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold">
                      สำหรับ: {roPhotoModal.matchedUnitLabel}
                    </span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    พบรูปภาพในใบรับซ่อมทั้งหมด {roPhotoModal.entries.length} รูป — ระบบเลือกชุดที่แนะนำสำหรับเครื่องนี้ให้เบื้องต้น สามารถติ๊กปรับเพิ่ม/ลดได้
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRoPhotoModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Select Bar */}
            <div className="px-5 py-2.5 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set<string>();
                    roPhotoModal.entries.forEach((e) => {
                      if (roPhotoModal.recommendedUrls.has(e.url)) next.add(e.id);
                    });
                    setRoPhotoModal((prev) => (prev ? { ...prev, selectedIds: next } : null));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold transition-colors cursor-pointer"
                >
                  เลือกชุดแนะนำ ({roPhotoModal.matchedUnitLabel})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set(roPhotoModal.entries.map((e) => e.id));
                    setRoPhotoModal((prev) => (prev ? { ...prev, selectedIds: next } : null));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition-colors cursor-pointer"
                >
                  เลือกทั้งหมด ({roPhotoModal.entries.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRoPhotoModal((prev) => (prev ? { ...prev, selectedIds: new Set() } : null))
                  }
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 font-semibold transition-colors cursor-pointer"
                >
                  ล้างการเลือก
                </button>
              </div>

              <div className="flex items-center gap-3 text-[11px]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="radio"
                    name="roPhotoApplyMode"
                    checked={roPhotoModal.applyMode === "replace"}
                    onChange={() =>
                      setRoPhotoModal((prev) => (prev ? { ...prev, applyMode: "replace" } : null))
                    }
                    className="text-[#ff2301] focus:ring-[#ff2301]"
                  />
                  <span>แทนที่เฉพาะช่องที่เลือก</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="radio"
                    name="roPhotoApplyMode"
                    checked={roPhotoModal.applyMode === "merge"}
                    onChange={() =>
                      setRoPhotoModal((prev) => (prev ? { ...prev, applyMode: "merge" } : null))
                    }
                    className="text-[#ff2301] focus:ring-[#ff2301]"
                  />
                  <span>เพิ่มต่อท้าย (ไม่ซ้ำ)</span>
                </label>
              </div>
            </div>

            {/* Grouped Photos Grid */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 custom-scrollbar">
              {(() => {
                const slotDefs =
                  equipmentType === "INVERTER"
                    ? INVERTER_PHOTO_SLOTS
                    : equipmentType === "PUMP"
                    ? PUMP_PHOTO_SLOTS
                    : equipmentType === "MOTOR"
                    ? MOTOR_PHOTO_SLOTS
                    : equipmentType === "CONTROL_CABINET"
                    ? CABINET_PHOTO_SLOTS
                    : PHOTO_SLOTS;

                const grouped = new Map<CheckReportPhotoKey, RoPhotoPoolEntry[]>();
                roPhotoModal.entries.forEach((entry) => {
                  const arr = grouped.get(entry.crKey) || [];
                  arr.push(entry);
                  grouped.set(entry.crKey, arr);
                });

                return Array.from(grouped.entries()).map(([crKey, items]) => {
                  const slotMeta =
                    slotDefs.find((s) => s.key === crKey) ||
                    PHOTO_SLOTS.find((s) => s.key === crKey);
                  return (
                    <div key={crKey} className="space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-1">
                        <span className="text-xs font-bold text-slate-800">
                          {slotMeta?.title || crKey}
                          <span className="text-slate-400 font-normal ml-1.5">
                            ({items.length} รูปใน RO)
                          </span>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                        {items.map((entry, idxInGroup) => {
                          const isSelected = roPhotoModal.selectedIds.has(entry.id);
                          const isRecommended = roPhotoModal.recommendedUrls.has(entry.url);
                          const alreadyInReport = (photos[entry.crKey] || []).includes(entry.url);
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => {
                                setRoPhotoModal((prev) => {
                                  if (!prev) return null;
                                  const next = new Set(prev.selectedIds);
                                  if (next.has(entry.id)) next.delete(entry.id);
                                  else next.add(entry.id);
                                  return { ...prev, selectedIds: next };
                                });
                              }}
                              className={`relative rounded-xl border-2 p-1.5 text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                                isSelected
                                  ? "border-[#ff2301] bg-red-50/40 ring-2 ring-red-500/20"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              }`}
                            >
                              <div className="relative h-28 w-full rounded-lg overflow-hidden bg-slate-100 flex items-center justify-center">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={entry.url}
                                  alt={`${entry.roKey} #${idxInGroup + 1}`}
                                  className="w-full h-full object-contain"
                                />
                                <span
                                  className={`absolute top-1.5 left-1.5 w-5 h-5 rounded-md flex items-center justify-center text-white font-bold shadow ${
                                    isSelected ? "bg-[#ff2301]" : "bg-black/40 border border-white/60"
                                  }`}
                                >
                                  {isSelected && <Check className="w-3.5 h-3.5" />}
                                </span>
                                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/65 text-white text-[9px] font-mono">
                                  #{idxInGroup + 1}
                                </span>
                                {isRecommended && (
                                  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-bold shadow">
                                    แนะนำ
                                  </span>
                                )}
                              </div>
                              <div className="px-0.5 space-y-0.5">
                                <div className="text-[10px] font-semibold text-slate-600 truncate" title={entry.sourceLabel}>
                                  {entry.sourceLabel}
                                </div>
                                {alreadyInReport && (
                                  <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    มีในรายงานนี้แล้ว
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-600">
                เลือกแล้ว <span className="text-[#ff2301] font-bold">{roPhotoModal.selectedIds.size}</span> รูป
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRoPhotoModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={applySelectedRoPhotos}
                  disabled={roPhotoModal.selectedIds.size === 0}
                  className="px-4 py-2 rounded-xl bg-[#ff2301] hover:bg-[#e01f01] text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>นำเข้ารูปที่เลือก ({roPhotoModal.selectedIds.size} รูป)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
