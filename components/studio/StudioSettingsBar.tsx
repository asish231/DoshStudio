/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Compact Bottom-Left Canvas Settings & Zoom Bar:
 * Hosts live zoom controls (`-`, `%`, `+`, `Fit`), trackpad scroll mode
 * (`Pan` / `Zoom`), masking engine choice (`AI Matte (FAL)` / `Pixel-Flow` / `SlimSAM`),
 * overlay mode (`Both` / `Mask` / `Outline`), label visibility, and Trackpad Guide trigger.
 */
'use client';

import React, { useState, useRef, useEffect } from 'react';
import { HelpCircle, Minus, Plus, Settings2 } from 'lucide-react';
import type {
  MaskDisplayMode,
  ScrollBehaviorMode,
  SegmentEngineMode,
} from '@/lib/types';

interface StudioSettingsBarProps {
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  onFitView: () => void;
  scrollBehavior: ScrollBehaviorMode;
  onChangeScrollBehavior: (m: ScrollBehaviorMode) => void;
  segmentEngine: SegmentEngineMode;
  onChangeSegmentEngine: (m: SegmentEngineMode) => void;
  maskDisplayMode: MaskDisplayMode;
  onChangeMaskDisplayMode: (m: MaskDisplayMode) => void;
  showLabels: boolean;
  onToggleShowLabels: () => void;
  onOpenTrackpadGuide: () => void;
}

export default function StudioSettingsBar({
  zoom,
  onZoomChange,
  onFitView,
  scrollBehavior,
  onChangeScrollBehavior,
  segmentEngine,
  onChangeSegmentEngine,
  maskDisplayMode,
  onChangeMaskDisplayMode,
  showLabels,
  onToggleShowLabels,
  onOpenTrackpadGuide,
}: StudioSettingsBarProps) {
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const pct = Math.round(zoom * 100);

  return (
    <div
      ref={popRef}
      data-testid="studio-settings-bar"
      className="fixed bottom-4 left-[60px] z-30 hidden md:flex items-center gap-0.5 rounded-xl border border-[#E5E5E7] bg-white/95 px-1 py-1 shadow-sm backdrop-blur-sm"
    >
      <button
        type="button"
        onClick={() => onZoomChange(Math.max(0.25, Number((zoom / 1.2).toFixed(2))))}
        aria-label="Zoom out"
        title="Zoom out (Cmd/Ctrl + -)"
        className="flex h-6 w-6 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111]"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onFitView}
        aria-label="Reset zoom to fit"
        data-testid="zoom-readout-btn"
        title="Click to fit canvas (Cmd/Ctrl + 0)"
        className="min-w-[40px] rounded-lg px-1 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-[#111111] hover:bg-[#F2F2F4]"
      >
        {pct}%
      </button>
      <button
        type="button"
        onClick={() => onZoomChange(Math.min(6, Number((zoom * 1.2).toFixed(2))))}
        aria-label="Zoom in"
        title="Zoom in (Cmd/Ctrl + +)"
        className="flex h-6 w-6 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111]"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      <div className="mx-0.5 h-3.5 w-px bg-[#E5E5E7]" />

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Canvas settings"
        aria-expanded={open}
        title="Canvas settings & Trackpad guide"
        data-testid="studio-settings-btn"
        className={`flex h-6 w-6 items-center justify-center rounded-lg transition-colors ${
          open ? 'bg-[#111111] text-white' : 'text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111]'
        }`}
      >
        <Settings2 className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          data-testid="studio-settings-popover"
          className="absolute bottom-10 left-0 w-64 space-y-3 rounded-2xl border border-[#E5E5E7] bg-white p-3.5 shadow-xl"
        >
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5F6368]">
              Trackpad Scroll
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-[#F2F2F4] p-0.5 text-[11px]">
              {(['pan', 'zoom'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeScrollBehavior(mode)}
                  aria-pressed={scrollBehavior === mode}
                  className={`h-6 rounded-md font-medium capitalize transition-colors ${
                    scrollBehavior === mode
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#5F6368] hover:text-[#111111]'
                  }`}
                >
                  {mode === 'pan' ? 'Pan' : 'Zoom'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5F6368]">
              Precision Mask Engine
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#F2F2F4] p-0.5 text-[10.5px]">
              {(
                [
                  ['fal-matte', 'AI Matte'],
                  ['pixel-flow', 'Pixel-Flow'],
                  ['slimsam', 'SlimSAM'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeSegmentEngine(id)}
                  aria-pressed={segmentEngine === id}
                  className={`h-6 rounded-md font-medium transition-colors ${
                    segmentEngine === id
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#5F6368] hover:text-[#111111]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5F6368]">
              Mask Overlay Style
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#F2F2F4] p-0.5 text-[10.5px]">
              {(
                [
                  ['both', 'Both'],
                  ['mask', 'Fill'],
                  ['outline', 'Outline'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeMaskDisplayMode(id)}
                  aria-pressed={maskDisplayMode === id}
                  className={`h-6 rounded-md font-medium transition-colors ${
                    maskDisplayMode === id
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#5F6368] hover:text-[#111111]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between text-[11.5px] text-[#111111]">
            <span>Show part labels</span>
            <input
              type="checkbox"
              checked={showLabels}
              onChange={onToggleShowLabels}
              className="h-3.5 w-3.5 accent-[#111111]"
            />
          </label>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenTrackpadGuide();
            }}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5E5E7] text-[11.5px] font-medium text-[#111111] hover:bg-[#F2F2F4]"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Trackpad & Shortcuts Guide
          </button>
        </div>
      )}
    </div>
  );
}
