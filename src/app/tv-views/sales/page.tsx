import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { getUser } from '@/app/lib/dal';
import { getSalesTvBoardData } from '@/app/actions/tvSalesBoard';
import SalesTvClient from './SalesTvClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'บอร์ดทีวีฝ่ายขาย & เทเลเซลส์ | Tera TV Wallboard',
};

export default async function SalesTvBoardPage({
  searchParams,
}: {
  searchParams: Promise<{ branch?: string }>;
}) {
  const user = await getUser();
  if (!user) {
    redirect('/login');
  }

  const params = await searchParams;
  const res = await getSalesTvBoardData({ branch: params?.branch });

  if (!res.success || !res.data) {
    return (
      <div className="min-h-screen bg-[#060b16] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#0d172a] border border-slate-800 p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/30 flex items-center justify-center mx-auto">
            <ShieldAlert size={28} />
          </div>
          <h1 className="text-lg font-black">ไม่สามารถเปิดบอร์ดทีวีฝ่ายขาย &amp; เทเลเซลส์ได้</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {res.error || 'คุณไม่มีสิทธิ์เข้าถึงบอร์ดทีวีของแผนกนี้'}
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <Link
              href="/tv-views"
              className="px-4 py-2.5 rounded-xl bg-[#ff2301] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <ArrowLeft size={14} />
              <span>กลับหน้าศูนย์รวมบอร์ดทีวี</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <SalesTvClient initialData={res.data} />;
}
