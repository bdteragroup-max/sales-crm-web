import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowLeft,
  ArrowUpRight,
  Boxes,
  Calculator,
  Cpu,
  FolderKanban,
  LayoutDashboard,
  Megaphone,
  TrendingUp,
  Truck,
  Tv,
  Wrench,
} from 'lucide-react';
import prisma from '@/app/lib/db';
import { getUser } from '@/app/lib/dal';
import { isReadOnlyExecutive, isSuperUser } from '@/app/lib/roleHelper';
import { canAccessSalesTvBoard } from '@/app/lib/tvSalesTypes';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'ศูนย์รวมบอร์ดทีวี (TV Wallboards) | Tera Group',
};

export default async function TvViewsHubPage() {
  const sessionUser = await getUser();
  if (!sessionUser) {
    redirect('/login');
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    include: { employeeSale: true },
  });

  const role = dbUser?.role || sessionUser.role || '';
  const dept = dbUser?.employeeSale?.department || null;
  const canOpenSalesTv = canAccessSalesTvBoard(role, dept);
  const isExecOrSuper = isSuperUser(role) || isReadOnlyExecutive(role);

  const boards = [
    {
      slug: 'sales',
      title: 'บอร์ดฝ่ายขาย & เทเลเซลส์',
      subtitle: 'เปอร์เซ็นต์เทียบเป้าเดือนนี้ • Pipeline แยกตาม Stage • ใบเสนอราคาใหม่วันนี้ • คิวสำรวจหน้างาน • อันดับผลงานทีม',
      rolesLabel: 'ฝ่ายขาย, Telesales, ผู้จัดการฝ่ายขาย, ผจก.ขายและการตลาด',
      href: '/tv-views/sales',
      icon: TrendingUp,
      live: true,
      allowed: canOpenSalesTv,
    },
    {
      slug: 'executive',
      title: 'บอร์ดผู้บริหาร (Executive Command)',
      subtitle: 'ภาพรวมสถานะไฟจราจรครบทุกแผนก และโหมดสลับสไลด์อัตโนมัติทั่วทั้งองค์กร',
      rolesLabel: 'Executive, Super Admin',
      href: '/tv-views/executive',
      icon: LayoutDashboard,
      live: false,
      allowed: isExecOrSuper,
    },
    {
      slug: 'marketing',
      title: 'บอร์ดการตลาด & พัฒนาธุรกิจ (Marketing & BD)',
      subtitle: 'Lead เข้าใหม่รายวัน ความเร็วในการรับ Lead งานแคมเปญ และสต็อกพรีเมียม',
      rolesLabel: 'การตลาด, BD, ผจก.การตลาด, ผจก.ขายและการตลาด',
      href: '/tv-views/marketing',
      icon: Megaphone,
      live: false,
      allowed: false,
    },
    {
      slug: 'projects',
      title: 'บอร์ดโปรเจค & วิศวกรรมโซลาร์',
      subtitle: 'โครงการกำลังติดตั้ง กำหนดส่งมอบงวดงาน และสถานะขออนุญาตการไฟฟ้า PEA/MEA',
      rolesLabel: 'แอดมินโปรเจค, Project Manager, วิศวกรโครงการ',
      href: '/tv-views/projects',
      icon: FolderKanban,
      live: false,
      allowed: false,
    },
    {
      slug: 'service',
      title: 'บอร์ดช่างเทคนิค & ศูนย์บริการซ่อม',
      subtitle: 'ตารางทีมช่างออกหน้างานวันนี้ คิวใบแจ้งซ่อม Service Desk งานซ่อม RO และ SLA',
      rolesLabel: 'ช่างเทคนิค, Service, ผู้จัดการฝ่ายบริการ',
      href: '/tv-views/service',
      icon: Wrench,
      live: false,
      allowed: false,
    },
    {
      slug: 'production',
      title: 'บอร์ดฝ่ายผลิต (Production)',
      subtitle: 'คิวใบสั่งผลิต/ประกอบตู้ สถานะ QC/FAT และงานเร่งด่วนประจำวัน',
      rolesLabel: 'Production, หัวหน้าฝ่ายผลิต',
      href: '/tv-views/production',
      icon: Cpu,
      live: false,
      allowed: false,
    },
    {
      slug: 'warehouse',
      title: 'บอร์ดคลังสินค้า & จัดซื้อ',
      subtitle: 'คิวใบเบิกของหน้างาน ใบขอซื้อ PR รอดำเนินการ และแจ้งเตือนสต็อกต่ำกว่าเกณฑ์',
      rolesLabel: 'Store / คลังสินค้า, จัดซื้อ',
      href: '/tv-views/warehouse',
      icon: Boxes,
      live: false,
      allowed: false,
    },
    {
      slug: 'logistics',
      title: 'บอร์ดขนส่ง & จัดส่ง',
      subtitle: 'ตารางเที่ยวรถจัดส่งวันนี้ สถานะการวิ่งงาน และคิวจัดส่งคืนเครื่องซ่อม',
      rolesLabel: 'ขนส่ง / จัดส่ง, ผู้จัดการขนส่ง',
      href: '/tv-views/logistics',
      icon: Truck,
      live: false,
      allowed: false,
    },
    {
      slug: 'accounting',
      title: 'บอร์ดบัญชี & การเงิน',
      subtitle: 'คิวคำขอเบิกจ่าย งวดงานโปรเจครอวางบิล และแจ้งเตือนวงเงินเครดิตลูกค้า',
      rolesLabel: 'บัญชี, การเงิน, ผู้จัดการฝ่ายบัญชี',
      href: '/tv-views/accounting',
      icon: Calculator,
      live: false,
      allowed: false,
    },
  ];

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 p-6 lg:p-10">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#ff2301] text-white flex items-center justify-center shadow-lg shadow-red-600/25">
              <Tv size={24} />
            </div>
            <div>
              <h1 className="text-xl lg:text-2xl font-black text-white">
                ศูนย์รวมบอร์ดแสดงผลจอโทรทัศน์ (Tera TV Wallboards)
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                ผู้ใช้งานปัจจุบัน: <strong className="text-white">{sessionUser.fullName}</strong> ({role || '-'}) • เลือกบอร์ดของแผนกที่มีสิทธิ์เพื่อขึ้นแสดงเต็มจอทีวี
              </p>
            </div>
          </div>

          <Link
            href="/dashboard"
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-2 self-start sm:self-center transition"
          >
            <ArrowLeft size={14} />
            <span>กลับหน้าหลักระบบ CRM</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
          {boards.map((b) => {
            const Icon = b.icon;
            const canLaunch = b.live && b.allowed;

            return (
              <div
                key={b.slug}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition ${
                  canLaunch
                    ? 'bg-[#0d172a] border-[#ff2301]/60 ring-1 ring-[#ff2301]/20 shadow-xl'
                    : 'bg-[#0b1322]/70 border-slate-800/80 opacity-80'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                        b.live
                          ? 'bg-[#ff2301]/15 text-[#ff2301] border border-[#ff2301]/30'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      <Icon size={20} />
                    </div>

                    {b.live ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[11px] font-black">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>พร้อมใช้งาน (LIVE)</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[11px] font-bold">
                        รอเปิดใช้งานเฟสถัดไป
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-base font-black text-white">{b.title}</h2>
                    <p className="text-xs text-slate-400 leading-relaxed mt-1">{b.subtitle}</p>
                  </div>

                  <div className="text-[11px] text-slate-500 pt-1">
                    <strong className="text-slate-300">Role ที่เข้าดูได้:</strong> {b.rolesLabel}
                  </div>
                </div>

                {b.live ? (
                  canLaunch ? (
                    <Link
                      href={b.href}
                      className="h-10 w-full rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-md shadow-red-600/20 transition"
                    >
                      <span>เปิดบอร์ดขึ้นจอโทรทัศน์</span>
                      <ArrowUpRight size={15} />
                    </Link>
                  ) : (
                    <div className="h-10 w-full rounded-xl bg-slate-900 border border-slate-800 text-slate-500 text-xs font-bold flex items-center justify-center">
                      สงวนสิทธิ์เฉพาะ Role ของแผนกนี้
                    </div>
                  )
                ) : (
                  <div className="h-10 w-full rounded-xl bg-slate-900/70 border border-slate-800 text-slate-500 text-xs font-semibold flex items-center justify-center">
                    พร้อมขยายต่อในเฟสถัดไป
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
