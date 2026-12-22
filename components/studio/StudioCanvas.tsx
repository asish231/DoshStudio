/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useRef, useState } from 'react';
import { ArrowUp, Eraser, Pencil, Plus, Shield, Scissors, Trash2, Upload, Square, X } from 'lucide-react';
import { blendModeToCanvasOp, buildCssFilterString } from '@/lib/blend-and-color';
import {
  buildFallbackContour,
  findPolygonLabelAnchor,
  getSegmentLabelPlacement,
  polygonToSvgPath,
  sortSegmentsForOverlay,
} from '@/lib/segmentation';
import type {
  ActiveSelection,
  AdjustmentParams,
  AspectRatio,
  NormalizedPoint,
  ReferenceImageSlot,
  StudioLayer,
  StudioSegment,
  StudioTool,
} from '@/lib/types';
import {
  IMAGE_EDIT_MODELS,
  TEXT_TO_IMAGE_MODELS,
  type ImageEditModelId,
  type TextToImageModelId,
} from '@/lib/models';
import ModelSelector from './ModelSelector';

interface StudioCanvasProps {
  originalImageUrl: string;
  currentImageUrl: string;
  layers: StudioLayer[];
  segments: StudioSegment[];
  selectedSegmentIds: string[];
  hoveredSegmentId: string | null;
  adjustments: AdjustmentParams;
  activeTool: StudioTool;
  activeSelection: ActiveSelection | null;
  compareMode: boolean;
  showGrid: boolean;
  protectIdentity: boolean;
  promptValue: string;
  isBusy: boolean;
  brushColor: string;
  brushSize: number;
  statusBanner: string | null;
  generationMode: 'text_to_image' | 'image_edit';
  textToImageModel: TextToImageModelId;
  imageEditModel: ImageEditModelId;
  onGenerationModeChange: (mode: 'text_to_image' | 'image_edit') => void;
  onTextToImageModelChange: (model: TextToImageModelId) => void;
  onImageEditModelChange: (model: ImageEditModelId) => void;
  onSelectSegment: (id: string) => void;
  onHoverSegment: (id: string | null) => void;
  onToggleProtectIdentity: () => void;
  onPromptChange: (val: string) => void;
  onSubmitPrompt: (prompt: string) => void;
  onQuickSegmentColor: (hex: string, label: string) => void;
  onQuickSegmentRemove: () => void;
  onQuickSegmentIsolate: () => void;
  onAttachReference: (file: File) => void;
  referenceSlots?: ReferenceImageSlot[];
  onRemoveReference?: (id: string) => void;
  onStopRunning?: () => void;
  onBrushStrokeComplete: (nextDataUrl: string) => void;
  onSelectionChange: (sel: ActiveSelection | null) => void;
  onSetBrushColor: (hex: string) => void;
  onSetBrushSize: (size: number) => void;
  onDismissBanner: () => void;
  onUploadImage: (file: File) => void;
  onCreateLassoSegment?: (polygon: NormalizedPoint[]) => void;
  onSubmitLassoEdit?: (segmentId: string, prompt: string) => void;
  onAutoFillLasso?: (segmentId: string) => void;
  aspectRatio: AspectRatio;
}

export default function StudioCanvas({
  originalImageUrl,
  currentImageUrl,
  layers,
  segments,
  selectedSegmentIds,
  hoveredSegmentId,
  adjustments,
  activeTool,
  activeSelection,
  compareMode,
  showGrid,
  protectIdentity,
  promptValue,
  isBusy,
  brushColor,
  brushSize,
  statusBanner,
  generationMode,
  textToImageModel,
  imageEditModel,
  onGenerationModeChange,
  onTextToImageModelChange,
  onImageEditModelChange,
  onSelectSegment,
  onHoverSegment,
  onToggleProtectIdentity,
  onPromptChange,
  onSubmitPrompt,
  onQuickSegmentColor,
  onQuickSegmentRemove,
  onQuickSegmentIsolate,
  onAttachReference,
  referenceSlots = [],
  onRemoveReference,
  onStopRunning,
  onBrushStrokeComplete,
  onSelectionChange,
  onSetBrushColor,
  onSetBrushSize,
  onDismissBanner,
  onUploadImage,
  onCreateLassoSegment,
  onSubmitLassoEdit,
  onAutoFillLasso,
  aspectRatio,
}: StudioCanvasProps) {
  const [splitPos, setSplitPos] = useState(50);
  const [isDrawing, setIsDrawing] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [lassoPoints, setLassoPoints] = useState<NormalizedPoint[]>([]);
  const [lassoEditOpen, setLassoEditOpen] = useState(false);
  const [lassoEditPrompt, setLassoEditPrompt] = useState('');
  const frameRef = useRef<HTMLDivElement>(null);
  const paintCanvasRef = useRef<HTMLCanvasElement>(null);
  const refUploadRef = useRef<HTMLInputElement>(null);
  const openImgRef = useRef<HTMLInputElement>(null);

  const hasImage = currentImageUrl.trim().length > 0;
  const aspectCss =
    aspectRatio === '16:9'
      ? '16 / 9'
      : aspectRatio === '9:16'
      ? '9 / 16'
      : aspectRatio === '4:3'
      ? '4 / 3'
      : aspectRatio === '3:4'
      ? '3 / 4'
      : aspectRatio === '3:2'
      ? '3 / 2'
      : '1 / 1';

  const filterCss = buildCssFilterString(adjustments);
  const selectedSegments = segments.filter((s) => selectedSegmentIds.includes(s.id));
  const highlightedIds = new Set([
    ...selectedSegmentIds,
    ...(hoveredSegmentId ? [hoveredSegmentId] : []),
  ]);

  const showToolBar =
    activeTool === 'brush' ||
    activeTool === 'eraser' ||
    activeTool === 'fill' ||
    activeTool === 'heal' ||
    activeTool === 'dodge' ||
    activeTool === 'clone';

  const getNormalizedCoords = (e: React.PointerEvent) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (activeTool === 'select' || activeTool === 'sam-point') return;
    const pt = getNormalizedCoords(e);

    if (activeTool === 'lasso') {
      setLassoPoints([pt]);
      return;
    }

    if (activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse' || activeTool === 'crop') {
      setDragStart(pt);
      onSelectionChange({
        type: activeTool === 'marquee-ellipse' ? 'ellipse' : 'rect',
        box: { x: pt.x, y: pt.y, w: 0.01, h: 0.01 },
        feather: 0,
        inverted: false,
      });
      return;
    }

    if (activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'heal' || activeTool === 'dodge') {
      const cvs = paintCanvasRef.current;
      if (!cvs) return;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      setIsDrawing(true);
      ctx.beginPath();
      ctx.moveTo(pt.x * cvs.width, pt.y * cvs.height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = brushSize * 2;
      ctx.strokeStyle = activeTool === 'eraser' ? '#ffffff' : activeTool === 'dodge' ? 'rgba(255,255,255,0.25)' : brushColor;
      ctx.globalCompositeOperation = activeTool === 'eraser' ? 'destination-out' : 'source-over';
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const pt = getNormalizedCoords(e);

    if (activeTool === 'lasso' && lassoPoints.length > 0) {
      const last = lassoPoints[lassoPoints.length - 1];
      const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
      if (dist >= 0.014) {
        setLassoPoints((prev) => [...prev.slice(-120), pt]);
      }
      return;
    }

    if (dragStart && (activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse' || activeTool === 'crop')) {
      const x = Math.min(dragStart.x, pt.x);
      const y = Math.min(dragStart.y, pt.y);
      const w = Math.abs(pt.x - dragStart.x);
      const h = Math.abs(pt.y - dragStart.y);
      onSelectionChange({
        type: activeTool === 'marquee-ellipse' ? 'ellipse' : 'rect',
        box: { x, y, w, h },
        feather: 0,
        inverted: false,
      });
      return;
    }

    if (isDrawing && paintCanvasRef.current) {
      const cvs = paintCanvasRef.current;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.lineTo(pt.x * cvs.width, pt.y * cvs.height);
      ctx.stroke();
    }
  };

  const handlePointerUp = async () => {
    if (activeTool === 'lasso' && lassoPoints.length > 0) {
      const pts = lassoPoints;
      setLassoPoints([]);
      if (pts.length >= 4 && onCreateLassoSegment) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        if (w >= 0.02 && h >= 0.02) {
          onCreateLassoSegment(pts);
        }
      }
      return;
    }
    if (dragStart) {
      setDragStart(null);
      return;
    }
    if (isDrawing && paintCanvasRef.current) {
      setIsDrawing(false);
      const strokeCanvas = paintCanvasRef.current;
      const ctx = strokeCanvas.getContext('2d');
      if (!ctx) return;
      // Composite brush layer onto base image
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const merged = document.createElement('canvas');
        merged.width = img.naturalWidth;
        merged.height = img.naturalHeight;
        const mctx = merged.getContext('2d');
        if (!mctx) return;
        mctx.drawImage(img, 0, 0);
        mctx.drawImage(strokeCanvas, 0, 0, merged.width, merged.height);
        ctx.clearRect(0, 0, strokeCanvas.width, strokeCanvas.height);
        onBrushStrokeComplete(merged.toDataURL('image/png'));
      };
      img.src = currentImageUrl;
    }
  };

  return (
    <main className="relative flex min-w-0 flex-1 flex-col items-center justify-center bg-[#F7F7F8] overflow-hidden">
      {/* Contextual manual tool bar */}
      {showToolBar && (
        <div className="absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[#E5E5E7] bg-white px-3.5 py-2 shadow-sm">
          <span className="text-[12px] font-semibold capitalize text-[#111111]">{activeTool}</span>
          <div className="h-4 w-px bg-[#E5E5E7]" />
          <label className="flex items-center gap-2 text-[11px] text-[#5F6368]">
            Size
            <input
              type="range"
              min={2}
              max={64}
              value={brushSize}
              onChange={(e) => onSetBrushSize(Number(e.target.value))}
              className="studio-slider w-20"
            />
            <span className="font-mono tabular-nums text-[#111111] w-6">{brushSize}</span>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-[#5F6368]">
            Color
            <input
              type="color"
              value={brushColor}
              onChange={(e) => onSetBrushColor(e.target.value)}
              className="h-6 w-7 cursor-pointer rounded border border-[#E5E5E7] bg-white p-0.5"
            />
          </label>
        </div>
      )}

      {/* Subtle feedback banner */}
      {statusBanner && (
        <div className="absolute top-3 right-4 z-30 flex max-w-sm items-center gap-2 rounded-lg border border-[#E5E5E7] bg-white px-3 py-2 text-[12px] text-[#111111] shadow-sm">
          <span className="leading-snug">{statusBanner}</span>
          <button
            type="button"
            onClick={onDismissBanner}
            aria-label="Dismiss notification"
            className="text-[#71717A] hover:text-[#111111] text-[12px] font-medium"
          >
            ×
          </button>
        </div>
      )}

      {/* Center Artboard Frame */}
      <div className="flex w-full flex-1 items-center justify-center p-6 pb-28 min-h-0">
        {!hasImage ? (
          <div
            data-testid="studio-canvas-blank"
            className="flex max-h-[calc(100vh-220px)] w-full max-w-3xl flex-col items-center justify-center rounded-lg border border-[#E5E5E7] bg-white shadow-sm"
            style={{ aspectRatio: aspectCss }}
          >
            <button
              type="button"
              onClick={() => openImgRef.current?.click()}
              className="flex h-9 items-center gap-2 rounded-lg border border-[#E5E5E7] bg-white px-4 text-[13px] font-medium text-[#111111] hover:bg-[#F7F7F8] transition-colors"
            >
              <Upload className="h-4 w-4 text-[#5F6368]" />
              Open image
            </button>
            <p className="mt-2.5 text-[12px] text-[#86868B]">
              Paste an image directly (Ctrl+V), open a file, or describe one below
            </p>
            <input
              ref={openImgRef}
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
        ) : (
        <div
          ref={frameRef}
          data-testid="studio-canvas-frame"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="relative max-h-full max-w-full overflow-hidden rounded-lg border border-[#E5E5E7] shadow-sm checkerboard-bg select-none"
          style={{
            cursor:
              activeTool === 'select'
                ? 'default'
                : activeTool === 'pan'
                ? 'grab'
                : activeTool === 'sam-point'
                ? 'crosshair'
                : 'crosshair',
          }}
        >
          {/* Base Image Layer */}
          <img
            src={currentImageUrl}
            alt="Active studio canvas"
            draggable={false}
            className="block max-h-[calc(100vh-200px)] max-w-full object-contain transition-[filter] duration-75"
            style={{ filter: filterCss }}
          />

          {/* Non-destructive extra layers (solid washes, text, shapes, isolated silhouette layers) */}
          {layers.slice(1).map((layer) => {
            if (!layer.visible) {
              return null;
            }
            const op = (layer.opacity / 100) * (layer.fillOpacity / 100);
            const blend = layer.blendMode === 'normal' ? 'normal' : blendModeToCanvasOp(layer.blendMode);

            if (layer.type === 'solid' && layer.solidColor) {
              return (
                <div
                  key={layer.id}
                  className="pointer-events-none absolute inset-0"
                  style={{
                    backgroundColor: layer.solidColor,
                    opacity: op,
                    mixBlendMode: (blend === 'source-over' ? 'normal' : blend) as React.CSSProperties['mixBlendMode'],
                  }}
                />
              );
            }

            if (layer.type === 'text' && layer.textContent) {
              return (
                <div
                  key={layer.id}
                  className="pointer-events-none absolute left-[8%] top-[12%] font-semibold tracking-tight"
                  style={{
                    color: layer.textColor ?? '#111111',
                    fontSize: `${layer.textSize ?? 36}px`,
                    opacity: op,
                  }}
                >
                  {layer.textContent}
                </div>
              );
            }

            if (layer.type === 'shape') {
              return (
                <div
                  key={layer.id}
                  className="pointer-events-none absolute left-[24%] top-[24%] h-[18%] w-[18%] rounded-md"
                  style={{
                    backgroundColor: layer.solidColor ?? '#111111',
                    opacity: op,
                    mixBlendMode: (blend === 'source-over' ? 'normal' : blend) as React.CSSProperties['mixBlendMode'],
                  }}
                />
              );
            }

            if (layer.type === 'image' && layer.imageDataUrl?.trim()) {
              return (
                <img
                  key={layer.id}
                  src={layer.imageDataUrl}
                  alt={layer.name}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  style={{
                    opacity: op,
                    mixBlendMode: (blend === 'source-over' ? 'normal' : blend) as React.CSSProperties['mixBlendMode'],
                  }}
                />
              );
            }
            return null;
          })}

          {/* Vignette overlay */}
          {adjustments.vignette > 0 && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(circle, transparent 42%, rgba(0,0,0,${(adjustments.vignette / 135).toFixed(3)}) 100%)`,
              }}
            />
          )}

          {/* Subtle analog grain texture */}
          {adjustments.grain > 0 && (
            <div
              className="pointer-events-none absolute inset-0 opacity-30"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(0,0,0,0.28) 0.7px, transparent 0.7px)',
                backgroundSize: '4px 4px',
                opacity: Math.min(0.4, adjustments.grain / 180),
              }}
            />
          )}

          {/* Live brush canvas overlay */}
          <canvas
            ref={paintCanvasRef}
            width={1024}
            height={768}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />

          {/* Before / After comparison split wipe */}
          {compareMode && originalImageUrl.trim().length > 0 && (
            <div className="pointer-events-none absolute inset-0">
              <img
                src={originalImageUrl}
                alt="Before edit"
                className="absolute inset-0 h-full w-full object-contain"
                style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
              />
              <span className="absolute left-3 top-3 rounded bg-white/95 px-2 py-0.5 text-[11px] font-medium text-[#111111] shadow-sm">
                Before
              </span>
              <span className="absolute right-3 top-3 rounded bg-white/95 px-2 py-0.5 text-[11px] font-medium text-[#111111] shadow-sm">
                After
              </span>
              <div
                className="absolute inset-y-0 w-0.5 bg-white shadow"
                style={{ left: `${splitPos}%` }}
              />
              <input
                type="range"
                aria-label="Before and after split slider"
                min={0}
                max={100}
                value={splitPos}
                onChange={(e) => setSplitPos(Number(e.target.value))}
                className="pointer-events-auto absolute inset-x-0 bottom-3 mx-auto w-48 studio-slider"
              />
            </div>
          )}

          {/* Coordinate grid overlay */}
          {showGrid && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)',
                backgroundSize: '10% 10%',
              }}
            />
          )}

          {/* Active Marquee Selection */}
          {activeSelection && (
            <div
              className={`pointer-events-none absolute border-2 border-dashed border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)] ${
                activeSelection.type === 'ellipse' ? 'rounded-full' : 'rounded-sm'
              }`}
              style={{
                left: `${activeSelection.box.x * 100}%`,
                top: `${activeSelection.box.y * 100}%`,
                width: `${activeSelection.box.w * 100}%`,
                height: `${activeSelection.box.h * 100}%`,
              }}
            />
          )}

          {/* Live Freehand Lasso Drawing Polygon Overlay */}
          {activeTool === 'lasso' && lassoPoints.length >= 2 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-30 h-full w-full"
            >
              <polygon
                points={lassoPoints.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                fill="rgba(255,255,255,0.18)"
                stroke="#111111"
                strokeWidth="0.6"
                strokeDasharray="2 1.2"
              />
              <polygon
                points={lassoPoints.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                fill="none"
                stroke="#ffffff"
                strokeWidth="0.4"
                strokeDasharray="2 1.2"
              />
            </svg>
          )}

          {/* Grok-style interactive Silhouette Polygon Masks & Floating Labels */}
          {(activeTool === 'select' || activeTool === 'sam-point') && segments.length > 0 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-20 h-full w-full"
            >
              {sortSegmentsForOverlay(segments).map((seg) => {
                if (!seg.visible || seg.isGroup) return null;
                const poly =
                  seg.polygon && seg.polygon.length >= 3
                    ? seg.polygon
                    : buildFallbackContour(seg.bbox, 14);
                const d = polygonToSvgPath(poly);
                const isHighlighted = highlightedIds.has(seg.id);
                const isSelected = selectedSegmentIds.includes(seg.id);
                return (
                  <path
                    key={seg.id}
                    d={d}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select segment ${seg.name}`}
                    onMouseEnter={() => onHoverSegment(seg.id)}
                    onMouseLeave={() => onHoverSegment(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSegment(seg.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectSegment(seg.id);
                      }
                    }}
                    vectorEffect="non-scaling-stroke"
                    className="pointer-events-auto cursor-pointer transition-all duration-100 focus:outline-none"
                    fill={
                      isSelected
                        ? 'rgba(255,255,255,0.16)'
                        : isHighlighted
                        ? 'rgba(255,255,255,0.10)'
                        : 'rgba(255,255,255,0.001)'
                    }
                    stroke={isHighlighted ? '#ffffff' : 'transparent'}
                    strokeWidth={isSelected ? 2.5 : 1.75}
                    style={
                      isHighlighted
                        ? { filter: 'drop-shadow(0 0 2px rgba(17,17,17,0.85))' }
                        : undefined
                    }
                  />
                );
              })}
            </svg>
          )}
          {(activeTool === 'select' || activeTool === 'sam-point') &&
            segments.map((seg) => {
              if (!seg.visible || seg.isGroup || !highlightedIds.has(seg.id)) return null;
              if (
                seg.isCustomLasso &&
                selectedSegments.length === 1 &&
                selectedSegments[0].id === seg.id
              ) {
                return null;
              }
              const poly =
                seg.polygon && seg.polygon.length >= 3
                  ? seg.polygon
                  : buildFallbackContour(seg.bbox, 14);
              const anchor = findPolygonLabelAnchor(poly, seg.bbox);
              const placement = getSegmentLabelPlacement(anchor);
              return (
                <span
                  key={`label_${seg.id}`}
                  className="pointer-events-none absolute z-30 whitespace-nowrap rounded-md bg-[#111111] px-2.5 py-1 text-[11px] font-medium text-white shadow-md"
                  style={placement}
                >
                  {seg.name}
                </span>
              );
            })}

          {/* Inline Floating Lasso Popup: Auto-Fill Patch OR Edit this region */}
          {selectedSegments.length === 1 &&
            selectedSegments[0].isCustomLasso &&
            (activeTool === 'select' || activeTool === 'sam-point') && (() => {
              const lassoSeg = selectedSegments[0];
              const leftPct = Math.min(64, Math.max(4, (lassoSeg.bbox.x + lassoSeg.bbox.w * 0.5) * 100 - 16));
              const topPct =
                lassoSeg.bbox.y + lassoSeg.bbox.h < 0.72
                  ? (lassoSeg.bbox.y + lassoSeg.bbox.h) * 100 + 2
                  : Math.max(6, lassoSeg.bbox.y * 100 - 14);
              return (
                <div
                  data-testid="lasso-action-popup"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute z-40 w-[268px] rounded-xl border border-[#E5E5E7] bg-white p-2 shadow-lg space-y-1.5"
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                >
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className="text-[11px] font-semibold text-[#111111] truncate">
                      {lassoSeg.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLassoEditOpen(false);
                        setLassoEditPrompt('');
                        onQuickSegmentRemove();
                      }}
                      aria-label="Delete lasso region"
                      title="Auto-fill & remove"
                      className="rounded p-0.5 text-[#71717A] hover:bg-[#FEE2E2] hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setLassoEditOpen(false);
                        if (onAutoFillLasso) onAutoFillLasso(lassoSeg.id);
                        else onQuickSegmentRemove();
                      }}
                      className="flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#E5E5E7] bg-[#F7F7F8] px-2 text-[11px] font-medium text-[#111111] hover:border-[#111111] hover:bg-white disabled:opacity-40"
                    >
                      <Eraser className="h-3 w-3 shrink-0" />
                      Auto-fill patch
                    </button>
                    <button
                      type="button"
                      onClick={() => setLassoEditOpen((v) => !v)}
                      className={`flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-medium transition-colors ${
                        lassoEditOpen
                          ? 'bg-[#111111] text-white'
                          : 'border border-[#E5E5E7] bg-white text-[#111111] hover:border-[#111111]'
                      }`}
                    >
                      <Pencil className="h-3 w-3 shrink-0" />
                      Edit area
                    </button>
                  </div>

                  {lassoEditOpen && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const p = lassoEditPrompt.trim();
                        if (!p || isBusy) return;
                        setLassoEditPrompt('');
                        setLassoEditOpen(false);
                        if (onSubmitLassoEdit) onSubmitLassoEdit(lassoSeg.id, p);
                        else onSubmitPrompt(p);
                      }}
                      className="flex items-center gap-1 pt-0.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={lassoEditPrompt}
                        onChange={(e) => setLassoEditPrompt(e.target.value)}
                        placeholder="Edit inside lasso…"
                        aria-label="Edit lasso area prompt"
                        className="h-7 min-w-0 flex-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px] text-[#111111] outline-none focus:border-[#111111]"
                      />
                      <button
                        type="submit"
                        disabled={!lassoEditPrompt.trim() || isBusy}
                        aria-label="Apply lasso edit"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111111] text-white disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                    </form>
                  )}
                </div>
              );
            })()}
        </div>
        )}
      </div>

      {/* Bottom Floating Prompt Bar (Grok Imagine style, solid crisp white) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex flex-col items-center px-4">
        {/* Selected segment quick surgical actions */}
        {selectedSegments.length > 0 && (
          <div className="pointer-events-auto mb-2 flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-[#E5E5E7] bg-white px-2.5 py-1.5 shadow-sm">
            <span className="px-1.5 text-[12px] font-semibold text-[#111111]">
              {selectedSegments.length === 1
                ? selectedSegments[0].name
                : `${selectedSegments.length} segments`}
            </span>
            <div className="h-3.5 w-px bg-[#E5E5E7]" />
            <button
              type="button"
              onClick={() => onQuickSegmentColor('#d85d87', 'Solid Pink')}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F3]"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#d85d87]" />
              Solid Pink
            </button>
            <button
              type="button"
              onClick={() => onQuickSegmentColor('#1b1b1d', 'Matte Black')}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F3]"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#1b1b1d]" />
              Matte Black
            </button>
            <button
              type="button"
              onClick={onQuickSegmentIsolate}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F3]"
            >
              <Scissors className="h-3 w-3" />
              Isolate
            </button>
            <button
              type="button"
              onClick={onQuickSegmentRemove}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-[#FEE2E2]"
            >
              <Trash2 className="h-3 w-3" />
              Remove
            </button>
          </div>
        )}

        {/* Main Prompt Input Capsule */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitPrompt(promptValue);
          }}
          className="pointer-events-auto flex w-full max-w-3xl flex-col gap-1.5 rounded-2xl border border-[#E5E5E7] bg-white px-3 py-2 shadow-md focus-within:border-[#111111]"
        >
          {/* Attached / Pasted Reference Previews directly inside prompt bar */}
          {referenceSlots.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-1 pt-0.5" data-testid="prompt-ref-previews">
              {referenceSlots
                .filter((slot) => slot.dataUrl?.trim())
                .map((slot) => (
                <div
                  key={slot.id}
                  className="relative h-12 w-12 overflow-hidden rounded-lg border border-[#E5E5E7] bg-[#F7F7F8]"
                >
                  <img
                    src={slot.dataUrl}
                    alt={slot.name}
                    className="h-full w-full object-cover"
                  />
                  {onRemoveReference && (
                    <button
                      type="button"
                      onClick={() => onRemoveReference(slot.id)}
                      aria-label={`Remove ${slot.name}`}
                      className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#111111]/85 text-white"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => refUploadRef.current?.click()}
              aria-label="Attach reference image"
              title="Attach reference image"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
            >
              <Plus className="h-4 w-4" />
            </button>
            <input
              ref={refUploadRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onAttachReference(file);
                e.target.value = '';
              }}
            />

            <input
              type="text"
              value={promptValue}
              onChange={(e) => onPromptChange(e.target.value)}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData.items ?? []);
                const imageFile = items
                  .find((item) => item.type.startsWith('image/'))
                  ?.getAsFile();
                if (imageFile) {
                  e.preventDefault();
                  onAttachReference(imageFile);
                }
              }}
              placeholder={
                generationMode === 'text_to_image'
                  ? 'Describe an image or paste a reference (Ctrl+V)…'
                  : selectedSegments.length > 0
                  ? `Describe your edit for ${selectedSegments.map((s) => s.name).join(', ')}…`
                  : 'Describe your edit or paste a reference (Ctrl+V)…'
              }
              aria-label="Edit or generate prompt"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[#111111] placeholder:text-[#86868B] outline-none"
            />

            <button
              type="button"
              onClick={onToggleProtectIdentity}
              aria-label="Toggle identity preservation"
              aria-pressed={protectIdentity}
              title={protectIdentity ? 'Identity & pose protection enabled' : 'Identity protection off'}
              className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                protectIdentity
                  ? 'bg-[#F2F2F3] text-[#111111]'
                  : 'text-[#86868B] hover:bg-[#F2F2F3]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Protect</span>
            </button>

            {isBusy && onStopRunning ? (
              <button
                type="button"
                onClick={onStopRunning}
                aria-label="Stop running task"
                title="Stop"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white hover:bg-[#27272A] transition-colors"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={isBusy || (!promptValue.trim() && referenceSlots.length === 0)}
                aria-label={generationMode === 'text_to_image' ? 'Generate image' : 'Run edit'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white hover:bg-[#27272A] disabled:opacity-30 transition-colors"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Slim Mode + Model Selector Strip */}
          <div className="flex items-center justify-between gap-2 border-t border-[#F0F0F2] pt-1.5 pl-1">
            <div className="flex items-center gap-1 rounded-lg bg-[#F2F2F3] p-0.5">
              <button
                type="button"
                onClick={() => onGenerationModeChange('text_to_image')}
                aria-pressed={generationMode === 'text_to_image'}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  generationMode === 'text_to_image'
                    ? 'bg-white text-[#111111] shadow-sm'
                    : 'text-[#5F6368] hover:text-[#111111]'
                }`}
              >
                Text-to-image
              </button>
              <button
                type="button"
                onClick={() => onGenerationModeChange('image_edit')}
                aria-pressed={generationMode === 'image_edit'}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  generationMode === 'image_edit'
                    ? 'bg-white text-[#111111] shadow-sm'
                    : 'text-[#5F6368] hover:text-[#111111]'
                }`}
              >
                Image edit
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {generationMode === 'text_to_image' ? (
                <ModelSelector
                  modeLabel="Text-to-image"
                  models={TEXT_TO_IMAGE_MODELS}
                  value={textToImageModel}
                  onChange={(id) => onTextToImageModelChange(id as TextToImageModelId)}
                />
              ) : (
                <ModelSelector
                  modeLabel="Image edit"
                  models={IMAGE_EDIT_MODELS}
                  value={imageEditModel}
                  onChange={(id) => onImageEditModelChange(id as ImageEditModelId)}
                />
              )}
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
