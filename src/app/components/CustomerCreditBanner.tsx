'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Ban,
  CheckCircle2,
  Info,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { checkCustomerCreditStatus } from '@/app/actions/accountingCredit';
import {
  evaluateCreditEnforcement,
  type CreditControlStage,
  type CreditEnforcementEvaluation,
  type CustomerCreditCheckSnapshot,
} from '@/app/lib/creditEnforcement';

export interface CustomerCreditBannerProps {
  customerName?: string | null;
  companyId?: string | null;
  taxId?: string | null;
  stage: CreditControlStage;
  dealAmount?: number | null;
  paymentMethod?: string | null;
  excludeQuotationId?: string | null;
  excludeJobId?: string | null;
  compact?: boolean;
  onEvaluationChange?: (
    evaluation: CreditEnforcementEvaluation | null,
    loading: boolean
  ) => void;
  onSwitchToCash?: () => void;
}

function fmtCurrency(n: number): string {
  return `฿${Math.round(n).toLocaleString('th-TH')}`;
}

export default function CustomerCreditBanner({
  customerName,
  companyId,
  taxId,
  stage,
  dealAmount = 0,
  paymentMethod,
  excludeQuotationId,
  excludeJobId,
  compact = false,
  onEvaluationChange,
  onSwitchToCash,
}: CustomerCreditBannerProps) {
  const [snapshot, setSnapshot] = useState<CustomerCreditCheckSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const onEvalRef = useRef(onEvaluationChange);
  useEffect(() => {
    onEvalRef.current = onEvaluationChange;
  });

  const cleanName = (customerName || '').trim();
  const cleanTaxId = (taxId || '').replace(/[^0-9]/g, '');
  const cleanCompanyId = (companyId || '').trim();

  useEffect(() => {
    if (cleanName.length < 2 && cleanTaxId.length < 10 && !cleanCompanyId) {
      setSnapshot(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await checkCustomerCreditStatus({
          customerName: cleanName || null,
          companyId: cleanCompanyId || null,
          taxId: cleanTaxId || null,
          excludeQuotationId: excludeQuotationId || null,
          excludeJobId: excludeJobId || null,
        });
        if (!cancelled) {
          setSnapshot(res);
        }
      } catch (err) {
        console.warn('[CustomerCreditBanner] Credit lookup failed:', err);
        if (!cancelled) setSnapshot(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanName, cleanCompanyId, cleanTaxId, excludeQuotationId, excludeJobId]);

  const evaluation = useMemo(
    () =>
      evaluateCreditEnforcement({
        snapshot,
        stage,
        dealAmount,
        paymentMethod,
      }),
    [snapshot, stage, dealAmount, paymentMethod]
  );

  useEffect(() => {
    onEvalRef.current?.(evaluation, loading);
  }, [evaluation, loading]);

  if (cleanName.length < 2 && cleanTaxId.length < 10 && !cleanCompanyId) {
    return null;
  }

  if (loading && !snapshot) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-slate-500">
        <Loader2 size={14} className="animate-spin text-slate-400 shrink-0" />
        <span>กำลังตรวจสอบวงเงินเครดิตลูกค้า...</span>
      </div>
    );
  }

  if (!snapshot || !evaluation) return null;

  const styleMeta = (() => {
    switch (evaluation.level) {
      case 'blocked':
        return {
          wrap: 'bg-rose-50 border-2 border-rose-400 text-rose-950 shadow-xs',
          badge: 'bg-rose-600 text-white border-rose-700',
          bar: 'bg-rose-600',
          icon: <Ban size={compact ? 16 : 18} className="text-rose-600 shrink-0 mt-0.5" />,
        };
      case 'danger_warning':
        return {
          wrap: 'bg-red-50/90 border border-red-300 text-red-950',
          badge: 'bg-red-600 text-white border-red-700',
          bar: 'bg-red-500',
          icon: (
            <AlertTriangle
              size={compact ? 16 : 18}
              className="text-red-600 shrink-0 mt-0.5"
            />
          ),
        };
      case 'caution_warning':
        return {
          wrap: 'bg-amber-50/90 border border-amber-300 text-amber-950',
          badge: 'bg-amber-100 text-amber-900 border-amber-300',
          bar: 'bg-amber-500',
          icon: (
            <ShieldAlert
              size={compact ? 16 : 18}
              className="text-amber-600 shrink-0 mt-0.5"
            />
          ),
        };
      case 'cash_bypass':
        return {
          wrap: 'bg-sky-50/90 border border-sky-200 text-sky-950',
          badge: 'bg-sky-600 text-white border-sky-700',
          bar: 'bg-sky-500',
          icon: (
            <Banknote
              size={compact ? 16 : 18}
              className="text-sky-600 shrink-0 mt-0.5"
            />
          ),
        };
      case 'unconfigured':
        return {
          wrap: 'bg-slate-50 border border-slate-200 text-slate-700',
          badge: 'bg-slate-200/80 text-slate-700 border-slate-300',
          bar: 'bg-slate-400',
          icon: (
            <Info
              size={compact ? 15 : 16}
              className="text-slate-500 shrink-0 mt-0.5"
            />
          ),
        };
      default:
        return {
          wrap: 'bg-emerald-50/75 border border-emerald-200 text-emerald-950',
          badge: 'bg-emerald-600 text-white border-emerald-700',
          bar: 'bg-emerald-500',
          icon: (
            <ShieldCheck
              size={compact ? 16 : 18}
              className="text-emerald-600 shrink-0 mt-0.5"
            />
          ),
        };
    }
  })();

  return (
    <div
      className={`rounded-2xl ${
        compact ? 'p-3' : 'p-3.5 sm:p-4'
      } transition-all space-y-2.5 ${styleMeta.wrap}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {styleMeta.icon}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${styleMeta.badge}`}
              >
                {evaluation.statusBadgeLabel}
              </span>
              {loading && (
                <Loader2 size={12} className="animate-spin opacity-60" />
              )}
              <span className="text-xs font-black leading-snug">
                {evaluation.headline}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed opacity-90 font-medium">
              {evaluation.message}
            </p>
          </div>
        </div>

        {onSwitchToCash &&
          !evaluation.isCash &&
          (evaluation.blocked || evaluation.level === 'danger_warning') && (
            <button
              type="button"
              onClick={onSwitchToCash}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <CheckCircle2 size={13} />
              <span>สลับเป็นชำระเงินสด</span>
            </button>
          )}
      </div>

      {snapshot.isConfigured && (
        <div className="pt-2 border-t border-black/10 space-y-1.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-black/5">
              <div className="text-[10px] opacity-70 font-semibold">วงเงินอนุมัติ</div>
              <div className="font-mono font-black text-xs">
                {fmtCurrency(snapshot.creditLimit)}
              </div>
            </div>
            <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-black/5">
              <div className="text-[10px] opacity-70 font-semibold">หนี้คงค้างปัจจุบัน</div>
              <div className="font-mono font-black text-xs">
                {fmtCurrency(snapshot.currentExposure)}
              </div>
            </div>
            <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-black/5">
              <div className="text-[10px] opacity-70 font-semibold">
                {evaluation.isCash ? 'ยอดรายการนี้ (จ่ายสด)' : 'ยอดรายการนี้'}
              </div>
              <div className="font-mono font-black text-xs">
                {fmtCurrency(evaluation.dealAmount)}
              </div>
            </div>
            <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-black/5">
              <div className="text-[10px] opacity-70 font-semibold">วงเงินคงเหลือสุทธิ</div>
              <div
                className={`font-mono font-black text-xs ${
                  evaluation.projectedRemaining < 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {evaluation.projectedRemaining < 0
                  ? `เกิน ${fmtCurrency(Math.abs(evaluation.projectedRemaining))}`
                  : fmtCurrency(evaluation.projectedRemaining)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 h-1.5 rounded-full bg-black/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${styleMeta.bar}`}
                style={{
                  width: `${Math.min(100, Math.max(0, evaluation.projectedUtilizationPercent))}%`,
                }}
              />
            </div>
            <span className="text-[10px] font-mono font-bold shrink-0">
              ใช้วงเงิน {evaluation.projectedUtilizationPercent}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
