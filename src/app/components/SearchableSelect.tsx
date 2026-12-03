"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronDown } from "lucide-react"

type DropdownCoords = {
  left: number
  width: number
  top?: number
  bottom?: number
  maxHeight: number
}

export default function SearchableSelect({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  className = "",
  inputClassName = "",
  compact = false,
  emptyText = "ไม่พบรายชื่อที่ค้นหา",
  fallbackLabel,
  onCreate,
  isCreating = false,
}: {
  value: string
  onChange: (val: string) => void
  options: { label: string; value: string; searchText?: string; onlineStatus?: "active" | "idle" | null }[]
  placeholder: string
  disabled?: boolean
  className?: string
  inputClassName?: string
  compact?: boolean
  emptyText?: string
  fallbackLabel?: string
  onCreate?: (val: string) => void
  isCreating?: boolean
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [coords, setCoords] = useState<DropdownCoords | null>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const selectedLabel = options.find((o) => o.value === value)?.label || (value ? fallbackLabel || "" : "")
  const displayValue = isOpen ? query : selectedLabel

  const updateCoords = useCallback(() => {
    const el = wrapperRef.current
    if (!el || typeof window === "undefined") return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const edgeGap = 8
    const minMenuWidth = compact ? 220 : 120
    const safeWidth = Math.max(Math.min(Math.max(rect.width, minMenuWidth), vw - edgeGap * 2), 120)
    const clampedLeft = Math.max(edgeGap, Math.min(rect.left, vw - safeWidth - edgeGap))
    const spaceBelow = vh - rect.bottom - edgeGap
    const spaceAbove = rect.top - edgeGap
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow
    const maxHeight = Math.min(240, Math.max(120, openUp ? spaceAbove - 4 : spaceBelow - 4))

    setCoords({
      left: clampedLeft,
      width: safeWidth,
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? vh - rect.top + 4 : undefined,
      maxHeight,
    })
  }, [compact])

  useEffect(() => {
    if (!isOpen) return
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      const target = event.target as Node
      if (wrapperRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      setIsOpen(false)
    }
    function handleScrollOrResize() {
      updateCoords()
    }
    document.addEventListener("mousedown", handleClickOutside)
    document.addEventListener("touchstart", handleClickOutside)
    window.addEventListener("scroll", handleScrollOrResize, true)
    window.addEventListener("resize", handleScrollOrResize)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("touchstart", handleClickOutside)
      window.removeEventListener("scroll", handleScrollOrResize, true)
      window.removeEventListener("resize", handleScrollOrResize)
    }
  }, [isOpen, updateCoords])

  const normalizedQuery = query.trim().toLowerCase()
  const filteredOptions =
    normalizedQuery === ""
      ? options
      : options.filter(
          (opt) =>
            opt.label.toLowerCase().includes(normalizedQuery) ||
            (opt.searchText ? opt.searchText.toLowerCase().includes(normalizedQuery) : false)
        )

  const exactMatch = options.some((opt) => opt.label.toLowerCase() === normalizedQuery)

  const baseInputClass = compact
    ? "w-full h-10 px-3 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#ff2301]/30 focus:border-[#ff2301] pr-8 text-slate-800 placeholder:text-slate-500 transition-all"
    : "w-full px-3.5 py-2 text-base sm:text-sm bg-white border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#ff2301]/20 focus:border-[#ff2301] pr-9 transition-all min-h-[42px] sm:min-h-[38px]"

  return (
    <div className={`relative w-full ${disabled ? "opacity-50 cursor-not-allowed" : ""} ${className}`} ref={wrapperRef}>
      <div className="relative flex items-center">
        <input
          type="text"
          className={`${baseInputClass} ${inputClassName}`}
          placeholder={placeholder}
          value={displayValue}
          onChange={(e) => {
            setQuery(e.target.value)
            if (!isOpen) updateCoords()
            setIsOpen(true)
          }}
          onFocus={() => {
            if (disabled) return
            setQuery("")
            updateCoords()
            setIsOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setIsOpen(false)
              ;(e.currentTarget as HTMLInputElement).blur()
            }
          }}
          disabled={disabled}
        />
        <ChevronDown size={15} className="absolute right-3 text-gray-400 pointer-events-none" />
      </div>

      {isOpen &&
        !disabled &&
        coords &&
        (filteredOptions.length > 0 ||
          query.trim() !== "" ||
          (Boolean(query.trim()) && !exactMatch && Boolean(onCreate))) &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              maxHeight: `${coords.maxHeight}px`,
            }}
            className="z-[9999] bg-white border border-gray-200 rounded-xl shadow-xl overflow-y-auto flex flex-col p-1 overscroll-contain"
          >
            {filteredOptions.map((opt, i) => (
              <div
                key={i}
                className={`px-3 py-2.5 sm:py-2 ${compact ? "text-xs" : "text-sm"} rounded-lg cursor-pointer transition-colors break-words whitespace-normal ${
                  value === opt.value ? "bg-red-50 text-[#ff2301] font-bold" : "hover:bg-gray-100 text-gray-700"
                }`}
                onClick={() => {
                  onChange(opt.value)
                  setIsOpen(false)
                  setQuery("")
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>{opt.label}</span>
                  {opt.onlineStatus === "active" && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      ออนไลน์
                    </span>
                  )}
                  {opt.onlineStatus === "idle" && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                      ค้างจอ
                    </span>
                  )}
                </div>
              </div>
            ))}
            {filteredOptions.length === 0 && !onCreate && (
              <div className="px-3 py-2.5 text-xs text-slate-400 text-center font-medium">
                {emptyText}
              </div>
            )}
            {query.trim() && !exactMatch && onCreate && (
              <div
                className={`px-3 py-2.5 sm:py-2 text-sm rounded-lg cursor-pointer font-medium text-[#ff2301] hover:bg-red-50 flex items-center justify-between ${
                  isCreating ? "opacity-50 pointer-events-none" : ""
                }`}
                onClick={() => {
                  if (!isCreating) {
                    onCreate(query.trim())
                  }
                }}
              >
                <span className="break-words">+ สร้างลูกค้าใหม่: &ldquo;{query.trim()}&rdquo;</span>
                {isCreating && <span className="animate-spin border-2 border-[#ff2301] border-t-transparent rounded-full w-4 h-4"></span>}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
