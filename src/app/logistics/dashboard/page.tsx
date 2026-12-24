export const dynamic = 'force-dynamic';

import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { verifySession } from '@/app/lib/dal';
import { getLogisticsDashboardData } from '@/app/actions/logisticsDashboard';
import LogisticsDashboardClient from './LogisticsDashboardClient';

export const metadata = {
  title: 'แดชบอร์ดสรุปงานขนส่ง (Logistics Dashboard) | TERA Group',
  description:
    'สรุปงานขนส่งทั้งหมดในเดือน สถิติส่งทันเวลา ส่งไม่ทันเวลา สาเหตุการจัดส่งล่าช้า และตรวจสอบสินค้าเสียหาย',
};

export default async function LogisticsDashboardPage() {
  const session = await verifySession();
  if (!session.isAuth) {
    redirect('/login');
  }

  const res = await getLogisticsDashboardData();

  if (!res.success || !res.data) {
    if (res.unauthorized) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#f8fafc] p-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-md w-full text-center space-y-3 shadow-sm">
            <h1 className="text-lg font-extrabold text-slate-900">
              เฉพาะแผนกขนส่ง คลังสินค้า จัดซื้อ และผู้บริหาร
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              {res.error || 'บัญชีของคุณไม่มีสิทธิ์เข้าดูแดชบอร์ดสรุปงานขนส่ง'}
            </p>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center h-10 px-5 rounded-xl bg-[#ff2301] hover:bg-red-600 text-white text-xs font-bold transition-colors"
            >
              กลับไปหน้าหลัก
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8fafc] p-6">
        <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-md w-full text-center space-y-3 shadow-sm">
          <h1 className="text-lg font-extrabold text-slate-900">
            ไม่สามารถโหลดข้อมูลแดชบอร์ดขนส่งได้ชั่วคราว
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {res.error || 'กรุณาลองรีเฟรชหน้าใหม่อีกครั้ง'}
          </p>
          <Link
            href="/logistics/dashboard"
            className="inline-flex items-center justify-center h-10 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors"
          >
            โหลดหน้าใหม่อีกครั้ง
          </Link>
        </div>
      </div>
    );
  }

  return <LogisticsDashboardClient initialData={res.data} />;
}
