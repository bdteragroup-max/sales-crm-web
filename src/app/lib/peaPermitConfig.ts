import { isSuperUser, isReadOnlyExecutive } from '@/app/lib/roleHelper';
import { parseChecklistImages } from '@/app/lib/solarChecklistConfig';

export type UtilityAuthority = 'PEA' | 'MEA';

export type PermitApplicantType = 'GOVERNMENT' | 'COMPANY' | 'INDIVIDUAL';

export type CustomerDocStatus = 'PENDING' | 'RECEIVED' | 'NEEDS_FIX' | 'NOT_REQUIRED';

export type PeaPermitWorkflowStatus =
  | 'COLLECTING_DOCS'
  | 'PENDING_SIGNATURES'
  | 'READY_TO_SUBMIT'
  | 'SUBMITTED_PORTAL'
  | 'UTILITY_INSPECTION'
  | 'APPROVED_CONNECTED';

export type SignaturePrintMode =
  | 'EMBED_ALL'
  | 'ENGINEER_ONLY'
  | 'BLANK_FOR_WET_SIGN';

export interface UtilityAuthorityMeta {
  code: UtilityAuthority;
  fullNameTh: string;
  shortNameTh: string;
  englishName: string;
  portalName: string;
  endorsementText: string;
}

export const UTILITY_AUTHORITY_META: Record<UtilityAuthority, UtilityAuthorityMeta> = {
  PEA: {
    code: 'PEA',
    fullNameTh: 'การไฟฟ้าส่วนภูมิภาค',
    shortNameTh: 'กฟภ.',
    englishName: 'PROVINCIAL ELECTRICITY AUTHORITY',
    portalName: 'PPIM',
    endorsementText: 'ใช้สำหรับยื่นเอกสารขนานไฟฟ้ากับการไฟฟ้าส่วนภูมิภาค เท่านั้น',
  },
  MEA: {
    code: 'MEA',
    fullNameTh: 'การไฟฟ้านครหลวง',
    shortNameTh: 'กฟน.',
    englishName: 'METROPOLITAN ELECTRICITY AUTHORITY',
    portalName: 'myEnergy',
    endorsementText: 'ใช้สำหรับยื่นเอกสารขนานไฟฟ้ากับการไฟฟ้านครหลวง เท่านั้น',
  },
};

export interface ApplicantTypeMeta {
  code: PermitApplicantType;
  label: string;
  coverSubtitle: string;
  sectionTitle: string;
  stampFooterNote: string;
  signatoryPositionDefault: string;
}

export const APPLICANT_TYPE_META: Record<PermitApplicantType, ApplicantTypeMeta> = {
  GOVERNMENT: {
    code: 'GOVERNMENT',
    label: 'หน่วยงานของรัฐ',
    coverSubtitle: '(หน่วยงานของรัฐ มอบอำนาจให้ บุคคลธรรมดา)',
    sectionTitle: 'กรณีหน่วยงานของรัฐ',
    stampFooterNote: '**เซ็นสำเนาถูกต้องพร้อมประทับตราหน่วยงานทุกฉบับ**',
    signatoryPositionDefault: 'ผู้อำนวยการ',
  },
  COMPANY: {
    code: 'COMPANY',
    label: 'บริษัทเอกชน / นิติบุคคล',
    coverSubtitle: '(นิติบุคคล / บริษัท มอบอำนาจให้ บุคคลธรรมดา)',
    sectionTitle: 'กรณีนิติบุคคล / บริษัทเอกชน',
    stampFooterNote: '**กรรมการผู้มีอำนาจเซ็นสำเนาถูกต้องพร้อมประทับตราบริษัททุกฉบับ**',
    signatoryPositionDefault: 'กรรมการผู้มีอำนาจลงนาม',
  },
  INDIVIDUAL: {
    code: 'INDIVIDUAL',
    label: 'บุคคลธรรมดา',
    coverSubtitle: '(บุคคลธรรมดา เจ้าของเครื่องวัดหน่วยไฟฟ้า / มอบอำนาจ)',
    sectionTitle: 'กรณีบุคคลธรรมดา',
    stampFooterNote: '**เจ้าของเครื่องวัดหน่วยไฟฟ้าเซ็นสำเนาถูกต้องทุกฉบับ**',
    signatoryPositionDefault: 'เจ้าของเครื่องวัดหน่วยไฟฟ้า',
  },
};

export const WORKFLOW_STATUS_OPTIONS: {
  value: PeaPermitWorkflowStatus;
  label: string;
  shortLabel: string;
  badgeClass: string;
  stepOrder: number;
}[] = [
  {
    value: 'COLLECTING_DOCS',
    label: '1. รวบรวมเอกสารลูกค้า & รูปหน้างาน',
    shortLabel: 'รวบรวมเอกสาร',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    stepOrder: 1,
  },
  {
    value: 'PENDING_SIGNATURES',
    label: '2. รอลงนามมอบอำนาจ / รับรองตนเอง',
    shortLabel: 'รอลงนาม',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    stepOrder: 2,
  },
  {
    value: 'READY_TO_SUBMIT',
    label: '3. เอกสารครบ พร้อมยื่นการไฟฟ้า',
    shortLabel: 'พร้อมยื่น',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    stepOrder: 3,
  },
  {
    value: 'SUBMITTED_PORTAL',
    label: '4. ยื่นคำขอเข้าระบบ (PPIM / myEnergy) แล้ว',
    shortLabel: 'ยื่นเข้าระบบแล้ว',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    stepOrder: 4,
  },
  {
    value: 'UTILITY_INSPECTION',
    label: '5. รอการไฟฟ้าตรวจ / แก้ไขเพิ่มเติม',
    shortLabel: 'รอตรวจ/แก้ไข',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    stepOrder: 5,
  },
  {
    value: 'APPROVED_CONNECTED',
    label: '6. อนุมัติขนานไฟสำเร็จ',
    shortLabel: 'ขนานไฟสำเร็จ',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    stepOrder: 6,
  },
];

export const SIGNATURE_MODE_OPTIONS: {
  value: SignaturePrintMode;
  label: string;
  description: string;
}[] = [
  {
    value: 'EMBED_ALL',
    label: 'ฝังรูปลายเซ็นดิจิทัลครบทุกหน้า (วิศวกร + ลูกค้า/ผู้รับมอบอำนาจ)',
    description: 'วางรูปลายเซ็นที่บันทึกไว้ลงในหน้าแรก หนังสือมอบอำนาจ และท้ายกระดาษทุกหน้าให้อัตโนมัติ',
  },
  {
    value: 'ENGINEER_ONLY',
    label: 'ฝังเฉพาะลายเซ็นวิศวกรทุกหน้า (เว้นช่องลูกค้าไว้เซ็นสด/ประทับตรา)',
    description: 'ฝังรูปลายเซ็นวิศวกรทุกแผ่น แต่เว้นช่องผู้มอบอำนาจ/ผู้ใช้ไฟฟ้าไว้ให้ลูกค้าเซ็นสดและประทับตราจริง',
  },
  {
    value: 'BLANK_FOR_WET_SIGN',
    label: 'เว้นช่องว่างทั้งหมดไว้ปริ้นท์เซ็นสด',
    description: 'ซ่อนรูปลายเซ็นดิจิทัลทั้งหมดเพื่อพิมพ์เอกสารเปล่าออกไปเซ็นปากกาจริงทุกจุด',
  },
];

export interface CustomerDocChecklistItem {
  id: string;
  title: string;
  redHighlight?: string;
  copies: number;
  status: CustomerDocStatus;
  fileUrls: string[];
  remark: string;
}

export function getDefaultDocChecklist(
  applicantType: PermitApplicantType,
  authority: UtilityAuthority = 'PEA'
): CustomerDocChecklistItem[] {
  const authFull = UTILITY_AUTHORITY_META[authority]?.fullNameTh || 'การไฟฟ้าส่วนภูมิภาค';

  if (applicantType === 'GOVERNMENT') {
    return [
      {
        id: 'gov_poa',
        title: `หนังสือมอบอำนาจตามแบบฟอร์มของ${authFull}`,
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'gov_director_appoint',
        title: 'สำเนาหนังสือแต่งตั้งผู้อำนวยการ',
        redHighlight: '*ผู้มอบอำนาจ',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'gov_agency_establish',
        title: 'สำเนาหนังสือจัดตั้งหน่วยงาน',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'gov_director_id',
        title: 'สำเนาบัตรประจำตัวประชาชน',
        redHighlight: '*ผู้มอบอำนาจ',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'gov_house_reg',
        title: 'สำเนาทะเบียนบ้าน',
        redHighlight: '*อาคารที่ติดตั้ง',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'gov_elec_bill',
        title: 'สำเนาหลักฐานการเป็นผู้ใช้ไฟฟ้า (ใบแจ้งหนี้ค่าไฟฟ้า/ใบเสร็จรับเงินค่าไฟฟ้า) ฉบับล่าสุด',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'gov_tax_id',
        title: 'สำเนาบัตรประจำตัวผู้เสียภาษีของหน่วยงาน หรือหลักฐานแสดงเลขประจำตัวผู้เสียภาษี 13 หลัก',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
    ];
  }

  if (applicantType === 'COMPANY') {
    return [
      {
        id: 'comp_poa',
        title: `หนังสือมอบอำนาจตามแบบฟอร์มของ${authFull} (ติดอากรแสตมป์ 30 บาท)`,
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'comp_dbd',
        title: 'สำเนาหนังสือรับรองการจดทะเบียนนิติบุคคล (ออกให้ไม่เกิน 6 เดือน ก่อนวันยื่นคำขอฯ)',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'comp_pp20',
        title: 'สำเนาใบทะเบียนภาษีมูลค่าเพิ่ม (ภ.พ.20) หรือหลักฐานเลขประจำตัวผู้เสียภาษี 13 หลัก',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'comp_director_id',
        title: 'สำเนาบัตรประจำตัวประชาชนกรรมการผู้มีอำนาจลงนาม',
        redHighlight: '*ผู้มอบอำนาจ',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'comp_attorney_id',
        title: 'สำเนาบัตรประจำตัวประชาชน',
        redHighlight: '*ผู้รับมอบอำนาจ',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'comp_house_reg',
        title: 'สำเนาทะเบียนบ้าน หรือเอกสารแสดงกรรมสิทธิ์สถานที่ติดตั้ง',
        redHighlight: '*อาคารที่ติดตั้ง',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
      {
        id: 'comp_elec_bill',
        title: 'สำเนาหลักฐานการเป็นผู้ใช้ไฟฟ้า (ใบแจ้งหนี้ค่าไฟฟ้า/ใบเสร็จรับเงินค่าไฟฟ้า) ฉบับล่าสุด',
        copies: 1,
        status: 'PENDING',
        fileUrls: [],
        remark: '',
      },
    ];
  }

  // INDIVIDUAL
  return [
    {
      id: 'ind_owner_id',
      title: 'สำเนาบัตรประจำตัวประชาชน',
      redHighlight: '*ผู้ใช้ไฟฟ้าตามบิลค่าไฟ',
      copies: 1,
      status: 'PENDING',
      fileUrls: [],
      remark: '',
    },
    {
      id: 'ind_house_reg',
      title: 'สำเนาทะเบียนบ้าน',
      redHighlight: '*อาคาร/บ้านที่ติดตั้ง',
      copies: 1,
      status: 'PENDING',
      fileUrls: [],
      remark: '',
    },
    {
      id: 'ind_elec_bill',
      title: 'สำเนาหลักฐานการเป็นผู้ใช้ไฟฟ้า (ใบแจ้งหนี้ค่าไฟฟ้า/ใบเสร็จรับเงินค่าไฟฟ้า) ฉบับล่าสุด',
      copies: 1,
      status: 'PENDING',
      fileUrls: [],
      remark: '',
    },
    {
      id: 'ind_poa',
      title: `หนังสือมอบอำนาจตามแบบฟอร์มของ${authFull} (ติดอากรแสตมป์ 30 บาท)`,
      redHighlight: '*กรณีมอบอำนาจ',
      copies: 1,
      status: 'PENDING',
      fileUrls: [],
      remark: '',
    },
    {
      id: 'ind_attorney_id',
      title: 'สำเนาบัตรประจำตัวประชาชน',
      redHighlight: '*ผู้รับมอบอำนาจ',
      copies: 1,
      status: 'PENDING',
      fileUrls: [],
      remark: '',
    },
  ];
}

export interface CoverSheetPhotoChecklistSpec {
  no: number;
  label: string;
  checklistKey: string;
}

/**
 * Matches Page 2 of `1.รายการเอกสารขออนุญาต PEA (หน่วยงานของรัฐมอบ.pdf`
 */
export const COVER_PHOTO_REQUIREMENTS: CoverSheetPhotoChecklistSpec[] = [
  {
    no: 1,
    label: 'รูปภาพสถานที่ติดตั้ง , หน้าบ้าน , สำนักงาน , อาคารฯ',
    checklistKey: 'install_site',
  },
  {
    no: 2,
    label: 'แผง PV (Nameplate เห็นยี่ห้อ , รุ่น , และรูปมุมสูงเห็นจำนวนแผ่นทั้งหมด)',
    checklistKey: 'pv_panel',
  },
  {
    no: 3,
    label: 'Inverter (Nameplate เห็นยี่ห้อ , รุ่น , จุดติดตั้ง)',
    checklistKey: 'inverter',
  },
  {
    no: 4,
    label: 'ตู้ AC (เห็นขนาดเบรกเกอร์ SPD , รวมอุปกรณ์)',
    checklistKey: 'ac_cabinet',
  },
  {
    no: 5,
    label: 'จุดเชื่อมต่อ (เห็นขนาดเบรกเกอร์ , จุดคล้อง CT)',
    checklistKey: 'connection_points',
  },
  {
    no: 6,
    label: 'อุปกรณ์ป้องกันไฟไหลย้อน Zero Export (เห็นยี่ห้อ , รุ่น , จุดติดตั้ง)',
    checklistKey: 'zero_export',
  },
  {
    no: 7,
    label: 'อุปกรณ์ป้องกันกระแสไฟฟ้า , ป้องกันไฟรั่ว เช่น ระบบกราวด์ , RCCB , RCBO , CB ฯ (เห็นชื่อรุ่น , ยี่ห้อ , จุดติดตั้ง)',
    checklistKey: 'protection_devices',
  },
  {
    no: 8,
    label: 'รูปรวมจุดติดตั้ง (ภาพมุมกว้าง)',
    checklistKey: 'overall',
  },
];

export interface SelfCertAttachmentDef {
  attachmentNo: number;
  key: string;
  declarationLine: string;
  pageHeaderLabel: string;
  topicHeading: string;
  linkedChecklistKeys: string[];
  hasCoordinatesField?: boolean;
}

/**
 * Matches Pages 1-9 of `แบบฟอร์มรับรองตนเอง.docx` word-for-word!
 */
export const SELF_CERT_ATTACHMENT_DEFS: SelfCertAttachmentDef[] = [
  {
    attachmentNo: 1,
    key: 'att_1_site',
    declarationLine: '1. ภาพถ่ายสถานที่ติดตั้งระบบผลิตไฟฟ้า',
    pageHeaderLabel: 'เอกสารแนบ 1',
    topicHeading: 'หัวข้อที่ 1 สถานที่ติดตั้งระบบผลิตไฟฟ้า',
    linkedChecklistKeys: ['install_site', 'overall'],
    hasCoordinatesField: true,
  },
  {
    attachmentNo: 2,
    key: 'att_2_pv',
    declarationLine: '2. ภาพถ่ายจำนวน, ชื่อและรุ่นผลิตภัณฑ์แผงโฟโตโวลเตอิค (PV) ที่ใช้งาน',
    pageHeaderLabel: 'เอกสารแนบ 2',
    topicHeading: 'หัวข้อที่ 2 แผงโฟโตโวลเตอิค (PV)',
    linkedChecklistKeys: ['pv_panel'],
  },
  {
    attachmentNo: 3,
    key: 'att_3_inverter',
    declarationLine: '3. ภาพถ่ายจำนวน, ชื่อและรุ่นผลิตภัณฑ์อินเวอร์เตอร์ที่ใช้งานตาม Inverter List ของการไฟฟ้า',
    pageHeaderLabel: 'เอกสารแนบ 3',
    topicHeading: 'หัวข้อที่ 3 อินเวอร์เตอร์ (Inverter)',
    linkedChecklistKeys: ['inverter'],
  },
  {
    attachmentNo: 4,
    key: 'att_4_inverter_setting',
    declarationLine: '4. ภาพถ่ายการตั้งค่าอินเวอร์เตอร์ (Inverter Setting) ตามข้อกำหนดของการไฟฟ้าทุกเครื่อง',
    pageHeaderLabel: 'เอกสารแนบ 4',
    topicHeading: 'หัวข้อที่ 4 การตั้งค่าอินเวอร์เตอร์ (Inverter Setting)',
    linkedChecklistKeys: ['inverter_setting'],
  },
  {
    attachmentNo: 5,
    key: 'att_5_protection',
    declarationLine:
      '5. ภาพถ่ายการติดตั้งอุปกรณ์ป้องกันกระแสไฟฟ้าที่มีฟังก์ชั่น Over Current และ Ground Fault Protection / เครื่องป้องกันไฟรั่ว (RCD, RCBO, RCCB, ELCB หรือ CB ที่มีฟังก์ชัน GF)',
    pageHeaderLabel: 'เอกสารแนบ 5',
    topicHeading: 'หัวข้อที่ 5 อุปกรณ์ป้องกันระบบผลิตไฟฟ้าจากพลังงานแสงอาทิตย์',
    linkedChecklistKeys: ['protection_devices'],
  },
  {
    attachmentNo: 6,
    key: 'att_6_ac_spd',
    declarationLine: '6. ภาพถ่ายการติดตั้งอุปกรณ์ AC Surge Protection Device (AC SPD) ป้องกันระบบผลิตไฟฟ้าฯ',
    pageHeaderLabel: 'เอกสารแนบ 6',
    topicHeading: 'หัวข้อที่ 6 อุปกรณ์ AC Surge Protection Device (AC SPD)',
    linkedChecklistKeys: ['ac_cabinet'],
  },
  {
    attachmentNo: 7,
    key: 'att_7_export_limit',
    declarationLine:
      '7. ภาพถ่ายการติดตั้งอุปกรณ์ระบบป้องกันการจ่ายกระแสไหลย้อน (Export Limiting Device) พร้อมอุปกรณ์ประกอบ',
    pageHeaderLabel: 'เอกสารแนบ 7',
    topicHeading: 'หัวข้อที่ 7 อุปกรณ์ระบบป้องกันการจ่ายกระแสไหลย้อน (Export Limiting Device)',
    linkedChecklistKeys: ['zero_export'],
  },
  {
    attachmentNo: 8,
    key: 'att_8_connection',
    declarationLine: '8. ภาพถ่ายจุดเชื่อมต่อระบบผลิตไฟฟ้าฯ ที่เชื่อมต่ออยู่ภายใต้เบรกเกอร์ประธานบ้าน/อาคาร',
    pageHeaderLabel: 'เอกสารแนบ 8',
    topicHeading: 'หัวข้อที่ 8 จุดเชื่อมต่อระบบผลิตไฟฟ้าจากพลังงานแสงอาทิตย์',
    linkedChecklistKeys: ['connection_points'],
  },
];

export interface PowerOfAttorneyData {
  writtenAt: string;
  writtenDate: string; // YYYY-MM-DD or free text
  validUntilDate: string;

  // Grantor (ผู้มอบอำนาจ)
  grantorOrgName: string;
  grantorTaxId: string;
  grantorAddressNo: string;
  grantorMoo: string;
  grantorSoi: string;
  grantorRoad: string;
  grantorSubDistrict: string;
  grantorDistrict: string;
  grantorProvince: string;
  grantorPostalCode: string;
  grantorSignerName: string;
  grantorSignerPosition: string;

  // Attorney (ผู้รับมอบอำนาจ)
  attorneyName: string;
  attorneyAge: string;
  attorneyCitizenId: string;
  attorneyAddressNo: string;
  attorneyMoo: string;
  attorneySubDistrict: string;
  attorneyDistrict: string;
  attorneyProvince: string;
  attorneyPostalCode: string;
  attorneyPhone: string;
  attorneyEmail: string;

  // Scope items 1..4
  scope1: boolean;
  scope2: boolean;
  scope3: boolean;
  scope4: boolean;
  scope4Detail: string;

  // Signatures & Witnesses
  grantorSignUrl: string | null;
  attorneySignUrl: string | null;
  witness1Name: string;
  witness1SignUrl: string | null;
  witness2Name: string;
  witness2SignUrl: string | null;
}

export interface SelfCertSectionMedia {
  useProjectChecklistPhotos: boolean;
  excludedChecklistUrls: string[];
  extraPhotoUrls: string[];
  caption: string;
}

export interface SelfCertificationData {
  // Cover info (Page 1 of both PDF & Self-cert DOCX)
  coverCustomerName: string;
  coverJobNumber: string;
  coverInstallAddress: string;
  coverInstallDate: string;

  electricityUserName: string;
  ppimRequestNo: string;
  pvCapacityKwp: string;
  inverterCapacityKw: string;
  caNumber: string;
  phone: string;
  email: string;
  installationAddress: string;
  latitude: string;
  longitude: string;

  // Customer / Authorized Signer on Self-Certification Page 1
  customerSignerName: string;
  customerSignDate: string;
  customerSignUrl: string | null;

  // Certifying Engineer (Page 1 + Footer of every Attachment page + Attachment 9)
  engineerName: string;
  engineerLicenseNo: string;
  engineerSignDate: string;
  engineerSignUrl: string | null;
  engineerGvLicenseUrls: string[]; // Attachment 9.1 (สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม กว. - บังคับแนบ)
  engineerCouncilCertUrls: string[]; // Attachment 9.2 (หนังสือรับรองสภาวิศวกร - บังคับแนบ)
  engineerLicenseFileUrls: string[]; // Combined Attachment 9 files (kept synced for compatibility)

  // Attachments 1..8 media config
  sections: Record<string, SelfCertSectionMedia>;
}

export interface PermitSubmissionLogEntry {
  submittedAt: string;
  submittedById: string;
  submittedByName: string;
  submittedByRole: string;
  note: string;
  workflowStatus: PeaPermitWorkflowStatus;
  docsReceivedCount: number;
  docsTotalCount: number;
  photoSectionsReady: number;
}

export interface ProjectPeaPermitRecord {
  id: string;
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
  submissionDate: string | null;
  approvalDate: string | null;
  internalRemark: string;

  docChecklist: CustomerDocChecklistItem[];
  poaData: PowerOfAttorneyData;
  selfCertData: SelfCertificationData;

  pendingAdminReview: boolean;
  lastSubmittedById: string | null;
  lastSubmittedByName: string | null;
  lastSubmittedByRole: string | null;
  lastSubmittedAt: string | null;
  lastSubmissionNote: string | null;
  adminReviewedByName: string | null;
  adminReviewedAt: string | null;
  submissionHistory: PermitSubmissionLogEntry[];

  updatedById: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PeaPermitPresetRecord {
  id: string;
  presetType: 'ATTORNEY' | 'ENGINEER';
  label: string;
  payload: Record<string, unknown>;
  updatedAt: string;
}

export interface ProjectContextForPermit {
  id: string;
  projectNumber?: string | null;
  name?: string | null;
  clientName?: string | null;
  siteAddress?: string | null;
  province?: string | null;
  district?: string | null;
  jbNumber?: string | null;
  contractSignatory?: string | null;
  startDate?: string | Date | null;
  deliveryDate?: string | Date | null;
  checklistImages?: unknown;
  customerSignUrl?: string | null;
  supervisorSignUrl?: string | null;
  job?: {
    jobNumber?: string | null;
    companyCode?: string | null;
    customerName?: string | null;
    quotation?: {
      salespersonId?: string | null;
      contact?: {
        mobilePhone?: string | null;
        email?: string | null;
      } | null;
      company?: {
        companyName?: string | null;
        taxId?: string | null;
        address?: string | null;
        subDistrict?: string | null;
        district?: string | null;
        province?: string | null;
        postalCode?: string | null;
      } | null;
      siteSurvey?: {
        latitude?: number | null;
        longitude?: number | null;
        coordinatorPhone?: string | null;
        projectLocation?: string | null;
      } | null;
    } | null;
  } | null;
}

function toYmdDate(val?: string | Date | null): string {
  if (!val) return '';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  const d = val instanceof Date ? val : new Date(val);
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

export function detectDefaultApplicantType(customerName?: string | null): PermitApplicantType {
  const n = (customerName || '').trim();
  if (!n) return 'COMPANY';
  if (
    /โรงเรียน|มหาวิทยาลัย|วิทยาลัย|เทศบาล|อบต|อบจ|องค์การบริหาร|กรม|กระทรวง|โรงพยาบาล|สถานีตำรวจ|สำนักงาน|การไฟฟ้า|การประปา|ค่าย|กองทัพ|วัด|มูลนิธิ|ราชการ/.test(
      n
    )
  ) {
    return 'GOVERNMENT';
  }
  if (/บริษัท|บจก|หจก|ห้างหุ้นส่วน|จำกัด|มหาชน|co\.,?\s*ltd|corp/i.test(n)) {
    return 'COMPANY';
  }
  return 'INDIVIDUAL';
}

export function createDefaultPoaData(project?: ProjectContextForPermit | null): PowerOfAttorneyData {
  const custName =
    project?.clientName ||
    project?.job?.customerName ||
    project?.job?.quotation?.company?.companyName ||
    '';
  const appType = detectDefaultApplicantType(custName);
  const comp = project?.job?.quotation?.company;

  return {
    writtenAt: project?.province || comp?.province || '',
    writtenDate: toYmdDate(new Date()),
    validUntilDate: '',

    grantorOrgName: custName,
    grantorTaxId: comp?.taxId || '',
    grantorAddressNo: comp?.address || project?.siteAddress || '',
    grantorMoo: '',
    grantorSoi: '',
    grantorRoad: '',
    grantorSubDistrict: comp?.subDistrict || '',
    grantorDistrict: comp?.district || project?.district || '',
    grantorProvince: comp?.province || project?.province || '',
    grantorPostalCode: comp?.postalCode || '',
    grantorSignerName: project?.contractSignatory || '',
    grantorSignerPosition: APPLICANT_TYPE_META[appType].signatoryPositionDefault,

    attorneyName: '',
    attorneyAge: '',
    attorneyCitizenId: '',
    attorneyAddressNo: '39 ซอยเฉลิมพระเกียรติ ร.9 ซ. 28',
    attorneyMoo: '',
    attorneySubDistrict: 'ดอกไม้',
    attorneyDistrict: 'ประเวศ',
    attorneyProvince: 'กรุงเทพมหานคร',
    attorneyPostalCode: '10250',
    attorneyPhone: '02-328-0801-3',
    attorneyEmail: '',

    scope1: true,
    scope2: true,
    scope3: true,
    scope4: false,
    scope4Detail: '',

    grantorSignUrl: project?.customerSignUrl || null,
    attorneySignUrl: null,
    witness1Name: '',
    witness1SignUrl: null,
    witness2Name: '',
    witness2SignUrl: null,
  };
}

export function createDefaultSelfCertData(
  project?: ProjectContextForPermit | null
): SelfCertificationData {
  const custName =
    project?.clientName ||
    project?.job?.customerName ||
    project?.job?.quotation?.company?.companyName ||
    '';
  const jobNo = project?.job?.jobNumber || project?.jbNumber || project?.projectNumber || '';
  const comp = project?.job?.quotation?.company;
  const contact = project?.job?.quotation?.contact;
  const survey = project?.job?.quotation?.siteSurvey;
  const installAddr =
    project?.siteAddress || survey?.projectLocation || comp?.address || '';

  // Try extracting kWp from project name if present (e.g. "50.40 kWp" or "10 kW")
  const kwpMatch = (project?.name || '').match(/(\d+(?:\.\d+)?)\s*(?:kwp|กิโลวัตต์)/i);

  const sections: Record<string, SelfCertSectionMedia> = {};
  for (const def of SELF_CERT_ATTACHMENT_DEFS) {
    sections[def.key] = {
      useProjectChecklistPhotos: true,
      excludedChecklistUrls: [],
      extraPhotoUrls: [],
      caption: '',
    };
  }

  return {
    coverCustomerName: custName,
    coverJobNumber: jobNo,
    coverInstallAddress: installAddr,
    coverInstallDate: toYmdDate(project?.startDate || project?.deliveryDate),

    electricityUserName: custName,
    ppimRequestNo: '',
    pvCapacityKwp: kwpMatch ? kwpMatch[1] : '',
    inverterCapacityKw: '',
    caNumber: '',
    phone: survey?.coordinatorPhone || contact?.mobilePhone || '',
    email: contact?.email || '',
    installationAddress: installAddr,
    latitude:
      typeof survey?.latitude === 'number' && Number.isFinite(survey.latitude)
        ? String(survey.latitude)
        : '',
    longitude:
      typeof survey?.longitude === 'number' && Number.isFinite(survey.longitude)
        ? String(survey.longitude)
        : '',

    customerSignerName: project?.contractSignatory || custName,
    customerSignDate: toYmdDate(new Date()),
    customerSignUrl: project?.customerSignUrl || null,

    engineerName: '',
    engineerLicenseNo: '',
    engineerSignDate: toYmdDate(new Date()),
    engineerSignUrl: null,
    engineerGvLicenseUrls: [],
    engineerCouncilCertUrls: [],
    engineerLicenseFileUrls: [],

    sections,
  };
}

export function normalizeDocChecklist(
  raw: unknown,
  applicantType: PermitApplicantType,
  authority: UtilityAuthority
): CustomerDocChecklistItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return getDefaultDocChecklist(applicantType, authority);
  }
  return raw
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      if (!title) return null;
      const statusRaw = String(obj.status || 'PENDING');
      const status: CustomerDocStatus =
        statusRaw === 'RECEIVED' ||
        statusRaw === 'NEEDS_FIX' ||
        statusRaw === 'NOT_REQUIRED'
          ? statusRaw
          : 'PENDING';
      const fileUrls = Array.isArray(obj.fileUrls)
        ? obj.fileUrls.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)
        : [];
      return {
        id: typeof obj.id === 'string' && obj.id ? obj.id : `doc_${idx + 1}`,
        title,
        redHighlight: typeof obj.redHighlight === 'string' ? obj.redHighlight : undefined,
        copies: Math.max(1, Number(obj.copies) || 1),
        status,
        fileUrls,
        remark: typeof obj.remark === 'string' ? obj.remark : '',
      } as CustomerDocChecklistItem;
    })
    .filter((x): x is CustomerDocChecklistItem => Boolean(x));
}

export function normalizePoaData(
  raw: unknown,
  project?: ProjectContextForPermit | null
): PowerOfAttorneyData {
  const base = createDefaultPoaData(project);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const o = raw as Record<string, unknown>;
  const str = (k: keyof PowerOfAttorneyData) =>
    typeof o[k] === 'string' ? (o[k] as string) : (base[k] as string);
  const bool = (k: keyof PowerOfAttorneyData) =>
    typeof o[k] === 'boolean' ? (o[k] as boolean) : (base[k] as boolean);
  const nullableStr = (k: keyof PowerOfAttorneyData) =>
    o[k] === null ? null : typeof o[k] === 'string' ? (o[k] as string) : (base[k] as string | null);

  return {
    writtenAt: str('writtenAt'),
    writtenDate: str('writtenDate'),
    validUntilDate: str('validUntilDate'),

    grantorOrgName: str('grantorOrgName'),
    grantorTaxId: str('grantorTaxId'),
    grantorAddressNo: str('grantorAddressNo'),
    grantorMoo: str('grantorMoo'),
    grantorSoi: str('grantorSoi'),
    grantorRoad: str('grantorRoad'),
    grantorSubDistrict: str('grantorSubDistrict'),
    grantorDistrict: str('grantorDistrict'),
    grantorProvince: str('grantorProvince'),
    grantorPostalCode: str('grantorPostalCode'),
    grantorSignerName: str('grantorSignerName'),
    grantorSignerPosition: str('grantorSignerPosition'),

    attorneyName: str('attorneyName'),
    attorneyAge: str('attorneyAge'),
    attorneyCitizenId: str('attorneyCitizenId'),
    attorneyAddressNo: str('attorneyAddressNo'),
    attorneyMoo: str('attorneyMoo'),
    attorneySubDistrict: str('attorneySubDistrict'),
    attorneyDistrict: str('attorneyDistrict'),
    attorneyProvince: str('attorneyProvince'),
    attorneyPostalCode: str('attorneyPostalCode'),
    attorneyPhone: str('attorneyPhone'),
    attorneyEmail: str('attorneyEmail'),

    scope1: bool('scope1'),
    scope2: bool('scope2'),
    scope3: bool('scope3'),
    scope4: bool('scope4'),
    scope4Detail: str('scope4Detail'),

    grantorSignUrl: nullableStr('grantorSignUrl'),
    attorneySignUrl: nullableStr('attorneySignUrl'),
    witness1Name: str('witness1Name'),
    witness1SignUrl: nullableStr('witness1SignUrl'),
    witness2Name: str('witness2Name'),
    witness2SignUrl: nullableStr('witness2SignUrl'),
  };
}

export function normalizeSelfCertData(
  raw: unknown,
  project?: ProjectContextForPermit | null
): SelfCertificationData {
  const base = createDefaultSelfCertData(project);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const o = raw as Record<string, unknown>;
  const str = (k: keyof SelfCertificationData) =>
    typeof o[k] === 'string' ? (o[k] as string) : (base[k] as string);
  const nullableStr = (k: keyof SelfCertificationData) =>
    o[k] === null
      ? null
      : typeof o[k] === 'string'
      ? (o[k] as string)
      : (base[k] as string | null);

  const rawSections =
    o.sections && typeof o.sections === 'object' && !Array.isArray(o.sections)
      ? (o.sections as Record<string, unknown>)
      : {};

  const sections: Record<string, SelfCertSectionMedia> = {};
  for (const def of SELF_CERT_ATTACHMENT_DEFS) {
    const rs = rawSections[def.key];
    if (rs && typeof rs === 'object' && !Array.isArray(rs)) {
      const rso = rs as Record<string, unknown>;
      sections[def.key] = {
        useProjectChecklistPhotos:
          typeof rso.useProjectChecklistPhotos === 'boolean'
            ? rso.useProjectChecklistPhotos
            : true,
        excludedChecklistUrls: Array.isArray(rso.excludedChecklistUrls)
          ? rso.excludedChecklistUrls
              .map((u) => (typeof u === 'string' ? u.trim() : ''))
              .filter(Boolean)
          : [],
        extraPhotoUrls: Array.isArray(rso.extraPhotoUrls)
          ? rso.extraPhotoUrls
              .map((u) => (typeof u === 'string' ? u.trim() : ''))
              .filter(Boolean)
          : [],
        caption: typeof rso.caption === 'string' ? rso.caption : '',
      };
    } else {
      sections[def.key] = base.sections[def.key];
    }
  }

  const cleanStrArray = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)
      : [];

  const legacyCombinedUrls = cleanStrArray(o.engineerLicenseFileUrls);
  const hasExplicitSplit =
    Array.isArray(o.engineerGvLicenseUrls) || Array.isArray(o.engineerCouncilCertUrls);

  const engineerGvLicenseUrls = hasExplicitSplit
    ? cleanStrArray(o.engineerGvLicenseUrls)
    : legacyCombinedUrls.length > 0
    ? [legacyCombinedUrls[0]]
    : [];

  const engineerCouncilCertUrls = hasExplicitSplit
    ? cleanStrArray(o.engineerCouncilCertUrls)
    : legacyCombinedUrls.length > 1
    ? legacyCombinedUrls.slice(1)
    : [];

  const engineerLicenseFileUrls = Array.from(
    new Set([...engineerGvLicenseUrls, ...engineerCouncilCertUrls])
  );

  return {
    coverCustomerName: str('coverCustomerName'),
    coverJobNumber: str('coverJobNumber'),
    coverInstallAddress: str('coverInstallAddress'),
    coverInstallDate: str('coverInstallDate'),

    electricityUserName: str('electricityUserName'),
    ppimRequestNo: str('ppimRequestNo'),
    pvCapacityKwp: str('pvCapacityKwp'),
    inverterCapacityKw: str('inverterCapacityKw'),
    caNumber: str('caNumber'),
    phone: str('phone'),
    email: str('email'),
    installationAddress: str('installationAddress'),
    latitude: str('latitude'),
    longitude: str('longitude'),

    customerSignerName: str('customerSignerName'),
    customerSignDate: str('customerSignDate'),
    customerSignUrl: nullableStr('customerSignUrl'),

    engineerName: str('engineerName'),
    engineerLicenseNo: str('engineerLicenseNo'),
    engineerSignDate: str('engineerSignDate'),
    engineerSignUrl: nullableStr('engineerSignUrl'),
    engineerGvLicenseUrls,
    engineerCouncilCertUrls,
    engineerLicenseFileUrls,

    sections,
  };
}

/**
 * Resolves the merged photo URLs for a given Self-Certification attachment (1..8),
 * combining active `project.checklistImages` (unless excluded) + `extraPhotoUrls`.
 */
export function resolveSelfCertAttachmentPhotos(
  def: SelfCertAttachmentDef,
  selfCert: SelfCertificationData,
  projectChecklistImagesRaw?: unknown
): string[] {
  const sec = selfCert.sections?.[def.key] || {
    useProjectChecklistPhotos: true,
    excludedChecklistUrls: [],
    extraPhotoUrls: [],
    caption: '',
  };
  const checklistMap = parseChecklistImages(projectChecklistImagesRaw);
  const excluded = new Set(sec.excludedChecklistUrls || []);
  const combined: string[] = [];

  if (sec.useProjectChecklistPhotos) {
    for (const cKey of def.linkedChecklistKeys) {
      for (const url of checklistMap[cKey] || []) {
        if (url && !excluded.has(url) && !combined.includes(url)) {
          combined.push(url);
        }
      }
    }
  }

  for (const extraUrl of sec.extraPhotoUrls || []) {
    if (extraUrl && !combined.includes(extraUrl)) {
      combined.push(extraUrl);
    }
  }

  return combined;
}

export function validateEngineerLicenseAttachments(
  selfCert?: Pick<
    SelfCertificationData,
    'engineerGvLicenseUrls' | 'engineerCouncilCertUrls' | 'engineerLicenseFileUrls'
  > | null
): {
  hasGvLicense: boolean;
  hasCouncilCert: boolean;
  attachedCount: number;
  requiredCount: 2;
  isComplete: boolean;
  missingLabels: string[];
  errorMessage: string | null;
} {
  const gvUrls = (selfCert?.engineerGvLicenseUrls || []).filter(Boolean);
  const councilUrls = (selfCert?.engineerCouncilCertUrls || []).filter(Boolean);

  const hasGvLicense = gvUrls.length > 0;
  const hasCouncilCert = councilUrls.length > 0;
  const attachedCount = (hasGvLicense ? 1 : 0) + (hasCouncilCert ? 1 : 0);
  const missingLabels: string[] = [];

  if (!hasGvLicense) {
    missingLabels.push('สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.)');
  }
  if (!hasCouncilCert) {
    missingLabels.push('หนังสือรับรองสภาวิศวกร');
  }

  const isComplete = missingLabels.length === 0;
  const errorMessage = isComplete
    ? null
    : `กรุณาแนบเอกสารบังคับในเอกสารแนบ 9 ให้ครบถ้วน (ยังขาด: ${missingLabels.join(' และ ')})`;

  return {
    hasGvLicense,
    hasCouncilCert,
    attachedCount,
    requiredCount: 2,
    isComplete,
    missingLabels,
    errorMessage,
  };
}

export function isWorkflowStatusRequiringEngineerDocs(
  status?: PeaPermitWorkflowStatus | null
): boolean {
  return (
    status === 'READY_TO_SUBMIT' ||
    status === 'SUBMITTED_PORTAL' ||
    status === 'UTILITY_INSPECTION' ||
    status === 'APPROVED_CONNECTED'
  );
}

export function computePeaPermitProgress(
  record: Pick<ProjectPeaPermitRecord, 'docChecklist' | 'selfCertData'>,
  projectChecklistImagesRaw?: unknown
) {
  const activeDocs = (record.docChecklist || []).filter((d) => d.status !== 'NOT_REQUIRED');
  const docsReceivedCount = activeDocs.filter((d) => d.status === 'RECEIVED').length;
  const docsNeedsFixCount = activeDocs.filter((d) => d.status === 'NEEDS_FIX').length;
  const docsTotalCount = activeDocs.length;
  const docsPercent =
    docsTotalCount > 0 ? Math.round((docsReceivedCount / docsTotalCount) * 100) : 0;

  let photoSectionsReady = 0;
  let totalPhotoFiles = 0;
  for (const def of SELF_CERT_ATTACHMENT_DEFS) {
    const urls = resolveSelfCertAttachmentPhotos(
      def,
      record.selfCertData,
      projectChecklistImagesRaw
    );
    totalPhotoFiles += urls.length;
    if (urls.length > 0) {
      photoSectionsReady += 1;
    }
  }

  const engCheck = validateEngineerLicenseAttachments(record.selfCertData);
  const hasGvLicense = engCheck.hasGvLicense;
  const hasCouncilCert = engCheck.hasCouncilCert;
  const engineerDocsAttachedCount = engCheck.attachedCount;
  const engineerDocsRequiredCount = engCheck.requiredCount;
  const hasEngineerLicense = engCheck.isComplete;
  const hasEngineerSign = Boolean(record.selfCertData?.engineerSignUrl);
  const hasCustomerSign = Boolean(record.selfCertData?.customerSignUrl);

  const photosPercent = Math.round(
    (photoSectionsReady / SELF_CERT_ATTACHMENT_DEFS.length) * 100
  );

  const overallTotal = docsTotalCount + SELF_CERT_ATTACHMENT_DEFS.length + engineerDocsRequiredCount;
  const overallDone = docsReceivedCount + photoSectionsReady + engineerDocsAttachedCount;
  const overallPercent =
    overallTotal > 0 ? Math.round((overallDone / overallTotal) * 100) : 0;

  return {
    docsReceivedCount,
    docsNeedsFixCount,
    docsTotalCount,
    docsPercent,
    photoSectionsReady,
    photoSectionsTotal: SELF_CERT_ATTACHMENT_DEFS.length,
    totalPhotoFiles,
    photosPercent,
    hasGvLicense,
    hasCouncilCert,
    engineerDocsAttachedCount,
    engineerDocsRequiredCount,
    hasEngineerLicense,
    missingEngineerDocLabels: engCheck.missingLabels,
    hasEngineerSign,
    hasCustomerSign,
    overallPercent,
  };
}

/**
 * Checks whether a user's role is specifically "แอดมินโปรเจค" (Project Admin),
 * who receives summary notifications when any role submits PEA permit updates.
 */
export function isProjectAdminUserRole(role?: string | null): boolean {
  if (!role) return false;
  const r = role.toLowerCase().trim();
  if (
    r === 'admin project' ||
    r === 'project admin' ||
    r === 'project_admin' ||
    r === 'แอดมินโปรเจค' ||
    r === 'แอดมินโปรเจกต์' ||
    r === 'แอดมินโครงการ'
  ) {
    return true;
  }
  const hasAdminWord = r.includes('admin') || r.includes('แอดมิน');
  const hasProjectWord =
    r.includes('project') ||
    r.includes('โปรเจค') ||
    r.includes('โปรเจกต์') ||
    r.includes('โครงการ');
  return hasAdminWord && hasProjectWord;
}

/**
 * Roles allowed to view ALL projects' PEA/MEA permit data on the central dashboard:
 * Strictly Project Admin ("แอดมินโปรเจค"), Super Admin, and Executive.
 * All other roles only see records they personally submitted or projects they are assigned to.
 */
export function canViewAllPeaPermitsRole(role?: string | null): boolean {
  if (!role) return false;
  return isSuperUser(role) || isReadOnlyExecutive(role) || isProjectAdminUserRole(role);
}

export function canReviewPeaPermitAsAdmin(
  role?: string | null,
  isProjectMemberAdmin = false
): boolean {
  if (isProjectMemberAdmin) return true;
  if (!role) return false;
  return isSuperUser(role) || isProjectAdminUserRole(role);
}

export function isReadOnlyPermitViewer(role?: string | null): boolean {
  return isReadOnlyExecutive(role);
}
