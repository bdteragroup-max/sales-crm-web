import { decrypt } from '@/app/lib/session'
import { cookies } from 'next/headers'
import prisma from '@/app/lib/db'
import { redirect } from "next/navigation";
import Sidebar from '@/app/components/Sidebar';
import ProjectDetailClient from "./ProjectDetailClient";
import { isSuperUser, isReadOnlyExecutive, isHeadOfSalesAndMarketing } from '@/app/lib/roleHelper';

export const dynamic = 'force-dynamic';

export default async function ProjectDetailPage(props: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const params = await props.params;
  const resolvedSearchParams = props.searchParams ? await props.searchParams : {};
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)
  
  if (!payload?.userId) redirect('/')

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
  })

  if (!user || !user.isActive) redirect('/')

  const project = await prisma.project.findUnique({
    where: { id: params.id },
    include: {
      manager: {
        select: { id: true, fullName: true, role: true }
      },
      members: {
        include: {
          user: {
            select: { id: true, fullName: true, role: true, email: true, phoneNumber: true }
          }
        }
      },
      tasks: {
        include: {
          assignee: {
            select: { id: true, fullName: true }
          },
          subtasks: true
        },
        orderBy: [{ order: 'asc' }, { planStart: 'asc' }]
      },
      job: {
        include: {
          quotation: true
        }
      },
      equipment: true
    }
  });

  if (!project) redirect('/projects')

  // Check access permission
  const roleLower = (user.role || '').toLowerCase();
  const isManager =
    isSuperUser(user.role) ||
    isReadOnlyExecutive(user.role) ||
    isHeadOfSalesAndMarketing(user.role) ||
    user.role === 'ผู้จัดการ' ||
    roleLower.includes('manager') ||
    roleLower.includes('mgr') ||
    user.role === 'Admin' ||
    roleLower.includes('admin');
  const isMember = project.members.some(m => m.userId === user.id) || project.managerId === user.id;
  const hasFullProjectAccess = isManager || isMember;
  const permitOnlyAccess = !hasFullProjectAccess;

  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, fullName: true, role: true }
  });

function extractSearchKeywords(project: {
  projectNumber?: string | null;
  contractNumber?: string | null;
  name?: string | null;
  clientName?: string | null;
  job?: { jobNumber?: string | null } | null;
}): { keywords: string[]; primaryKeyword: string } {
  const terms = new Set<string>();
  let primaryKeyword = "";

  if (project.projectNumber) {
    terms.add(project.projectNumber);
    const numOnly = project.projectNumber.replace(/[-_\s]/g, "");
    if (numOnly.length >= 4) terms.add(numOnly);
  }

  if (project.job?.jobNumber) {
    terms.add(project.job.jobNumber);
    const jobNumOnly = project.job.jobNumber.replace(/[-_\s]/g, "");
    if (jobNumOnly.length >= 4) terms.add(jobNumOnly);
  }

  if (project.contractNumber && project.contractNumber.length >= 4) {
    terms.add(project.contractNumber);
  }

  if (project.name) {
    terms.add(project.name);
    // Strip common Thai & English prefixes like "โครงการ", "งาน", "Project:"
    const clean = project.name
      .replace(/^(Project|PJ|โครงการ|งานติดตั้ง|ติดตั้งระบบ|งาน|ก่อสร้าง|ระบบ)\s*[:\-\s]*/gi, "")
      .replace(/\s*(จำกัด|มหาชน|\(มหาชน\))\s*$/gi, "")
      .trim();
    if (clean.length >= 3) {
      terms.add(clean);
      primaryKeyword = clean;

      // Extract sub-tokens separated by punctuation / delimiters
      const tokens = clean
        .split(/[-/:\(\)]+/)
        .map((p: string) => p.trim())
        .filter((p: string) => p.length >= 3);

      tokens.forEach((tok: string) => {
        terms.add(tok);
        const sub = tok.replace(/\s*(SYSTEM|PROJECT|ระบบ)$/gi, "").trim();
        if (sub.length >= 3 && sub !== tok) {
          terms.add(sub);
        }
      });
    }
  }

  if (!primaryKeyword && project.name) {
    primaryKeyword = project.name;
  }

  if (project.clientName) {
    terms.add(project.clientName);
    const cleanClient = project.clientName
      .replace(/^(บริษัท|บจก\.|หจก\.|ห้างหุ้นส่วนจำกัด)\s*/gi, "")
      .replace(/\s*(จำกัด|มหาชน|\(มหาชน\))\s*$/gi, "")
      .trim();
    if (cleanClient.length >= 4) {
      terms.add(cleanClient);
    }
  }

  // Cross-reference common normalized project aliases
  const combinedText = `${project.name || ""} ${project.clientName || ""}`.toLowerCase();
  if (combinedText.includes("water treatment") || combinedText.includes("egat")) {
    terms.add("Water Treatment");
    terms.add("EGAT");
  }

  if (combinedText.includes("กรมการข้าว")) terms.add("กรมการข้าว");
  if (combinedText.includes("เซนิธ") || combinedText.includes("zenith")) {
    terms.add("เซนิธ");
    terms.add("Zenith");
  }
  if (combinedText.includes("อินโนเวชั่น") || combinedText.includes("innovation")) {
    terms.add("อินโนเวชั่น");
    terms.add("Innovation");
  }
  if (combinedText.includes("ชลบุรี ไฮท์")) terms.add("ชลบุรี ไฮท์");
  if (combinedText.includes("นวรรณ") || combinedText.includes("หนองตาคง")) {
    terms.add("นวรรณ");
    terms.add("หนองตาคง");
  }
  if (combinedText.includes("พัฒนาที่ดินเลย")) {
    terms.add("พัฒนาที่ดินเลย");
    terms.add("พด.เลย");
  } else if (combinedText.includes("พัฒนาที่ดิน")) {
    terms.add("พัฒนาที่ดิน");
  }
  if (combinedText.includes("บาดาล") || combinedText.includes("dgr")) {
    terms.add("บาดาล");
    terms.add("DGR");
  }
  if (combinedText.includes("ชลประทาน")) terms.add("ชลประทาน");
  if (combinedText.includes("เรือนจำลำปาง")) terms.add("เรือนจำลำปาง");
  if (combinedText.includes("เรือนจำแม่สอด")) terms.add("เรือนจำแม่สอด");

  const list = Array.from(terms).filter((t) => t && t.length >= 3);
  return { keywords: list, primaryKeyword: primaryKeyword || project.name || "" };
}

  const { keywords: searchTerms, primaryKeyword } = extractSearchKeywords(project);

  const pos = hasFullProjectAccess
    ? await prisma.purchaseOrder.findMany({
        where: {
          OR: searchTerms.flatMap((term) => [
            { jobName: { contains: term, mode: "insensitive" } },
            { purchaseRequest: { projectName: { contains: term, mode: "insensitive" } } },
            { purchaseRequest: { note: { contains: term, mode: "insensitive" } } },
          ]),
        },
        include: {
          purchaseRequest: true,
        },
        orderBy: [
          { recordedAt: "desc" },
          { createdAt: "desc" },
        ],
      })
    : [];

  const prs = hasFullProjectAccess
    ? await prisma.purchaseRequest.findMany({
        where: {
          OR: searchTerms.flatMap((term) => [
            { projectName: { contains: term, mode: "insensitive" } },
            { note: { contains: term, mode: "insensitive" } },
          ]),
        },
        include: {
          purchaseOrders: true,
        },
        orderBy: { createdAt: "desc" },
      })
    : [];

  const serializedProject = JSON.parse(JSON.stringify(project));
  const serializedUser = JSON.parse(JSON.stringify(user));
  const serializedUsers = JSON.parse(JSON.stringify(users));
  const serializedPos = JSON.parse(JSON.stringify(pos));
  const serializedPrs = JSON.parse(JSON.stringify(prs));

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <Sidebar activeRoute={permitOnlyAccess ? "/projects/pea-permits" : "/projects"} userFullName={user.fullName} userId={user.employeeId} userRole={user.role} />
      <main className="flex-1 overflow-hidden relative flex flex-col h-full bg-gray-50/50 pt-16 md:pt-0">
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          <ProjectDetailClient 
            project={serializedProject} 
            currentUser={serializedUser} 
            isManager={isManager} 
            allUsers={serializedUsers} 
            pos={serializedPos}
            prs={serializedPrs}
            searchKeywords={searchTerms}
            primarySearchKeyword={primaryKeyword}
            initialTab={permitOnlyAccess ? (resolvedSearchParams?.tab === "checklist" ? "checklist" : "pea_permit") : resolvedSearchParams?.tab}
            permitOnlyAccess={permitOnlyAccess}
          />
        </div>
      </main>
    </div>
  )
}
