'use client';

import React, { useState } from 'react';
import {
  Download,
  Trash2,
  ChevronUp,
  ChevronDown,
  Shield,
  ShieldOff,
  Scissors,
  Eraser,
  SunMedium,
  Crop,
  Share2,
  Undo2,
  Redo2,
  Columns2,
  Copy,
  Check,
  Scan,
  ListChecks,
  Layers,
} from 'lucide-react';
import type { AspectRatio, SegmentEngineMode, StudioSegment } from '@/lib/types';

interface SegmentsPanelProps {
  segments: StudioSegment[];
  selectedIds: string[];
  hoveredId: string | null;
  multiSelectMode: boolean;
  isSegmenting: boolean;
  hasImage: boolean;
  aspectRatio: AspectRatio;
  canUndo: boolean;
  canRedo: boolean;
  compareMode: boolean;
  onToggleMultiSelect: () => void;
  onSelectSegment: (id: string, additive?: boolean) => void;
  onHoverSegment: (id: string | null) => void;
  onToggleProtect: (id: string) => void;
  onIsolateSegment: (id: string) => void;
  onRemoveSegment: (id: string) => void;
  onDownloadSegment: (id: string) => void;
  onDownloadAll: () => void;
  onAutoSegment: () => void;
  onAutoLayerAndFill: () => void;
  onRemoveBackground: () => void;
  onQuickRelight: () => void;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  onOpenExport: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleCompare: () => void;
  onDuplicateBase: () => void;
  onQuickSegmentEdit?: (segmentId: string, prompt: string) => void;
  onRevertSegmentCommit?: (segmentId: string, commitId: string) => void;
  onRunNeuralSam?: () => void;
  onPrecisionMaskSegment?: (segmentId: string) => void;
  onMaskWholePerson?: () => void;
  segmentEngine?: SegmentEngineMode;
  isSamLoading?: boolean;
  samStatus?: string | null;
}

export default function SegmentsPanel({
  segments,
  selectedIds,
  hoveredId,
  multiSelectMode,
  isSegmenting,
  hasImage,
  aspectRatio,
  canUndo,
  canRedo,
  compareMode,
  onToggleMultiSelect,
  onSelectSegment,
  onHoverSegment,
  onToggleProtect,
  onIsolateSegment,
  onRemoveSegment,
  onDownloadSegment,
  onDownloadAll,
  onAutoSegment,
  onAutoLayerAndFill,
  onRemoveBackground,
  onQuickRelight,
  onAspectRatioChange,
  onOpenExport,
  onUndo,
  onRedo,
  onToggleCompare,
  onDuplicateBase,
  onQuickSegmentEdit,
  onRevertSegmentCommit,
  onRunNeuralSam,
  onPrecisionMaskSegment,
  onMaskWholePerson,
  segmentEngine = 'fal-matte',
  isSamLoading = false,
  samStatus = null,
}: SegmentsPanelProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [segEditDraft, setSegEditDraft] = useState('');
  const [historyOpen, setHistoryOpen] = useState(true);
  const activeSeg =
    selectedIds.length === 1 ? segments.find((s) => s.id === selectedIds[0]) : undefined;

  const topLevel = segments.filter((s) => !s.parentId);
  const childrenByParent = new Map<string, StudioSegment[]>();
  for (const seg of segments) {
    if (seg.parentId) {
      const list = childrenByParent.get(seg.parentId) ?? [];
      list.push(seg);
      childrenByParent.set(seg.parentId, list);
    }
  }

  const toggleGroup = (id: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderRow = (seg: StudioSegment, isChild = false) => {
    const isSelected = selectedIds.includes(seg.id);
    const isHovered = hoveredId === seg.id;
    const children = childrenByParent.get(seg.id) ?? [];
    const isExpanded = !collapsedGroups[seg.id];

    return (
      <div key={seg.id}>
        <div
          onMouseEnter={() => onHoverSegment(seg.id)}
          onMouseLeave={() => onHoverSegment(null)}
          className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors ${
            isChild ? 'ml-6' : ''
          } ${
            isSelected
              ? 'bg-[#F0F0F2] ring-1 ring-[#111111]/15'
              : isHovered
              ? 'bg-[#F7F7F8]'
              : 'hover:bg-[#F7F7F8]'
          }`}
        >
          {multiSelectMode && (
            <button
              type="button"
              onClick={() => onSelectSegment(seg.id, true)}
              aria-label={`Select ${seg.name}`}
              aria-pressed={isSelected}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isSelected ? 'border-[#111111] bg-[#111111] text-white' : 'border-[#A1A1AA] bg-white'
              }`}
            >
              {isSelected && <Check className="h-2.5 w-2.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectSegment(seg.id, multiSelectMode)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E5E5E7] bg-[#F2F2F3] p-0.5">
              {seg.thumbnailDataUrl?.trim() ? (
                <img
                  src={seg.thumbnailDataUrl}
                  alt=""
                  className="h-full w-full object-contain"
                />
              ) : (
                <div
                  className="h-full w-full rounded-sm"
                  style={{ backgroundColor: seg.dominantColor ?? '#d4d4d8' }}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-medium text-[#111111]">
                  {seg.name}
                </span>
                {seg.removed && (
                  <span className="text-[11px] text-[#71717A]">(removed)</span>
                )}
              </div>
              {seg.appliedTint && (
                <div className="text-[11px] text-[#71717A] font-mono">
                  {seg.appliedTint.color}
                </div>
              )}
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleProtect(seg.id)}
              aria-label={seg.protected ? `Unprotect ${seg.name}` : `Protect ${seg.name}`}
              title={seg.protected ? 'Identity protected' : 'Click to protect region'}
              className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                seg.protected
                  ? 'text-[#111111] bg-[#E5E5E7]/70'
                  : 'opacity-0 group-hover:opacity-100 text-[#71717A] hover:text-[#111111] hover:bg-[#E5E5E7]'
              }`}
            >
              {seg.protected ? <Shield className="h-3.5 w-3.5" /> : <ShieldOff className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => onIsolateSegment(seg.id)}
              aria-label={`Isolate ${seg.name} to layer`}
              title="Isolate to layer"
              className="hidden group-hover:flex h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:text-[#111111] hover:bg-[#E5E5E7]"
            >
              <Scissors className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDownloadSegment(seg.id)}
              aria-label={`Download ${seg.name}`}
              title="Download segment"
              className={`${isSelected ? 'flex' : 'hidden group-hover:flex'} h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:text-[#111111] hover:bg-[#E5E5E7]`}
            >
              <Download className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onRemoveSegment(seg.id)}
              aria-label={`Remove ${seg.name}`}
              title="Remove segment"
              className={`${isSelected ? 'flex' : 'hidden group-hover:flex'} h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:text-[#DC2626] hover:bg-[#FEE2E2]`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>

            {seg.isGroup && children.length > 0 && (
              <button
                type="button"
                onClick={() => toggleGroup(seg.id)}
                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${seg.name}`}
                aria-expanded={isExpanded}
                className="flex h-6 w-6 items-center justify-center rounded-md text-[#5F6368] hover:bg-[#E5E5E7] hover:text-[#111111]"
              >
                {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        </div>

        {seg.isGroup && isExpanded && children.length > 0 && (
          <div className="mt-0.5 space-y-0.5">
            {children.map((child) => renderRow(child, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header matching Grok screenshot */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold text-[#111111]">Segments</h2>
          <span className="text-[12px] text-[#71717A] font-mono tabular-nums">
            {segments.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleMultiSelect}
            aria-label="Toggle multi-select segments"
            aria-pressed={multiSelectMode}
            title="Multi-select"
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              multiSelectMode ? 'bg-[#111111] text-white' : 'text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onAutoSegment}
            disabled={!hasImage || isSegmenting}
            title="Auto-segment image with vision model"
            className="flex h-7 items-center gap-1 rounded-md border border-[#E5E5E7] bg-white px-2 text-[11px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 whitespace-nowrap"
          >
            <Scan className="h-3 w-3" />
            {isSegmenting ? 'Scanning…' : 'Scan'}
          </button>
          <button
            type="button"
            onClick={onDownloadAll}
            disabled={!hasImage || segments.length === 0}
            className="flex h-7 items-center gap-1 rounded-md bg-[#F2F2F3] px-2 text-[11px] font-medium text-[#111111] hover:bg-[#E5E5E7] disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="h-3 w-3" />
            All
          </button>
        </div>
      </div>

      {/* Selected Segment Quick AI Edit & Per-Segment Git History */}
      {activeSeg && (
        <div
          data-testid="selected-segment-card"
          className="mx-3 mb-2 space-y-2 rounded-xl border border-[#E5E5E7] bg-[#FAFAFB] p-2.5 text-[11.5px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-[#111111]">
              Editing: {activeSeg.name}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {onPrecisionMaskSegment && (
                <button
                  type="button"
                  data-testid="precision-mask-selected-btn"
                  disabled={isSamLoading}
                  title={
                    segmentEngine === 'decision-som'
                      ? 'Re-mask selected part with 3× zoomed SoM Oracle'
                      : segmentEngine === 'pixel-flow'
                      ? 'Refine with local Pixel-Flow ink tracker'
                      : 'Re-mask selected part with AI Binary Matte'
                  }
                  onClick={() => onPrecisionMaskSegment(activeSeg.id)}
                  className="rounded-md bg-[#111111] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40"
                >
                  {activeSeg.maskEngine === 'fal-matte' || activeSeg.maskEngine === 'decision-som'
                    ? 'Re-mask'
                    : 'Mask'}
                </button>
              )}
              <span className="text-[10px] text-[#5F6368]">
                {activeSeg.editHistory?.length ?? 0} commits
              </span>
            </div>
          </div>

          {onQuickSegmentEdit && (
            <form
              className="flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const val = segEditDraft.trim();
                if (!val) return;
                onQuickSegmentEdit(activeSeg.id, val);
                setSegEditDraft('');
              }}
            >
              <input
                type="text"
                value={segEditDraft}
                onChange={(e) => setSegEditDraft(e.target.value)}
                placeholder={`Edit ${activeSeg.name} (e.g. white)...`}
                aria-label={`Edit ${activeSeg.name} prompt`}
                className="h-7 min-w-0 flex-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11.5px] text-[#111111] outline-none focus:border-[#111111]"
              />
              <button
                type="submit"
                disabled={!segEditDraft.trim()}
                className="h-7 rounded-lg bg-[#111111] px-2.5 text-[11px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40"
              >
                Apply
              </button>
            </form>
          )}

          {activeSeg.editHistory && activeSeg.editHistory.length > 0 && (
            <div className="border-t border-[#E5E5E7] pt-1.5">
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className="flex w-full items-center justify-between text-[10.5px] font-medium text-[#52525B]"
              >
                <span>Segment history ({activeSeg.editHistory.length})</span>
                <span>{historyOpen ? 'Hide' : 'Show'}</span>
              </button>
              {historyOpen && (
                <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto">
                  {[...activeSeg.editHistory].reverse().map((commit, revIdx) => (
                    <div
                      key={commit.id}
                      className="flex items-center justify-between gap-1.5 rounded-lg bg-white px-2 py-1 text-[10.5px]"
                    >
                      <span className="truncate text-[#111111]">{commit.label}</span>
                      {onRevertSegmentCommit && revIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => onRevertSegmentCommit(activeSeg.id, commit.id)}
                          className="shrink-0 rounded bg-[#F2F2F4] px-1.5 py-0.5 font-medium text-[#111111] hover:bg-[#111111] hover:text-white"
                        >
                          Revert
                        </button>
                      )}
                      {revIdx === 0 && (
                        <span className="shrink-0 text-[9.5px] text-[#5F6368]">HEAD</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Scrollable Segments list */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-0.5">
        {topLevel.length === 0 ? (
          <div className="px-2 py-8 text-center">
            <p className="text-[12px] text-[#71717A]">No segments extracted yet.</p>
            <button
              type="button"
              onClick={onAutoSegment}
              disabled={!hasImage}
              className="mt-2 rounded-lg bg-[#111111] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40"
            >
              Auto-Segment
            </button>
          </div>
        ) : (
          topLevel.map((seg) => renderRow(seg))
        )}
      </div>

      {/* Bottom stacked action buttons matching Grok Imagine right rail */}
      <div className="border-t border-[#E5E5E7] bg-white px-3 pt-3 pb-2 space-y-2">
        {onRunNeuralSam && (
          <button
            type="button"
            data-testid="run-neural-sam-btn"
            onClick={onRunNeuralSam}
            disabled={
              !hasImage ||
              isSamLoading ||
              (segmentEngine !== 'decision-som' && segments.length === 0)
            }
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#111111] px-2 text-[12px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40 transition-colors"
          >
            <Scan className="h-3.5 w-3.5" />
            <span className="truncate">
              {isSamLoading
                ? samStatus || 'Masking...'
                : segmentEngine === 'fal-matte'
                ? 'AI Matte Loop (Crop + Verify)'
                : segmentEngine === 'pixel-flow'
                ? 'Refine (Pixel-Flow)'
                : selectedIds.length === 1
                ? 'Mask Selected (SoM Oracle)'
                : 'Segment Scene (SoM Oracle)'}
            </span>
          </button>
        )}

        {onMaskWholePerson && (
          <button
            type="button"
            data-testid="mask-whole-person-btn"
            onClick={onMaskWholePerson}
            disabled={!hasImage || isSamLoading}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors"
          >
            <Shield className="h-3.5 w-3.5 text-[#5F6368]" />
            Mask Whole Person (Keep Head + BG)
          </button>
        )}

        <button
          type="button"
          onClick={onAutoLayerAndFill}
          disabled={!hasImage || segments.length === 0}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E7] bg-white text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors"
        >
          <Layers className="h-3.5 w-3.5 text-[#5F6368]" />
          Create Layers & Fill BG
        </button>

        <button
          type="button"
          onClick={onRemoveBackground}
          disabled={!hasImage}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E7] bg-white text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors"
        >
          <Eraser className="h-3.5 w-3.5 text-[#5F6368]" />
          Remove Background
        </button>

        <button
          type="button"
          onClick={onQuickRelight}
          disabled={!hasImage}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E5E5E7] bg-white text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8] disabled:opacity-40 transition-colors"
        >
          <SunMedium className="h-3.5 w-3.5 text-[#5F6368]" />
          Relight (Preserve Face)
        </button>

        <div className="flex h-9 w-full items-center justify-between rounded-lg border border-[#E5E5E7] bg-white px-3">
          <span className="flex items-center gap-2 text-[12px] font-medium text-[#111111]">
            <Crop className="h-3.5 w-3.5 text-[#5F6368]" />
            Aspect Ratio
          </span>
          <select
            aria-label="Panel aspect ratio"
            value={aspectRatio}
            onChange={(e) => onAspectRatioChange(e.target.value as AspectRatio)}
            className="bg-transparent text-[12px] font-medium text-[#111111] outline-none cursor-pointer"
          >
            {(['16:9', '1:1', '4:3', '3:2', '3:4', '9:16'] as AspectRatio[]).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasImage}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#111111] text-[12px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40 transition-colors"
        >
          <Share2 className="h-3.5 w-3.5" />
          Export
        </button>

        <div className="flex items-center justify-between px-1 pt-1 text-[#5F6368]">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo edit"
            className="rounded-md p-1.5 hover:bg-[#F2F2F3] hover:text-[#111111] disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo edit"
            className="rounded-md p-1.5 hover:bg-[#F2F2F3] hover:text-[#111111] disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleCompare}
            disabled={!hasImage}
            aria-label="Compare before and after"
            className={`rounded-md p-1.5 disabled:opacity-30 ${compareMode ? 'bg-[#111111] text-white' : 'hover:bg-[#F2F2F3] hover:text-[#111111]'}`}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDuplicateBase}
            aria-label="Duplicate canvas layer"
            className="rounded-md p-1.5 hover:bg-[#F2F2F3] hover:text-[#111111]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenExport}
            disabled={!hasImage}
            aria-label="Download image"
            className="rounded-md p-1.5 hover:bg-[#F2F2F3] hover:text-[#111111] disabled:opacity-30"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
