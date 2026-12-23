/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Collapsible contextual tool inspector for real manual editing tools
 * (Text with AI ideas, Crop with AI smart crop, Shape, Retouch, Marquee, Fill, Wand).
 */
'use client';

import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronRight,
  Crop,
  Italic,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ActiveSelection, StudioLayer, StudioTool } from '@/lib/types';

export interface TextIdeaOption {
  headline: string;
  styleHint: string;
}

interface ToolOptionsPanelProps {
  activeTool: StudioTool;
  hasImage: boolean;
  activeLayer: StudioLayer | undefined;
  activeSelection: ActiveSelection | null;
  brushSize: number;
  brushColor: string;
  brushStrength: number;
  dodgeMode: 'dodge' | 'burn';
  wandTolerance: number;
  cloneOriginSet: boolean;
  shapeRadius: number;
  cropAspect: 'free' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16';
  isAiWorking: boolean;
  textIdeas: TextIdeaOption[];
  onSetBrushSize: (n: number) => void;
  onSetBrushColor: (hex: string) => void;
  onSetBrushStrength: (n: number) => void;
  onSetDodgeMode: (mode: 'dodge' | 'burn') => void;
  onSetWandTolerance: (n: number) => void;
  onSetShapeRadius: (n: number) => void;
  onSetCropAspect: (ratio: 'free' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16') => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onAddTextLayer: (text?: string) => void;
  onAddShapeLayer: (kind: 'rect' | 'ellipse') => void;
  onDeleteLayer: (id: string) => void;
  onGenerateTextIdeas: (currentText: string) => void;
  onApplyTextIdea: (headline: string) => void;
  onSmartCrop: () => void;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
  onFillSelection: () => void;
  onEditSelectionWithAi: (prompt: string) => void;
  onClearSelection: () => void;
  onResetPan: () => void;
}

const TOOL_TITLES: Partial<Record<StudioTool, string>> = {
  text: 'Text Settings',
  crop: 'Crop Settings',
  'shape-rect': 'Shape Settings',
  'shape-ellipse': 'Shape Settings',
  dodge: 'Dodge & Burn',
  clone: 'Clone Stamp',
  heal: 'Spot Heal',
  eraser: 'Eraser',
  fill: 'Fill Tool',
  'magic-wand': 'Magic Wand',
  'marquee-rect': 'Selection',
  'marquee-ellipse': 'Selection',
  pan: 'View',
};

const CROP_RATIOS: Array<'free' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16'> = [
  'free',
  '16:9',
  '4:3',
  '1:1',
  '3:4',
  '9:16',
];

export default function ToolOptionsPanel({
  activeTool,
  hasImage,
  activeLayer,
  activeSelection,
  brushSize,
  brushColor,
  brushStrength,
  dodgeMode,
  wandTolerance,
  cloneOriginSet,
  shapeRadius,
  cropAspect,
  isAiWorking,
  textIdeas,
  onSetBrushSize,
  onSetBrushColor,
  onSetBrushStrength,
  onSetDodgeMode,
  onSetWandTolerance,
  onSetShapeRadius,
  onSetCropAspect,
  onUpdateLayer,
  onAddTextLayer,
  onAddShapeLayer,
  onDeleteLayer,
  onGenerateTextIdeas,
  onApplyTextIdea,
  onSmartCrop,
  onApplyCrop,
  onCancelCrop,
  onFillSelection,
  onEditSelectionWithAi,
  onClearSelection,
  onResetPan,
}: ToolOptionsPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [selPrompt, setSelPrompt] = useState('');

  const title = TOOL_TITLES[activeTool];
  if (!title) return null;

  const isTextLayer = activeLayer?.type === 'text';
  const isShapeLayer = activeLayer?.type === 'shape';

  return (
    <div
      data-testid="tool-options-panel"
      className="shrink-0 border-b border-[#E5E5E7] bg-[#FAFAFB]"
    >
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        className="flex w-full items-center justify-between px-4 py-2 text-left text-[12px] font-semibold text-[#111111] hover:bg-[#F2F2F4]"
      >
        <span>{title}</span>
        {collapsed ? (
          <ChevronRight className="h-3.5 w-3.5 text-[#5F6368]" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-[#5F6368]" />
        )}
      </button>

      {!collapsed && (
        <div className="space-y-2.5 px-4 pb-3 pt-0.5 text-[11.5px]">
          {activeTool === 'text' && (
            <>
              {isTextLayer && activeLayer ? (
                <>
                  <input
                    type="text"
                    aria-label="Text layer content"
                    value={activeLayer.textContent ?? ''}
                    onChange={(e) => onUpdateLayer(activeLayer.id, { textContent: e.target.value })}
                    placeholder="Enter headline..."
                    className="h-8 w-full rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[12px] text-[#111111] outline-none focus:border-[#111111]"
                  />

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Font family"
                      value={activeLayer.textFont ?? 'sans'}
                      onChange={(e) =>
                        onUpdateLayer(activeLayer.id, {
                          textFont: e.target.value as StudioLayer['textFont'],
                        })
                      }
                      className="h-7 flex-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11.5px] text-[#111111]"
                    >
                      <option value="sans">Sans</option>
                      <option value="serif">Serif</option>
                      <option value="display">Display</option>
                      <option value="mono">Mono</option>
                    </select>

                    <button
                      type="button"
                      aria-label="Toggle bold"
                      aria-pressed={activeLayer.textBold !== false}
                      onClick={() =>
                        onUpdateLayer(activeLayer.id, {
                          textBold: activeLayer.textBold === false,
                        })
                      }
                      className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                        activeLayer.textBold !== false
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#E5E5E7] bg-white text-[#52525B]'
                      }`}
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Toggle italic"
                      aria-pressed={Boolean(activeLayer.textItalic)}
                      onClick={() =>
                        onUpdateLayer(activeLayer.id, { textItalic: !activeLayer.textItalic })
                      }
                      className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                        activeLayer.textItalic
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#E5E5E7] bg-white text-[#52525B]'
                      }`}
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Toggle text shadow"
                      aria-pressed={Boolean(activeLayer.textShadow)}
                      onClick={() =>
                        onUpdateLayer(activeLayer.id, { textShadow: !activeLayer.textShadow })
                      }
                      className={`h-7 rounded-lg border px-1.5 text-[10.5px] font-medium ${
                        activeLayer.textShadow
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#E5E5E7] bg-white text-[#52525B]'
                      }`}
                    >
                      S
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5 rounded-lg border border-[#E5E5E7] bg-white p-0.5">
                      {(['left', 'center', 'right'] as const).map((al) => {
                        const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight;
                        const active = (activeLayer.textAlign ?? 'left') === al;
                        return (
                          <button
                            key={al}
                            type="button"
                            aria-label={`Align ${al}`}
                            onClick={() => onUpdateLayer(activeLayer.id, { textAlign: al })}
                            className={`flex h-6 w-6 items-center justify-center rounded-md ${
                              active ? 'bg-[#111111] text-white' : 'text-[#52525B] hover:bg-[#F2F2F4]'
                            }`}
                          >
                            <Icon className="h-3 w-3" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label="Text color"
                        value={activeLayer.textColor ?? '#111111'}
                        onChange={(e) => onUpdateLayer(activeLayer.id, { textColor: e.target.value })}
                        className="h-7 w-8 cursor-pointer rounded border border-[#E5E5E7] bg-white p-0.5"
                      />
                      <button
                        type="button"
                        aria-label="Delete text layer"
                        onClick={() => onDeleteLayer(activeLayer.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5E5E7] bg-white text-[#5F6368] hover:text-[#991B1B]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#5F6368]">
                      <span>Size</span>
                      <span className="font-mono tabular-nums text-[#111111]">
                        {activeLayer.textSize ?? 42}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={140}
                      value={activeLayer.textSize ?? 42}
                      onChange={(e) =>
                        onUpdateLayer(activeLayer.id, { textSize: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </>
              ) : (
                <p className="text-[11px] text-[#5F6368]">
                  Click anywhere on the canvas to drop a text layer, or click below.
                </p>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAddTextLayer()}
                  className="flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F4]"
                >
                  <Plus className="h-3 w-3" />
                  Add text
                </button>
                <button
                  type="button"
                  disabled={isAiWorking}
                  onClick={() => onGenerateTextIdeas(activeLayer?.textContent ?? '')}
                  className="flex h-7 flex-1 items-center justify-center gap-1 rounded-lg bg-[#111111] px-2 text-[11px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40"
                >
                  {isAiWorking ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  AI ideas
                </button>
              </div>

              {textIdeas.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10.5px] text-[#5F6368]">Click to apply</div>
                  {textIdeas.map((idea) => (
                    <button
                      key={idea.headline}
                      type="button"
                      onClick={() => onApplyTextIdea(idea.headline)}
                      className="flex w-full flex-col gap-0.5 rounded-lg bg-white px-2.5 py-1.5 text-left hover:bg-[#EFEFF2]"
                    >
                      <span className="font-medium leading-snug text-[#111111]">
                        {idea.headline}
                      </span>
                      <span className="text-[10px] leading-snug text-[#5F6368]">
                        {idea.styleHint}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTool === 'crop' && (
            <>
              <div className="flex flex-wrap gap-1">
                {CROP_RATIOS.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => onSetCropAspect(ratio)}
                    className={`rounded-md px-2 py-1 text-[10.5px] font-medium uppercase ${
                      cropAspect === ratio
                        ? 'bg-[#111111] text-white'
                        : 'bg-white text-[#52525B] hover:bg-[#EFEFF2]'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#5F6368]">
                {activeSelection
                  ? `Box: ${Math.round(activeSelection.box.w * 100)}% x ${Math.round(
                      activeSelection.box.h * 100
                    )}%`
                  : 'Drag on canvas to frame your crop, or use AI Smart Crop.'}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!hasImage || isAiWorking}
                  onClick={onSmartCrop}
                  className="flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F4] disabled:opacity-40"
                >
                  {isAiWorking ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  AI Smart Crop
                </button>
                <button
                  type="button"
                  disabled={!hasImage || !activeSelection}
                  onClick={onApplyCrop}
                  className="flex h-8 items-center justify-center gap-1 rounded-lg bg-[#111111] px-3 text-[11px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40"
                >
                  <Crop className="h-3 w-3" />
                  Apply
                </button>
                {activeSelection && (
                  <button
                    type="button"
                    onClick={onCancelCrop}
                    className="h-8 rounded-lg px-2 text-[11px] text-[#52525B] hover:bg-[#EFEFF2]"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </>
          )}

          {activeTool === 'dodge' && (
            <>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onSetDodgeMode('dodge')}
                  aria-pressed={dodgeMode === 'dodge'}
                  className={`h-7 flex-1 rounded-lg text-[11px] font-medium ${
                    dodgeMode === 'dodge' ? 'bg-[#111111] text-white' : 'bg-white text-[#52525B]'
                  }`}
                >
                  Dodge (Lighten)
                </button>
                <button
                  type="button"
                  onClick={() => onSetDodgeMode('burn')}
                  aria-pressed={dodgeMode === 'burn'}
                  className={`h-7 flex-1 rounded-lg text-[11px] font-medium ${
                    dodgeMode === 'burn' ? 'bg-[#111111] text-white' : 'bg-white text-[#52525B]'
                  }`}
                >
                  Burn (Darken)
                </button>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#5F6368]">
                  <span>Strength</span>
                  <span className="font-mono tabular-nums text-[#111111]">
                    {Math.round(brushStrength * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={Math.round(brushStrength * 100)}
                  onChange={(e) => onSetBrushStrength(Number(e.target.value) / 100)}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {activeTool === 'clone' && (
            <>
              <p className="text-[11px] text-[#5F6368]">
                {cloneOriginSet
                  ? 'Source locked. Drag on canvas to stamp pixels (Alt+Click to re-sample).'
                  : 'Alt+Click anywhere on the canvas first to set your sample source.'}
              </p>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#5F6368]">
                  <span>Size</span>
                  <span className="font-mono tabular-nums text-[#111111]">{brushSize}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={64}
                  value={brushSize}
                  onChange={(e) => onSetBrushSize(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {(activeTool === 'heal' || activeTool === 'eraser') && (
            <>
              <p className="text-[11px] text-[#5F6368]">
                {activeTool === 'eraser'
                  ? 'Erases base pixels directly to reveal checkerboard transparency.'
                  : 'Samples neighboring ring pixels to blend out blemishes smoothly.'}
              </p>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#5F6368]">
                  <span>Size</span>
                  <span className="font-mono tabular-nums text-[#111111]">{brushSize}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={64}
                  value={brushSize}
                  onChange={(e) => onSetBrushSize(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {(activeTool === 'fill' || activeTool === 'magic-wand') && (
            <>
              {activeTool === 'fill' && (
                <div className="flex items-center justify-between">
                  <span className="text-[#5F6368]">Fill color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      aria-label="Fill color"
                      value={brushColor}
                      onChange={(e) => onSetBrushColor(e.target.value)}
                      className="h-6 w-8 rounded border border-[#E5E5E7] bg-white p-0.5"
                    />
                    <span className="font-mono text-[11px] text-[#111111]">{brushColor}</span>
                  </div>
                </div>
              )}
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#5F6368]">
                  <span>Tolerance</span>
                  <span className="font-mono tabular-nums text-[#111111]">{wandTolerance}</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={90}
                  value={wandTolerance}
                  onChange={(e) => onSetWandTolerance(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </label>
              <p className="text-[11px] text-[#5F6368]">
                {activeTool === 'magic-wand'
                  ? 'Click any color area to select it as an editable region.'
                  : 'Click a region on the canvas to flood-fill connected pixels.'}
              </p>
            </>
          )}

          {(activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse') && (
            <>
              {activeSelection ? (
                <div className="space-y-2">
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!selPrompt.trim()) return;
                      onEditSelectionWithAi(selPrompt.trim());
                      setSelPrompt('');
                    }}
                  >
                    <input
                      type="text"
                      value={selPrompt}
                      onChange={(e) => setSelPrompt(e.target.value)}
                      placeholder="AI edit inside selection..."
                      aria-label="Edit marquee selection"
                      className="h-7 min-w-0 flex-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px]"
                    />
                    <button
                      type="submit"
                      disabled={!selPrompt.trim()}
                      className="h-7 rounded-lg bg-[#111111] px-2.5 text-[11px] font-medium text-white disabled:opacity-40"
                    >
                      Edit
                    </button>
                  </form>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onFillSelection}
                      className="h-7 flex-1 rounded-lg border border-[#E5E5E7] bg-white text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F4]"
                    >
                      Fill ({brushColor})
                    </button>
                    <button
                      type="button"
                      onClick={onClearSelection}
                      className="h-7 rounded-lg px-2.5 text-[11px] text-[#52525B] hover:bg-[#EFEFF2]"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[#5F6368]">
                  Drag on the canvas to select a region, then fill or AI-edit inside it.
                </p>
              )}
            </>
          )}

          {(activeTool === 'shape-rect' || activeTool === 'shape-ellipse') && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[#5F6368]">Fill color</span>
                <input
                  type="color"
                  aria-label="Shape fill color"
                  value={isShapeLayer ? activeLayer?.solidColor ?? brushColor : brushColor}
                  onChange={(e) => {
                    onSetBrushColor(e.target.value);
                    if (isShapeLayer && activeLayer) {
                      onUpdateLayer(activeLayer.id, { solidColor: e.target.value });
                    }
                  }}
                  className="h-6 w-8 rounded border border-[#E5E5E7] bg-white p-0.5"
                />
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#5F6368]">
                  <span>Corner radius</span>
                  <span className="font-mono tabular-nums text-[#111111]">{shapeRadius}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={48}
                  value={shapeRadius}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    onSetShapeRadius(r);
                    if (isShapeLayer && activeLayer) {
                      onUpdateLayer(activeLayer.id, { shapeRadius: r });
                    }
                  }}
                  className="studio-slider w-full"
                />
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onAddShapeLayer('rect')}
                  className="h-7 flex-1 rounded-lg bg-[#111111] text-[11px] font-medium text-white hover:bg-[#27272A]"
                >
                  + Rectangle
                </button>
                <button
                  type="button"
                  onClick={() => onAddShapeLayer('ellipse')}
                  className="h-7 flex-1 rounded-lg border border-[#E5E5E7] bg-white text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F4]"
                >
                  + Ellipse
                </button>
              </div>
            </>
          )}

          {activeTool === 'pan' && (
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#5F6368]">Drag canvas to pan view</span>
              <button
                type="button"
                onClick={onResetPan}
                className="flex h-7 items-center gap-1 rounded-lg border border-[#E5E5E7] bg-white px-2.5 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F4]"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
