import React from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/app/lib/dal";
import {
  getActiveUsersForCheckReport,
  getInverterCheckReports,
  getLatestUserApprovalSignature,
} from "@/app/actions/inverterCheckReports";
import CheckReportsClientPage from "./CheckReportsClientPage";

export const dynamic = "force-dynamic";

export default async function CheckReportsPage() {
  const session = await getUser();
  if (!session) {
    redirect("/login");
  }

  const userRole = session.role || "";

  const [reportsRes, rawUsers, savedSupervisorSignatureUrl] = await Promise.all([
    getInverterCheckReports(),
    getActiveUsersForCheckReport(),
    getLatestUserApprovalSignature(),
  ]);

  const reports = JSON.parse(JSON.stringify(reportsRes.data || []));
  const users = JSON.parse(JSON.stringify(rawUsers));

  return (
    <main className="flex-1 flex flex-col overflow-y-auto bg-slate-50/80 min-h-0 custom-scrollbar">
      <CheckReportsClientPage
        initialReports={reports}
        users={users}
        companies={[]}
        currentUserId={session.id}
        currentUserName={session.fullName || ""}
        userRole={userRole}
        savedSupervisorSignatureUrl={savedSupervisorSignatureUrl}
      />
    </main>
  );
}

