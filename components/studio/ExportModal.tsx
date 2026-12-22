'use client';

import React, { useState } from 'react';
import { X, Download, FileJson } from 'lucide-react';
import type { AspectRatio, QualityPreset } from '@/lib/types';
import { aspectRatioToDimensions } from '@/lib/blend-and-color';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  projectName: string;
  aspectRatio: AspectRatio;
  qualityPreset: QualityPreset;
  onExportImage: (format: 'png' | 'jpeg' | 'webp', quality: number) => void;
  onExportProjectJson: () => void;
}

export default function ExportModal({
  open,
  onClose,
  projectName,
  aspectRatio,
  qualityPreset,
  onExportImage,
  onExportProjectJson,
}: ExportModalProps) {
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [quality, setQuality] = useState(92);

  if (!open) return null;
  const dims = aspectRatioToDimensions(aspectRatio, qualityPreset);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export image"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E5E7] bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[#111111]">Export {projectName}</h2>
            <p className="mt-0.5 text-[12px] text-[#71717A] font-mono tabular-nums">
              {dims.width} × {dims.height}px · {aspectRatio} · {qualityPreset.toUpperCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4">
          <div className="mb-1.5 text-[12px] font-medium text-[#5F6368]">Format</div>
          <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#F7F7F8] p-1">
            {(['png', 'jpeg', 'webp'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormat(fmt)}
                className={`rounded-md py-1.5 text-[12px] font-medium uppercase transition-colors ${
                  format === fmt ? 'bg-white text-[#111111] shadow-sm' : 'text-[#5F6368] hover:text-[#111111]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
        </div>

        {format !== 'png' && (
          <div className="mb-5">
            <div className="mb-1.5 flex items-center justify-between text-[12px]">
              <span className="font-medium text-[#5F6368]">Quality</span>
              <span className="font-mono tabular-nums text-[#111111]">{quality}%</span>
            </div>
            <input
              type="range"
              min={40}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="studio-slider w-full"
            />
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              onExportImage(format, quality / 100);
              onClose();
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#111111] text-[13px] font-medium text-white hover:bg-[#27272A] transition-colors"
          >
            <Download className="h-4 w-4" />
            Download {format.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={() => {
              onExportProjectJson();
              onClose();
            }}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E7] bg-white text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] transition-colors"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export layered project (.json)
          </button>
        </div>
      </div>
    </div>
  );
}
