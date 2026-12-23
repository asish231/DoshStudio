/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  PanelRight,
  Pencil,
} from 'lucide-react';
import type { AspectRatio, QualityPreset, ReferenceImageSlot, StudioProject } from '@/lib/types';
import { ClayBrandMark } from './ClayIcon';

interface TopBarProps {
  projects: StudioProject[];
  activeProject: StudioProject;
  onSelectProject: (id: string) => void;
  onNewProject: () => void;
  onDeleteProject?: (id: string) => void;
  onRenameProject?: (id: string, name: string) => void;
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
  onToggleInspector?: () => void;
  inspectorOpen?: boolean;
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
  onDeleteProject,
  onRenameProject,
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
  onToggleInspector,
  inspectorOpen,
}: TopBarProps) {
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [refsOpen, setRefsOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const projectsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!projectsOpen && !refsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProjectsOpen(false);
        setRefsOpen(false);
        setConfirmDeleteId(null);
        setRenamingId(null);
      }
    };
    const onOutside = (e: MouseEvent) => {
      if (projectsOpen && projectsRef.current && !projectsRef.current.contains(e.target as Node)) {
        setProjectsOpen(false);
        setConfirmDeleteId(null);
        setRenamingId(null);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [projectsOpen, refsOpen]);

  return (
    <header className="relative z-40 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[#E5E5E7] bg-white px-3 xl:gap-4 xl:px-4">
      {/* Zone 1: Brand + Local Project Switcher */}
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5 shrink">
        <div className="flex items-center gap-2 shrink-0">
          <ClayBrandMark className="h-6 w-6" />
          <span className="hidden min-[420px]:inline text-[14.5px] font-semibold tracking-tight text-[#111111] whitespace-nowrap shrink-0">
            Dodo studio
          </span>
        </div>

        <div className="hidden min-[420px]:block h-4 w-px bg-[#E5E5E7]" aria-hidden="true" />

        <div ref={projectsRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setProjectsOpen((v) => !v);
              setRefsOpen(false);
              setConfirmDeleteId(null);
              setRenamingId(null);
            }}
            aria-expanded={projectsOpen}
            data-testid="project-switcher-btn"
            className="flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-[13px] font-medium text-[#111111] hover:bg-[#F2F2F3] transition-colors whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-2.5"
          >
            <span className="max-w-[96px] truncate sm:max-w-[140px]">{activeProject.name}</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#52525B]" />
          </button>

          {projectsOpen && (
            <div
              data-testid="project-switcher-menu"
              className="absolute left-0 top-full mt-1.5 w-72 rounded-2xl border border-[#ECECEF] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.1)]"
            >
              <div className="px-2.5 py-1 text-[11px] font-medium text-[#5F6368]">
                Local projects ({projects.length})
              </div>
              <div className="max-h-60 space-y-0.5 overflow-y-auto">
                {projects.map((p) => {
                  const isActive = p.id === activeProject.id;
                  const isConfirming = confirmDeleteId === p.id;
                  const isRenaming = renamingId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 ${
                        isActive ? 'bg-[#F5F5F7]' : 'hover:bg-[#F7F7F8]'
                      }`}
                    >
                      {isRenaming ? (
                        <form
                          className="flex flex-1 items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameDraft.trim() && onRenameProject) {
                              onRenameProject(p.id, renameDraft.trim());
                            }
                            setRenamingId(null);
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            aria-label="Project name"
                            className="h-7 min-w-0 flex-1 rounded-lg border border-[#D1D1D6] bg-white px-2 text-[12px] text-[#111111]"
                          />
                          <button
                            type="submit"
                            className="rounded-md bg-[#111111] px-2 py-1 text-[10.5px] font-medium text-white"
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectProject(p.id);
                              setProjectsOpen(false);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12.5px] text-[#111111]"
                          >
                            {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-[#111111]" />}
                            <span className="truncate">{p.name}</span>
                          </button>

                          {isConfirming ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                data-testid={`confirm-delete-project-${p.id}`}
                                onClick={() => {
                                  onDeleteProject?.(p.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded-md bg-[#991B1B] px-1.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#7F1D1D]"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-md px-1.5 py-0.5 text-[10.5px] text-[#52525B] hover:bg-[#E5E5E7]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                              {onRenameProject && (
                                <button
                                  type="button"
                                  aria-label={`Rename ${p.name}`}
                                  onClick={() => {
                                    setRenamingId(p.id);
                                    setRenameDraft(p.name);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-[#5F6368] hover:bg-[#E5E5E7] hover:text-[#111111]"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                              {onDeleteProject && (
                                <button
                                  type="button"
                                  aria-label={`Delete ${p.name}`}
                                  data-testid={`delete-project-${p.id}`}
                                  onClick={() => {
                                    setConfirmDeleteId(p.id);
                                    setRenamingId(null);
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded-md text-[#5F6368] hover:bg-[#FEE2E2] hover:text-[#991B1B]"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="my-1.5 h-px bg-[#EFEFF2]" />
              <button
                type="button"
                onClick={() => {
                  setProjectsOpen(false);
                  onNewProject();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[#111111] hover:bg-[#F5F5F7]"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[#52525B]" />
                New blank project
              </button>
              <button
                type="button"
                onClick={() => {
                  setProjectsOpen(false);
                  uploadRef.current?.click();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[#111111] hover:bg-[#F5F5F7]"
              >
                <Upload className="h-3.5 w-3.5 text-[#52525B]" />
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
          className="flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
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

      {/* Zone 2: Borderless inline Aspect Ratio, Quality Preset, Reference Slots */}
      <div className="hidden md:flex items-center gap-1 rounded-full bg-[#F5F5F7]/75 px-1.5 py-0.5 shrink-0">
        <label className="sr-only" htmlFor="studio-aspect-select">
          Aspect ratio
        </label>
        <select
          id="studio-aspect-select"
          value={aspectRatio}
          onChange={(e) => onAspectRatioChange(e.target.value as AspectRatio)}
          className="h-7 cursor-pointer rounded-full bg-transparent px-2 text-[12px] font-medium text-[#111111] outline-none hover:bg-white/80 focus:bg-white"
        >
          {RATIOS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <div className="h-3.5 w-px bg-[#D4D4D8]/80" aria-hidden="true" />

        <label className="sr-only" htmlFor="studio-quality-select">
          Quality preset
        </label>
        <select
          id="studio-quality-select"
          value={qualityPreset}
          onChange={(e) => onQualityChange(e.target.value as QualityPreset)}
          className="h-7 cursor-pointer rounded-full bg-transparent px-2 text-[12px] font-medium text-[#111111] outline-none hover:bg-white/80 focus:bg-white"
        >
          {QUALITIES.map((q) => (
            <option key={q.value} value={q.value}>
              {q.label}
            </option>
          ))}
        </select>

        <div className="h-3.5 w-px bg-[#D4D4D8]/80" aria-hidden="true" />

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setRefsOpen((v) => !v);
              setProjectsOpen(false);
            }}
            className="flex h-7 items-center gap-1.5 rounded-full bg-transparent px-2.5 text-[12px] font-medium text-[#111111] transition-colors hover:bg-white/80 whitespace-nowrap shrink-0"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#52525B]" />
            <span>Refs</span>
            <span className="tabular-nums text-[#5F6368]">{referenceSlots.length}/4</span>
          </button>

          {refsOpen && (
            <div className="absolute left-1/2 top-full mt-2 w-72 -translate-x-1/2 rounded-2xl border border-[#ECECEF] bg-white p-3 shadow-[0_12px_32px_rgba(0,0,0,0.1)]">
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
                <p className="py-4 text-center text-[12px] text-[#5F6368]">
                  Attach up to 4 reference images to guide edits with @1 to @4.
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
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg text-[#111111] hover:bg-[#F2F2F3] disabled:opacity-30 transition-colors"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z / Ctrl+Y)"
          className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg text-[#111111] hover:bg-[#F2F2F3] disabled:opacity-30 transition-colors"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <div className="mx-1 hidden sm:block h-4 w-px bg-[#E5E5E7]" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleCompare}
          disabled={!hasImage}
          aria-label="Toggle before and after compare"
          aria-pressed={compareMode}
          title="Compare before / after"
          className={`hidden sm:flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${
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
          className={`hidden sm:flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
            showGrid ? 'bg-[#111111] text-white' : 'text-[#111111] hover:bg-[#F2F2F3]'
          }`}
        >
          <Grid3x3 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasImage}
          aria-label="Export image"
          className="ml-0.5 flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 sm:ml-1 xl:px-3.5"
        >
          <Download className="h-3.5 w-3.5 text-[#52525B]" />
          <span className="hidden sm:inline">Export</span>
        </button>

        {onToggleInspector && (
          <button
            type="button"
            onClick={onToggleInspector}
            aria-label={inspectorOpen ? 'Close studio panel' : 'Open studio panel'}
            aria-pressed={Boolean(inspectorOpen)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E5E7] md:hidden ${
              inspectorOpen ? 'clay-tile-active' : 'bg-white text-[#111111] hover:bg-[#F7F7F8]'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </header>
  );
}
