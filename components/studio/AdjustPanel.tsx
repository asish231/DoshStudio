'use client';

import React, { useState } from 'react';
import { RotateCcw, Plus } from 'lucide-react';
import { SOLID_BRAND_SWATCHES } from '@/lib/presets';
import type { AdjustmentParams, CustomLook } from '@/lib/types';

interface AdjustPanelProps {
  adjustments: AdjustmentParams;
  customLooks: CustomLook[];
  onChangeAdjustment: <K extends keyof AdjustmentParams>(key: K, value: AdjustmentParams[K]) => void;
  onResetAdjustments: () => void;
  onApplyLook: (look: CustomLook) => void;
  onAddSolidOverlay: (hex: string, name: string) => void;
  onSaveCustomLook: (name: string, hex: string) => void;
  onUpscale: (factor: 2 | 4) => void;
}

const SLIDERS: Array<{ key: keyof AdjustmentParams; label: string; min: number; max: number }> = [
  { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
  { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
  { key: 'temperature', label: 'Temperature', min: -100, max: 100 },
  { key: 'hue', label: 'Hue Rotate', min: -180, max: 180 },
  { key: 'blur', label: 'Gaussian Blur', min: 0, max: 24 },
  { key: 'grain', label: 'Film Grain', min: 0, max: 100 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
];

export default function AdjustPanel({
  adjustments,
  customLooks,
  onChangeAdjustment,
  onResetAdjustments,
  onApplyLook,
  onAddSolidOverlay,
  onSaveCustomLook,
  onUpscale,
}: AdjustPanelProps) {
  const [lookName, setLookName] = useState('');
  const [lookColor, setLookColor] = useState('#2c2f33');

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-[13px] font-semibold text-[#111111]">Color & Looks</h2>
        <button
          type="button"
          onClick={onResetAdjustments}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-5">
        {/* Non-destructive Editorial / Magazine Looks */}
        <section>
          <div className="mb-2 text-[11px] font-semibold text-[#5F6368]">
            Magazine Looks (Non-Destructive)
          </div>
          <div className="space-y-1.5">
            {customLooks.map((look) => (
              <button
                key={look.id}
                type="button"
                onClick={() => onApplyLook(look)}
                className="flex w-full items-center gap-2.5 rounded-lg border border-[#E5E5E7] bg-white px-2.5 py-2 text-left hover:bg-[#F7F7F8] transition-colors"
              >
                <span
                  className="h-5 w-5 shrink-0 rounded-md border border-[#E5E5E7]"
                  style={{ backgroundColor: look.overlayColor }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-medium text-[#111111]">{look.name}</div>
                  <div className="truncate text-[11px] text-[#71717A]">{look.overlayBlend} · {look.overlayOpacity}%</div>
                </div>
              </button>
            ))}
          </div>

          <form
            className="mt-2 flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!lookName.trim()) return;
              onSaveCustomLook(lookName.trim(), lookColor);
              setLookName('');
            }}
          >
            <input
              type="color"
              aria-label="Custom look color"
              value={lookColor}
              onChange={(e) => setLookColor(e.target.value)}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-md border border-[#E5E5E7] bg-white p-0.5"
            />
            <input
              type="text"
              value={lookName}
              onChange={(e) => setLookName(e.target.value)}
              placeholder="Save custom look…"
              className="h-8 min-w-0 flex-1 rounded-md border border-[#E5E5E7] bg-white px-2 text-[12px] text-[#111111] outline-none focus:border-[#111111]"
            />
            <button
              type="submit"
              aria-label="Save look preset"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#111111] text-white hover:bg-[#27272A]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </section>

        {/* Solid Color Wash Overlays */}
        <section>
          <div className="mb-2 text-[11px] font-semibold text-[#5F6368]">
            Solid Color Wash Overlays
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {SOLID_BRAND_SWATCHES.map((swatch) => (
              <button
                key={swatch.hex}
                type="button"
                title={`Add ${swatch.name} soft-light wash`}
                aria-label={`Add ${swatch.name} overlay`}
                onClick={() => onAddSolidOverlay(swatch.hex, `${swatch.name} Wash`)}
                className="group flex flex-col items-center gap-1 rounded-lg border border-[#E5E5E7] bg-white p-1.5 hover:border-[#111111] transition-colors"
              >
                <span
                  className="h-5 w-full rounded"
                  style={{ backgroundColor: swatch.hex }}
                />
              </button>
            ))}
          </div>
        </section>

        {/* Tone & Color Sliders */}
        <section className="space-y-3">
          <div className="text-[11px] font-semibold text-[#5F6368]">Tone & Filters</div>
          {SLIDERS.map((s) => {
            const val = adjustments[s.key] as number;
            return (
              <div key={s.key} className="space-y-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#111111]">{s.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#5F6368]">{val}</span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={val}
                  aria-label={s.label}
                  onChange={(e) => onChangeAdjustment(s.key, Number(e.target.value) as AdjustmentParams[typeof s.key])}
                  className="studio-slider w-full"
                />
              </div>
            );
          })}

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => onChangeAdjustment('grayscale', !adjustments.grayscale)}
              aria-pressed={adjustments.grayscale}
              className={`h-8 rounded-lg border text-[12px] font-medium transition-colors ${
                adjustments.grayscale
                  ? 'border-[#111111] bg-[#111111] text-white'
                  : 'border-[#E5E5E7] bg-white text-[#111111] hover:bg-[#F7F7F8]'
              }`}
            >
              Grayscale
            </button>
            <button
              type="button"
              onClick={() => onChangeAdjustment('invert', !adjustments.invert)}
              aria-pressed={adjustments.invert}
              className={`h-8 rounded-lg border text-[12px] font-medium transition-colors ${
                adjustments.invert
                  ? 'border-[#111111] bg-[#111111] text-white'
                  : 'border-[#E5E5E7] bg-white text-[#111111] hover:bg-[#F7F7F8]'
              }`}
            >
              Invert
            </button>
          </div>
        </section>

        {/* Upscale */}
        <section>
          <div className="mb-2 text-[11px] font-semibold text-[#5F6368]">Detail Upscale</div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpscale(2)}
              className="h-8 rounded-lg border border-[#E5E5E7] bg-white text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8]"
            >
              Upscale 2×
            </button>
            <button
              type="button"
              onClick={() => onUpscale(4)}
              className="h-8 rounded-lg border border-[#E5E5E7] bg-white text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8]"
            >
              Upscale 4×
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
