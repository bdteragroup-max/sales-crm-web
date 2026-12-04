'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, UserCheck, X } from 'lucide-react';
import { getPersonInitial } from '@/app/lib/presenceDepartments';

export interface ManagerSelectUserOption {
  id: string;
  employeeId?: string | null;
  fullName: string;
  nickname?: string | null;
  role?: string | null;
  department?: string | null;
  isActive?: boolean;
}

interface SearchableManagerSelectProps {
  value: string;
  onChange: (userId: string) => void;
  users: ManagerSelectUserOption[];
  required?: boolean;
  placeholder?: string;
  size?: 'sm' | 'md';
}

function formatDisplayWithNick(user: ManagerSelectUserOption): {
  primaryName: string;
  nickBadge: string | null;
} {
  const full = (user.fullName || '').trim();
  const nick = (user.nickname || '').trim();
  if (!nick || full.toLowerCase().includes(`(${nick.toLowerCase()})`)) {
    return { primaryName: full, nickBadge: null };
  }
  return { primaryName: full, nickBadge: nick };
}

export default function SearchableManagerSelect({
  value,
  onChange,
  users,
  required = false,
  placeholder = '-- พิมพ์ค้นหาชื่อจริง หรือชื่อเล่นผู้จัดการโครงการ --',
  size = 'sm',
}: SearchableManagerSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setHighlightIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  const selectedUser = useMemo(
    () => users.find((u) => u.id === value) || null,
    [users, value]
  );

  const selectableUsers = useMemo(
    () => users.filter((u) => u.isActive !== false || u.id === value),
    [users, value]
  );

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return selectableUsers;
    const qCompact = q.replace(/\s+/g, '');
    return selectableUsers.filter((u) => {
      const full = (u.fullName || '').toLowerCase();
      const fullCompact = full.replace(/\s+/g, '');
      const nick = (u.nickname || '').toLowerCase();
      const role = (u.role || '').toLowerCase();
      const dept = (u.department || '').toLowerCase();
      const empId = (u.employeeId || '').toLowerCase();
      return (
        full.includes(q) ||
        fullCompact.includes(qCompact) ||
        nick.includes(q) ||
        role.includes(q) ||
        dept.includes(q) ||
        empId.includes(q)
      );
    });
  }, [selectableUsers, query]);

  const handleSelect = (userId: string) => {
    onChange(userId);
    setIsOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) =>
        filteredUsers.length > 0 ? Math.min(prev + 1, filteredUsers.length - 1) : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = filteredUsers[highlightIdx];
      if (picked) {
        handleSelect(picked.id);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery('');
    }
  };

  const isSm = size === 'sm';
  const triggerClass = isSm
    ? 'w-full min-h-[38px] px-3.5 py-2 text-xs bg-gray-50/60 border border-gray-200 rounded-xl hover:border-gray-300 text-gray-900 font-medium'
    : 'w-full min-h-[42px] px-4 py-2 text-sm bg-white border border-gray-200 rounded-xl hover:border-gray-300 text-gray-900 font-medium';

  const selectedLabels = selectedUser ? formatDisplayWithNick(selectedUser) : null;

  return (
    <div className="relative" ref={containerRef}>
      {/* Hidden input for native HTML required form validation */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          className="sr-only"
          aria-hidden="true"
        />
      )}

      {/* Closed / Trigger View vs Inline Search Input when Open */}
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className={`${triggerClass} flex items-center justify-between gap-2 text-left transition-all cursor-pointer`}
        >
          {selectedUser && selectedLabels ? (
            <span className="flex items-center gap-2 min-w-0 flex-1">
              <span className="w-5 h-5 rounded-full bg-red-50 text-[#ff2301] border border-red-200 text-[10px] font-black flex items-center justify-center shrink-0">
                {getPersonInitial(selectedUser.fullName)}
              </span>
              <span className="truncate font-bold text-gray-900">
                {selectedLabels.primaryName}
              </span>
              {selectedLabels.nickBadge && (
                <span className="px-1.5 py-0.5 rounded-md bg-red-50 text-[#ff2301] border border-red-200 text-[10px] font-black shrink-0">
                  ({selectedLabels.nickBadge})
                </span>
              )}
              {selectedUser.isActive === false && (
                <span className="text-[10px] font-bold text-rose-600 shrink-0">
                  (พ้นสภาพ)
                </span>
              )}
              {selectedUser.role && (
                <span className="text-[11px] text-gray-400 truncate hidden sm:inline">
                  • {selectedUser.role}
                </span>
              )}
            </span>
          ) : (
            <span className="text-gray-400 flex items-center gap-1.5 truncate">
              <Search size={13} className="shrink-0" />
              <span className="truncate">{placeholder}</span>
            </span>
          )}

          <ChevronDown size={15} className="text-gray-400 shrink-0" />
        </button>
      ) : (
        <div
          className={`${triggerClass} !bg-white !border-red-500 ring-2 ring-red-500/10 flex items-center gap-2`}
        >
          <Search size={14} className="text-[#ff2301] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlightIdx(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="พิมพ์ชื่อจริง, นามสกุล หรือชื่อเล่น..."
            className="w-full bg-transparent outline-none text-xs text-gray-900 font-semibold placeholder:font-normal placeholder:text-gray-400"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-gray-400 hover:text-gray-600 cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {/* Dropdown List */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white rounded-2xl border border-gray-200 shadow-xl p-2 space-y-1.5 animate-in fade-in zoom-in-95 duration-150">
          <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-gray-500 font-semibold border-b border-gray-100">
            <span className="inline-flex items-center gap-1">
              <UserCheck size={12} className="text-[#ff2301]" />
              <span>
                พบ {filteredUsers.length} รายชื่อ
                {query.trim() ? ` สำหรับ “${query.trim()}”` : ' (ค้นหาได้ทั้งชื่อจริงและชื่อเล่น)'}
              </span>
            </span>
            {value && !required && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className="text-gray-400 hover:text-rose-600 font-bold cursor-pointer"
              >
                ล้างค่า
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto custom-scrollbar space-y-0.5">
            {filteredUsers.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">
                ไม่พบรายชื่อหรือชื่อเล่นที่ตรงกับ “{query}”
              </div>
            ) : (
              filteredUsers.map((u, idx) => {
                const isSelected = u.id === value;
                const isHighlighted = idx === highlightIdx;
                const { primaryName, nickBadge } = formatDisplayWithNick(u);

                return (
                  <button
                    key={u.id}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => handleSelect(u.id)}
                    className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'bg-red-50/80 border border-red-200'
                        : isHighlighted
                        ? 'bg-gray-50 border border-transparent'
                        : 'bg-white hover:bg-gray-50 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-[#ff2301] text-white border-[#ff2301]'
                            : 'bg-gray-100 text-gray-700 border-gray-200'
                        }`}
                      >
                        {getPersonInitial(u.fullName)}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-xs font-bold truncate ${
                              isSelected ? 'text-[#ff2301]' : 'text-gray-900'
                            }`}
                          >
                            {primaryName}
                          </span>
                          {nickBadge && (
                            <span className="px-1.5 py-0.5 rounded bg-red-50 text-[#ff2301] border border-red-200/80 text-[10px] font-black shrink-0">
                              {nickBadge}
                            </span>
                          )}
                          {u.isActive === false && (
                            <span className="text-[10px] font-bold text-rose-600">
                              (พ้นสภาพ)
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-gray-400 truncate">
                          {u.role || 'สมาชิก'}
                          {u.department ? ` • ${u.department}` : ''}
                        </p>
                      </div>
                    </div>

                    {isSelected && (
                      <Check size={14} className="text-[#ff2301] shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
