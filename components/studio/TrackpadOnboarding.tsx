/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * One-time Trackpad & Keyboard Onboarding Guide.
 * Persists dismissal in localStorage (`dodo_studio_trackpad_guide_v1`) and can be
 * reopened anytime from the bottom-left Settings bar or by pressing `?`.
 */
'use client';

import React, { useEffect } from 'react';
import { Hand, Keyboard, Maximize2, Move, Scan, X, ZoomIn } from 'lucide-react';

export const TRACKPAD_GUIDE_STORAGE_KEY = 'dodo_studio_trackpad_guide_v1';

interface TrackpadOnboardingProps {
  open: boolean;
  onClose: () => void;
}

const GESTURES = [
  {
    icon: ZoomIn,
    title: 'Scroll or pinch to zoom',
    keys: 'Scroll up/down or Pinch',
    desc: 'Scroll up to zoom in, scroll down to shrink the canvas, or pinch on your trackpad anchored under the cursor (25% to 600%).',
  },
  {
    icon: Move,
    title: 'Left-click drag to move',
    keys: 'Drag or Scrollbars',
    desc: 'Hold left-click anywhere on the white or image canvas to drag and move it freely. Swipe sideways or use edge scrollbars when zoomed.',
  },
  {
    icon: Hand,
    title: 'Pan anywhere while editing',
    keys: 'Space + Drag (or H)',
    desc: 'Even with Brush or Lasso active, hold Space while dragging to reposition the canvas without marking the image.',
  },
  {
    icon: Maximize2,
    title: 'Fit or 100% view',
    keys: 'Cmd/Ctrl + 0 / 1',
    desc: 'Double-click the empty margin or press Cmd+0 to reset zoom and center the image.',
  },
  {
    icon: Scan,
    title: 'Exact hair & part masking',
    keys: 'Segments > Precision Mask',
    desc: 'Use SoM Oracle (superpixels + Decision 2), AI Matte, or Pixel-Flow for clean pixel-hugging cutouts.',
  },
  {
    icon: Keyboard,
    title: 'Quick tool keys',
    keys: '[ / ] · S · L · T · C · ?',
    desc: 'Resize brushes with [ and ], pick SoM Point (S), Lasso (L), Text (T), Crop (C), or reopen this guide with ?.',
  },
];

export default function TrackpadOnboarding({ open, onClose }: TrackpadOnboardingProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Trackpad and keyboard guide"
      data-testid="trackpad-onboarding-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#E5E5E7] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-[#111111]">
              Trackpad & Canvas Guide
            </h2>
            <p className="mt-0.5 text-[12px] text-[#5F6368]">
              Shown once. Reopen anytime from Settings at the bottom left or by pressing ?.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trackpad guide"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#5F6368] hover:bg-[#F2F2F4] hover:text-[#111111]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {GESTURES.map(({ icon: Icon, title, keys, desc }) => (
            <div
              key={title}
              className="rounded-xl border border-[#ECECEF] bg-[#FAFAFB] p-3"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-[#111111] shadow-xs border border-[#E5E5E7]">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-semibold text-[#111111]">
                    {title}
                  </div>
                  <div className="truncate font-mono text-[10px] text-[#5F6368]">
                    {keys}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-snug text-[#52525B]">{desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            data-testid="trackpad-guide-dismiss"
            className="h-8 rounded-xl bg-[#111111] px-4 text-[12px] font-medium text-white hover:bg-[#27272A]"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
