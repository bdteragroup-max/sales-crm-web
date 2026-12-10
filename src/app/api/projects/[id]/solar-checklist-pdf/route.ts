import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/app/lib/db';
import { getUser } from '@/app/lib/dal';
import { loadCommonSolarPdfAssets } from '@/app/lib/solarPdfAssets';
import {
  renderHtmlToPdfSafe,
  resolveAndOptimizeImagesToDataUris,
} from '@/app/lib/puppeteerPdfRenderer';
import {
  collectSolarChecklistPhotos,
  generateSolarChecklistHTML,
  type SolarPdfAssets,
} from './pdfTemplate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string }> | { id: string } }
) {
  const isInline = req.nextUrl.searchParams.get('mode') === 'inline';

  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const params = await props.params;

    const project = await prisma.project.findUnique({
      where: { id: params.id },
      include: {
        manager: true,
        members: {
          include: {
            user: true,
          },
        },
        job: {
          select: {
            jobNumber: true,
            quotationNumber: true,
            companyCode: true,
            sellerName: true,
          },
        },
      },
    });

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const teamMembersList = project.members
      .map(
        (m) =>
          `${m.user?.fullName || ''} (${
            m.role === 'admin' ? 'Project Admin' : 'Engineer'
          })`
      )
      .filter(Boolean)
      .join(', ');
    const allMembers = [
      teamMembersList,
      project.externalTechnicians
        ? `${project.externalTechnicians} (ช่างภายนอก)`
        : '',
    ]
      .filter(Boolean)
      .join(', ');

    const enrichedProject = {
      ...project,
      _formattedTeamMembers: allMembers,
    };

    const checklistPhotos = collectSolarChecklistPhotos(enrichedProject);
    const resolvedImageDataUris = await resolveAndOptimizeImagesToDataUris([
      ...checklistPhotos.map((p) => p.url),
      project.supervisorSignUrl,
      project.customerSignUrl,
    ]);

    const commonAssets = loadCommonSolarPdfAssets();
    const assets: SolarPdfAssets = {
      ...commonAssets,
      resolvedImageDataUris,
    };

    const html = generateSolarChecklistHTML(enrichedProject, assets);

    const footerFontFace = commonAssets.fontRegularBase64
      ? `<style>@font-face{font-family:'Sarabun';src:url('data:font/woff2;base64,${commonAssets.fontRegularBase64}') format('woff2');font-weight:400;font-style:normal;}</style>`
      : '';

    const pdfBuffer = await renderHtmlToPdfSafe(html, {
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `${footerFontFace}<div style="width:100%;font-size:9px;color:#6b7280;text-align:right;padding:0 12mm 4mm 12mm;font-family:'Sarabun',Tahoma,Arial,sans-serif;">หน้า <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
      margin: {
        top: '11mm',
        bottom: '14mm',
        left: '12mm',
        right: '12mm',
      },
    });

    const disposition = isInline ? 'inline' : 'attachment';
    const safeFileCode = (project.projectNumber || project.id).replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );

    return new NextResponse(Buffer.from(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="SolarChecklist_${safeFileCode}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    console.error('Error generating Solar Checklist PDF:', error);
    const details = error instanceof Error ? error.message : 'Unknown error';
    const acceptsHtml = (req.headers.get('accept') || '').includes('text/html');

    if (isInline && acceptsHtml) {
      const safeDetails = details
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const errHtml = `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"/><style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;}.card{max-width:460px;width:100%;background:#fff;border:1px solid #fecaca;border-radius:18px;padding:24px;box-shadow:0 10px 25px rgba(15,23,42,.08);text-align:center;}h2{margin:0 0 8px;font-size:17px;color:#b91c1c;}p{margin:0 0 16px;font-size:13px;color:#475569;line-height:1.5;word-break:break-word;}button{background:#ff2301;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:700;cursor:pointer;}</style></head><body><div class="card"><h2>ไม่สามารถสร้างเอกสาร PDF ได้ชั่วคราว</h2><p>${safeDetails}</p><button onclick="location.reload()">ลองใหม่อีกครั้ง</button></div></body></html>`;
      return new NextResponse(errHtml, {
        status: 500,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json(
      { error: 'Failed to generate PDF', details },
      { status: 500 }
    );
  }
}
