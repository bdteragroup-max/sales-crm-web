import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { getUser } from '@/app/lib/dal';
import { getProductionTechTvBoardData } from '@/app/actions/tvProductionBoard';
import ProductionTvClient from './ProductionTvClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'บอร์ดทีวีฝ่ายผลิต • QC/FAT & ช่างเทคนิค | Tera TV Wallboard',
};

export default async function ProductionTvBoardPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const user = await getUser();
  if (!user) {
    redirect('/login');
  }

  const params = await searchParams;
  const res = await getProductionTechTvBoardData({ scope: params?.scope });

  if (!res.success || !res.data) {
    return (
      <div className="min-h-screen bg-slate-100 text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
            <ShieldAlert size={28} />
          </div>
          <h1 className="text-lg font-black">
            ไม่สามารถเปิดบอร์ดทีวีฝ่ายผลิต • QC/FAT &amp; ช่างเทคนิคได้
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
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

  return <ProductionTvClient initialData={res.data} />;
}
