/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Eraser, Pencil, Plus, Shield, Scissors, Trash2, Upload, Square, X } from 'lucide-react';
import { blendModeToCanvasOp, buildCssFilterString } from '@/lib/blend-and-color';
import { buildLayerFilterCss, hexToRgba } from '@/lib/canvas-ops';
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
  MaskDisplayMode,
  NormalizedBox,
  NormalizedPoint,
  ReferenceImageSlot,
  ScrollBehaviorMode,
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
import type { ImageGenAvailability } from '@/lib/llm-providers';
import ModelSelector from './ModelSelector';
import Relief3DStage from './Relief3DStage';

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
  imageGenAvailability?: ImageGenAvailability | null;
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
  brushStrength?: number;
  dodgeMode?: 'dodge' | 'burn';
  cloneOrigin?: NormalizedPoint | null;
  panOffset?: { x: number; y: number };
  zoom?: number;
  scrollBehavior?: ScrollBehaviorMode;
  maskDisplayMode?: MaskDisplayMode;
  showSegmentLabels?: boolean;
  onZoomChange?: (nextZoom: number) => void;
  onFitView?: () => void;
  onSetCloneOrigin?: (pt: NormalizedPoint) => void;
  onRetouchStroke?: (
    tool: 'eraser' | 'clone' | 'heal' | 'dodge' | 'burn',
    points: NormalizedPoint[]
  ) => void;
  onBucketFill?: (pt: NormalizedPoint) => void;
  onMagicWandClick?: (pt: NormalizedPoint) => void;
  onPlaceTextAt?: (pt: NormalizedPoint) => void;
  onCreateShapeBox?: (kind: 'rect' | 'ellipse', box: NormalizedBox) => void;
  onPanChange?: (offset: { x: number; y: number }) => void;
  onApplyCrop?: () => void;
  onCancelCrop?: () => void;
  onSmartCrop?: () => void;
  onDropChatImage?: (imageUrl: string, label?: string) => void;
  onCapture3DReference?: (dataUrl: string, label: string) => void;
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
  imageGenAvailability,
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
  brushStrength = 0.55,
  dodgeMode = 'dodge',
  cloneOrigin = null,
  panOffset = { x: 0, y: 0 },
  zoom = 1,
  scrollBehavior = 'zoom',
  maskDisplayMode = 'both',
  showSegmentLabels = true,
  onZoomChange,
  onFitView,
  onSetCloneOrigin,
  onRetouchStroke,
  onBucketFill,
  onMagicWandClick,
  onPlaceTextAt,
  onCreateShapeBox,
  onPanChange,
  onApplyCrop,
  onCancelCrop,
  onSmartCrop,
  onDropChatImage,
  onCapture3DReference,
  aspectRatio,
}: StudioCanvasProps) {
  const [splitPos, setSplitPos] = useState(50);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isChatDragOver, setIsChatDragOver] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [panStart, setPanStart] = useState<{ cx: number; cy: number; ox: number; oy: number } | null>(null);
  const [strokePts, setStrokePts] = useState<NormalizedPoint[]>([]);
  const [lassoPoints, setLassoPoints] = useState<NormalizedPoint[]>([]);
  const [lassoEditOpen, setLassoEditOpen] = useState(false);
  const [lassoEditPrompt, setLassoEditPrompt] = useState('');
  const [spaceHeld, setSpaceHeld] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const paintCanvasRef = useRef<HTMLCanvasElement>(null);
  const refUploadRef = useRef<HTMLInputElement>(null);
  const openImgRef = useRef<HTMLInputElement>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(panOffset);
  const onPanChangeRef = useRef(onPanChange);
  const didDragPanRef = useRef(false);
  const panCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    panRef.current = panOffset;
  }, [panOffset]);
  useEffect(() => {
    onPanChangeRef.current = onPanChange;
  }, [onPanChange]);
  useEffect(() => () => {
    panCleanupRef.current?.();
  }, []);

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        'button, input, textarea, select, a, form, [role="listbox"], [data-testid="lasso-action-popup"], [data-testid="canvas-scrollbar-x"], [data-testid="canvas-scrollbar-y"]'
      )
    );
  };

  const beginPan = (clientX: number, clientY: number) => {
    panCleanupRef.current?.();
    const ox = panRef.current.x;
    const oy = panRef.current.y;
    didDragPanRef.current = false;
    setPanStart({ cx: clientX, cy: clientY, ox, oy });

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - clientX;
      const dy = ev.clientY - clientY;
      if (!didDragPanRef.current && Math.hypot(dx, dy) > 4) {
        didDragPanRef.current = true;
      }
      if (!onPanChangeRef.current) return;
      const curZoom = zoomRef.current;
      const boundX = Math.max(400, Math.round(520 * Math.max(1, curZoom)));
      const boundY = Math.max(320, Math.round(380 * Math.max(1, curZoom)));
      onPanChangeRef.current({
        x: Math.max(-boundX, Math.min(boundX, Math.round(ox + dx))),
        y: Math.max(-boundY, Math.min(boundY, Math.round(oy + dy))),
      });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      panCleanupRef.current = null;
      setPanStart(null);
    };
    panCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  // Hold Space anywhere outside inputs to grab & pan smoothly with trackpad/mouse
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Native non-passive wheel & Safari gesture listeners for smooth trackpad pinch,
  // scroll-up-to-zoom / scroll-down-to-minify, and horizontal/vertical pan on BOTH
  // blank white canvas and image canvas.
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;

    const applyZoomAt = (nextZoomRaw: number, clientX: number, clientY: number) => {
      if (!onZoomChange) return;
      const curZoom = zoomRef.current;
      const curPan = panRef.current;
      const nextZoom = Math.max(0.25, Math.min(6, Number(nextZoomRaw.toFixed(3))));
      if (nextZoom === curZoom) return;
      const rect = el.getBoundingClientRect();
      const cx = clientX - (rect.left + rect.width / 2);
      const cy = clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / curZoom;
      const boundX = Math.max(400, Math.round(520 * Math.max(1, nextZoom)));
      const boundY = Math.max(320, Math.round(380 * Math.max(1, nextZoom)));
      onZoomChange(nextZoom);
      if (onPanChange) {
        onPanChange({
          x: Math.max(-boundX, Math.min(boundX, Math.round(cx - (cx - curPan.x) * ratio))),
          y: Math.max(-boundY, Math.min(boundY, Math.round(cy - (cy - curPan.y) * ratio))),
        });
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!onZoomChange && !onPanChange) return;
      e.preventDefault();
      const isPinch = e.ctrlKey || e.metaKey;
      const isHorizontalSwipe =
        !isPinch && !e.shiftKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15;

      if (isPinch || (scrollBehavior === 'zoom' && !e.shiftKey && !isHorizontalSwipe)) {
        // Scroll UP (negative deltaY) zooms IN; scroll DOWN (positive deltaY) zooms OUT / minifies.
        const sensitivity = isPinch ? 0.008 : 0.0032;
        const factor = Math.exp(-e.deltaY * sensitivity);
        applyZoomAt(zoomRef.current * factor, e.clientX, e.clientY);
      } else if (onPanChange) {
        const curPan = panRef.current;
        const curZoom = zoomRef.current;
        const boundX = Math.max(400, Math.round(520 * Math.max(1, curZoom)));
        const boundY = Math.max(320, Math.round(380 * Math.max(1, curZoom)));
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        onPanChange({
          x: Math.max(-boundX, Math.min(boundX, Math.round(curPan.x - dx))),
          y: Math.max(-boundY, Math.min(boundY, Math.round(curPan.y - dy))),
        });
      }
    };

    // Safari / WKWebView trackpad pinch gestures
    let gestureStartZoom = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStartZoom = zoomRef.current;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale?: number; clientX?: number; clientY?: number };
      const rect = el.getBoundingClientRect();
      applyZoomAt(
        gestureStartZoom * (ge.scale ?? 1),
        ge.clientX ?? rect.left + rect.width / 2,
        ge.clientY ?? rect.top + rect.height / 2
      );
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart, { passive: false });
    el.addEventListener('gesturechange', onGestureChange, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
    };
  }, [onPanChange, onZoomChange, scrollBehavior]);

  const maxPanX = Math.max(400, Math.round(520 * Math.max(1, zoom)));
  const maxPanY = Math.max(320, Math.round(380 * Math.max(1, zoom)));
  const showScrollbars = zoom !== 1 || panOffset.x !== 0 || panOffset.y !== 0;

  const startScrollbarDrag = (axis: 'x' | 'y', e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const track = e.currentTarget.parentElement;
    if (!track || !onPanChange) return;
    const rect = track.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      if (axis === 'x') {
        const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        const nextX = Math.round((0.5 - frac) * 2 * maxPanX);
        onPanChange({ x: nextX, y: panRef.current.y });
      } else {
        const frac = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
        const nextY = Math.round((0.5 - frac) * 2 * maxPanY);
        onPanChange({ x: panRef.current.x, y: nextY });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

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
    if (isInteractiveTarget(e.target)) return;
    if (spaceHeld || e.button === 1 || activeTool === 'pan' || (activeTool === 'select' && e.button === 0)) {
      if (activeTool !== 'select') e.preventDefault();
      beginPan(e.clientX, e.clientY);
      return;
    }
    if (activeTool === 'zoom' && onZoomChange) {
      const next = e.altKey
        ? Math.max(0.25, Number((zoom / 1.25).toFixed(2)))
        : Math.min(6, Number((zoom * 1.25).toFixed(2)));
      onZoomChange(next);
      return;
    }
    const pt = getNormalizedCoords(e);

    if (activeTool === 'sam-point' && onMagicWandClick) {
      onMagicWandClick(pt);
      return;
    }

    if (activeTool === 'magic-wand') {
      onMagicWandClick?.(pt);
      return;
    }

    if (activeTool === 'fill') {
      onBucketFill?.(pt);
      return;
    }

    if (activeTool === 'text') {
      onPlaceTextAt?.(pt);
      return;
    }

    if (activeTool === 'clone' && e.altKey) {
      onSetCloneOrigin?.(pt);
      return;
    }

    if (activeTool === 'lasso') {
      setLassoPoints([pt]);
      return;
    }

    if (
      activeTool === 'marquee-rect' ||
      activeTool === 'marquee-ellipse' ||
      activeTool === 'crop' ||
      activeTool === 'shape-rect' ||
      activeTool === 'shape-ellipse'
    ) {
      setDragStart(pt);
      onSelectionChange({
        type: activeTool === 'marquee-ellipse' || activeTool === 'shape-ellipse' ? 'ellipse' : 'rect',
        box: { x: pt.x, y: pt.y, w: 0.01, h: 0.01 },
        feather: 0,
        inverted: false,
      });
      return;
    }

    if (
      activeTool === 'eraser' ||
      activeTool === 'clone' ||
      activeTool === 'heal' ||
      activeTool === 'dodge'
    ) {
      setStrokePts([pt]);
      setIsDrawing(true);
      const cvs = paintCanvasRef.current;
      const ctx = cvs?.getContext('2d');
      if (cvs && ctx) {
        ctx.beginPath();
        ctx.moveTo(pt.x * cvs.width, pt.y * cvs.height);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = brushSize * 2;
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle =
          activeTool === 'eraser'
            ? 'rgba(220,38,38,0.28)'
            : activeTool === 'dodge'
              ? dodgeMode === 'burn'
                ? 'rgba(0,0,0,0.22)'
                : 'rgba(255,255,255,0.38)'
              : activeTool === 'heal'
                ? 'rgba(17,17,17,0.18)'
                : 'rgba(37,99,235,0.22)';
      }
      return;
    }

    if (activeTool === 'brush') {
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
      ctx.strokeStyle = brushColor;
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (panStart) return;

    const pt = getNormalizedCoords(e);

    if (activeTool === 'lasso' && lassoPoints.length > 0) {
      const last = lassoPoints[lassoPoints.length - 1];
      const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
      if (dist >= 0.014) {
        setLassoPoints((prev) => [...prev.slice(-120), pt]);
      }
      return;
    }

    if (
      dragStart &&
      (activeTool === 'marquee-rect' ||
        activeTool === 'marquee-ellipse' ||
        activeTool === 'crop' ||
        activeTool === 'shape-rect' ||
        activeTool === 'shape-ellipse')
    ) {
      const x = Math.min(dragStart.x, pt.x);
      const y = Math.min(dragStart.y, pt.y);
      const w = Math.abs(pt.x - dragStart.x);
      const h = Math.abs(pt.y - dragStart.y);
      onSelectionChange({
        type: activeTool === 'marquee-ellipse' || activeTool === 'shape-ellipse' ? 'ellipse' : 'rect',
        box: { x, y, w, h },
        feather: 0,
        inverted: false,
      });
      return;
    }

    if (isDrawing) {
      if (
        activeTool === 'eraser' ||
        activeTool === 'clone' ||
        activeTool === 'heal' ||
        activeTool === 'dodge'
      ) {
        setStrokePts((prev) => [...prev.slice(-140), pt]);
      }
      if (paintCanvasRef.current) {
        const cvs = paintCanvasRef.current;
        const ctx = cvs.getContext('2d');
        if (!ctx) return;
        ctx.lineTo(pt.x * cvs.width, pt.y * cvs.height);
        ctx.stroke();
      }
    }
  };

  const handlePointerUp = async () => {
    if (panStart) {
      setPanStart(null);
      return;
    }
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
      const sel = activeSelection;
      setDragStart(null);
      if (
        (activeTool === 'shape-rect' || activeTool === 'shape-ellipse') &&
        sel &&
        sel.box.w >= 0.03 &&
        sel.box.h >= 0.03 &&
        onCreateShapeBox
      ) {
        onCreateShapeBox(activeTool === 'shape-ellipse' ? 'ellipse' : 'rect', sel.box);
        onSelectionChange(null);
      }
      return;
    }
    if (isDrawing) {
      setIsDrawing(false);
      const strokeCanvas = paintCanvasRef.current;
      const ctx = strokeCanvas?.getContext('2d');
      if (
        (activeTool === 'eraser' ||
          activeTool === 'clone' ||
          activeTool === 'heal' ||
          activeTool === 'dodge') &&
        strokePts.length > 0
      ) {
        const pts = strokePts;
        setStrokePts([]);
        if (strokeCanvas && ctx) ctx.clearRect(0, 0, strokeCanvas.width, strokeCanvas.height);
        const mappedTool = activeTool === 'dodge' ? dodgeMode : activeTool;
        onRetouchStroke?.(mappedTool, pts);
        return;
      }
      if (!strokeCanvas || !ctx) return;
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
    <main
      ref={mainRef}
      onPointerDown={(e) => {
        if (isInteractiveTarget(e.target)) return;
        if (e.button === 0 || e.button === 1) {
          if (e.target === e.currentTarget || (e.target instanceof Element && e.target.closest('[data-testid="canvas-artboard-stage"]'))) {
            if (activeTool === 'select' || activeTool === 'pan' || spaceHeld || e.button === 1) {
              if (e.button === 1) e.preventDefault();
              beginPan(e.clientX, e.clientY);
            }
          }
        }
      }}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && onFitView) onFitView();
      }}
      onDragOver={(e) => {
        const types = Array.from(e.dataTransfer?.types ?? []);
        if (types.includes('application/x-dodo-image') || types.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!isChatDragOver) setIsChatDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsChatDragOver(false);
        }
      }}
      onDrop={(e) => {
        const custom = e.dataTransfer?.getData('application/x-dodo-image');
        if (custom) {
          e.preventDefault();
          setIsChatDragOver(false);
          try {
            const parsed = JSON.parse(custom) as { url?: string; label?: string };
            if (parsed.url && onDropChatImage) {
              onDropChatImage(parsed.url, parsed.label);
            }
          } catch {
            if (onDropChatImage && (custom.startsWith('data:image/') || /^https?:\/\//.test(custom))) {
              onDropChatImage(custom, 'Chat image');
            }
          }
          return;
        }
        const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
        if (files.length > 0 && onUploadImage) {
          e.preventDefault();
          setIsChatDragOver(false);
          void onUploadImage(files[0]);
          return;
        }
        setIsChatDragOver(false);
      }}
      style={{
        touchAction: 'none',
        cursor: panStart ? 'grabbing' : undefined,
      }}
      className={`relative flex min-w-0 flex-1 flex-col items-center justify-center bg-[#F7F7F8] overflow-hidden ${isChatDragOver ? 'ring-2 ring-inset ring-[#111111]/40 bg-[#EFEFF2]' : ''
        }`}
    >
      {isChatDragOver && (
        <div
          data-testid="canvas-drop-indicator"
          className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#111111]/40 bg-white/70 backdrop-blur-[2px]"
        >
          <span className="rounded-full bg-[#111111] px-4 py-1.5 text-[12px] font-medium text-white shadow-sm">
            Drop image to place on canvas
          </span>
        </div>
      )}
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
        <div
          className={`absolute top-3 z-30 flex max-w-sm items-center gap-2 rounded-lg border border-[#E5E5E7] bg-white px-3 py-2 text-[12px] text-[#111111] shadow-sm ${
            currentImageUrl && onCapture3DReference ? 'right-[148px]' : 'right-4'
          }`}
        >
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

      {/* Top-right floating Wireframe 3D mini card */}
      {currentImageUrl && onCapture3DReference && (
        <Relief3DStage
          imageUrl={currentImageUrl}
          selectedSegment={
            selectedSegmentIds.length === 1
              ? segments.find((s) => s.id === selectedSegmentIds[0] && !s.isGroup) ?? null
              : null
          }
          onCaptureReference={onCapture3DReference}
        />
      )}

      {/* Center Artboard Frame */}
      <div
        data-testid="canvas-artboard-stage"
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget && onFitView) onFitView();
        }}
        className="flex w-full flex-1 items-center justify-center p-6 pb-28 min-h-0"
      >
        {!hasImage ? (
          <div
            data-testid="studio-canvas-blank"
            onPointerDown={(e) => {
              if (isInteractiveTarget(e.target)) return;
              if (e.button === 0 || e.button === 1) {
                if (activeTool === 'zoom' && onZoomChange && !spaceHeld && e.button === 0) {
                  const next = e.altKey
                    ? Math.max(0.25, Number((zoom / 1.25).toFixed(2)))
                    : Math.min(6, Number((zoom * 1.25).toFixed(2)));
                  onZoomChange(next);
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
                beginPan(e.clientX, e.clientY);
              }
            }}
            className="flex max-h-[calc(100vh-220px)] w-full max-w-3xl flex-col items-center justify-center rounded-lg border border-[#E5E5E7] bg-white shadow-sm select-none will-change-transform"
            style={{
              aspectRatio: aspectCss,
              transform:
                panOffset.x || panOffset.y || zoom !== 1
                  ? `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom})`
                  : undefined,
              transformOrigin: 'center center',
              cursor: panStart
                ? 'grabbing'
                : activeTool === 'zoom' && !spaceHeld
                  ? 'zoom-in'
                  : 'grab',
            }}
          >
            <button
              type="button"
              onClick={() => openImgRef.current?.click()}
              className="flex h-9 items-center gap-2 rounded-lg border border-[#E5E5E7] bg-white px-4 text-[13px] font-medium text-[#111111] hover:bg-[#F7F7F8] transition-colors"
            >
              <Upload className="h-4 w-4 text-[#5F6368]" />
              Open image
            </button>
            <p className="mt-2.5 text-center px-4 text-[12px] text-[#5F6368]">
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
            className="relative max-h-full max-w-full overflow-hidden rounded-lg border border-[#E5E5E7] shadow-sm checkerboard-bg select-none will-change-transform"
            style={{
              transform:
                panOffset.x || panOffset.y || zoom !== 1
                  ? `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom})`
                  : undefined,
              transformOrigin: 'center center',
              cursor:
                panStart
                  ? 'grabbing'
                  : spaceHeld || activeTool === 'pan' || activeTool === 'select'
                    ? 'grab'
                    : activeTool === 'zoom'
                      ? 'zoom-in'
                      : activeTool === 'text'
                        ? 'text'
                        : 'crosshair',
            }}
          >
            {/* Base Image Layer */}
            <img
              src={currentImageUrl}
              alt="Active studio canvas"
              draggable={false}
              className={`block max-h-[calc(100vh-200px)] max-w-full object-contain transition-[filter] duration-75 ${layers[0] && !layers[0].visible ? 'invisible' : ''
                }`}
              style={{
                filter: [filterCss, layers[0] ? buildLayerFilterCss(layers[0]) : '']
                  .filter(Boolean)
                  .join(' '),
                opacity: layers[0] ? (layers[0].opacity / 100) * (layers[0].fillOpacity / 100) : 1,
              }}
            />

            {/* Non-destructive extra layers (solid washes, text, shapes, isolated silhouette layers) */}
            {layers.slice(1).map((layer) => {
              if (!layer.visible) {
                return null;
              }
              const op = (layer.opacity / 100) * (layer.fillOpacity / 100);
              const blend = layer.blendMode === 'normal' ? 'normal' : blendModeToCanvasOp(layer.blendMode);
              const tf = layer.transform;
              const cssTransform = `translate(${tf.x}px, ${tf.y}px) rotate(${tf.rotation}deg) scale(${tf.scaleX * (tf.flipX ? -1 : 1)}, ${tf.scaleY * (tf.flipY ? -1 : 1)})`;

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
                const fontFamily =
                  layer.textFont === 'serif'
                    ? 'Georgia, "Times New Roman", serif'
                    : layer.textFont === 'mono'
                      ? '"SF Mono", ui-monospace, monospace'
                      : layer.textFont === 'display'
                        ? '"Arial Black", "Plus Jakarta Sans", sans-serif'
                        : 'var(--font-sans), system-ui, sans-serif';
                return (
                  <div
                    key={layer.id}
                    className="pointer-events-none absolute tracking-tight whitespace-pre-wrap"
                    style={{
                      left: `${(layer.textPos?.x ?? 0.08) * 100}%`,
                      top: `${(layer.textPos?.y ?? 0.12) * 100}%`,
                      color: layer.textColor ?? '#111111',
                      fontSize: `${layer.textSize ?? 36}px`,
                      fontWeight: layer.textBold === false ? 400 : 700,
                      fontStyle: layer.textItalic ? 'italic' : 'normal',
                      textAlign: layer.textAlign ?? 'left',
                      fontFamily,
                      textShadow: layer.textShadow ? '0 3px 12px rgba(0,0,0,0.45)' : undefined,
                      opacity: op,
                      transform: cssTransform,
                    }}
                  >
                    {layer.textContent}
                  </div>
                );
              }

              if (layer.type === 'shape') {
                const sb = layer.shapeBox ?? { x: 0.24, y: 0.24, w: 0.18, h: 0.18 };
                const boxShadow = layer.styles?.dropShadow?.enabled
                  ? `${layer.styles.dropShadow.offsetX}px ${layer.styles.dropShadow.offsetY}px ${layer.styles.dropShadow.blur}px ${hexToRgba(layer.styles.dropShadow.color, layer.styles.dropShadow.opacity / 100)}`
                  : undefined;
                return (
                  <div
                    key={layer.id}
                    className="pointer-events-none absolute"
                    style={{
                      left: `${sb.x * 100}%`,
                      top: `${sb.y * 100}%`,
                      width: `${sb.w * 100}%`,
                      height: `${sb.h * 100}%`,
                      borderRadius: layer.shapeKind === 'ellipse' ? '9999px' : `${layer.shapeRadius ?? 10}px`,
                      backgroundColor: layer.solidColor ?? '#111111',
                      opacity: op,
                      boxShadow,
                      mixBlendMode: (blend === 'source-over' ? 'normal' : blend) as React.CSSProperties['mixBlendMode'],
                      transform: cssTransform,
                    }}
                  />
                );
              }

              if (layer.type === 'image' && layer.imageDataUrl?.trim()) {
                const layerFilter = buildLayerFilterCss(layer);
                return (
                  <img
                    key={layer.id}
                    src={layer.imageDataUrl}
                    alt={layer.name}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                    style={{
                      opacity: op,
                      filter: layerFilter || undefined,
                      mixBlendMode: (blend === 'source-over' ? 'normal' : blend) as React.CSSProperties['mixBlendMode'],
                      transform: cssTransform,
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
                className="pointer-events-none absolute inset-0"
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

            {/* Clone Stamp sampled source crosshair */}
            {activeTool === 'clone' && cloneOrigin && (
              <div
                className="pointer-events-none absolute z-30 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#111111] shadow-[0_0_0_1px_#ffffff]"
                style={{ left: `${cloneOrigin.x * 100}%`, top: `${cloneOrigin.y * 100}%` }}
              />
            )}

            {/* Active Marquee Selection OR Interactive Crop Frame with rule-of-thirds */}
            {activeSelection && (
              <>
                {activeTool === 'crop' && (
                  <div
                    className="pointer-events-none absolute inset-0 z-20"
                    style={{
                      boxShadow: 'none',
                    }}
                  >
                    <div
                      className="absolute z-20 border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
                      style={{
                        left: `${activeSelection.box.x * 100}%`,
                        top: `${activeSelection.box.y * 100}%`,
                        width: `${activeSelection.box.w * 100}%`,
                        height: `${activeSelection.box.h * 100}%`,
                      }}
                    >
                      <div className="grid h-full w-full grid-cols-3 grid-rows-3">
                        {Array.from({ length: 9 }).map((_, idx) => (
                          <div key={idx} className="border border-white/35" />
                        ))}
                      </div>
                    </div>
                    <div
                      className="pointer-events-auto absolute bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-2.5 py-1 shadow-md"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {onSmartCrop && (
                        <button
                          type="button"
                          onClick={onSmartCrop}
                          className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[#111111] hover:bg-[#F2F2F4]"
                        >
                          AI Smart Crop
                        </button>
                      )}
                      {onApplyCrop && (
                        <button
                          type="button"
                          onClick={onApplyCrop}
                          className="rounded-full bg-[#111111] px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-[#27272A]"
                        >
                          Apply Crop
                        </button>
                      )}
                      {onCancelCrop && (
                        <button
                          type="button"
                          onClick={onCancelCrop}
                          className="rounded-full px-2 py-0.5 text-[11px] text-[#52525B] hover:bg-[#F2F2F4]"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {activeTool !== 'crop' && (
                  <div
                    className={`pointer-events-none absolute border-2 border-dashed border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)] ${activeSelection.type === 'ellipse' ? 'rounded-full' : 'rounded-sm'
                      }`}
                    style={{
                      left: `${activeSelection.box.x * 100}%`,
                      top: `${activeSelection.box.y * 100}%`,
                      width: `${activeSelection.box.w * 100}%`,
                      height: `${activeSelection.box.h * 100}%`,
                    }}
                  />
                )}
              </>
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

            {/* Exact Pixel Alpha Mask Overlays (for AI Matte / Pixel-Flow / SlimSAM segments) */}
            {(activeTool === 'select' || activeTool === 'sam-point') &&
              maskDisplayMode !== 'outline' &&
              segments.map((seg) => {
                if (!seg.visible || seg.isGroup || !seg.maskDataUrl) return null;
                const isSelected = selectedSegmentIds.includes(seg.id);
                const isHovered = hoveredSegmentId === seg.id;
                if (!isSelected && !isHovered) return null;
                return (
                  <div
                    key={`mask_${seg.id}`}
                    data-testid={`pixel-mask-overlay-${seg.name.toLowerCase().replace(/\s+/g, '-')}`}
                    className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-100"
                    style={{
                      backgroundColor: isSelected ? 'rgba(6, 182, 212, 0.36)' : 'rgba(6, 182, 212, 0.22)',
                      maskImage: `url(${seg.maskDataUrl})`,
                      maskSize: '100% 100%',
                      maskRepeat: 'no-repeat',
                      WebkitMaskImage: `url(${seg.maskDataUrl})`,
                      WebkitMaskSize: '100% 100%',
                      WebkitMaskRepeat: 'no-repeat',
                    }}
                  />
                );
              })}

            {/* Grok-style interactive Silhouette Polygon Masks & Sharp Spike Contours */}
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
                  const isSharp =
                    seg.contourStyle === 'sharp' ||
                    seg.maskEngine === 'fal-matte' ||
                    seg.maskEngine === 'pixel-flow' ||
                    seg.maskEngine === 'decision-som';
                  const d = polygonToSvgPath(poly, isSharp);
                  const isHighlighted = highlightedIds.has(seg.id);
                  const isSelected = selectedSegmentIds.includes(seg.id);
                  const showFill =
                    maskDisplayMode !== 'outline' && !seg.maskDataUrl;
                  const showStroke = maskDisplayMode !== 'mask' && isHighlighted;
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
                        if (didDragPanRef.current) {
                          didDragPanRef.current = false;
                          return;
                        }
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
                        showFill
                          ? isSelected
                            ? 'rgba(255,255,255,0.16)'
                            : isHighlighted
                              ? 'rgba(255,255,255,0.10)'
                              : 'rgba(255,255,255,0.001)'
                          : 'rgba(255,255,255,0.001)'
                      }
                      stroke={showStroke ? '#ffffff' : 'transparent'}
                      strokeWidth={isSelected ? 2 : 1.5}
                      strokeLinejoin={isSharp ? 'miter' : 'round'}
                      style={
                        showStroke
                          ? { filter: 'drop-shadow(0 0 2px rgba(17,17,17,0.9))' }
                          : undefined
                      }
                    />
                  );
                })}
              </svg>
            )}
            {showSegmentLabels &&
              (activeTool === 'select' || activeTool === 'sam-point') &&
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
                // Keep tall garment labels cleanly centered inside the torso so they never cover the face
                const anchor =
                  seg.category === 'clothing' && seg.bbox.h >= 0.14
                    ? { x: seg.bbox.x + seg.bbox.w * 0.5, y: seg.bbox.y + seg.bbox.h * 0.34 }
                    : findPolygonLabelAnchor(poly, seg.bbox);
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
                        className={`flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-medium transition-colors ${lassoEditOpen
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

      {/* Interactive Edge Scrollbars for Panning/Scrolling Zoomed Canvas */}
      {showScrollbars && (
        <>
          <div
            data-testid="canvas-scrollbar-x"
            aria-label="Horizontal canvas scrollbar"
            onPointerDown={(e) => {
              if (!onPanChange) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              onPanChange({ x: Math.round((0.5 - frac) * 2 * maxPanX), y: panOffset.y });
            }}
            className="absolute bottom-1.5 left-16 right-4 z-20 h-2 rounded-full bg-black/[0.06] cursor-pointer"
          >
            <div
              onPointerDown={(e) => startScrollbarDrag('x', e)}
              className="absolute top-0 h-2 w-20 -translate-x-1/2 rounded-full bg-black/30 hover:bg-black/50 transition-colors cursor-grab active:cursor-grabbing"
              style={{
                left: `${Math.max(8, Math.min(92, 50 - (panOffset.x / (maxPanX * 2)) * 100))}%`,
              }}
            />
          </div>
          <div
            data-testid="canvas-scrollbar-y"
            aria-label="Vertical canvas scrollbar"
            onPointerDown={(e) => {
              if (!onPanChange) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const frac = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
              onPanChange({ x: panOffset.x, y: Math.round((0.5 - frac) * 2 * maxPanY) });
            }}
            className="absolute top-4 bottom-16 right-1.5 z-20 w-2 rounded-full bg-black/[0.06] cursor-pointer"
          >
            <div
              onPointerDown={(e) => startScrollbarDrag('y', e)}
              className="absolute left-0 h-20 w-2 -translate-y-1/2 rounded-full bg-black/30 hover:bg-black/50 transition-colors cursor-grab active:cursor-grabbing"
              style={{
                top: `${Math.max(8, Math.min(92, 50 - (panOffset.y / (maxPanY * 2)) * 100))}%`,
              }}
            />
          </div>
        </>
      )}

      {/* Bottom Floating Prompt Bar (Grok Imagine style, solid crisp white) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex flex-col items-center px-4 md:pl-[156px]">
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

        {/* Modern single-surface borderless floating prompt capsule */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitPrompt(promptValue);
          }}
          className="pointer-events-auto flex w-full max-w-3xl flex-col gap-1 rounded-[24px] border border-[#E5E5E7] bg-white px-2.5 py-2 shadow-[0_4px_20px_rgba(0,0,0,0.06)] focus-within:border-[#C4C4CC]"
        >
          {/* Attached / Pasted Reference Previews directly inside prompt bar */}
          {referenceSlots.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-1.5 pt-1" data-testid="prompt-ref-previews">
              {referenceSlots
                .filter((slot) => slot.dataUrl?.trim())
                .map((slot) => (
                  <div
                    key={slot.id}
                    className="relative h-12 w-12 overflow-hidden rounded-xl border border-[#ECECEF] bg-[#F7F7F8]"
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

          <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
            <button
              type="button"
              onClick={() => refUploadRef.current?.click()}
              aria-label="Attach reference image"
              title="Attach reference image"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F2F2F4] text-[#111111] transition-colors hover:bg-[#E7E7EC]"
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
                  ? 'Describe an image or paste a reference...'
                  : selectedSegments.length > 0
                    ? `Edit ${selectedSegments.map((s) => s.name).join(', ')}...`
                    : 'Describe your edit or paste a reference...'
              }
              aria-label="Edit or generate prompt"
              className="min-w-[100px] sm:min-w-[140px] flex-1 bg-transparent px-1.5 text-[13.5px] text-[#111111] placeholder:text-[#5F6368] focus:outline-none"
            />

            <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-0.5 sm:gap-1 sm:flex-nowrap">
              <div className="flex items-center text-[11.5px]" role="group" aria-label="Generation mode">
                <button
                  type="button"
                  onClick={() => onGenerationModeChange('text_to_image')}
                  aria-pressed={generationMode === 'text_to_image'}
                  className={`rounded-full px-2 py-1 transition-colors whitespace-nowrap ${generationMode === 'text_to_image'
                    ? 'bg-[#F2F2F4] font-semibold text-[#111111]'
                    : 'text-[#5F6368] hover:text-[#111111]'
                    }`}
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => onGenerationModeChange('image_edit')}
                  aria-pressed={generationMode === 'image_edit'}
                  className={`rounded-full px-2 py-1 transition-colors whitespace-nowrap ${generationMode === 'image_edit'
                    ? 'bg-[#F2F2F4] font-semibold text-[#111111]'
                    : 'text-[#5F6368] hover:text-[#111111]'
                    }`}
                >
                  Edit
                </button>
              </div>

              {generationMode === 'text_to_image' ? (
                <ModelSelector
                  modeLabel="Text-to-image"
                  models={TEXT_TO_IMAGE_MODELS}
                  value={textToImageModel}
                  imageGenAvailability={imageGenAvailability}
                  compact
                  onChange={(id) => onTextToImageModelChange(id as TextToImageModelId)}
                />
              ) : (
                <ModelSelector
                  modeLabel="Image edit"
                  models={IMAGE_EDIT_MODELS}
                  value={imageEditModel}
                  imageGenAvailability={imageGenAvailability}
                  compact
                  onChange={(id) => onImageEditModelChange(id as ImageEditModelId)}
                />
              )}

              <button
                type="button"
                onClick={onToggleProtectIdentity}
                aria-label="Toggle identity preservation"
                aria-pressed={protectIdentity}
                title={protectIdentity ? 'Identity lock on' : 'Identity lock off'}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${protectIdentity
                  ? 'bg-[#F2F2F4] text-[#111111]'
                  : 'text-[#5F6368] hover:bg-[#F5F5F7] hover:text-[#111111]'
                  }`}
              >
                <Shield className="h-3.5 w-3.5" />
              </button>

              {isBusy && onStopRunning ? (
                <button
                  type="button"
                  onClick={onStopRunning}
                  aria-label="Stop running task"
                  title="Stop"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white transition-colors hover:bg-[#27272A]"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isBusy || (!promptValue.trim() && referenceSlots.length === 0)}
                  aria-label={generationMode === 'text_to_image' ? 'Generate image' : 'Run edit'}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white transition-colors hover:bg-[#27272A] disabled:opacity-30"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
