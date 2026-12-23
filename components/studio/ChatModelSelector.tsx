/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Clean borderless inline Chat Model trigger & flat menu (matching modern
 * ChatGPT / Grok / Claude menus without nested boxes).
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import {
  LLM_PROVIDER_OPTIONS,
  type LlmProviderPreference,
  type ProviderAvailabilityMap,
} from '@/lib/llm-providers';
import { ClayProviderBadge } from './ClayIcon';

interface ChatModelSelectorProps {
  value: LlmProviderPreference;
  availability?: ProviderAvailabilityMap | null;
  onChange: (provider: LlmProviderPreference) => void;
  placement?: 'up' | 'down';
  compact?: boolean;
}

export default function ChatModelSelector({
  value,
  availability,
  onChange,
  placement = 'down',
  compact = false,
}: ChatModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const selected = LLM_PROVIDER_OPTIONS.find((opt) => opt.id === value) ?? LLM_PROVIDER_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const getOptionMeta = (id: LlmProviderPreference): string => {
    if (!availability) return id === 'auto' ? 'Smart routing' : 'Checking...';
    if (id === 'codex') {
      return availability.codex.available ? availability.codex.model : 'Not on PATH';
    }
    if (id === 'asi-ultra') {
      return availability['asi-ultra'].available ? availability['asi-ultra'].model : 'No key';
    }
    return 'ASI1 + Codex';
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select chat model"
        data-testid="chat-model-selector-btn"
        className={`flex h-7 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium text-[#111111] transition-colors hover:bg-[#F2F2F4] ${
          open ? 'bg-[#F2F2F4]' : ''
        } ${compact ? 'max-w-[136px]' : ''}`}
      >
        <ClayProviderBadge provider={selected.id} size="xs" bare />
        <span className="truncate whitespace-nowrap">{selected.shortLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#5F6368] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Chat model options"
          data-testid="chat-model-selector-menu"
          className={`absolute right-0 z-50 w-[236px] rounded-2xl border border-[#ECECEF] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.1)] ${
            placement === 'up' ? 'bottom-full mb-2' : 'top-full mt-1.5'
          }`}
        >
          <div className="space-y-0.5">
            {LLM_PROVIDER_OPTIONS.map((opt) => {
              const isSelected = opt.id === value;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.id);
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#F5F5F7]"
                >
                  <ClayProviderBadge provider={opt.id} size="sm" bare />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-[#111111]">
                      {opt.label}
                    </div>
                    <div className="truncate text-[10.5px] text-[#5F6368]">
                      {getOptionMeta(opt.id)}
                    </div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#111111]" />}
                </button>
              );
            })}
          </div>
          <div className="mt-1 border-t border-[#F0F0F2] px-2.5 py-1.5 text-[10.5px] text-[#5F6368]">
            Fallback:{' '}
            <span className="font-medium text-[#111111]">
              {availability
                ? availability.gemini.available
                  ? 'Gemini ready'
                  : 'Gemini missing'
                : 'Checking...'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
