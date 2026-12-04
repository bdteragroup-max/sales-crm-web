import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import { PDFDocument } from 'pdf-lib';
import prisma from '@/app/lib/db';
import { getUser } from '@/app/lib/dal';
import { loadCommonSolarPdfAssets } from '@/app/lib/solarPdfAssets';
import {
  buildUnsavedDefaultPermitRecord,
  dbGetPeaPermitByProjectId,
} from '@/app/lib/peaPermitDb';
import {
  canViewAllPeaPermitsRole,
  validateEngineerLicenseAttachments,
  type SignaturePrintMode,
} from '@/app/lib/peaPermitConfig';
import {
  collectAllPeaPermitImageUrls,
  generatePeaPermitPdfHtml,
  type PeaPermitDocType,
  type PeaPermitPdfAssets,
} from './pdfTemplates';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
let cachedStaticAssets: PeaPermitPdfAssets | null = null;

function loadStaticAssets(): PeaPermitPdfAssets {
  if (cachedStaticAssets) return cachedStaticAssets;
  const publicDir = path.join(process.cwd(), 'public');
  const common = loadCommonSolarPdfAssets();

  let peaLogoDataUri: string | null = null;
  try {
    const peaPath = path.join(publicDir, 'pea-logo.jpg');
    if (fs.existsSync(peaPath)) {
      peaLogoDataUri = `data:image/jpeg;base64,${fs.readFileSync(peaPath).toString('base64')}`;
    }
  } catch (err) {
    console.warn('[pea-permit-pdf] Unable to load static asset pea-logo.jpg:', err);
  }

  cachedStaticAssets = {
    peaLogoDataUri,
    companyLogos: common.companyLogos,
    fontRegularBase64: common.fontRegularBase64,
    fontBoldBase64: common.fontBoldBase64,
  };

  return cachedStaticAssets;
}

function guessMimeFromExt(filePath: string): string {
  const ext = path.extname(filePath.split('?')[0].split('#')[0]).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  return 'image/jpeg';
}

async function resolveImagesToDataUris(urls: string[]): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {};
  const uniqueUrls = Array.from(
    new Set(urls.map((u) => u.trim()).filter((u) => Boolean(u) && !u.startsWith('data:')))
  );
  if (uniqueUrls.length === 0) return resolved;

  const publicDir = path.resolve(process.cwd(), 'public');

  await Promise.allSettled(
    uniqueUrls.map(async (rawUrl) => {
      try {
        if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
          const rel = rawUrl.split('?')[0].split('#')[0].replace(/^\/+/, '');
          const fullPath = path.resolve(publicDir, rel);
          if (!fullPath.startsWith(publicDir) || !fs.existsSync(fullPath)) return;
          const stat = fs.statSync(fullPath);
          if (stat.size > MAX_IMAGE_BYTES) return;
          const mime = guessMimeFromExt(fullPath);
          resolved[rawUrl] = `data:${mime};base64,${fs.readFileSync(fullPath).toString('base64')}`;
          return;
        }

        if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) return;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        try {
          const res = await fetch(rawUrl, { signal: controller.signal });
          if (!res.ok) return;
          const lenHdr = Number(res.headers.get('content-length') || 0);
          if (lenHdr > MAX_IMAGE_BYTES) return;
          const arrBuf = await res.arrayBuffer();
          if (arrBuf.byteLength === 0 || arrBuf.byteLength > MAX_IMAGE_BYTES) return;
          const ctHeader = (res.headers.get('content-type') || '')
            .split(';')[0]
            .trim()
            .toLowerCase();
          const mime = ctHeader.startsWith('image/') ? ctHeader : guessMimeFromExt(rawUrl);
          resolved[rawUrl] = `data:${mime};base64,${Buffer.from(arrBuf).toString('base64')}`;
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Fallback to raw URL in HTML
      }
    })
  );

  return resolved;
}

function resolveLocalBrowserPath(): string | null {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function fetchBinaryBytes(rawUrl: string): Promise<Uint8Array | null> {
  try {
    const clean = (rawUrl || '').trim();
    if (!clean) return null;

    if (clean.startsWith('/') && !clean.startsWith('//')) {
      const publicDir = path.resolve(process.cwd(), 'public');
      const rel = clean.split('?')[0].split('#')[0].replace(/^\/+/, '');
      const fullPath = path.resolve(publicDir, rel);
      if (!fullPath.startsWith(publicDir) || !fs.existsSync(fullPath)) return null;
      const stat = fs.statSync(fullPath);
      if (stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) return null;
      return new Uint8Array(fs.readFileSync(fullPath));
    }

    if (!clean.startsWith('http://') && !clean.startsWith('https://')) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(clean, { signal: controller.signal });
      if (!res.ok) return null;
      const arrBuf = await res.arrayBuffer();
      if (arrBuf.byteLength <= 0 || arrBuf.byteLength > MAX_IMAGE_BYTES) return null;
      return new Uint8Array(arrBuf);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string }> | { id: string } }
) {
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const params = await props.params;
    const projectId = params.id;

    const docParam = req.nextUrl.searchParams.get('doc') || 'checklist_pack';
    const docType: PeaPermitDocType =
      docParam === 'self_cert' || docParam === 'poa_only' ? docParam : 'checklist_pack';

    const sigModeParam = req.nextUrl.searchParams.get('sigMode');
    const isInline = req.nextUrl.searchParams.get('mode') === 'inline';

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        projectNumber: true,
        name: true,
        clientName: true,
        siteAddress: true,
        province: true,
        district: true,
        jbNumber: true,
        managerId: true,
        contractSignatory: true,
        startDate: true,
        deliveryDate: true,
        checklistImages: true,
        customerSignUrl: true,
        supervisorSignUrl: true,
        members: {
          select: { userId: true },
        },
        technicianTasks: {
          select: { technicianIds: true },
        },
        job: {
          select: {
            jobNumber: true,
            companyCode: true,
            customerName: true,
            quotation: {
              select: {
                salespersonId: true,
                contact: {
                  select: {
                    mobilePhone: true,
                    email: true,
                  },
                },
                company: {
                  select: {
                    companyName: true,
                    taxId: true,
                    address: true,
                    subDistrict: true,
                    district: true,
                    province: true,
                    postalCode: true,
                  },
                },
                siteSurvey: {
                  select: {
                    latitude: true,
                    longitude: true,
                    coordinatorPhone: true,
                    projectLocation: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!project) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลโครงการ' }, { status: 404 });
    }

    const savedRecord = await dbGetPeaPermitByProjectId(projectId, project);
    const record = savedRecord || buildUnsavedDefaultPermitRecord(project);

    // Enforce visibility: only Project Admin (or Super Admin / Executive) can view all PDFs;
    // other roles may only view PDFs for projects they belong to or personally submitted.
    const canViewAll = canViewAllPeaPermitsRole(user.role);
    if (!canViewAll) {
      const isRelatedUser =
        project.managerId === user.id ||
        project.members.some((m) => m.userId === user.id) ||
        project.technicianTasks.some((t) => Array.isArray(t.technicianIds) && t.technicianIds.includes(user.id)) ||
        project.job?.quotation?.salespersonId === user.id ||
        record.lastSubmittedById === user.id ||
        record.updatedById === user.id ||
        record.submissionHistory.some((h) => h.submittedById === user.id);

      if (!isRelatedUser) {
        return NextResponse.json(
          { error: 'ไม่มีสิทธิ์เข้าถึงเอกสารของโครงการอื่น (เฉพาะแอดมินโปรเจคเท่านั้นที่ดูข้อมูลทั้งหมดได้)' },
          { status: 403 }
        );
      }
    }

    // Enforce mandatory Attachment 9 (สำเนาใบ กว. + หนังสือรับรองสภาวิศวกร) before generating Self-Certification PDF
    if (docType === 'self_cert') {
      const engCheck = validateEngineerLicenseAttachments(record.selfCertData);
      if (!engCheck.isComplete) {
        const msg =
          engCheck.errorMessage ||
          'กรุณาแนบสำเนาใบอนุญาตประกอบวิชาชีพวิศวกรรมควบคุม (กว.) และหนังสือรับรองสภาวิศวกรให้ครบถ้วนก่อนออกไฟล์ PDF';
        const acceptsHtml = (req.headers.get('accept') || '').includes('text/html');
        if (acceptsHtml) {
          const backHref = `/projects/${encodeURIComponent(projectId)}?tab=pea_permit`;
          const missingItemsHtml = engCheck.missingLabels
            .map(
              (lbl) =>
                `<li style="margin:6px 0;font-weight:700;color:#b91c1c;">• ${lbl}</li>`
            )
            .join('');
          const errorHtml = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>กรุณาแนบเอกสารวิศวกรให้ครบถ้วน</title>
  <style>
    body { margin:0; font-family:'Sarabun',system-ui,sans-serif; background:#f8fafc; color:#0f172a; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    .card { max-width:520px; width:100%; background:#fff; border:1px solid #fecaca; border-radius:20px; padding:28px; box-shadow:0 10px 30px rgba(15,23,42,0.08); }
    .badge { display:inline-block; background:#fef2f2; color:#dc2626; border:1px solid #fecaca; border-radius:8px; padding:4px 10px; font-size:12px; font-weight:800; margin-bottom:12px; }
    h1 { margin:0 0 10px 0; font-size:18px; color:#0f172a; }
    p { margin:0 0 12px 0; font-size:14px; color:#475569; line-height:1.6; }
    ul { list-style:none; padding:12px 16px; margin:0 0 20px 0; background:#fff1f2; border-radius:12px; border:1px solid #fecdd3; font-size:14px; }
    .actions { display:flex; gap:10px; flex-wrap:wrap; }
    a.btn { flex:1; text-align:center; text-decoration:none; background:#ff2301; color:#fff; font-weight:700; font-size:14px; padding:11px 16px; border-radius:12px; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">บังคับแนบเอกสารแนบ 9 ครบทั้ง 2 ฉบับ</span>
    <h1>ยังไม่สามารถออกเล่ม “แบบฟอร์มรับรองตนเอง” ได้</h1>
    <p>ระบบกำหนดให้ต้องแนบเอกสารของวิศวกรผู้รับรองให้ครบทั้ง 2 รายการก่อนสร้างไฟล์ PDF โดยขณะนี้ยังขาดรายการต่อไปนี้:</p>
    <ul>${missingItemsHtml}</ul>
    <div class="actions">
      <a class="btn" href="${backHref}">ไปหน้าแนบใบ กว. และหนังสือรับรองสภาวิศวกร</a>
    </div>
  </div>
</body>
</html>`;
          return new NextResponse(errorHtml, {
            status: 400,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          });
        }
        return NextResponse.json({ error: msg, missingLabels: engCheck.missingLabels }, { status: 400 });
      }
    }

    const signatureMode: SignaturePrintMode =
      sigModeParam === 'EMBED_ALL' ||
      sigModeParam === 'ENGINEER_ONLY' ||
      sigModeParam === 'BLANK_FOR_WET_SIGN'
        ? sigModeParam
        : record.signatureMode || 'EMBED_ALL';

    const allImageUrls = collectAllPeaPermitImageUrls(record, project.checklistImages);
    const resolvedImageDataUris = await resolveImagesToDataUris(allImageUrls);

    const assets: PeaPermitPdfAssets = {
      ...loadStaticAssets(),
      resolvedImageDataUris,
    };

    const html = generatePeaPermitPdfHtml({
      docType,
      record,
      signatureMode,
      projectChecklistImagesRaw: project.checklistImages,
      assets,
    });

    const localChrome = resolveLocalBrowserPath();
    const useLocal = process.env.NODE_ENV === 'development' && Boolean(localChrome);

    browser = await puppeteer.launch({
      args: useLocal ? ['--no-sandbox', '--disable-setuid-sandbox'] : chromium.args,
      executablePath: useLocal ? localChrome! : await chromium.executablePath(),
      headless: true,
    });

    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);

    await page.evaluate(async () => {
      const images = Array.from(document.querySelectorAll('img'));
      await Promise.all(
        images.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise<void>((resolve) => {
            const timer = setTimeout(() => resolve(), 8000);
            img.onload = () => {
              clearTimeout(timer);
              resolve();
            };
            img.onerror = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        })
      );
    });

    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: {
        top: '0mm',
        bottom: '0mm',
        left: '0mm',
        right: '0mm',
      },
    });

    await browser.close();
    browser = null;

    let finalPdfBytes: Uint8Array = pdfBuffer;

    // If Attachment 9 contains PDF files (.pdf), merge their pages directly at the end of self_cert PDF
    if (docType === 'self_cert') {
      const pdfAttachmentUrls = Array.from(
        new Set([
          ...(record.selfCertData.engineerGvLicenseUrls || []),
          ...(record.selfCertData.engineerCouncilCertUrls || []),
          ...(record.selfCertData.engineerLicenseFileUrls || []),
        ])
      ).filter((u) => /\.pdf(?:$|\?)/i.test(u));

      if (pdfAttachmentUrls.length > 0) {
        try {
          const mergedPdf = await PDFDocument.load(pdfBuffer);
          for (const pdfUrl of pdfAttachmentUrls) {
            const extBytes = await fetchBinaryBytes(pdfUrl);
            if (!extBytes) continue;
            try {
              const extDoc = await PDFDocument.load(extBytes, { ignoreEncryption: true });
              const copiedPages = await mergedPdf.copyPages(extDoc, extDoc.getPageIndices());
              for (const p of copiedPages) {
                mergedPdf.addPage(p);
              }
            } catch (copyErr) {
              console.warn(`[pea-permit-pdf] Unable to merge PDF attachment ${pdfUrl}:`, copyErr);
            }
          }
          finalPdfBytes = await mergedPdf.save();
        } catch (mergeErr) {
          console.warn('[pea-permit-pdf] PDF merge fallback to main document:', mergeErr);
        }
      }
    }

    const disposition = isInline ? 'inline' : 'attachment';
    const safeProjCode = (project.projectNumber || project.id).replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );
    const prefixLabel =
      docType === 'self_cert'
        ? `${record.authority}_SelfCertification`
        : docType === 'poa_only'
        ? `${record.authority}_PowerOfAttorney`
        : `${record.authority}_PermitChecklistPack`;

    return new NextResponse(Buffer.from(finalPdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="${prefixLabel}_${safeProjCode}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    console.error('[pea-permit-pdf] Error generating PDF:', err);
    if (browser) {
      await browser.close().catch(() => {});
    }
    return NextResponse.json(
      {
        error: 'ไม่สามารถสร้างไฟล์ PDF ได้',
        details: err instanceof Error ? err.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
