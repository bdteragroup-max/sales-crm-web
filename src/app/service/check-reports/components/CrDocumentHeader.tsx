"use client";

import React from "react";

export interface CrDocumentHeaderProps {
  companyCode?: string | null;
  crNumber?: string | null;
  checkDate?: string | Date | null;
  checkDateStr?: string | null;
  refRoNumber?: string | null;
  thirdRowLabel?: string;
  thirdRowValue?: string;
  title: string;
  subtitle?: string;
  lang?: "TH" | "EN";
  compact?: boolean;
  borderWeight?: "normal" | "thick";
  className?: string;
}

export default function CrDocumentHeader({
  companyCode,
  crNumber,
  checkDate,
  checkDateStr,
  refRoNumber,
  thirdRowLabel,
  thirdRowValue,
  title,
  subtitle,
  lang = "TH",
  compact = false,
  borderWeight = "normal",
  className = "",
}: CrDocumentHeaderProps) {
  const isEn = lang === "EN";
  const compCode = (companyCode || "TG").toUpperCase();

  const companyNameTh =
    compCode === "TP"
      ? "บริษัท เทอรา พาวเวอร์ จำกัด"
      : compCode === "TE"
        ? "บริษัท เทอรา อิเล็คทริค จำกัด"
        : "บริษัท เทอรา กรุ้ป จำกัด";

  const companyNameEn =
    compCode === "TP"
      ? "TERA POWER CO., LTD."
      : compCode === "TE"
        ? "TERA ELECTRIC CO., LTD."
        : "TERA GROUP CO., LTD.";

  const resolvedDateStr = React.useMemo(() => {
    if (checkDateStr && checkDateStr.trim() !== "") return checkDateStr;
    if (!checkDate) return "-";
    const d = new Date(checkDate);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleDateString(isEn ? "en-GB" : "th-TH", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }, [checkDate, checkDateStr, isEn]);

  const hasRefRo = Boolean(refRoNumber && String(refRoNumber).trim() !== "");
  const row3Label = hasRefRo
    ? isEn
      ? "Ref. RO"
      : "อ้างอิง RO"
    : thirdRowLabel || (isEn ? "Ref. RO" : "อ้างอิง RO");

  const row3Value = hasRefRo
    ? String(refRoNumber).trim()
    : thirdRowValue && thirdRowValue.trim() !== ""
      ? thirdRowValue
      : "-";

  const outerBorderClass =
    borderWeight === "thick" ? "border-2 border-black" : "border border-black";
  const dividerRightClass =
    borderWeight === "thick" ? "border-r-2 border-black" : "border-r border-black";

  return (
    <div
      className={`cr-document-header w-full bg-white ${outerBorderClass} grid grid-cols-12 items-stretch text-black print:break-inside-avoid ${className}`}
      style={{ boxSizing: "border-box" }}
    >
      {/* 1. LEFT WING (Exact 25% Width — Centered Brand Lockup) */}
      <div
        className={`col-span-3 ${dividerRightClass} ${
          compact ? "px-2 py-1" : "px-2.5 py-1.5"
        } flex items-center justify-center bg-white overflow-hidden`}
      >
        {compCode === "TE" || compCode === "TP" ? (
          <div
            className={`${
              compact ? "h-11 w-28" : "h-[52px] w-36"
            } overflow-hidden flex items-center justify-center`}
          >
            <img
              src={compCode === "TE" ? "/6.png" : "/7.png"}
              alt={isEn ? companyNameEn : companyNameTh}
              className={`${
                compact ? "w-32" : "w-36"
              } max-w-none h-auto object-contain select-none`}
            />
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2.5">
            <img
              src="/4.png"
              alt={isEn ? companyNameEn : companyNameTh}
              className={`${
                compact ? "h-9" : "h-11"
              } w-auto object-contain shrink-0 select-none`}
            />
            <div className="text-left leading-none">
              <div
                className={`${
                  compact ? "text-[11.5px]" : "text-[13px]"
                } font-black tracking-tight text-neutral-900 whitespace-nowrap`}
              >
                TERA GROUP
              </div>
              <div
                className={`${
                  compact ? "text-[7.5px]" : "text-[8.5px]"
                } font-bold tracking-[0.16em] text-[#e61e00] uppercase mt-1 whitespace-nowrap`}
              >
                CO., LTD.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. CENTER BLOCK (Exact 50% Width — Dead-Center Company & Document Title) */}
      <div
        className={`col-span-6 ${dividerRightClass} ${
          compact ? "px-2.5 py-1" : "px-3 py-1.5"
        } flex flex-col items-center justify-center text-center bg-white`}
      >
        <div
          className={`${
            compact ? "text-[9.5px] print:text-[9px]" : "text-[10.5px] print:text-[10px]"
          } font-bold text-neutral-700 tracking-wide leading-tight`}
        >
          {isEn ? companyNameEn : `${companyNameTh} • ${companyNameEn}`}
        </div>
        <h1
          className={`${
            compact
              ? "text-[13px] print:text-[11.5px]"
              : "text-[14.5px] print:text-[13.5px]"
          } font-black text-black tracking-tight leading-snug mt-0.5 m-0`}
        >
          {title}
        </h1>
        {subtitle && (
          <div
            className={`${
              compact
                ? "text-[8.5px] print:text-[7.5px]"
                : "text-[9.5px] print:text-[8.5px]"
            } font-semibold text-neutral-600 tracking-wider uppercase leading-tight mt-0.5`}
          >
            {subtitle}
          </div>
        )}
      </div>

      {/* 3. RIGHT WING (Exact 25% Width — 3-Row Symmetrical Document Metadata Table) */}
      <div
        className={`col-span-3 flex flex-col divide-y divide-black ${
          compact
            ? "text-[9px] print:text-[8px]"
            : "text-[10px] print:text-[9.5px]"
        } bg-white`}
      >
        {/* Row 1: CR Number */}
        <div className="flex-1 flex items-stretch min-h-[20px]">
          <div
            className={`${
              compact ? "w-[58px]" : "w-[66px]"
            } shrink-0 bg-neutral-100 border-r border-black px-1.5 flex items-center font-bold text-neutral-800 whitespace-nowrap`}
          >
            {isEn ? "CR No." : "เลขที่ CR"}
          </div>
          <div
            className={`flex-1 min-w-0 px-1.5 flex items-center justify-center font-mono font-black text-[#c71a00] ${
              compact ? "text-[9.5px]" : "text-[10.5px]"
            } whitespace-nowrap truncate`}
          >
            {crNumber || "-"}
          </div>
        </div>

        {/* Row 2: Inspection Date */}
        <div className="flex-1 flex items-stretch min-h-[20px]">
          <div
            className={`${
              compact ? "w-[58px]" : "w-[66px]"
            } shrink-0 bg-neutral-100 border-r border-black px-1.5 flex items-center font-bold text-neutral-800 whitespace-nowrap`}
          >
            {isEn ? "Date" : "วันที่ตรวจ"}
          </div>
          <div
            className="flex-1 min-w-0 px-1.5 flex items-center justify-center font-semibold text-neutral-900 whitespace-nowrap truncate"
            suppressHydrationWarning
          >
            {resolvedDateStr}
          </div>
        </div>

        {/* Row 3: Ref RO / Inspector / Sheet */}
        <div className="flex-1 flex items-stretch min-h-[20px]">
          <div
            className={`${
              compact ? "w-[58px]" : "w-[66px]"
            } shrink-0 bg-neutral-100 border-r border-black px-1.5 flex items-center font-bold text-neutral-800 whitespace-nowrap`}
          >
            {row3Label}
          </div>
          <div
            className={`flex-1 min-w-0 px-1.5 flex items-center justify-center ${
              hasRefRo
                ? "font-mono font-bold text-blue-800"
                : "font-semibold text-neutral-900"
            } whitespace-nowrap truncate`}
          >
            {row3Value}
          </div>
        </div>
      </div>
    </div>
  );
}
