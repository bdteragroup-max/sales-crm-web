export const CLEANING_PROJECT_TYPES = [
  'บ้านพักอาศัย',
  'โรงพยาบาล',
  'บริษัท',
  'โรงงาน',
  'โรงเรียน',
  'อื่นๆ',
] as const;

export const CLEANING_JOB_TYPES = [
  'ล้างแผง',
  'ตรวจเช็คระบบ',
  'ล้างแผง และตรวจเช็คระบบ',
  'อื่นๆ',
] as const;

export const SOLAR_CLEANING_STATUS_META: Record<
  string,
  { label: string; badgeClass: string; pdfBg: string; pdfColor: string }
> = {
  Draft: {
    label: 'เตรียมเอกสาร (Draft)',
    badgeClass: 'bg-gray-100 text-gray-700 border-gray-200',
    pdfBg: '#f3f4f6',
    pdfColor: '#374151',
  },
  'Precheck Ready': {
    label: 'พร้อมเข้าหน้างาน (รอลูกค้าเซ็น)',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    pdfBg: '#fffbeb',
    pdfColor: '#92400e',
  },
  'Customer Signed': {
    label: 'ลูกค้าเซ็นแล้ว (รอทำ Report)',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    pdfBg: '#eff6ff',
    pdfColor: '#1d4ed8',
  },
  'Report Drafting': {
    label: 'กำลังจัดทำ Report',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    pdfBg: '#eef2ff',
    pdfColor: '#4338ca',
  },
  'Pending Manager Sign': {
    label: 'รอ MGR โปรเจค/เซอร์วิสเซ็น',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
    pdfBg: '#fff7ed',
    pdfColor: '#c2410c',
  },
  Completed: {
    label: 'เสร็จสมบูรณ์ (อนุมัติเรียบร้อย)',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    pdfBg: '#ecfdf5',
    pdfColor: '#047857',
  },
};

export function getSolarCleaningStatusMeta(status?: string | null) {
  return (
    SOLAR_CLEANING_STATUS_META[status || 'Draft'] || {
      label: status || 'Draft',
      badgeClass: 'bg-gray-100 text-gray-700 border-gray-200',
      pdfBg: '#f3f4f6',
      pdfColor: '#374151',
    }
  );
}

export interface CleaningWorkItem {
  no: number;
  detail: string;
  remark: string;
}

export interface PhotoNoteSection {
  photos: string[];
  photoNotes?: string[];
  remark: string;
}

export type InspectionPassStatus = 'PASS' | 'NOT_PASS';

export type VisualCheckCondition = 'NORMAL' | 'ABNORMAL' | '';

export interface VisualCheckTableItem {
  no: string;
  label: string;
  wiringStatus: VisualCheckCondition;
  cabinetStatus: VisualCheckCondition;
}

export interface VisualInspectionSection {
  equipmentList: string[];
  visualCheckItems?: VisualCheckTableItem[];
  photos: string[];
  photoNotes?: string[];
  status: InspectionPassStatus;
  remark: string;
}

export interface AcVoltageInverterEntry {
  inverterName: string;
  voltRS: string;
  voltRT: string;
  voltST: string;
  photos: string[];
  photoNotes?: string[];
  status: InspectionPassStatus;
  remark: string;
}

export interface DcStringMeasurement {
  label: string;
  value: string;
}

export interface DcChannelInverterEntry {
  inverterName: string;
  strings: DcStringMeasurement[];
  photos: string[];
  photoNotes?: string[];
  status: InspectionPassStatus;
  remark: string;
}

export interface ThermoCheckpointEntry {
  title: string;
  photos: string[];
  photoNotes?: string[];
  status: InspectionPassStatus;
  remark: string;
}

export interface ThermoScanSection {
  netaDescription: string;
  cameraModel: string;
  checkpoints: ThermoCheckpointEntry[];
}

export type MonitoringConnectionStatus = 'ONLINE' | 'OFFLINE';

export interface MonitoringSection {
  status: MonitoringConnectionStatus;
  offlineReason: string;
  photos: string[];
  photoNotes?: string[];
  remark: string;
}

export type ReportSectionKey =
  | 'cleaning'
  | 'visualInspection'
  | 'acVoltage'
  | 'dcVoltage'
  | 'dcCurrent'
  | 'thermoScan'
  | 'monitoring'
  | 'systemTestSummary';

export const REPORT_SECTION_ORDER: ReportSectionKey[] = [
  'cleaning',
  'visualInspection',
  'acVoltage',
  'dcVoltage',
  'dcCurrent',
  'thermoScan',
  'monitoring',
  'systemTestSummary',
];

export const REPORT_SECTION_META: Record<
  ReportSectionKey,
  { label: string; shortLabel: string; thDesc: string }
> = {
  cleaning: {
    label: 'Cleaning PV Solar',
    shortLabel: 'Cleaning PV Solar',
    thDesc: 'ภาพถ่ายการล้างทำความสะอาดแผงโซลาร์',
  },
  visualInspection: {
    label: 'Visual Inspection',
    shortLabel: 'Visual Inspection',
    thDesc: 'ตรวจสอบสภาพโดยรวมของอุปกรณ์ในระบบไฟฟ้า',
  },
  acVoltage: {
    label: 'AC Voltage System',
    shortLabel: 'AC Voltage',
    thDesc: 'ตรวจวัดค่าแรงดันไฟฟ้า AC Output',
  },
  dcVoltage: {
    label: 'DC Voltage System',
    shortLabel: 'DC Voltage',
    thDesc: 'ตรวจวัดแรงดันไฟฟ้า DC Input',
  },
  dcCurrent: {
    label: 'DC Current System',
    shortLabel: 'DC Current',
    thDesc: 'ตรวจวัดกระแสไฟฟ้า DC Input',
  },
  thermoScan: {
    label: 'Thermo Scan Check',
    shortLabel: 'Thermo Scan',
    thDesc: 'ตรวจเช็คภาพความร้อนอุปกรณ์ไฟฟ้า',
  },
  monitoring: {
    label: 'Monitoring',
    shortLabel: 'Monitoring',
    thDesc: 'ตรวจสอบระบบติดตามการทำงานและการเชื่อมต่อออนไลน์',
  },
  systemTestSummary: {
    label: 'System test results',
    shortLabel: 'System Test Results',
    thDesc: 'สรุปผลการตรวจสอบระบบโดยรวม',
  },
};

export interface CustomReportSection {
  id: string;
  title: string;
  subtitle: string;
  hasStatus: boolean;
  status: InspectionPassStatus;
  description: string;
  photos: string[];
  photoNotes?: string[];
  remark: string;
}

export type ElectricalCheckMode = 'BOTH' | 'AC' | 'DC';

export function resolveElectricalChecks(mode?: ElectricalCheckMode | string | null): {
  mode: ElectricalCheckMode;
  includeAc: boolean;
  includeDc: boolean;
} {
  const m = String(mode || '').toUpperCase().trim();
  const normalized: ElectricalCheckMode = m === 'AC' ? 'AC' : m === 'DC' ? 'DC' : 'BOTH';
  return {
    mode: normalized,
    includeAc: normalized !== 'DC',
    includeDc: normalized !== 'AC',
  };
}

export type ManagerSignMode = 'BOTH' | 'ANY' | 'PM' | 'SM';

export interface ResolvedManagerSignConfig {
  mode: ManagerSignMode;
  showProjectMgr: boolean;
  showServiceMgr: boolean;
  requiresBoth: boolean;
}

/** Resolves which manager signature(s) are active/displayed for a report. */
export function resolveManagerSignConfig(
  mode?: ManagerSignMode | string | null
): ResolvedManagerSignConfig {
  const m = String(mode || '').toUpperCase().trim();
  const normalized: ManagerSignMode =
    m === 'PM' || m === 'SM' || m === 'ANY' || m === 'BOTH' ? (m as ManagerSignMode) : 'BOTH';
  return {
    mode: normalized,
    showProjectMgr: normalized !== 'SM',
    showServiceMgr: normalized !== 'PM',
    requiresBoth: normalized === 'BOTH',
  };
}

/** Returns true when required manager signature(s) under the selected mode are present. */
export function areManagerSignaturesComplete(params: {
  mode?: ManagerSignMode | string | null;
  projectMgrSignUrl?: string | null;
  serviceMgrSignUrl?: string | null;
}): boolean {
  const hasPm = Boolean(params.projectMgrSignUrl);
  const hasSm = Boolean(params.serviceMgrSignUrl);
  const { mode } = resolveManagerSignConfig(params.mode);
  if (mode === 'PM') return hasPm;
  if (mode === 'SM') return hasSm;
  if (mode === 'ANY') return hasPm || hasSm;
  return hasPm && hasSm;
}

/** Returns which manager roles are still needed to approve or notify for a document. */
export function getNeededManagerSigners(params: {
  mode?: ManagerSignMode | string | null;
  projectMgrSignUrl?: string | null;
  serviceMgrSignUrl?: string | null;
}): { needProjectMgr: boolean; needServiceMgr: boolean } {
  const hasPm = Boolean(params.projectMgrSignUrl);
  const hasSm = Boolean(params.serviceMgrSignUrl);
  const { mode } = resolveManagerSignConfig(params.mode);
  if (mode === 'PM') {
    return { needProjectMgr: !hasPm, needServiceMgr: false };
  }
  if (mode === 'SM') {
    return { needProjectMgr: false, needServiceMgr: !hasSm };
  }
  if (mode === 'ANY') {
    const done = hasPm || hasSm;
    return { needProjectMgr: !done, needServiceMgr: !done };
  }
  return { needProjectMgr: !hasPm, needServiceMgr: !hasSm };
}

export interface SolarCleaningReportData {
  coverSubtitle: string;
  electricalCheckMode?: ElectricalCheckMode;
  managerSignMode?: ManagerSignMode;
  enabledSections?: Record<ReportSectionKey, boolean>;
  cleaningBefore: PhotoNoteSection;
  cleaningDuring: PhotoNoteSection;
  cleaningAfter: PhotoNoteSection;
  visualInspection: VisualInspectionSection;
  acVoltageSystems: AcVoltageInverterEntry[];
  dcVoltageSystems: DcChannelInverterEntry[];
  dcCurrentSystems: DcChannelInverterEntry[];
  thermoScan: ThermoScanSection;
  monitoring: MonitoringSection;
  customSections?: CustomReportSection[];
  overallRemark: string;
}

export interface SolarCleaningRecord {
  id: string;
  docNumber: string;
  companyCode: string;
  status: string;
  projectId?: string | null;
  projectName: string;
  location?: string | null;
  customerName: string;
  customerPhone?: string | null;
  inspectorNames?: string | null;
  systemSizeKwp?: string | null;
  inspectionRound?: string | null;
  inspectionDate: string | Date;
  reportDate?: string | Date | null;

  projectTypes: string[];
  projectTypeOther?: string | null;
  jobTypes: string[];
  jobTypeOther?: string | null;
  workItems: CleaningWorkItem[];
  additionalDetail?: string | null;
  checkInCustomerSignUrl?: string | null;
  checkInCustomerName?: string | null;
  checkInAt?: string | Date | null;
  checkOutCustomerSignUrl?: string | null;
  checkOutCustomerName?: string | null;
  checkOutAt?: string | Date | null;
  inspectorSignUrl?: string | null;
  inspectorSignerName?: string | null;

  reportTitle?: string | null;
  reportData: SolarCleaningReportData;
  overallResult: InspectionPassStatus | string;
  projectMgrSignUrl?: string | null;
  projectMgrId?: string | null;
  projectMgrName?: string | null;
  projectMgrSignedAt?: string | Date | null;
  serviceMgrSignUrl?: string | null;
  serviceMgrId?: string | null;
  serviceMgrName?: string | null;
  serviceMgrSignedAt?: string | Date | null;

  createdById: string;
  updatedById?: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;

  createdBy?: { id: string; fullName: string; role?: string } | null;
  projectMgrUser?: { id: string; fullName: string; role?: string } | null;
  serviceMgrUser?: { id: string; fullName: string; role?: string } | null;
  project?: {
    id: string;
    projectNumber: string;
    name: string;
    clientName?: string | null;
    siteAddress?: string | null;
  } | null;
}

export interface SelectableProjectOption {
  id: string;
  projectNumber: string;
  name: string;
  clientName?: string | null;
  siteAddress?: string | null;
  projectCategory?: string | null;
  siteTeamMembers?: string | null;
  siteSupervisor?: string | null;
  job?: {
    companyCode?: string | null;
  } | null;
}

export interface SelectableCustomerOption {
  id: string;
  companyName: string;
  customerType?: string | null;
  taxId?: string | null;
  fullAddress: string;
  phone: string;
  contactName: string;
}

export interface SelectableEmployeeOption {
  id: string;
  employeeId?: string | null;
  fullName: string;
  role?: string | null;
}

export const DEFAULT_REPORT_TITLE =
  'รายงานการบำรุงรักษาและตรวจเช็คระบบผลิตไฟฟ้าจากพลังงานแสงอาทิตย์';

export const DEFAULT_THERMO_CAMERA = 'Ponpe Instruments Thermal Imaging Camera';

export const DEFAULT_NETA_STATEMENT =
  'ตามข้อกำหนดของ International Electrical Testing Association (NETA) ได้เสนอแนะให้พิจารณาดำเนินการแก้ไขจุดที่เกิดความร้อนสูง เมื่ออุณหภูมิที่เกิดขึ้นมีค่าแตกต่าง (ΔT) สูงกว่า 15 องศาเซลเซียส เมื่อเทียบกับจุดอื่นๆ ที่ทำงานในลักษณะเดียวกันในสภาวะแวดล้อมและโหลดใกล้เคียงกัน หรือ เมื่อ ΔT บริเวณส่วนประกอบไฟฟ้าต่างๆ มีอุณหภูมิสูงกว่า 60 องศาเซลเซียส หรือมากกว่าพิกัดอุณหภูมิใช้งานของอุปกรณ์ประเภทนั้นๆ ตามที่กำหนดใน Data sheet ของตัวอุปกรณ์ ซึ่งจากการตรวจเช็คไม่พบจุดที่มีความร้อนสูงผิดปกติ';

export const STANDARD_CLEANING_WORK_PRESET: CleaningWorkItem[] = [
  { no: 1, detail: 'ทำความสะอาดแผงโซลาร์เซลล์และตรวจสอบสภาพภายนอก (PV Panel Cleaning)', remark: '' },
  { no: 2, detail: 'ตรวจสอบสภาพอุปกรณ์ไฟฟ้า ตู้ AC / DC Box และจุดเชื่อมต่อ (Visual Inspection)', remark: '' },
  { no: 3, detail: 'ตรวจวัดค่าแรงดันไฟฟ้า AC Output ของ Inverter (R-S, R-T, S-T)', remark: '' },
  { no: 4, detail: 'ตรวจวัดค่าแรงดันไฟฟ้า DC และกระแสไฟฟ้า DC ของแต่ละ String', remark: '' },
  { no: 5, detail: 'ตรวจเช็คภาพความร้อนด้วยอุปกรณ์ Thermo Scan (AC Box / DC Box / ตู้ควบคุม)', remark: '' },
];

export function createEmptyWorkItems(): CleaningWorkItem[] {
  return [1, 2, 3, 4, 5].map((no) => ({ no, detail: '', remark: '' }));
}

export function createDefaultAcInverter(index = 1): AcVoltageInverterEntry {
  return {
    inverterName: `INVERTER NO.${index}`,
    voltRS: '',
    voltRT: '',
    voltST: '',
    photos: [],
    photoNotes: [],
    status: 'PASS',
    remark: '',
  };
}

export function createDefaultDcInverter(index = 1): DcChannelInverterEntry {
  return {
    inverterName: `INVERTER NO.${index}`,
    strings: [1, 2, 3, 4].map((s) => ({ label: `STRING NO.${s}`, value: '' })),
    photos: [],
    photoNotes: [],
    status: 'PASS',
    remark: '',
  };
}

export function createDefaultThermoCheckpoint(title = 'AC BOX'): ThermoCheckpointEntry {
  return {
    title,
    photos: [],
    photoNotes: [],
    status: 'PASS',
    remark: '',
  };
}

export function createDefaultCustomSection(index = 1): CustomReportSection {
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: `หัวข้อตรวจสอบเพิ่มเติม #${index}`,
    subtitle: 'รายละเอียดผลการตรวจสอบ',
    hasStatus: true,
    status: 'PASS',
    description: '',
    photos: [],
    photoNotes: [],
    remark: '',
  };
}

export function createDefaultEnabledSections(
  electricalCheckMode?: ElectricalCheckMode | string | null
): Record<ReportSectionKey, boolean> {
  const { includeAc, includeDc } = resolveElectricalChecks(electricalCheckMode);
  return {
    cleaning: true,
    visualInspection: true,
    acVoltage: includeAc,
    dcVoltage: includeDc,
    dcCurrent: includeDc,
    thermoScan: true,
    monitoring: true,
    systemTestSummary: true,
  };
}

export function resolveEnabledReportSections(
  reportData?: Partial<SolarCleaningReportData> | null
): Record<ReportSectionKey, boolean> {
  const fallback = createDefaultEnabledSections(reportData?.electricalCheckMode);
  const raw = reportData?.enabledSections;
  if (!raw || typeof raw !== 'object') return fallback;
  const rawObj = raw as Partial<Record<ReportSectionKey, unknown>>;
  const result = { ...fallback };
  for (const key of REPORT_SECTION_ORDER) {
    if (typeof rawObj[key] === 'boolean') {
      result[key] = rawObj[key] as boolean;
    }
  }
  return result;
}

export interface ComputedReportSectionNumbers {
  cleaning: number;
  visualInspection: number;
  acVoltage: number;
  dcVoltage: number;
  dcCurrent: number;
  thermoScan: number;
  monitoring: number;
  customById: Record<string, number>;
  systemTestSummary: number;
  totalActiveCount: number;
}

/**
 * Dynamically assigns sequential 1..N section numbers across all enabled standard
 * sections and custom sections so Form UI, Validation, and PDF always match.
 */
export function computeReportSectionNumbers(
  reportData?: Partial<SolarCleaningReportData> | null
): ComputedReportSectionNumbers {
  const enabled = resolveEnabledReportSections(reportData);
  const customList = Array.isArray(reportData?.customSections) ? reportData!.customSections! : [];
  let seq = 1;
  const customById: Record<string, number> = {};

  const cleaning = enabled.cleaning ? seq++ : 0;
  const visualInspection = enabled.visualInspection ? seq++ : 0;
  const acVoltage = enabled.acVoltage ? seq++ : 0;
  const dcVoltage = enabled.dcVoltage ? seq++ : 0;
  const dcCurrent = enabled.dcCurrent ? seq++ : 0;
  const thermoScan = enabled.thermoScan ? seq++ : 0;
  const monitoring = enabled.monitoring ? seq++ : 0;

  for (const cs of customList) {
    if (cs && cs.id) {
      customById[cs.id] = seq++;
    }
  }

  const systemTestSummary = enabled.systemTestSummary ? seq++ : 0;

  return {
    cleaning,
    visualInspection,
    acVoltage,
    dcVoltage,
    dcCurrent,
    thermoScan,
    monitoring,
    customById,
    systemTestSummary,
    totalActiveCount: seq - 1,
  };
}

export const DEFAULT_VISUAL_CHECK_ITEMS: VisualCheckTableItem[] = [
  { no: '1.1', label: 'SOLAR INVERTER จำนวน ... ตัว', wiringStatus: 'NORMAL', cabinetStatus: 'NORMAL' },
  { no: '1.2', label: 'AC BOX จำนวน ... ใบ', wiringStatus: 'NORMAL', cabinetStatus: 'NORMAL' },
  { no: '1.3', label: 'DC BOX จำนวน ... ใบ', wiringStatus: 'NORMAL', cabinetStatus: 'NORMAL' },
  { no: '1.4', label: 'COMMUNICATION BOX จำนวน ... ใบ', wiringStatus: 'NORMAL', cabinetStatus: 'NORMAL' },
  { no: '1.5', label: 'GROUNDING UNIT', wiringStatus: 'NORMAL', cabinetStatus: 'NORMAL' },
  { no: '1.6', label: 'SOLAR PV (สภาพแผงเซลล์แสงอาทิตย์)', wiringStatus: 'NORMAL', cabinetStatus: 'NORMAL' },
];

export function createDefaultReportData(): SolarCleaningReportData {
  return {
    coverSubtitle: 'PROJECT: SOLAR ROOFTOP',
    electricalCheckMode: 'BOTH',
    managerSignMode: 'BOTH',
    enabledSections: createDefaultEnabledSections('BOTH'),
    cleaningBefore: { photos: [], photoNotes: [], remark: '' },
    cleaningDuring: { photos: [], photoNotes: [], remark: '' },
    cleaningAfter: { photos: [], photoNotes: [], remark: '' },
    visualInspection: {
      equipmentList: [
        '1. INVERTER จำนวน ... ชุด',
        '2. AC BOX จำนวน ... ตู้',
        '3. DC BOX จำนวน ... ตู้',
        '4. COMMUNICATION BOX จำนวน ... ตู้',
      ],
      visualCheckItems: DEFAULT_VISUAL_CHECK_ITEMS.map((item) => ({ ...item })),
      photos: [],
      photoNotes: [],
      status: 'PASS',
      remark: '',
    },
    acVoltageSystems: [createDefaultAcInverter(1)],
    dcVoltageSystems: [createDefaultDcInverter(1)],
    dcCurrentSystems: [createDefaultDcInverter(1)],
    thermoScan: {
      netaDescription: DEFAULT_NETA_STATEMENT,
      cameraModel: DEFAULT_THERMO_CAMERA,
      checkpoints: [createDefaultThermoCheckpoint('AC BOX')],
    },
    monitoring: {
      status: 'ONLINE',
      offlineReason: '',
      photos: [],
      photoNotes: [],
      remark: '',
    },
    customSections: [],
    overallRemark: '',
  };
}

export function normalizeWorkItems(raw: unknown): CleaningWorkItem[] {
  if (!Array.isArray(raw)) return createEmptyWorkItems();
  const normalized = raw
    .map((row, idx) => {
      const obj = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
      return {
        no: Number(obj.no) || idx + 1,
        detail: typeof obj.detail === 'string' ? obj.detail : '',
        remark: typeof obj.remark === 'string' ? obj.remark : '',
      };
    });
  return normalized.length > 0 ? normalized : createEmptyWorkItems();
}

function normalizePhotosWithNotes(
  rawPhotos: unknown,
  rawNotes: unknown
): { photos: string[]; photoNotes: string[] } {
  if (!Array.isArray(rawPhotos)) return { photos: [], photoNotes: [] };
  const notesArr = Array.isArray(rawNotes) ? rawNotes : [];
  const photos: string[] = [];
  const photoNotes: string[] = [];

  rawPhotos.forEach((rawUrl, idx) => {
    const cleanUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!cleanUrl) return;
    photos.push(cleanUrl);
    photoNotes.push(typeof notesArr[idx] === 'string' ? notesArr[idx] : '');
  });

  return { photos, photoNotes };
}

function normalizePassStatus(val: unknown): InspectionPassStatus {
  return String(val || '').toUpperCase() === 'NOT_PASS' ? 'NOT_PASS' : 'PASS';
}

export function normalizeReportData(raw: unknown): SolarCleaningReportData {
  const base = createDefaultReportData();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const parsePhotoNote = (sec: unknown): PhotoNoteSection => {
    const s = sec && typeof sec === 'object' ? (sec as Record<string, unknown>) : {};
    const { photos, photoNotes } = normalizePhotosWithNotes(s.photos, s.photoNotes);
    return {
      photos,
      photoNotes,
      remark: typeof s.remark === 'string' ? s.remark : '',
    };
  };

  const viObj =
    obj.visualInspection && typeof obj.visualInspection === 'object'
      ? (obj.visualInspection as Record<string, unknown>)
      : {};
  const viMedia = normalizePhotosWithNotes(viObj.photos, viObj.photoNotes);
  const equipmentRaw = Array.isArray(viObj.equipmentList)
    ? viObj.equipmentList.map((e) => (typeof e === 'string' ? e : '')).filter((e) => e !== undefined)
    : base.visualInspection.equipmentList;

  const acRaw = Array.isArray(obj.acVoltageSystems) ? obj.acVoltageSystems : [];
  const acVoltageSystems: AcVoltageInverterEntry[] =
    acRaw.length > 0
      ? acRaw.map((item, idx) => {
          const it = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          const media = normalizePhotosWithNotes(it.photos, it.photoNotes);
          return {
            inverterName:
              typeof it.inverterName === 'string' && it.inverterName.trim()
                ? it.inverterName
                : `INVERTER NO.${idx + 1}`,
            voltRS: typeof it.voltRS === 'string' ? it.voltRS : String(it.voltRS ?? ''),
            voltRT: typeof it.voltRT === 'string' ? it.voltRT : String(it.voltRT ?? ''),
            voltST: typeof it.voltST === 'string' ? it.voltST : String(it.voltST ?? ''),
            photos: media.photos,
            photoNotes: media.photoNotes,
            status: normalizePassStatus(it.status),
            remark: typeof it.remark === 'string' ? it.remark : '',
          };
        })
      : base.acVoltageSystems;

  const parseDcList = (arr: unknown, fallback: DcChannelInverterEntry[]): DcChannelInverterEntry[] => {
    if (!Array.isArray(arr) || arr.length === 0) return fallback;
    return arr.map((item, idx) => {
      const it = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const media = normalizePhotosWithNotes(it.photos, it.photoNotes);
      const stringsRaw = Array.isArray(it.strings) ? it.strings : [];
      const strings: DcStringMeasurement[] =
        stringsRaw.length > 0
          ? stringsRaw.map((st, sIdx) => {
              const sObj = st && typeof st === 'object' ? (st as Record<string, unknown>) : {};
              return {
                label:
                  typeof sObj.label === 'string' && sObj.label.trim()
                    ? sObj.label
                    : `STRING NO.${sIdx + 1}`,
                value: typeof sObj.value === 'string' ? sObj.value : String(sObj.value ?? ''),
              };
            })
          : createDefaultDcInverter(idx + 1).strings;

      return {
        inverterName:
          typeof it.inverterName === 'string' && it.inverterName.trim()
            ? it.inverterName
            : `INVERTER NO.${idx + 1}`,
        strings,
        photos: media.photos,
        photoNotes: media.photoNotes,
        status: normalizePassStatus(it.status),
        remark: typeof it.remark === 'string' ? it.remark : '',
      };
    });
  };

  const tsObj =
    obj.thermoScan && typeof obj.thermoScan === 'object'
      ? (obj.thermoScan as Record<string, unknown>)
      : {};
  const checkpointsRaw = Array.isArray(tsObj.checkpoints) ? tsObj.checkpoints : [];
  const checkpoints: ThermoCheckpointEntry[] =
    checkpointsRaw.length > 0
      ? checkpointsRaw.map((cp, idx) => {
          const c = cp && typeof cp === 'object' ? (cp as Record<string, unknown>) : {};
          const media = normalizePhotosWithNotes(c.photos, c.photoNotes);
          return {
            title:
              typeof c.title === 'string' && c.title.trim()
                ? c.title
                : `จุดตรวจเช็ค #${idx + 1}`,
            photos: media.photos,
            photoNotes: media.photoNotes,
            status: normalizePassStatus(c.status),
            remark: typeof c.remark === 'string' ? c.remark : '',
          };
        })
      : base.thermoScan.checkpoints;

  const normalizeVisualCondition = (val: unknown): VisualCheckCondition => {
    const s = String(val || '').toUpperCase().trim();
    if (s === 'NORMAL') return 'NORMAL';
    if (s === 'ABNORMAL') return 'ABNORMAL';
    return '';
  };

  const visualCheckRaw = Array.isArray(viObj.visualCheckItems) ? viObj.visualCheckItems : [];
  const visualCheckItems: VisualCheckTableItem[] =
    visualCheckRaw.length > 0
      ? visualCheckRaw.map((row, idx) => {
          const rObj = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
          return {
            no: typeof rObj.no === 'string' && rObj.no.trim() ? rObj.no : `1.${idx + 1}`,
            label: typeof rObj.label === 'string' ? rObj.label : '',
            wiringStatus: normalizeVisualCondition(rObj.wiringStatus),
            cabinetStatus: normalizeVisualCondition(rObj.cabinetStatus),
          };
        })
      : base.visualInspection.visualCheckItems || DEFAULT_VISUAL_CHECK_ITEMS.map((i) => ({ ...i }));

  const monObj =
    obj.monitoring && typeof obj.monitoring === 'object'
      ? (obj.monitoring as Record<string, unknown>)
      : {};
  const monMedia = normalizePhotosWithNotes(monObj.photos, monObj.photoNotes);
  const monStatus: MonitoringConnectionStatus =
    String(monObj.status || '').toUpperCase().trim() === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';

  const resolvedElecMode = resolveElectricalChecks(
    typeof obj.electricalCheckMode === 'string' ? obj.electricalCheckMode : undefined
  ).mode;
  const enabledSections = resolveEnabledReportSections({
    electricalCheckMode: resolvedElecMode,
    enabledSections:
      obj.enabledSections && typeof obj.enabledSections === 'object'
        ? (obj.enabledSections as Record<ReportSectionKey, boolean>)
        : undefined,
  });

  const customRaw = Array.isArray(obj.customSections) ? obj.customSections : [];
  const customSections: CustomReportSection[] = customRaw.map((rawSec, idx) => {
    const cs = rawSec && typeof rawSec === 'object' ? (rawSec as Record<string, unknown>) : {};
    const media = normalizePhotosWithNotes(cs.photos, cs.photoNotes);
    return {
      id:
        typeof cs.id === 'string' && cs.id.trim()
          ? cs.id.trim()
          : `custom-${idx + 1}`,
      title: typeof cs.title === 'string' ? cs.title : `หัวข้อตรวจสอบเพิ่มเติม #${idx + 1}`,
      subtitle: typeof cs.subtitle === 'string' ? cs.subtitle : '',
      hasStatus: typeof cs.hasStatus === 'boolean' ? cs.hasStatus : true,
      status: normalizePassStatus(cs.status),
      description: typeof cs.description === 'string' ? cs.description : '',
      photos: media.photos,
      photoNotes: media.photoNotes,
      remark: typeof cs.remark === 'string' ? cs.remark : '',
    };
  });

  return {
    coverSubtitle:
      typeof obj.coverSubtitle === 'string' && obj.coverSubtitle.trim()
        ? obj.coverSubtitle
        : base.coverSubtitle,
    electricalCheckMode: resolvedElecMode,
    managerSignMode: resolveManagerSignConfig(
      typeof obj.managerSignMode === 'string' ? obj.managerSignMode : undefined
    ).mode,
    enabledSections,
    cleaningBefore: parsePhotoNote(obj.cleaningBefore),
    cleaningDuring: parsePhotoNote(obj.cleaningDuring),
    cleaningAfter: parsePhotoNote(obj.cleaningAfter),
    visualInspection: {
      equipmentList: Array.isArray(viObj.equipmentList)
        ? equipmentRaw
        : base.visualInspection.equipmentList,
      visualCheckItems,
      photos: viMedia.photos,
      photoNotes: viMedia.photoNotes,
      status: normalizePassStatus(viObj.status),
      remark: typeof viObj.remark === 'string' ? viObj.remark : '',
    },
    acVoltageSystems,
    dcVoltageSystems: parseDcList(obj.dcVoltageSystems, base.dcVoltageSystems),
    dcCurrentSystems: parseDcList(obj.dcCurrentSystems, base.dcCurrentSystems),
    thermoScan: {
      netaDescription:
        typeof tsObj.netaDescription === 'string' && tsObj.thermoScan !== null
          ? tsObj.netaDescription
          : base.thermoScan.netaDescription,
      cameraModel:
        typeof tsObj.cameraModel === 'string' && tsObj.cameraModel.trim()
          ? tsObj.cameraModel
          : base.thermoScan.cameraModel,
      checkpoints,
    },
    monitoring: {
      status: monStatus,
      offlineReason: typeof monObj.offlineReason === 'string' ? monObj.offlineReason : '',
      photos: monMedia.photos,
      photoNotes: monMedia.photoNotes,
      remark: typeof monObj.remark === 'string' ? monObj.remark : '',
    },
    customSections,
    overallRemark: typeof obj.overallRemark === 'string' ? obj.overallRemark : '',
  };
}

export function collectAllReportPhotoUrls(record: Partial<SolarCleaningRecord> | null | undefined): string[] {
  if (!record) return [];
  const urls: string[] = [];
  const add = (u?: string | null) => {
    const clean = (u || '').trim();
    if (clean && !clean.startsWith('data:')) urls.push(clean);
  };

  add(record.checkInCustomerSignUrl);
  add(record.checkOutCustomerSignUrl);
  add(record.inspectorSignUrl);

  const report = normalizeReportData(record.reportData);
  const enabled = resolveEnabledReportSections(report);
  const { showProjectMgr, showServiceMgr } = resolveManagerSignConfig(report.managerSignMode);
  if (showProjectMgr) add(record.projectMgrSignUrl);
  if (showServiceMgr) add(record.serviceMgrSignUrl);

  if (enabled.cleaning) {
    report.cleaningBefore.photos.forEach(add);
    report.cleaningDuring.photos.forEach(add);
    report.cleaningAfter.photos.forEach(add);
  }
  if (enabled.visualInspection) {
    report.visualInspection.photos.forEach(add);
  }
  if (enabled.acVoltage) {
    report.acVoltageSystems.forEach((inv) => inv.photos.forEach(add));
  }
  if (enabled.dcVoltage) {
    report.dcVoltageSystems.forEach((inv) => inv.photos.forEach(add));
  }
  if (enabled.dcCurrent) {
    report.dcCurrentSystems.forEach((inv) => inv.photos.forEach(add));
  }
  if (enabled.thermoScan) {
    report.thermoScan.checkpoints.forEach((cp) => cp.photos.forEach(add));
  }
  if (enabled.monitoring) {
    report.monitoring.photos.forEach(add);
  }
  (report.customSections || []).forEach((cs) => cs.photos.forEach(add));

  return Array.from(new Set(urls));
}

export function countReportPhotos(reportData: SolarCleaningReportData): number {
  const enabled = resolveEnabledReportSections(reportData);
  const customCount = (reportData.customSections || []).reduce(
    (sum, cs) => sum + cs.photos.length,
    0
  );
  return (
    (enabled.cleaning
      ? reportData.cleaningBefore.photos.length +
        reportData.cleaningDuring.photos.length +
        reportData.cleaningAfter.photos.length
      : 0) +
    (enabled.visualInspection ? reportData.visualInspection.photos.length : 0) +
    (enabled.acVoltage
      ? reportData.acVoltageSystems.reduce((sum, i) => sum + i.photos.length, 0)
      : 0) +
    (enabled.dcVoltage
      ? reportData.dcVoltageSystems.reduce((sum, i) => sum + i.photos.length, 0)
      : 0) +
    (enabled.dcCurrent
      ? reportData.dcCurrentSystems.reduce((sum, i) => sum + i.photos.length, 0)
      : 0) +
    (enabled.thermoScan
      ? reportData.thermoScan.checkpoints.reduce((sum, c) => sum + c.photos.length, 0)
      : 0) +
    (enabled.monitoring ? reportData.monitoring.photos.length : 0) +
    customCount
  );
}

export const REPORT_OVERALL_REMARK_ELEMENT_ID = 'report-overall-remark';
export const REPORT_MONITORING_OFFLINE_REASON_ELEMENT_ID = 'report-monitoring-offline-reason';

/** Returns true when the required overall inspection summary/recommendation is blank (only when enabled). */
export function isOverallRemarkMissing(reportData: SolarCleaningReportData): boolean {
  const enabled = resolveEnabledReportSections(reportData);
  if (!enabled.systemTestSummary) return false;
  return !(reportData.overallRemark || '').trim();
}

/** Returns true when Monitoring is enabled and status is OFFLINE without an explanation. */
export function isMonitoringOfflineReasonMissing(
  reportData: SolarCleaningReportData
): boolean {
  const enabled = resolveEnabledReportSections(reportData);
  if (!enabled.monitoring) return false;
  return (
    reportData.monitoring.status === 'OFFLINE' &&
    !(reportData.monitoring.offlineReason || '').trim()
  );
}

export interface MissingReportRemarkItem {
  id: string;
  label: string;
}

export function findMissingReportPhotoNotes(
  reportData: SolarCleaningReportData
): MissingReportRemarkItem[] {
  const missing: MissingReportRemarkItem[] = [];
  const enabled = resolveEnabledReportSections(reportData);
  const nums = computeReportSectionNumbers(reportData);

  const checkSection = (
    sectionPrefix: string,
    sectionLabel: string,
    photos: string[],
    photoNotes?: string[]
  ) => {
    const notes = photoNotes || [];
    photos.forEach((_, photoIdx) => {
      if (!(notes[photoIdx] || '').trim()) {
        missing.push({
          id: `photo-note-${sectionPrefix}-${photoIdx}`,
          label: `${sectionLabel} รูปที่ #${photoIdx + 1}`,
        });
      }
    });
  };

  if (enabled.cleaning) {
    checkSection(
      'cleaningBefore',
      `${nums.cleaning}.1 ภาพก่อนล้าง`,
      reportData.cleaningBefore.photos,
      reportData.cleaningBefore.photoNotes
    );
    checkSection(
      'cleaningDuring',
      `${nums.cleaning}.2 ระหว่างปฏิบัติงาน`,
      reportData.cleaningDuring.photos,
      reportData.cleaningDuring.photoNotes
    );
    checkSection(
      'cleaningAfter',
      `${nums.cleaning}.3 หลังทำความสะอาด`,
      reportData.cleaningAfter.photos,
      reportData.cleaningAfter.photoNotes
    );
  }
  if (enabled.visualInspection) {
    checkSection(
      'visualInspection',
      `${nums.visualInspection}. Visual Inspection`,
      reportData.visualInspection.photos,
      reportData.visualInspection.photoNotes
    );
  }
  if (enabled.acVoltage) {
    reportData.acVoltageSystems.forEach((inv, idx) =>
      checkSection(
        `ac-${idx}`,
        `${nums.acVoltage}. AC (${inv.inverterName || `INV#${idx + 1}`})`,
        inv.photos,
        inv.photoNotes
      )
    );
  }
  if (enabled.dcVoltage) {
    reportData.dcVoltageSystems.forEach((inv, idx) =>
      checkSection(
        `dc-volt-${idx}`,
        `${nums.dcVoltage}. DC Volt (${inv.inverterName || `INV#${idx + 1}`})`,
        inv.photos,
        inv.photoNotes
      )
    );
  }
  if (enabled.dcCurrent) {
    reportData.dcCurrentSystems.forEach((inv, idx) =>
      checkSection(
        `dc-curr-${idx}`,
        `${nums.dcCurrent}. DC Current (${inv.inverterName || `INV#${idx + 1}`})`,
        inv.photos,
        inv.photoNotes
      )
    );
  }
  if (enabled.thermoScan) {
    reportData.thermoScan.checkpoints.forEach((cp, idx) =>
      checkSection(
        `thermo-${idx}`,
        `${nums.thermoScan}. Thermo (${cp.title || `จุดที่ ${idx + 1}`})`,
        cp.photos,
        cp.photoNotes
      )
    );
  }
  if (enabled.monitoring) {
    checkSection(
      'monitoring',
      `${nums.monitoring}. Monitoring`,
      reportData.monitoring.photos,
      reportData.monitoring.photoNotes
    );
  }
  (reportData.customSections || []).forEach((cs) => {
    const secNo = nums.customById[cs.id] || 0;
    checkSection(
      `custom-${cs.id}`,
      `${secNo}. ${cs.title || 'หัวข้อเพิ่มเติม'}`,
      cs.photos,
      cs.photoNotes
    );
  });

  return missing;
}

// ── RBAC Permissions ──────────────────────────────────────────────
function normRole(role?: string | null): string {
  return (role || '').toLowerCase().trim();
}

export function isSuperAdminRole(role?: string | null): boolean {
  const r = normRole(role);
  return ['super_admin', 'super admin', 'superadmin', 'ซุปเปอร์แอดมิน', 'ผู้ดูแลระบบ'].some((k) =>
    r.includes(k)
  );
}

export function canSignSolarCleaningAsProjectMgr(role?: string | null): boolean {
  if (!role) return false;
  if (isSuperAdminRole(role)) return true;
  const r = normRole(role);
  return (
    r === 'project manager' ||
    r === 'engineering mgr.' ||
    r === 'ผู้จัดการโปรเจค' ||
    r === 'ผู้จัดการโครงการ' ||
    r === 'หัวหน้าโปรเจค' ||
    r === 'หัวหน้าโปรเจกต์' ||
    r === 'หัวหน้าโครงการ' ||
    (r.includes('project') && (r.includes('manager') || r.includes('mgr') || r.includes('หัวหน้า'))) ||
    (r.includes('engineering') && (r.includes('manager') || r.includes('mgr') || r.includes('หัวหน้า')))
  );
}

export function canSignSolarCleaningAsServiceMgr(role?: string | null): boolean {
  if (!role) return false;
  if (isSuperAdminRole(role)) return true;
  const r = normRole(role);
  return (
    r === 'service engineer mgr.' ||
    r === 'manager technician' ||
    r === 'ผู้จัดการเซอร์วิส' ||
    r === 'หัวหน้าเซอร์วิส' ||
    r === 'หัวหน้าเซอร์วิช' ||
    (r.includes('service') && (r.includes('manager') || r.includes('mgr') || r.includes('หัวหน้า'))) ||
    ((r.includes('เซอร์วิส') || r.includes('เซอร์วิช')) &&
      (r.includes('manager') || r.includes('mgr') || r.includes('ผู้จัดการ') || r.includes('หัวหน้า')))
  );
}

/**
 * Full-visibility roles that can view, edit, and delete all solar-cleaning
 * records: Super Admin, Admin Project, Project, Project Manager, Service,
 * Service Manager, and Accounting.
 */
export function canViewAllSolarCleaningRole(role?: string | null): boolean {
  if (!role) return false;
  if (
    isSuperAdminRole(role) ||
    canSignSolarCleaningAsProjectMgr(role) ||
    canSignSolarCleaningAsServiceMgr(role)
  ) {
    return true;
  }
  const r = normRole(role);
  return (
    r === 'project' ||
    r === 'admin project' ||
    r === 'project admin' ||
    r.includes('project') ||
    r.includes('โปรเจค') ||
    r.includes('โปรเจกต์') ||
    r.includes('แอดมินโครงการ') ||
    r === 'service' ||
    r === 'service engineer' ||
    r.includes('service') ||
    r.includes('เซอร์วิส') ||
    r.includes('เซอร์วิช') ||
    r === 'บริการ' ||
    r.includes('ฝ่ายบริการ') ||
    r === 'บัญชี' ||
    r === 'ผู้จัดการฝ่ายบัญชี' ||
    r === 'ap' ||
    r.includes('บัญชี') ||
    r.includes('accounting') ||
    r.includes('accountant') ||
    r.includes('finance') ||
    r.includes('การเงิน') ||
    r.includes('เจ้าหนี้')
  );
}

/**
 * Module entry access is open to all authenticated departments/roles.
 */
export function canAccessSolarCleaningRole(role?: string | null): boolean {
  return Boolean(normRole(role));
}

/**
 * Create, edit, and delete capabilities are open to all authenticated roles
 * (scoped to own records unless `canViewAllSolarCleaningRole(role)` is true).
 */
export function canEditSolarCleaningRole(role?: string | null): boolean {
  return canAccessSolarCleaningRole(role);
}

const PERSON_HONORIFIC_PREFIX_RE =
  /^(?:ว่าที่ร้อยตรี|ว่าที่ร้อยโท|ว่าที่ร้อยเอก|ว่าที่\s*ร\.?\s*ต\.?|ว่าที่\s*ร\.?\s*ท\.?|ว่าที่\s*ร\.?\s*อ\.?|นางสาว|น\.?\s*ส\.?|นาย|นาง|คุณ|ดร\.?|ผศ\.?|รศ\.?|ศ\.?|ช่าง|หัวหน้า|พี่|mr\.?|mrs\.?|ms\.?|miss|eng\.?)\s*/iu;

function normalizePersonNameForInspectorMatch(raw?: string | null): {
  fullCompact: string;
  bareCompact: string;
  tokens: string[];
} {
  const withoutParens = String(raw || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/^\s*\d+[.)]\s*/g, ' ')
    .trim()
    .toLowerCase();

  if (!withoutParens) {
    return { fullCompact: '', bareCompact: '', tokens: [] };
  }

  let stripped = withoutParens.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 2; i++) {
    const next = stripped.replace(PERSON_HONORIFIC_PREFIX_RE, '').trim();
    if (next === stripped) break;
    stripped = next;
  }

  const fullCompact = withoutParens.replace(/[\s.\-_]+/g, '');
  const bareCompact = stripped.replace(/[\s.\-_]+/g, '');
  const tokens = stripped
    .split(/[\s.\-_]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  return { fullCompact, bareCompact, tokens };
}

/**
 * Extracts clean search keywords (e.g. first name / last name without honorific prefix)
 * from a user's fullName so SQL `ILIKE` matches both `"นายพลพจน์..."` and `"นาย พลพจน์..."`.
 */
export function extractInspectorSearchKeywords(userFullName?: string | null): string[] {
  const norm = normalizePersonNameForInspectorMatch(userFullName);
  if (norm.tokens.length > 0) {
    return Array.from(new Set(norm.tokens.filter((t) => t.length >= 2))).slice(0, 3);
  }
  if (norm.bareCompact.length >= 3) {
    return [norm.bareCompact];
  }
  return [];
}

/**
 * Checks whether `userFullName` matches the assigned Inspector (`inspectorSignerName`
 * or any member listed in `inspectorNames`), tolerating spacing differences after Thai
 * prefixes (e.g. `"นายพลพจน์ มะณีออน"` vs `"นาย พลพจน์ มะณีออน"`) and role suffixes.
 */
export function isSolarCleaningInspectorMatch(
  userFullName?: string | null,
  inspectorSignerName?: string | null,
  inspectorNames?: string | null
): boolean {
  const userNorm = normalizePersonNameForInspectorMatch(userFullName);
  if (userNorm.bareCompact.length < 4) {
    return false;
  }

  const rawSources = [inspectorSignerName, inspectorNames].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0
  );
  if (rawSources.length === 0) return false;

  for (const src of rawSources) {
    const candidates = src
      .split(/[,;/|\r\n]+|\s+(?:และ|&|\+)\s+|\b\d+\.\s*/u)
      .map((part) => part.trim())
      .filter(Boolean);

    for (const candidate of candidates) {
      const candNorm = normalizePersonNameForInspectorMatch(candidate);
      if (candNorm.bareCompact.length < 4) continue;

      if (
        candNorm.bareCompact === userNorm.bareCompact ||
        (candNorm.fullCompact.length >= 5 && candNorm.fullCompact === userNorm.fullCompact)
      ) {
        return true;
      }

      // Handle space-only separated multi-person strings when user has first+last name
      if (
        (userNorm.tokens.length >= 2 || userNorm.bareCompact.length >= 8) &&
        candNorm.bareCompact.includes(userNorm.bareCompact)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Record-level permission check for reading detail, editing, signing, uploading photos, and PDF export.
 * Open to full-visibility roles, the record creator, AND the assigned on-site Inspector.
 */
export function canManageSolarCleaningRecord(params: {
  userId?: string | null;
  userRole?: string | null;
  userFullName?: string | null;
  createdById?: string | null;
  inspectorNames?: string | null;
  inspectorSignerName?: string | null;
}): boolean {
  if (!params.userId || !canAccessSolarCleaningRole(params.userRole)) {
    return false;
  }
  if (canViewAllSolarCleaningRole(params.userRole)) {
    return true;
  }
  if (params.createdById && params.createdById === params.userId) {
    return true;
  }
  return isSolarCleaningInspectorMatch(
    params.userFullName,
    params.inspectorSignerName,
    params.inspectorNames
  );
}

/**
 * Record-level permission check for deleting a document (restricted to full-visibility
 * roles and the document creator).
 */
export function canDeleteSolarCleaningRecord(params: {
  userId?: string | null;
  userRole?: string | null;
  createdById?: string | null;
}): boolean {
  if (!params.userId || !canAccessSolarCleaningRole(params.userRole)) {
    return false;
  }
  if (canViewAllSolarCleaningRole(params.userRole)) {
    return true;
  }
  return Boolean(params.createdById && params.createdById === params.userId);
}

export function deriveSolarCleaningStatus(params: {
  requestedStatus?: string | null;
  checkInCustomerSignUrl?: string | null;
  checkOutCustomerSignUrl?: string | null;
  projectMgrSignUrl?: string | null;
  serviceMgrSignUrl?: string | null;
  reportData?: SolarCleaningReportData;
}): string {
  const hasProjMgr = Boolean(params.projectMgrSignUrl);
  const hasSvcMgr = Boolean(params.serviceMgrSignUrl);
  const signComplete = areManagerSignaturesComplete({
    mode: params.reportData?.managerSignMode,
    projectMgrSignUrl: params.projectMgrSignUrl,
    serviceMgrSignUrl: params.serviceMgrSignUrl,
  });

  if (signComplete) {
    return 'Completed';
  }
  const { showProjectMgr, showServiceMgr } = resolveManagerSignConfig(
    params.reportData?.managerSignMode
  );
  const hasRelevantMgr =
    (showProjectMgr && hasProjMgr) || (showServiceMgr && hasSvcMgr);
  if (hasRelevantMgr || params.requestedStatus === 'Pending Manager Sign') {
    return 'Pending Manager Sign';
  }
  if (params.requestedStatus && SOLAR_CLEANING_STATUS_META[params.requestedStatus]) {
    if (params.requestedStatus !== 'Draft') {
      return params.requestedStatus;
    }
  }

  const photoTotal = params.reportData ? countReportPhotos(params.reportData) : 0;
  if (photoTotal > 0) {
    return 'Report Drafting';
  }
  if (params.checkOutCustomerSignUrl || params.checkInCustomerSignUrl) {
    return 'Customer Signed';
  }
  return params.requestedStatus || 'Draft';
}

// ── Bangkok Date/Time Helpers ─────────────────────────────────────
export function formatCleaningDateBkk(dateInput?: string | Date | null, longMonth = false): string {
  if (!dateInput) return '-';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: longMonth ? 'long' : 'short',
    day: 'numeric',
  });
}

export function formatCleaningDateTimeBkk(dateInput?: string | Date | null): string {
  if (!dateInput) return '-';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toBkkDateInputValue(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function formatCleaningDateSlashBe(dateInput?: string | Date | null): string {
  if (!dateInput) return '-';
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [y, m, d] = dateInput.trim().split('-').map(Number);
    return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y + 543}`;
  }
  const iso = toBkkDateInputValue(dateInput);
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y + 543}`;
}

