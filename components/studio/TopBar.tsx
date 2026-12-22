/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Columns2,
  Grid3x3,
  Upload,
  ChevronDown,
  ImagePlus,
  Download,
  Trash2,
  Check,
  FilePlus2,
} from 'lucide-react';
import type { AspectRatio, QualityPreset, ReferenceImageSlot, StudioProject } from '@/lib/types';

interface TopBarProps {
  projects: StudioProject[];
  activeProject: StudioProject;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onUploadImage: (file: File) => void;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  qualityPreset: QualityPreset;
  onQualityChange: (preset: QualityPreset) => void;
  referenceSlots: ReferenceImageSlot[];
  onAddReference: (file: File) => void;
  onRemoveReference: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  compareMode: boolean;
  onToggleCompare: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  hasImage: boolean;
  onOpenExport: () => void;
}

const RATIOS: AspectRatio[] = ['16:9', '1:1', '4:3', '3:2', '3:4', '9:16'];
const QUALITIES: Array<{ value: QualityPreset; label: string }> = [
  { value: 'draft', label: 'Draft' },
  { value: 'standard', label: 'Standard' },
  { value: 'high', label: 'High' },
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' },
];

export default function TopBar({
  projects,
  activeProject,
  onSelectProject,
  onNewProject,
  onUploadImage,
  aspectRatio,
  onAspectRatioChange,
  qualityPreset,
  onQualityChange,
  referenceSlots,
  onAddReference,
  onRemoveReference,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  compareMode,
  onToggleCompare,
  showGrid,
  onToggleGrid,
  hasImage,
  onOpenExport,
}: TopBarProps) {
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [refsOpen, setRefsOpen] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  return (
    <header className="relative z-40 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[#E5E5E7] bg-white px-3 xl:gap-4 xl:px-4">
      {/* Zone 1: Brand + Local Project Switcher */}
      <div className="flex items-center gap-3 shrink-0">
        <span className="text-[15px] font-semibold tracking-tight text-[#111111] whitespace-nowrap shrink-0">
          Dodo studio
        </span>

        <div className="h-4 w-px bg-[#E5E5E7]" aria-hidden="true" />

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setProjectsOpen((v) => !v);
              setRefsOpen(false);
            }}
            aria-expanded={projectsOpen}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[#111111] hover:bg-[#F2F2F3] transition-colors whitespace-nowrap shrink-0"
          >
            <span className="max-w-[140px] truncate">{activeProject.name}</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#71717A]" />
          </button>

          {projectsOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-60 rounded-xl border border-[#E5E5E7] bg-white p-1.5 shadow-lg">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[#71717A]">
                Local projects
              </div>
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectProject(p.id);
                    setProjectsOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] text-[#111111] hover:bg-[#F2F2F3]"
                >
                  <span className="truncate">{p.name}</span>
                  {p.id === activeProject.id && <Check className="h-3.5 w-3.5 text-[#111111]" />}
                </button>
              ))}
              <div className="my-1 h-px bg-[#E5E5E7]" />
              <button
                type="button"
                onClick={() => {
                  setProjectsOpen(false);
                  onNewProject();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-[#111111] hover:bg-[#F2F2F3]"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                New blank project
              </button>
              <button
                type="button"
                onClick={() => {
                  setProjectsOpen(false);
                  uploadRef.current?.click();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-[#111111] hover:bg-[#F2F2F3]"
              >
                <Upload className="h-3.5 w-3.5" />
                Open local image
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onNewProject}
          aria-label="New blank project"
          title="New blank project (Ctrl+N)"
          className="flex h-8 items-center gap-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] transition-colors whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-[#5F6368]" />
          <span className="hidden xl:inline">New</span>
        </button>

        <input
          ref={uploadRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadImage(file);
            e.target.value = '';
          }}
        />
      </div>

      {/* Zone 2: Aspect Ratio, Quality Preset, Reference Slots */}
      <div className="hidden md:flex items-center gap-2 shrink-0">
        <label className="sr-only" htmlFor="studio-aspect-select">
          Aspect ratio
        </label>
        <select
          id="studio-aspect-select"
          value={aspectRatio}
          onChange={(e) => onAspectRatioChange(e.target.value as AspectRatio)}
          className="h-8 rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] font-medium text-[#111111] outline-none hover:border-[#D1D1D6] focus:border-[#111111]"
        >
          {RATIOS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="studio-quality-select">
          Quality preset
        </label>
        <select
          id="studio-quality-select"
          value={qualityPreset}
          onChange={(e) => onQualityChange(e.target.value as QualityPreset)}
          className="h-8 rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] font-medium text-[#111111] outline-none hover:border-[#D1D1D6] focus:border-[#111111]"
        >
          {QUALITIES.map((q) => (
            <option key={q.value} value={q.value}>
              {q.label}
            </option>
          ))}
        </select>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setRefsOpen((v) => !v);
              setProjectsOpen(false);
            }}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] whitespace-nowrap shrink-0"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#5F6368]" />
            <span>Refs</span>
            <span className="tabular-nums text-[#71717A]">{referenceSlots.length}/4</span>
          </button>

          {refsOpen && (
            <div className="absolute left-1/2 top-full mt-1.5 w-72 -translate-x-1/2 rounded-xl border border-[#E5E5E7] bg-white p-3 shadow-lg">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#111111]">Reference slots</span>
                <button
                  type="button"
                  disabled={referenceSlots.length >= 4}
                  onClick={() => refInputRef.current?.click()}
                  className="text-[12px] font-medium text-[#111111] underline underline-offset-2 disabled:opacity-40"
                >
                  Add image
                </button>
              </div>
              {referenceSlots.length === 0 ? (
                <p className="py-4 text-center text-[12px] text-[#71717A]">
                  Attach up to 4 reference images to guide edits with @1–@4.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {referenceSlots.map((slot, idx) => (
                    <div
                      key={slot.id}
                      className="group relative overflow-hidden rounded-lg border border-[#E5E5E7] bg-[#F7F7F8]"
                    >
                      {slot.dataUrl?.trim() ? (
                        <img
                          src={slot.dataUrl}
                          alt={slot.name}
                          referrerPolicy="no-referrer"
                          className="h-20 w-full object-cover"
                        />
                      ) : null}
                      <div className="flex items-center justify-between px-2 py-1 text-[11px] text-[#111111]">
                        <span className="font-mono">@{idx + 1}</span>
                        <button
                          type="button"
                          aria-label={`Remove reference ${slot.name}`}
                          onClick={() => onRemoveReference(slot.id)}
                          className="text-[#71717A] hover:text-[#111111]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <input
                ref={refInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onAddReference(file);
                  e.target.value = '';
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Zone 3: Undo/Redo, Compare, Grid, Primary Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#111111] hover:bg-[#F2F2F3] disabled:opacity-30 transition-colors"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z / Ctrl+Y)"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#111111] hover:bg-[#F2F2F3] disabled:opacity-30 transition-colors"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-4 w-px bg-[#E5E5E7]" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleCompare}
          disabled={!hasImage}
          aria-label="Toggle before and after compare"
          aria-pressed={compareMode}
          title="Compare before / after"
          className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${
            compareMode ? 'bg-[#111111] text-white' : 'text-[#111111] hover:bg-[#F2F2F3]'
          }`}
        >
          <Columns2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToggleGrid}
          aria-label="Toggle coordinate grid"
          aria-pressed={showGrid}
          title="Coordinate grid"
          className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
            showGrid ? 'bg-[#111111] text-white' : 'text-[#111111] hover:bg-[#F2F2F3]'
          }`}
        >
          <Grid3x3 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasImage}
          className="ml-1 flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 xl:px-3.5"
        >
          <Download className="h-3.5 w-3.5 text-[#5F6368]" />
          Export
        </button>
      </div>
    </header>
  );
}
