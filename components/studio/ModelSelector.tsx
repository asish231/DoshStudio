/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Borderless inline Image Model trigger & clean flat menu using official model marks.
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { ImageGenAvailability } from '@/lib/llm-providers';
import type { ModelIconKey, StudioModelId, StudioModelSpec } from '@/lib/models';
import { ClayModelBadge } from './ClayIcon';

interface ModelSelectorProps {
  modeLabel: string;
  models: ReadonlyArray<StudioModelSpec<StudioModelId>>;
  value: StudioModelId | 'auto';
  onChange: (modelId: StudioModelId | 'auto') => void;
  imageGenAvailability?: ImageGenAvailability | null;
  placement?: 'up' | 'down';
  compact?: boolean;
  allowAuto?: boolean;
}

export function ModelIcon({ iconKey }: { iconKey: ModelIconKey }) {
  return <ClayModelBadge iconKey={iconKey} size="sm" bare />;
}

export default function ModelSelector({
  modeLabel,
  models,
  value,
  onChange,
  imageGenAvailability,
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

  const backendLabel = imageGenAvailability
    ? imageGenAvailability.activeBackend === 'fal-ai'
      ? `fal.ai ready${imageGenAvailability.codex ? ' + Codex CLI' : ''}`
      : imageGenAvailability.activeBackend === 'fai-gensdk'
      ? `FAI SDK ready${imageGenAvailability.codex ? ' + Codex CLI' : ''}`
      : imageGenAvailability.activeBackend === 'codex-cli'
      ? `Codex CLI ready${imageGenAvailability.agy ? ' + AGY CLI' : ''}`
      : imageGenAvailability.activeBackend === 'agy-cli'
      ? 'AGY CLI ready'
      : 'No provider ready'
    : null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Select ${modeLabel.toLowerCase()}`}
        data-testid="image-model-selector-btn"
        className={`flex h-7 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium text-[#111111] transition-colors hover:bg-[#F2F2F4] ${
          open ? 'bg-[#F2F2F4]' : ''
        } ${compact ? 'max-w-[172px]' : ''}`}
      >
        <ClayModelBadge iconKey={isAuto ? 'auto' : selected!.iconKey} size="xs" bare />
        <span className="truncate whitespace-nowrap">
          {isAuto ? 'Auto' : selected!.shortName}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#5F6368] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={`${modeLabel} models`}
          className={`absolute right-0 z-50 w-[248px] rounded-2xl border border-[#ECECEF] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.1)] ${
            placement === 'up' ? 'bottom-full mb-2' : 'top-full mt-1.5'
          }`}
        >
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
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#F5F5F7]"
              >
                <ClayModelBadge iconKey="auto" size="sm" bare />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium text-[#111111]">
                    Auto
                  </div>
                  <div className="truncate text-[10.5px] text-[#5F6368]">
                    Decision 2 picks best model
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
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#F5F5F7]"
                >
                  <ClayModelBadge iconKey={model.iconKey} size="sm" bare />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-[#111111]">
                      {model.shortName}
                    </div>
                    <div className="truncate text-[10.5px] text-[#5F6368]">
                      {model.description}
                    </div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#111111]" />}
                </button>
              );
            })}
          </div>
          {backendLabel && (
            <div className="mt-1 border-t border-[#F0F0F2] px-2.5 py-1.5 text-[10.5px] text-[#5F6368]">
              Backend: <span className="font-medium text-[#111111]">{backendLabel}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
