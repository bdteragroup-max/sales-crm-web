import {
  APPLICANT_TYPE_META,
  COVER_PHOTO_REQUIREMENTS,
  SELF_CERT_ATTACHMENT_DEFS,
  UTILITY_AUTHORITY_META,
  resolveSelfCertAttachmentPhotos,
  type ProjectPeaPermitRecord,
  type SignaturePrintMode,
} from '@/app/lib/peaPermitConfig';
import {
  getSurveyCompanyMeta,
  type SurveyCompanyCode,
} from '@/app/lib/surveyMetadata';

export type PeaPermitDocType = 'checklist_pack' | 'poa_only' | 'self_cert';

export interface PeaPermitPdfAssets {
  peaLogoDataUri?: string | null;
  companyLogos?: Partial<Record<SurveyCompanyCode, string | null>>;
  fontRegularBase64?: string | null;
  fontBoldBase64?: string | null;
  resolvedImageDataUris?: Record<string, string>;
}

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

function esc(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseThaiDateParts(dateStr?: string | null): {
  day: string;
  monthName: string;
  monthNum: string;
  beYear: string;
} | null {
  const clean = (dateStr || '').trim();
  if (!clean) return null;
  const ymd = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    const rawYear = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const beYear = rawYear > 2400 ? rawYear : rawYear + 543;
      return {
        day: String(d),
        monthName: THAI_MONTHS[m - 1] || '',
        monthNum: String(m).padStart(2, '0'),
        beYear: String(beYear),
      };
    }
  }
  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(parsed);
    const y = Number(parts.find((p) => p.type === 'year')?.value || 0);
    const m = Number(parts.find((p) => p.type === 'month')?.value || 0);
    const d = Number(parts.find((p) => p.type === 'day')?.value || 0);
    if (y && m >= 1 && m <= 12 && d) {
      return {
        day: String(d),
        monthName: THAI_MONTHS[m - 1] || '',
        monthNum: String(m).padStart(2, '0'),
        beYear: String(y > 2400 ? y : y + 543),
      };
    }
  }
  return null;
}

function formatFullThaiDate(dateStr?: string | null): string {
  const parts = parseThaiDateParts(dateStr);
  if (!parts) return (dateStr || '').trim();
  return `${parts.day} ${parts.monthName} ${parts.beYear}`;
}

/**
 * Renders a flexible dotted form field inside a flex row so every form row stretches
 * cleanly from the left margin to the right margin with zero jagged wraps.
 */
function flexFill(
  val?: string | null,
  opts: {
    flex?: string;
    widthMm?: number;
    align?: 'left' | 'center';
  } = {}
): string {
  const txt = (val || '').trim();
  const align = opts.align || 'center';
  const styleParts: string[] = [`text-align:${align}`];
  if (opts.widthMm) {
    styleParts.push(`width:${opts.widthMm}mm`, 'flex:none');
  } else {
    styleParts.push(`flex:${opts.flex || '1 1 0%'}`);
  }
  return `<span class="dotted-val" style="${styleParts.join(';')}">${
    txt ? esc(txt) : '&nbsp;'
  }</span>`;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  if (arr.length === 0) return [[]];
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export function collectAllPeaPermitImageUrls(
  record: ProjectPeaPermitRecord,
  projectChecklistImagesRaw?: unknown
): string[] {
  const urls: string[] = [];
  const push = (u?: string | null) => {
    const clean = (u || '').trim();
    if (clean) urls.push(clean);
  };

  push(record.poaData.grantorSignUrl);
  push(record.poaData.attorneySignUrl);
  push(record.poaData.witness1SignUrl);
  push(record.poaData.witness2SignUrl);
  push(record.selfCertData.customerSignUrl);
  push(record.selfCertData.engineerSignUrl);

  for (const def of SELF_CERT_ATTACHMENT_DEFS) {
    for (const u of resolveSelfCertAttachmentPhotos(
      def,
      record.selfCertData,
      projectChecklistImagesRaw
    )) {
      push(u);
    }
  }

  const allEngLicenseUrls = [
    ...(record.selfCertData.engineerGvLicenseUrls || []),
    ...(record.selfCertData.engineerCouncilCertUrls || []),
    ...(record.selfCertData.engineerLicenseFileUrls || []),
  ];
  for (const u of allEngLicenseUrls) {
    if (!/\.pdf(?:$|\?)/i.test(u)) {
      push(u);
    }
  }

  return urls;
}

export function generatePeaPermitPdfHtml(params: {
  docType: PeaPermitDocType;
  record: ProjectPeaPermitRecord;
  signatureMode: SignaturePrintMode;
  projectChecklistImagesRaw?: unknown;
  assets?: PeaPermitPdfAssets;
}): string {
  const { docType, record, signatureMode, projectChecklistImagesRaw, assets = {} } = params;
  const authMeta = UTILITY_AUTHORITY_META[record.authority] || UTILITY_AUTHORITY_META.PEA;
  const appMeta = APPLICANT_TYPE_META[record.applicantType] || APPLICANT_TYPE_META.COMPANY;
  const companyMeta = getSurveyCompanyMeta(record.companyCode);
  const companyLogoSrc = assets.companyLogos?.[companyMeta.code] || '';
  const peaLogoSrc = assets.peaLogoDataUri || '';

  const resolveImg = (url?: string | null): string => {
    const clean = (url || '').trim();
    if (!clean) return '';
    return assets.resolvedImageDataUris?.[clean] || clean;
  };

  const allowCustomerDigitalSign = signatureMode === 'EMBED_ALL';
  const allowEngineerDigitalSign =
    signatureMode === 'EMBED_ALL' || signatureMode === 'ENGINEER_ONLY';
  const allowStaffPoaDigitalSign =
    signatureMode === 'EMBED_ALL' || signatureMode === 'ENGINEER_ONLY';

  const renderTeraHeader = () => `
    <div class="tera-header">
      <div class="tera-logo-wrap">
        ${
          companyLogoSrc
            ? `<img src="${companyLogoSrc}" class="tera-logo" alt="${esc(companyMeta.code)}" />`
            : `<div class="tera-logo-fallback">TERA</div>`
        }
      </div>
      <div class="tera-company-text">
        <div class="tera-company-name">${esc(companyMeta.thName)}</div>
        <div>39 ซอยเฉลิมพระเกียรติ ร.9 ซ. 28 แขวงดอกไม้ เขตประเวศ กทม. 10250</div>
        <div>โทร: ${esc(companyMeta.phone)} แฟกซ์: +66(0)2328-0804</div>
        <div>เลขประจำตัวผู้เสียภาษี ${esc(companyMeta.taxId)}</div>
      </div>
      <div class="tera-header-spacer"></div>
    </div>
  `;

  // ── PAGE A: ใบปะหน้ารายการเอกสารขออนุญาต (Page 1 of PDF 1) ──
  const renderChecklistCoverSheet = (): string => {
    const activeDocs = (record.docChecklist || []).filter(
      (d) => d.status !== 'NOT_REQUIRED'
    );
    const sc = record.selfCertData;
    const installDateText = formatFullThaiDate(sc.coverInstallDate);

    return `
      <section class="sheet">
        ${renderTeraHeader()}

        <div class="cover-title-block">
          <div class="cover-main-title">รายการเอกสารขออนุญาตขนานไฟฟ้ากับ${esc(authMeta.fullNameTh)}</div>
          <div class="cover-sub-title">${esc(appMeta.coverSubtitle)}</div>
        </div>

        <div class="endorsement-note">
          ระบุในเอกสาร <em>“${esc(authMeta.endorsementText)}”</em>
        </div>

        <table class="customer-meta-table">
          <tr>
            <td class="cm-label">ชื่อลูกค้า</td>
            <td class="cm-val">${esc(sc.coverCustomerName || sc.electricityUserName || '')}</td>
            <td class="cm-right"><span class="cm-key">JOB :</span> ${esc(sc.coverJobNumber || '')}</td>
          </tr>
          <tr>
            <td class="cm-label" rowspan="2">ที่อยู่</td>
            <td class="cm-val" rowspan="2">${esc(sc.coverInstallAddress || sc.installationAddress || '')}</td>
            <td class="cm-right"><span class="cm-key">ติดตั้งวันที่ :</span> ${esc(installDateText)}</td>
          </tr>
          <tr>
            <td class="cm-right">&nbsp;</td>
          </tr>
        </table>

        <div class="bill-match-alert">
          **ขอเอกสารตรงตามชื่อผู้ใช้ไฟฟ้า <u>ตามบิลค่าไฟฟ้า</u>**
        </div>
        <div class="case-heading">${esc(appMeta.sectionTitle)}</div>

        <table class="doc-checklist-table">
          <thead>
            <tr>
              <th style="width:82%;">รายการเอกสาร</th>
              <th style="width:18%;">จำนวน (ชุด)</th>
            </tr>
          </thead>
          <tbody>
            ${activeDocs
              .map(
                (d, idx) => `
              <tr>
                <td class="doc-item-td">
                  <div class="doc-item-inner">
                    <span class="doc-row-num">${idx + 1}.</span>
                    <span>
                      ${esc(d.title)}${
                  d.redHighlight
                    ? ` <span class="red-highlight">${esc(d.redHighlight)}</span>`
                    : ''
                }
                    </span>
                  </div>
                </td>
                <td class="doc-qty-cell">${d.copies}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>

        <div class="stamp-footer-note">${esc(appMeta.stampFooterNote)}</div>
      </section>
    `;
  };

  // ── PAGE B: รูปภาพประกอบการยื่นเอกสาร (Page 2 of PDF 1) ──
  const renderPhotoGuideSheet = (): string => {
    const allItems = [
      ...COVER_PHOTO_REQUIREMENTS.map((item) => ({
        no: item.no,
        label: item.label,
      })),
      {
        no: 9,
        label: `ภาพถ่ายการตั้งค่าอินเวอร์เตอร์ (Inverter Setting ตามข้อกำหนดของ${authMeta.shortNameTh} ทุกเครื่อง)`,
      },
    ];

    return `
      <section class="sheet">
        ${renderTeraHeader()}

        <div class="boxed-section-title-wrap">
          <div class="boxed-section-title">รูปภาพประกอบการยื่นเอกสาร</div>
        </div>

        <div class="photo-guide-box">
          ${allItems
            .map(
              (item) => `
            <div class="photo-guide-row">
              <span class="pg-no">${item.no}.</span>
              <span class="pg-text">${esc(item.label)}</span>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
    `;
  };

  // ── PAGE C: หนังสือมอบอำนาจ กฟภ./กฟน. (Page 3 of PDF 1) ──
  const renderPowerOfAttorneySheet = (): string => {
    const poa = record.poaData;
    const writtenParts = parseThaiDateParts(poa.writtenDate);
    const validUntilText = formatFullThaiDate(poa.validUntilDate);

    const grantorSignImg = allowCustomerDigitalSign ? resolveImg(poa.grantorSignUrl) : '';
    const attorneySignImg = allowStaffPoaDigitalSign ? resolveImg(poa.attorneySignUrl) : '';
    const witness1SignImg = allowStaffPoaDigitalSign ? resolveImg(poa.witness1SignUrl) : '';
    const witness2SignImg = allowStaffPoaDigitalSign ? resolveImg(poa.witness2SignUrl) : '';

    const boxMark = (checked: boolean) =>
      `<span class="poa-checkbox">${checked ? '&#10003;' : '&ndash;'}</span>`;

    const isIndividual = record.applicantType === 'INDIVIDUAL';
    const stampBoxLabel =
      record.applicantType === 'GOVERNMENT'
        ? 'ประทับตราหน่วยงาน'
        : record.applicantType === 'COMPANY'
        ? 'ประทับตราบริษัท'
        : 'ประทับตรา (ถ้ามี)';

    const renderPoaSigBlock = (
      roleLabel: string,
      printedName: string,
      sigImgSrc: string
    ) => `
      <div class="poa-sig-grid">
        <div class="poa-sig-prefix">ลงชื่อ</div>
        <div class="poa-sig-slot">
          ${
            sigImgSrc
              ? `<img src="${sigImgSrc}" class="poa-sig-img" alt="signature" />`
              : ''
          }
        </div>
        <div class="poa-sig-role">${esc(roleLabel)}</div>

        <div></div>
        <div class="poa-sig-paren-cell">
          <span class="paren-char">(</span>
          <span class="paren-fill">${printedName.trim() ? esc(printedName.trim()) : '&nbsp;'}</span>
          <span class="paren-char">)</span>
        </div>
        <div class="poa-sig-role-sub">ตัวบรรจง</div>
      </div>
    `;

    return `
      <section class="sheet poa-sheet">
        <div class="stamp-duty-box">
          ติดอากร<br/>แสตมป์<br/>30 บาท
        </div>

        <div class="poa-title-wrap">
          <div class="poa-title-main">หนังสือมอบอำนาจ</div>
          <div class="poa-title-sub">
            การขอเชื่อมต่อเครื่องกำเนิดไฟฟ้ากับระบบโครงข่ายไฟฟ้าของ${esc(authMeta.fullNameTh)}
          </div>
        </div>

        <div class="poa-date-block">
          <div class="form-line">
            <span class="fl-lbl">เขียนที่</span>
            ${flexFill(poa.writtenAt, { align: 'center' })}
          </div>
          <div class="form-line">
            <span class="fl-lbl">วันที่</span>
            ${flexFill(writtenParts?.day || '', { widthMm: 12 })}
            <span class="fl-lbl">เดือน</span>
            ${flexFill(writtenParts?.monthName || '', { flex: '1 1 0%' })}
            <span class="fl-lbl">พ.ศ.</span>
            ${flexFill(writtenParts?.beYear || '', { widthMm: 16 })}
          </div>
        </div>

        <div class="poa-body">
          <div class="form-line indent-first">
            <span class="fl-lbl">ด้วยข้าพเจ้า ${isIndividual ? '(ชื่อผู้ใช้ไฟฟ้า)' : '(ชื่อหน่วยงาน/บริษัท)'}</span>
            ${flexFill(poa.grantorOrgName, { flex: '1.6 1 0%' })}
            <span class="fl-lbl">เลขประจำตัวผู้เสียภาษี</span>
            ${flexFill(poa.grantorTaxId, { widthMm: 36 })}
          </div>

          <div class="form-line">
            <span class="fl-lbl">ตั้งอยู่เลขที่</span>
            ${
              poa.grantorAddressNo.trim().length > 22 &&
              !poa.grantorMoo.trim() &&
              !poa.grantorSoi.trim() &&
              !poa.grantorRoad.trim()
                ? flexFill(poa.grantorAddressNo, { flex: '1 1 0%', align: 'left' })
                : `${flexFill(poa.grantorAddressNo, { flex: '1.3 1 0%' })}
                   <span class="fl-lbl">หมู่ที่</span>
                   ${flexFill(poa.grantorMoo, { widthMm: 12 })}
                   <span class="fl-lbl">ตรอก/ซอย</span>
                   ${flexFill(poa.grantorSoi, { flex: '1 1 0%' })}
                   <span class="fl-lbl">ถนน</span>
                   ${flexFill(poa.grantorRoad, { flex: '1.1 1 0%' })}`
            }
          </div>

          <div class="form-line">
            <span class="fl-lbl">แขวง/ตำบล</span>
            ${flexFill(poa.grantorSubDistrict, { flex: '1 1 0%' })}
            <span class="fl-lbl">เขต/อำเภอ</span>
            ${flexFill(poa.grantorDistrict, { flex: '1 1 0%' })}
            <span class="fl-lbl">จังหวัด</span>
            ${flexFill(poa.grantorProvince, { flex: '1 1 0%' })}
            <span class="fl-lbl">รหัสไปรษณีย์</span>
            ${flexFill(poa.grantorPostalCode, { widthMm: 18 })}
          </div>

          ${
            isIndividual
              ? `<div class="form-line">
                  <span>ซึ่งต่อไปในหนังสือฉบับนี้เรียกว่า <strong>“ผู้มอบอำนาจ”</strong></span>
                </div>`
              : `<div class="form-line">
                  <span class="fl-lbl">โดย</span>
                  ${flexFill(poa.grantorSignerName, { flex: '1 1 0%' })}
                  <span class="fl-lbl">(${esc(
                    poa.grantorSignerPosition || appMeta.signatoryPositionDefault
                  )}) ผู้มีอำนาจลงนาม ซึ่งต่อไปในหนังสือฉบับนี้เรียกว่า <strong>“ผู้มอบอำนาจ”</strong></span>
                </div>`
          }

          <div class="form-line indent-first" style="margin-top:2mm;">
            <span class="fl-lbl">ขอมอบอำนาจให้ (ชื่อบุคคล)</span>
            ${flexFill(poa.attorneyName, { flex: '1 1 0%' })}
            <span class="fl-lbl">อายุ</span>
            ${flexFill(poa.attorneyAge, { widthMm: 14 })}
            <span class="fl-lbl">ปี</span>
          </div>

          <div class="form-line">
            <span class="fl-lbl">เลขประจำตัวประชาชน</span>
            ${flexFill(poa.attorneyCitizenId, { widthMm: 42 })}
            <span class="fl-lbl">อยู่บ้านเลขที่</span>
            ${flexFill(poa.attorneyAddressNo, { flex: '1 1 0%' })}
            <span class="fl-lbl">หมู่ที่</span>
            ${flexFill(poa.attorneyMoo, { widthMm: 12 })}
          </div>

          <div class="form-line">
            <span class="fl-lbl">แขวง/ตำบล</span>
            ${flexFill(poa.attorneySubDistrict, { flex: '1 1 0%' })}
            <span class="fl-lbl">เขต/อำเภอ</span>
            ${flexFill(poa.attorneyDistrict, { flex: '1 1 0%' })}
            <span class="fl-lbl">จังหวัด</span>
            ${flexFill(poa.attorneyProvince, { flex: '1 1 0%' })}
          </div>

          <div class="form-line">
            <span class="fl-lbl">รหัสไปรษณีย์</span>
            ${flexFill(poa.attorneyPostalCode, { widthMm: 18 })}
            <span class="fl-lbl">เบอร์โทรศัพท์</span>
            ${flexFill(poa.attorneyPhone, { widthMm: 34 })}
            <span class="fl-lbl">Email (ถ้ามี)</span>
            ${flexFill(poa.attorneyEmail, { flex: '1 1 0%' })}
          </div>

          <p class="poa-plain-para">
            ซึ่งต่อไปในหนังสือฉบับนี้เรียกว่า <strong>“ผู้รับมอบอำนาจ”</strong> ดำเนินการ สำหรับการขอเชื่อมต่อเครื่องกำเนิดไฟฟ้ากับระบบโครงข่ายไฟฟ้าของ${esc(
              authMeta.fullNameTh
            )} (${esc(authMeta.shortNameTh)}) แทนข้าพเจ้า จนเสร็จการต่าง ๆ ดังนี้
          </p>

          <div class="poa-scope-list">
            <div class="poa-scope-item">
              ${boxMark(poa.scope1)}
              <span>1. ยื่นแบบคำขอเชื่อมต่อเครื่องกำเนิดไฟฟ้ากับระบบโครงข่ายไฟฟ้า และเอกสารที่เกี่ยวข้องทั้งหมด</span>
            </div>
            <div class="poa-scope-item">
              ${boxMark(poa.scope2)}
              <span>2. ลงนามในเอกสาร แก้ไข รับรองเอกสาร ประสานงาน ให้ถ้อยคำ รับ-ส่งเอกสารที่เกี่ยวข้องทั้งหมด</span>
            </div>
            <div class="poa-scope-item">
              ${boxMark(poa.scope3)}
              <span>3. ลงนามรับทราบ ยอมรับ เงื่อนไขในการขอเชื่อมต่อเครื่องกำเนิดไฟฟ้า</span>
            </div>
            <div class="poa-scope-item">
              ${boxMark(poa.scope4)}
              <div class="form-line" style="flex:1;margin:0;">
                <span class="fl-lbl">4. อื่น ๆ (ระบุ)</span>
                ${flexFill(poa.scope4Detail, { align: 'left' })}
              </div>
            </div>
          </div>

          <div class="form-line indent-first" style="margin-top:1.5mm;">
            <span class="fl-lbl">นับตั้งแต่วันที่ลงนามในหนังสือฉบับนี้ จนถึงวันที่</span>
            ${flexFill(validUntilText, { widthMm: 58 })}
          </div>

          <p class="poa-plain-para indent-para">
            ข้าพเจ้ายอมรับผิดชอบในการที่ผู้รับมอบอำนาจได้ทำไปตามที่มอบอำนาจนี้เสมือนหนึ่งข้าพเจ้าได้ทำการด้วยตนเองทุกประการ เพื่อเป็นหลักฐานข้าพเจ้าได้ลงลายมือชื่อไว้เป็นสำคัญต่อหน้าพยานแล้ว
          </p>
        </div>

        <div class="poa-bottom-grid">
          <div class="poa-bottom-left">
            <div class="poa-seal-box">${esc(stampBoxLabel)}</div>
            <div class="poa-note-box">
              <div class="poa-note-row"><strong>หมายเหตุ :</strong> 1. ให้แนบสำเนาบัตรประชาชนของผู้มอบอำนาจ และผู้รับมอบอำนาจที่ลงนามรับรองสำเนาถูกต้อง</div>
              <div class="poa-note-row">2. หากต้องการแก้ไขข้อความใด ให้ขีดเส้นทับข้อความเดิมและลงชื่อกำกับการแก้ไขไว้ทุกแห่ง</div>
              <div class="poa-note-row">3. ให้ทำเครื่องหมายถูก &#10003; ในช่องว่างหน้าข้อเพื่อเลือกให้ผู้รับมอบอำนาจดำเนินการ และทำเครื่องหมายขีด &ndash; ในช่องว่างหน้าข้อเพื่อไม่ให้ดำเนินการ</div>
              <div class="poa-note-row">4. หากเป็นการมอบอำนาจจากบริษัท สามารถปรับเปลี่ยนข้อความได้ตามข้อเท็จจริง และให้แนบสำเนาหนังสือรับรองการจดทะเบียนนิติบุคคล ออกให้ไม่เกิน 6 เดือน ก่อนวันยื่นแบบคำขอฯ</div>
            </div>
          </div>

          <div class="poa-bottom-right">
            ${renderPoaSigBlock(
              'ผู้มอบอำนาจ',
              poa.grantorSignerName || poa.grantorOrgName,
              grantorSignImg
            )}
            ${renderPoaSigBlock('ผู้รับมอบอำนาจ', poa.attorneyName, attorneySignImg)}
            ${renderPoaSigBlock('พยาน', poa.witness1Name, witness1SignImg)}
            ${renderPoaSigBlock('พยาน', poa.witness2Name, witness2SignImg)}
          </div>
        </div>
      </section>
    `;
  };

  // ── SELF-CERTIFICATION PAGE 1 + ATTACHMENTS 1..9 (File 2 DOCX) ──
  const renderSelfCertificationBook = (): string => {
    const sc = record.selfCertData;
    const custSignImg = allowCustomerDigitalSign ? resolveImg(sc.customerSignUrl) : '';
    const engSignImg = allowEngineerDigitalSign ? resolveImg(sc.engineerSignUrl) : '';

    const custDateParts = parseThaiDateParts(sc.customerSignDate);
    const engDateParts = parseThaiDateParts(sc.engineerSignDate);

    const engDisplayName = sc.engineerName
      ? `${sc.engineerName}${sc.engineerLicenseNo ? ` (${sc.engineerLicenseNo})` : ''}`
      : '';

    const renderAlignedSelfCertSignature = (opts: {
      roleLabel: string;
      sigImgSrc: string;
      printedName: string;
      dateParts: ReturnType<typeof parseThaiDateParts>;
    }) => `
      <div class="sc-aligned-sig">
        <div class="sc-sig-lbl">${esc(opts.roleLabel)}</div>
        <div class="sc-sig-col">
          <div class="sc-sig-line-slot">
            ${
              opts.sigImgSrc
                ? `<img src="${opts.sigImgSrc}" class="sc-sig-img" alt="${
                    opts.roleLabel === 'วิศวกร' ? 'engineer-signature' : 'customer-signature'
                  }" />`
                : ''
            }
          </div>
        </div>

        <div></div>
        <div class="sc-sig-col sc-paren-row">
          <span class="paren-char">(</span>
          <span class="paren-fill">${
            opts.printedName.trim() ? esc(opts.printedName.trim()) : '&nbsp;'
          }</span>
          <span class="paren-char">)</span>
        </div>

        <div></div>
        <div class="sc-sig-col sc-date-row">
          <span class="fl-lbl">ลงวันที่</span>
          <span class="date-part">${esc(opts.dateParts?.day || '') || '&nbsp;'}</span>
          <span>/</span>
          <span class="date-part">${esc(opts.dateParts?.monthNum || '') || '&nbsp;'}</span>
          <span>/</span>
          <span class="date-part date-year">${esc(opts.dateParts?.beYear || '') || '&nbsp;'}</span>
        </div>
      </div>
    `;

    // Page 1: Cover & Declaration
    const page1Html = `
      <section class="sheet selfcert-cover">
        <div class="utility-emblem-wrap">
          ${
            record.authority === 'PEA' && peaLogoSrc
              ? `<img src="${peaLogoSrc}" class="pea-seal-img" alt="PEA" />`
              : `<div class="utility-text-emblem">
                  <div class="ut-th">${esc(authMeta.fullNameTh)}</div>
                  <div class="ut-en">${esc(authMeta.englishName)}</div>
                </div>`
          }
        </div>

        <div class="sc-title-wrap">
          <div class="sc-title-main">
            แบบฟอร์มรับรองตนเองการติดตั้งอุปกรณ์และการเชื่อมต่อระบบผลิตไฟฟ้าจากพลังงานแสงอาทิตย์
          </div>
          <div class="sc-title-sub">
            สำหรับผู้ใช้ไฟฟ้าที่มีเครื่องกำเนิดไฟฟ้า (ระดับแรงดันต่ำ 220/380 โวลต์)
          </div>
        </div>

        <div class="sc-fields-block">
          <div class="form-line">
            <span class="fl-lbl">ชื่อผู้ใช้ไฟฟ้า</span>
            ${flexFill(sc.electricityUserName, { flex: '1.6 1 0%' })}
            <span class="fl-lbl">เลขที่คำขอในระบบ ${esc(authMeta.portalName)}</span>
            ${flexFill(sc.ppimRequestNo, { widthMm: 38 })}
          </div>

          <div class="form-line">
            <span class="fl-lbl">ขนาดกำลังการผลิตติดตั้งแผง PV</span>
            ${flexFill(sc.pvCapacityKwp, { flex: '1 1 0%' })}
            <span class="fl-lbl">kWp</span>
            <span class="fl-lbl" style="margin-left:3mm;">ขนาดกำลังการผลิต Inverter</span>
            ${flexFill(sc.inverterCapacityKw, { flex: '1 1 0%' })}
            <span class="fl-lbl">kW</span>
          </div>

          <div class="form-line">
            <span class="fl-lbl">หมายเลขผู้ใช้ไฟฟ้า</span>
            ${flexFill(sc.caNumber, { widthMm: 32 })}
            <span class="fl-lbl">เบอร์โทรศัพท์</span>
            ${flexFill(sc.phone, { widthMm: 30 })}
            <span class="fl-lbl">อีเมล</span>
            ${flexFill(sc.email, { flex: '1 1 0%' })}
          </div>

          <div class="form-line">
            <span class="fl-lbl">สถานที่ติดตั้งระบบผลิตไฟฟ้า</span>
            ${flexFill(sc.installationAddress, { align: 'left' })}
          </div>
        </div>

        <div class="sc-declaration-body">
          <p class="sc-indent">
            ตามที่ผู้ใช้ไฟฟ้าได้แจ้งความประสงค์ขอเชื่อมต่อระบบผลิตไฟฟ้าจากพลังงานแสงอาทิตย์ขนานกับระบบไฟฟ้าของ ${esc(
              authMeta.shortNameTh
            )} ดังความละเอียดแจ้งแล้ว นั้น
          </p>
          <p class="sc-indent">
            ผู้ใช้ไฟฟ้าขอรับรองว่าการติดตั้งอุปกรณ์ และการเชื่อมต่อระบบผลิตไฟฟ้าจากพลังงานแสงอาทิตย์ที่ติดตั้งบนหลังคาของผู้ใช้ไฟฟ้า เป็นไปตามระเบียบ${esc(
              authMeta.fullNameTh
            )}ว่าด้วยข้อกำหนดเกี่ยวกับระบบโครงข่ายไฟฟ้าที่มีผลบังคับใช้ในปัจจุบันแล้ว โดยมีวิศวกรเป็นผู้ออกแบบและควบคุมการติดตั้ง และเป็นไปตามหลักฐานเอกสารแนบที่ 1 ถึง 9 ในแบบฟอร์มนี้ โดยมีหัวข้อ ดังนี้
          </p>

          <div class="sc-numbered-list">
            <div class="sc-num-item"><span class="sc-n">1.</span><span>ภาพถ่ายสถานที่ติดตั้งระบบผลิตไฟฟ้า</span></div>
            <div class="sc-num-item"><span class="sc-n">2.</span><span>ภาพถ่ายจำนวน, ชื่อและรุ่นผลิตภัณฑ์แผงโฟโตโวลเตอิค (PV) ที่ใช้งาน</span></div>
            <div class="sc-num-item"><span class="sc-n">3.</span><span>ภาพถ่ายจำนวน, ชื่อและรุ่นผลิตภัณฑ์อินเวอร์เตอร์ที่ใช้งานตาม Inverter List ของ ${esc(
              authMeta.shortNameTh
            )}</span></div>
            <div class="sc-num-item"><span class="sc-n">4.</span><span>ภาพถ่ายการตั้งค่าอินเวอร์เตอร์ (Inverter Setting) ตามข้อกำหนดของ ${esc(
              authMeta.shortNameTh
            )} ทุกเครื่อง</span></div>
            <div class="sc-num-item"><span class="sc-n">5.</span><span>ภาพถ่ายการติดตั้งอุปกรณ์ป้องกันกระแสไฟฟ้าที่มีฟังก์ชั่น Over Current และ Ground Fault Protection / เครื่องป้องกันไฟรั่ว (RCD, RCBO, RCCB, ELCB หรือ CB ที่มีฟังก์ชัน GF)</span></div>
            <div class="sc-num-item"><span class="sc-n">6.</span><span>ภาพถ่ายการติดตั้งอุปกรณ์ AC Surge Protection Device (AC SPD) ป้องกันระบบผลิตไฟฟ้าฯ</span></div>
            <div class="sc-num-item"><span class="sc-n">7.</span><span>ภาพถ่ายการติดตั้งอุปกรณ์ระบบป้องกันการจ่ายกระแสไหลย้อน (Export Limiting Device) พร้อมอุปกรณ์ประกอบ</span></div>
            <div class="sc-num-item"><span class="sc-n">8.</span><span>ภาพถ่ายจุดเชื่อมต่อระบบผลิตไฟฟ้าฯ ที่เชื่อมต่ออยู่ภายใต้เบรกเกอร์ประธานบ้าน/อาคาร</span></div>
            <div class="sc-num-item"><span class="sc-n">9.</span><span>สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองที่ออกโดยสภาวิศวกรของวิศวกรที่ลงนาม</span></div>
          </div>

          <p class="sc-indent" style="margin-top:2mm;">
            ทั้งนี้ข้าพเจ้ารับทราบว่า ${esc(
              authMeta.shortNameTh
            )} สงวนสิทธิ์ในการยกเลิกการเชื่อมต่อเครื่องกำเนิดไฟฟ้ากับระบบไฟฟ้าของ ${esc(
      authMeta.shortNameTh
    )} หากปรากฏภายหลังว่าระบบไฟฟ้าและเครื่องกำเนิดไฟฟ้าของผู้ใช้ไฟฟ้าไม่เป็นไปตามที่กำหนด หรือมีการแสดงข้อเท็จจริงหรือเอกสารอื่นใดอันเป็นเท็จ โดยผู้ใช้ไฟฟ้าจะไม่เรียกร้องค่าเสียหายใดๆ ที่อาจเกิดจากการใช้สิทธิดังกล่าวของ ${esc(
      authMeta.shortNameTh
    )} แต่อย่างใด รวมถึง ${esc(
      authMeta.shortNameTh
    )} สามารถเข้าดำเนินการตรวจระบบไฟฟ้าและเครื่องกำเนิดไฟฟ้าของผู้ใช้ไฟฟ้าเพื่อให้เป็นไปตามระเบียบ/ข้อกำหนดต่อไป โดย ${esc(
      authMeta.shortNameTh
    )} จะแจ้งให้ผู้ใช้ไฟฟ้าทราบล่วงหน้าก่อนเข้าดำเนินการต่อไป
          </p>
        </div>

        <div class="sc-footer-grid">
          <div class="sc-remark-cell">
            <div class="sc-remark-box">
              <div class="sc-rem-row">
                <strong class="sc-rem-head">หมายเหตุ :</strong>
                <span>- วิศวกรลงนามรับรองทุกแผ่น</span>
              </div>
              <div class="sc-rem-row">
                <span class="sc-rem-spacer"></span>
                <span>- ผู้ใช้ไฟฟ้า คือผู้เป็นเจ้าของมิเตอร์ กรณีที่เป็นนิติบุคคล ให้ผู้มีอำนาจลงนามตามหนังสือจดทะเบียนและประทับตราของนิติบุคคลนั้น</span>
              </div>
            </div>
          </div>

          <div class="sc-signatures-stack">
            ${renderAlignedSelfCertSignature({
              roleLabel: 'ชื่อผู้ใช้ไฟฟ้า/ผู้รับมอบอำนาจ',
              sigImgSrc: custSignImg,
              printedName: sc.customerSignerName,
              dateParts: custDateParts,
            })}

            ${renderAlignedSelfCertSignature({
              roleLabel: 'วิศวกร',
              sigImgSrc: engSignImg,
              printedName: engDisplayName,
              dateParts: engDateParts,
            })}
          </div>
        </div>
      </section>
    `;

    // Helper for bottom-right engineer signature footer on every Attachment sheet (Pages 2..N)
    const renderEngineerSheetFooter = () => `
      <div class="att-engineer-footer">
        <div class="att-sig-grid">
          <div class="att-sig-lbl">วิศวกร</div>
          <div class="att-sig-slot">
            ${
              engSignImg
                ? `<img src="${engSignImg}" class="att-eng-sig-img" alt="engineer-footer-sign" />`
                : ''
            }
          </div>
          ${
            engDisplayName
              ? `<div></div><div class="att-eng-name">(${esc(engDisplayName)})</div>`
              : ''
          }
        </div>
      </div>
    `;

    // Pages 2..9: Attachments 1..8
    const attachmentPagesHtml = SELF_CERT_ATTACHMENT_DEFS.map((def) => {
      const photos = resolveSelfCertAttachmentPhotos(
        def,
        sc,
        projectChecklistImagesRaw
      );
      const secMeta = sc.sections?.[def.key];
      const pages = chunkArray(photos, 4);

      return pages
        .map((pagePhotos, pageIdx) => {
          const count = pagePhotos.length;
          const gridClass =
            count === 1
              ? 'att-grid-1'
              : count === 2
              ? 'att-grid-2'
              : count === 3
              ? 'att-grid-3'
              : 'att-grid-4';

          const coordText =
            def.hasCoordinatesField
              ? `<div class="form-line" style="max-width:125mm;margin:1.5mm auto 0 auto;">
                  <span class="fl-lbl"><strong>พิกัด Latitude, Longitude :</strong></span>
                  ${flexFill(
                    sc.latitude || sc.longitude
                      ? `${sc.latitude || '-'}${sc.longitude ? `, ${sc.longitude}` : ''}`
                      : '',
                    { align: 'center' }
                  )}
                </div>`
              : '';

          return `
            <section class="sheet att-sheet">
              <div class="att-top-header">
                <div class="att-doc-badge">
                  <span>${esc(def.pageHeaderLabel)}${
            pages.length > 1 ? ` (แผ่นที่ ${pageIdx + 1}/${pages.length})` : ''
          }</span>
                </div>
                <div class="att-topic-title">${esc(def.topicHeading)}</div>
                ${pageIdx === 0 ? coordText : ''}
                ${
                  pageIdx === 0 && secMeta?.caption
                    ? `<div class="att-caption-note">${esc(secMeta.caption)}</div>`
                    : ''
                }
              </div>

              <div class="att-photo-stage">
                ${
                  count === 0
                    ? `<div class="att-empty-photo-box">
                        <div>พื้นที่สำหรับติดภาพถ่ายประกอบ ${esc(def.pageHeaderLabel)}</div>
                        <div style="font-size:9.5pt;color:#94a3b8;margin-top:1.5mm;">${esc(
                          def.topicHeading
                        )}</div>
                      </div>`
                    : `<div class="att-photo-grid ${gridClass}">
                        ${pagePhotos
                          .map((rawUrl, idxInPage) => {
                            const src = resolveImg(rawUrl);
                            const spanTwo = count === 3 && idxInPage === 2 ? 'att-span-2' : '';
                            return `
                              <div class="att-photo-cell ${spanTwo}">
                                <img src="${src}" class="att-photo-img" alt="${esc(
                              def.pageHeaderLabel
                            )}" />
                              </div>
                            `;
                          })
                          .join('')}
                      </div>`
                }
              </div>

              ${renderEngineerSheetFooter()}
            </section>
          `;
        })
        .join('');
    }).join('');

    // Mandatory Attachment 9 pages (สำเนาใบ กว. & หนังสือรับรองสภาวิศวกร)
    const orderedLicenseImgItems: { url: string; subTitle: string }[] = [];
    const seenLicenseUrls = new Set<string>();
    const addLicenseItems = (arr: string[] | undefined, subTitle: string) => {
      for (const u of arr || []) {
        const clean = (u || '').trim();
        if (!clean || /\.pdf(?:$|\?)/i.test(clean) || seenLicenseUrls.has(clean)) continue;
        seenLicenseUrls.add(clean);
        orderedLicenseImgItems.push({ url: clean, subTitle });
      }
    };
    addLicenseItems(
      sc.engineerGvLicenseUrls,
      'สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.)'
    );
    addLicenseItems(sc.engineerCouncilCertUrls, 'หนังสือรับรองสภาวิศวกร');
    addLicenseItems(
      sc.engineerLicenseFileUrls,
      'สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองสภาวิศวกร'
    );

    const attachment9Html = orderedLicenseImgItems
      .map((item, idx) => {
        const src = resolveImg(item.url);
        return `
          <section class="sheet att-sheet">
            <div class="att-top-header">
              <div class="att-doc-badge">
                <span>เอกสารแนบ 9${
                  orderedLicenseImgItems.length > 1
                    ? ` (แผ่นที่ ${idx + 1}/${orderedLicenseImgItems.length})`
                    : ''
                }</span>
              </div>
              <div class="att-topic-title">
                หัวข้อที่ 9 สำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองสภาวิศวกร
              </div>
              <div class="att-caption-note">${esc(item.subTitle)}</div>
            </div>

            <div class="att-photo-stage">
              <div class="att-photo-grid att-grid-1">
                <div class="att-photo-cell">
                  <img src="${src}" class="att-photo-img" alt="เอกสารแนบ 9" />
                </div>
              </div>
            </div>

            ${renderEngineerSheetFooter()}
          </section>
        `;
      })
      .join('');

    return `${page1Html}${attachmentPagesHtml}${attachment9Html}`;
  };

  let bodySheetsHtml = '';
  if (docType === 'poa_only') {
    bodySheetsHtml = renderPowerOfAttorneySheet();
  } else if (docType === 'self_cert') {
    bodySheetsHtml = renderSelfCertificationBook();
  } else {
    bodySheetsHtml = `${renderChecklistCoverSheet()}${renderPhotoGuideSheet()}${renderPowerOfAttorneySheet()}`;
  }

  const fontFacesCss = `
    ${
      assets.fontRegularBase64
        ? `@font-face {
            font-family: 'SarabunEmbed';
            src: url('data:font/woff2;base64,${assets.fontRegularBase64}') format('woff2');
            font-weight: 400;
            font-style: normal;
          }`
        : ''
    }
    ${
      assets.fontBoldBase64
        ? `@font-face {
            font-family: 'SarabunEmbed';
            src: url('data:font/woff2;base64,${assets.fontBoldBase64}') format('woff2');
            font-weight: 700;
            font-style: normal;
          }`
        : ''
    }
  `;

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>เอกสารขออนุญาตขนานไฟฟ้า</title>
  <style>
    ${fontFacesCss}

    @page {
      size: A4 portrait;
      margin: 0;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'SarabunEmbed', 'Sarabun', 'TH SarabunPSK', sans-serif;
      font-size: 10.5pt;
      line-height: 1.45;
    }

    .sheet {
      width: 210mm;
      height: 296.5mm;
      padding: 13mm 15mm 13mm 15mm;
      position: relative;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .sheet:last-child {
      page-break-after: auto;
      break-after: auto;
    }

    /* ── Universal Crisp Flex Form Lines ── */
    .form-line {
      display: flex;
      align-items: baseline;
      gap: 1.6mm;
      width: 100%;
      margin-bottom: 1.6mm;
    }
    .form-line.indent-first {
      padding-left: 11mm;
    }
    .fl-lbl {
      white-space: nowrap;
      flex-shrink: 0;
    }
    .dotted-val {
      display: inline-block;
      min-width: 10mm;
      border-bottom: 1px dotted #334155;
      padding: 0 2mm 0.4mm 2mm;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.25;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .paren-char {
      font-weight: 400;
      color: #334155;
      flex-shrink: 0;
    }
    .paren-fill {
      flex: 1;
      border-bottom: 1px dotted #334155;
      text-align: center;
      font-weight: 700;
      padding: 0 1.5mm 0.3mm 1.5mm;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* ── Tera Header (Pages 1 & 2 of Checklist Pack) ── */
    .tera-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 3.5mm;
      border-bottom: 1.5px solid #e2e8f0;
      margin-bottom: 5.5mm;
    }
    .tera-logo-wrap {
      width: 42mm;
      display: flex;
      align-items: center;
      justify-content: flex-start;
    }
    .tera-logo {
      max-width: 37mm;
      max-height: 20mm;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
    .tera-logo-fallback {
      font-size: 20pt;
      font-weight: 700;
      color: #dc2626;
    }
    .tera-company-text {
      flex: 1;
      text-align: center;
      font-size: 9.2pt;
      line-height: 1.4;
      color: #1e293b;
      white-space: nowrap;
    }
    .tera-company-name {
      font-size: 11.2pt;
      font-weight: 700;
      color: #0f172a;
    }
    .tera-header-spacer {
      width: 42mm;
    }

    /* ── Cover Sheet (Page 1 of Checklist Pack) ── */
    .cover-title-block {
      text-align: center;
      margin-bottom: 4.5mm;
    }
    .cover-main-title {
      font-size: 13.5pt;
      font-weight: 700;
      color: #0f172a;
    }
    .cover-sub-title {
      font-size: 11pt;
      font-weight: 700;
      color: #334155;
      margin-top: 1.2mm;
    }
    .endorsement-note {
      font-size: 10pt;
      margin-bottom: 2.5mm;
      color: #1e293b;
    }
    .customer-meta-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 5.5mm;
      font-size: 10.2pt;
    }
    .customer-meta-table td {
      border: 1px solid #1e293b;
      padding: 2.3mm 3.2mm;
      vertical-align: top;
    }
    .cm-label {
      width: 15%;
      font-weight: 700;
      background: #f8fafc;
    }
    .cm-val {
      width: 51%;
      font-weight: 700;
    }
    .cm-right {
      width: 34%;
    }
    .cm-key {
      font-weight: 700;
    }
    .bill-match-alert {
      text-align: center;
      font-size: 11pt;
      font-weight: 700;
      margin-bottom: 1.8mm;
    }
    .case-heading {
      text-align: center;
      font-size: 11.2pt;
      font-weight: 700;
      margin-bottom: 3mm;
    }
    .doc-checklist-table {
      width: 94%;
      margin: 0 auto;
      border-collapse: collapse;
      font-size: 10.2pt;
    }
    .doc-checklist-table th,
    .doc-checklist-table td {
      border: 1px solid #1e293b;
      padding: 2.5mm 3.5mm;
    }
    .doc-checklist-table th {
      font-weight: 700;
      text-align: center;
      background: #f1f5f9;
    }
    .doc-item-td {
      text-align: left;
      vertical-align: top;
    }
    .doc-item-inner {
      display: flex;
      align-items: flex-start;
      gap: 2mm;
    }
    .doc-row-num {
      font-weight: 700;
      color: #475569;
      min-width: 4.5mm;
      flex-shrink: 0;
    }
    .doc-qty-cell {
      text-align: center;
      font-weight: 700;
    }
    .red-highlight {
      color: #dc2626;
      font-weight: 700;
    }
    .stamp-footer-note {
      width: 94%;
      margin: 5mm auto 0 auto;
      text-align: center;
      font-size: 11pt;
      font-weight: 700;
      font-style: italic;
    }

    /* ── Page 2 Photo Guide ── */
    .boxed-section-title-wrap {
      display: flex;
      justify-content: center;
      margin: 4mm 0 7mm 0;
    }
    .boxed-section-title {
      border: 1.5px solid #1e3a8a;
      background: #f8fafc;
      padding: 2.8mm 12mm;
      font-size: 13pt;
      font-weight: 700;
      color: #0f172a;
    }
    .photo-guide-box {
      border: 1px solid #1e293b;
      padding: 6mm 7.5mm;
      font-size: 10.8pt;
      line-height: 1.85;
    }
    .photo-guide-row {
      display: flex;
      align-items: flex-start;
      gap: 2.5mm;
      margin-bottom: 2mm;
    }
    .pg-no {
      width: 5.5mm;
      font-weight: 700;
      flex-shrink: 0;
    }
    .pg-text {
      flex: 1;
    }

    /* ── Page 3 Power of Attorney ── */
    .poa-sheet {
      padding: 12mm 15mm 11mm 15mm;
      font-size: 9.8pt;
      line-height: 1.46;
    }
    .stamp-duty-box {
      position: absolute;
      top: 10mm;
      right: 15mm;
      width: 22mm;
      height: 22mm;
      border: 1px solid #1e293b;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      font-size: 8.8pt;
      line-height: 1.32;
      background: #fafafa;
    }
    .poa-title-wrap {
      text-align: center;
      margin-top: 4mm;
      margin-bottom: 5.5mm;
      padding: 0 24mm;
    }
    .poa-title-main {
      font-size: 13.5pt;
      font-weight: 700;
    }
    .poa-title-sub {
      font-size: 10.8pt;
      font-weight: 700;
      margin-top: 0.8mm;
    }
    .poa-date-block {
      margin-left: auto;
      width: 78mm;
      margin-bottom: 3mm;
    }
    .poa-plain-para {
      margin: 1.2mm 0 1.6mm 0;
      text-align: left;
    }
    .poa-plain-para.indent-para {
      text-indent: 11mm;
    }
    .poa-scope-list {
      margin: 1.5mm 0 1.8mm 8mm;
    }
    .poa-scope-item {
      display: flex;
      align-items: flex-start;
      gap: 2.5mm;
      margin-bottom: 1.1mm;
    }
    .poa-checkbox {
      width: 4.4mm;
      height: 4.4mm;
      border: 1px solid #0f172a;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 9pt;
      font-weight: 700;
      margin-top: 0.5mm;
      flex-shrink: 0;
    }
    .poa-bottom-grid {
      margin-top: auto;
      padding-top: 2mm;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 5mm;
    }
    .poa-bottom-left {
      width: 44%;
    }
    .poa-seal-box {
      width: 52mm;
      height: 15mm;
      margin: 0 auto 4.5mm auto;
      border: 1px dashed #475569;
      border-radius: 1mm;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 9.5pt;
      color: #475569;
    }
    .poa-note-box {
      border: 1px solid #475569;
      padding: 2.5mm 3mm;
      font-size: 8pt;
      line-height: 1.38;
      background: #fcfcfc;
    }
    .poa-note-row {
      margin-bottom: 0.6mm;
    }
    .poa-bottom-right {
      width: 54%;
      display: flex;
      flex-direction: column;
      gap: 3mm;
    }
    /* Symmetrical 3-column POA signature alignment: ลงชื่อ | 52mm line | ผู้มอบอำนาจ */
    .poa-sig-grid {
      display: grid;
      grid-template-columns: 11mm 52mm 28mm;
      column-gap: 1.5mm;
      row-gap: 0.8mm;
      align-items: end;
      justify-content: end;
    }
    .poa-sig-prefix {
      text-align: right;
      white-space: nowrap;
      font-size: 9.5pt;
    }
    .poa-sig-slot {
      position: relative;
      height: 10.5mm;
      border-bottom: 1px dotted #334155;
    }
    .poa-sig-img {
      position: absolute;
      bottom: 0.5mm;
      left: 50%;
      transform: translateX(-50%);
      max-width: 48mm;
      max-height: 11.5mm;
      object-fit: contain;
    }
    .poa-sig-role {
      text-align: left;
      white-space: nowrap;
      font-size: 9.5pt;
    }
    .poa-sig-paren-cell {
      display: flex;
      align-items: baseline;
      font-size: 9pt;
    }
    .poa-sig-role-sub {
      text-align: left;
      white-space: nowrap;
      font-size: 8.8pt;
      color: #334155;
    }

    /* ── Self-Certification Cover (Page 1 of File 2) ── */
    .selfcert-cover {
      padding: 12mm 15mm 12mm 15mm;
      font-size: 10.2pt;
      line-height: 1.54;
    }
    .utility-emblem-wrap {
      display: flex;
      justify-content: center;
      margin-bottom: 3mm;
    }
    .pea-seal-img {
      height: 24mm;
      width: auto;
      object-fit: contain;
    }
    .utility-text-emblem {
      text-align: center;
      padding: 2mm 6mm;
      border: 1.5px solid #0f172a;
    }
    .ut-th {
      font-size: 13pt;
      font-weight: 700;
    }
    .ut-en {
      font-size: 8.5pt;
      font-weight: 700;
      letter-spacing: 0.4px;
    }
    .sc-title-wrap {
      text-align: center;
      margin-bottom: 4.5mm;
    }
    .sc-title-main {
      font-size: 11.4pt;
      font-weight: 700;
      color: #0f172a;
    }
    .sc-title-sub {
      font-size: 10.5pt;
      font-weight: 700;
      color: #1e293b;
      margin-top: 0.8mm;
    }
    .sc-fields-block {
      margin-bottom: 3.5mm;
    }
    .sc-declaration-body p {
      margin: 0 0 2.2mm 0;
      text-align: left;
    }
    .sc-indent {
      text-indent: 11mm;
    }
    .sc-numbered-list {
      padding-left: 5mm;
      margin: 2mm 0 2.5mm 0;
      font-size: 9.8pt;
      line-height: 1.48;
    }
    .sc-num-item {
      display: flex;
      align-items: flex-start;
      gap: 2mm;
      margin-bottom: 1mm;
    }
    .sc-n {
      width: 4.5mm;
      font-weight: 700;
      flex-shrink: 0;
    }

    /* ── Self-Certification Bottom Remark + Vertically-Aligned Signature Column ── */
    .sc-footer-grid {
      margin-top: auto;
      padding-top: 4mm;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 4mm;
    }
    .sc-remark-cell {
      width: 78mm;
      flex-shrink: 0;
    }
    .sc-remark-box {
      border: 1px solid #334155;
      padding: 2.5mm 3mm;
      font-size: 8.5pt;
      line-height: 1.42;
      background: #fcfcfc;
    }
    .sc-rem-row {
      display: flex;
      align-items: flex-start;
      gap: 1.5mm;
    }
    .sc-rem-head {
      white-space: nowrap;
      width: 14mm;
      flex-shrink: 0;
    }
    .sc-rem-spacer {
      width: 14mm;
      flex-shrink: 0;
    }

    .sc-signatures-stack {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4.5mm;
    }
    /* Both Customer & Engineer blocks share identical 56mm right column! */
    .sc-aligned-sig {
      display: grid;
      grid-template-columns: auto 56mm;
      column-gap: 2.2mm;
      row-gap: 1.1mm;
      align-items: end;
      justify-content: end;
    }
    .sc-sig-lbl {
      white-space: nowrap;
      text-align: right;
      font-size: 9.6pt;
      font-weight: 700;
      color: #0f172a;
      padding-bottom: 0.4mm;
    }
    .sc-sig-col {
      width: 56mm;
    }
    .sc-sig-line-slot {
      position: relative;
      width: 56mm;
      height: 12mm;
      border-bottom: 1px dotted #334155;
    }
    .sc-sig-img {
      position: absolute;
      bottom: 0.6mm;
      left: 50%;
      transform: translateX(-50%);
      max-width: 50mm;
      max-height: 13mm;
      object-fit: contain;
    }
    .sc-paren-row {
      display: flex;
      align-items: baseline;
      font-size: 9.4pt;
    }
    .sc-date-row {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 1.2mm;
      font-size: 9.2pt;
    }
    .date-part {
      display: inline-block;
      min-width: 8mm;
      border-bottom: 1px dotted #334155;
      text-align: center;
      font-weight: 700;
      padding: 0 1mm 0.2mm 1mm;
    }
    .date-part.date-year {
      min-width: 13mm;
    }

    /* ── Attachment Sheets 1..9 (Pages 2..N of File 2) ── */
    .att-sheet {
      padding: 12mm 15mm 12mm 15mm;
    }
    .att-top-header {
      margin-bottom: 3.5mm;
      padding-bottom: 2.5mm;
      border-bottom: 1px solid #e2e8f0;
    }
    .att-doc-badge {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 1.5mm;
    }
    .att-doc-badge span {
      font-size: 11pt;
      font-weight: 700;
      border-bottom: 1.5px solid #0f172a;
      padding-bottom: 0.3mm;
    }
    .att-topic-title {
      text-align: center;
      font-size: 12.2pt;
      font-weight: 700;
      color: #0f172a;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .att-caption-note {
      font-size: 9.5pt;
      color: #475569;
      margin-top: 1.5mm;
      text-align: center;
    }
    .att-photo-stage {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 0;
      padding: 1.5mm 0;
    }
    .att-empty-photo-box {
      width: 100%;
      height: 204mm;
      border: 1.5px dashed #cbd5e1;
      border-radius: 2.5mm;
      background: #fafafa;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: #64748b;
      font-size: 11pt;
      font-weight: 700;
    }
    .att-photo-grid {
      width: 100%;
      display: grid;
      gap: 3.5mm;
    }
    .att-grid-1 {
      grid-template-columns: 1fr;
    }
    .att-grid-1 .att-photo-cell {
      height: 204mm;
    }
    .att-grid-2 {
      grid-template-columns: 1fr;
    }
    .att-grid-2 .att-photo-cell {
      height: 100mm;
    }
    .att-grid-3 {
      grid-template-columns: 1fr 1fr;
    }
    .att-grid-3 .att-photo-cell {
      height: 100mm;
    }
    .att-grid-3 .att-span-2 {
      grid-column: span 2;
    }
    .att-grid-4 {
      grid-template-columns: 1fr 1fr;
    }
    .att-grid-4 .att-photo-cell {
      height: 100mm;
    }
    .att-photo-cell {
      border: 1px solid #cbd5e1;
      border-radius: 2mm;
      padding: 2mm;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .att-photo-img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .att-engineer-footer {
      margin-top: auto;
      padding-top: 2.5mm;
      display: flex;
      justify-content: flex-end;
    }
    .att-sig-grid {
      display: grid;
      grid-template-columns: auto 56mm;
      column-gap: 2mm;
      row-gap: 0.8mm;
      align-items: end;
    }
    .att-sig-lbl {
      font-size: 10.2pt;
      font-weight: 700;
      white-space: nowrap;
      text-align: right;
    }
    .att-sig-slot {
      position: relative;
      width: 56mm;
      height: 11.5mm;
      border-bottom: 1px dotted #0f172a;
    }
    .att-eng-sig-img {
      position: absolute;
      bottom: 0.5mm;
      left: 50%;
      transform: translateX(-50%);
      max-width: 50mm;
      max-height: 12.5mm;
      object-fit: contain;
    }
    .att-eng-name {
      width: 56mm;
      text-align: center;
      font-size: 9pt;
      font-weight: 700;
      color: #334155;
    }
  </style>
</head>
<body>
  ${bodySheetsHtml}
</body>
</html>`;
}
