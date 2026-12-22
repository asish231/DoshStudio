/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Aperture, Banana, Check, ChevronDown, Cpu, Wand2, Zap } from 'lucide-react';
import type { ModelIconKey, StudioModelId, StudioModelSpec } from '@/lib/models';

interface ModelSelectorProps {
  modeLabel: string;
  models: ReadonlyArray<StudioModelSpec<StudioModelId>>;
  value: StudioModelId | 'auto';
  onChange: (modelId: StudioModelId | 'auto') => void;
  placement?: 'up' | 'down';
  compact?: boolean;
  allowAuto?: boolean;
}

export function ModelIcon({
  iconKey,
  className = 'h-3.5 w-3.5',
}: {
  iconKey: ModelIconKey;
  className?: string;
}) {
  switch (iconKey) {
    case 'banana':
      return <Banana className={className} />;
    case 'sparkles':
      return <Cpu className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'aperture':
      return <Aperture className={className} />;
  }
}

function getIconBadgeTone(iconKey: ModelIconKey, selected: boolean): string {
  if (selected) {
    return 'bg-[#111111] text-white';
  }
  switch (iconKey) {
    case 'banana':
      return 'bg-[#FEF3C7] text-[#92400E]';
    case 'sparkles':
      return 'bg-[#F2F2F3] text-[#111111]';
    case 'zap':
      return 'bg-[#E0F2FE] text-[#0369A1]';
    case 'aperture':
      return 'bg-[#E4E4E7] text-[#18181B]';
  }
}

export default function ModelSelector({
  modeLabel,
  models,
  value,
  onChange,
  placement = 'up',
  compact = false,
  allowAuto = false,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isAuto = value === 'auto';
  const selected = isAuto ? null : models.find((m) => m.id === value) ?? models[0];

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

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select model"
        className={`flex h-7 items-center gap-1.5 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px] font-medium text-[#111111] transition-colors hover:border-[#D1D1D6] hover:bg-[#F7F7F8] ${
          compact ? 'max-w-[130px]' : ''
        }`}
      >
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${
            isAuto
              ? 'bg-[#111111] text-white'
              : getIconBadgeTone(selected!.iconKey, false)
          }`}
        >
          {isAuto ? (
            <Wand2 className="h-2.5 w-2.5" />
          ) : (
            <ModelIcon iconKey={selected!.iconKey} className="h-3 w-3" />
          )}
        </span>
        <span className="truncate whitespace-nowrap">
          {isAuto ? 'Auto' : selected!.shortName}
        </span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-[#71717A] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={`${modeLabel} models`}
          className={`absolute right-0 z-50 w-[280px] overflow-hidden rounded-xl border border-[#E5E5E7] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)] ${
            placement === 'up' ? 'bottom-full mb-14' : 'top-full mt-1.5'
          }`}
        >
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#71717A]">
            {modeLabel}
          </div>
          <div className="space-y-0.5">
            {allowAuto && (
              <button
                type="button"
                role="option"
                aria-selected={isAuto}
                onClick={() => {
                  onChange('auto');
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors ${
                  isAuto ? 'bg-[#F2F2F3]' : 'hover:bg-[#F7F7F8]'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111111] text-white">
                  <Wand2 className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold text-[#111111]">
                    Auto (Decision 2)
                  </div>
                  <div className="truncate text-[11px] text-[#71717A]">
                    Pick best model automatically
                  </div>
                </div>
                {isAuto && <Check className="h-3.5 w-3.5 shrink-0 text-[#111111]" />}
              </button>
            )}
            {models.map((model) => {
              const isSelected = model.id === value;
              return (
                <button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(model.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors ${
                    isSelected ? 'bg-[#F2F2F3]' : 'hover:bg-[#F7F7F8]'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${getIconBadgeTone(
                      model.iconKey,
                      isSelected
                    )}`}
                  >
                    <ModelIcon iconKey={model.iconKey} className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-[#111111]">
                      {model.shortName}
                    </div>
                    <div className="truncate text-[11px] text-[#71717A]">
                      {model.description}
                    </div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#111111]" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
