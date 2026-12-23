/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Compact circular context-window gauge ("context ball") showing estimated
 * prompt/history/image token load against the active provider's context budget.
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { LlmProviderPreference } from '@/lib/llm-providers';

interface ContextRingProps {
  messageCount: number;
  messageChars: number;
  lockedGoalChars: number;
  attachedImagesCount: number;
  hasCanvasImage: boolean;
  rulesCount: number;
  provider: LlmProviderPreference;
  anchorToParent?: boolean;
}

export default function ContextRing({
  messageCount,
  messageChars,
  lockedGoalChars,
  attachedImagesCount,
  hasCanvasImage,
  rulesCount,
  provider,
  anchorToParent = false,
}: ContextRingProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Honest rough estimate (~4 chars/token + ~1200 tokens per attached/canvas image + ~400 system overhead)
  const msgTokens = Math.ceil(messageChars / 4);
  const goalTokens = Math.ceil(lockedGoalChars / 4);
  const imageTokens = (attachedImagesCount + (hasCanvasImage ? 1 : 0)) * 1200;
  const rulesTokens = rulesCount * 24;
  const systemTokens = 420;
  const used = msgTokens + goalTokens + imageTokens + rulesTokens + systemTokens;
  const budget = provider === 'codex' ? 128_000 : provider === 'asi-ultra' ? 128_000 : 128_000;
  const ratio = Math.max(0.03, Math.min(1, used / budget));
  const pct = Math.min(100, Math.round((used / budget) * 100));

  const r = 6;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - ratio);
  const ringColor = pct >= 80 ? '#991B1B' : pct >= 50 ? '#92400E' : '#52525B';

  return (
    <div ref={ref} className={anchorToParent ? undefined : 'relative'}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Estimated context usage: ${pct}%`}
        aria-expanded={open}
        data-testid="context-ring-btn"
        title={`Context ~${used.toLocaleString()} / ${(budget / 1000).toFixed(0)}k est. tokens`}
        className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[#F2F2F4]"
      >
        <svg viewBox="0 0 18 18" className="h-[17px] w-[17px] -rotate-90" aria-hidden="true">
          <circle cx="9" cy="9" r={r} fill="none" stroke="#E4E4E7" strokeWidth="2.2" />
          <circle
            cx="9"
            cy="9"
            r={r}
            fill="none"
            stroke={ringColor}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
          />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Context usage breakdown"
          className={`absolute bottom-full right-0 z-50 mb-2 w-60 rounded-2xl border border-[#ECECEF] bg-white p-3 text-[11.5px] shadow-[0_12px_32px_rgba(0,0,0,0.1)]`}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-[#111111]">Context window</span>
            <span className="font-mono tabular-nums text-[#52525B]">{pct}%</span>
          </div>
          <div className="space-y-1 text-[#52525B]">
            <div className="flex justify-between">
              <span>Messages ({messageCount})</span>
              <span className="font-mono tabular-nums text-[#111111]">~{msgTokens}</span>
            </div>
            <div className="flex justify-between">
              <span>Locked goal</span>
              <span className="font-mono tabular-nums text-[#111111]">~{goalTokens}</span>
            </div>
            <div className="flex justify-between">
              <span>Images ({attachedImagesCount + (hasCanvasImage ? 1 : 0)})</span>
              <span className="font-mono tabular-nums text-[#111111]">~{imageTokens}</span>
            </div>
            <div className="flex justify-between">
              <span>Rules ({rulesCount}) & system</span>
              <span className="font-mono tabular-nums text-[#111111]">~{rulesTokens + systemTokens}</span>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-[#EFEFF2] pt-2 text-[10.5px] text-[#5F6368]">
            <span>Est. tokens</span>
            <span className="font-mono tabular-nums font-medium text-[#111111]">
              {used.toLocaleString()} / {(budget / 1000).toFixed(0)}k
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
