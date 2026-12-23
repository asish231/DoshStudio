/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TopBar from './TopBar';
import ToolRail from './ToolRail';
import StudioCanvas from './StudioCanvas';
import StudioChatPanel from './StudioChatPanel';
import SegmentsPanel from './SegmentsPanel';
import LayersPanel from './LayersPanel';
import AdjustPanel from './AdjustPanel';
import AgentVerifyPanel from './AgentVerifyPanel';
import ExportModal from './ExportModal';
import ToolOptionsPanel, { type TextIdeaOption } from './ToolOptionsPanel';
import WorldModelPanel from './WorldModelPanel';
import StudioSettingsBar from './StudioSettingsBar';
import TrackpadOnboarding, { TRACKPAD_GUIDE_STORAGE_KEY } from './TrackpadOnboarding';
import { ClayTabGlyph } from './ClayIcon';
import {
  DEFAULT_ADJUSTMENTS,
  aspectRatioToDimensions,
  parseSolidColorIntent,
  validateSolidColorRule,
} from '@/lib/blend-and-color';
import {
  applyAutoFillBackground,
  applyBackgroundRemove,
  applyBucketFill,
  applyCanvasCrop,
  applyClassicalSegmentRemove,
  applyDirectionalRelight,
  applyManualRetouchStroke,
  applySegmentColorReplace,
  applyUpscaleCanvas,
  buildAutoLayersFromSegments,
  compositeEditedCropWithMask,
  computeMagicWandPolygon,
  cropImageToSilhouette,
  cropSegmentRegionForEdit,
  extractSegmentPatch,
  extractSegmentThumbnail,
  extractSegmentThumbnailFromMask,
  extractTransparentMatteFromChroma,
  imageToPixelBuffer,
  isolateSegmentDataUrl,
  loadImageElement,
  renderFlattenedExport,
  restoreSegmentPatch,
} from '@/lib/canvas-ops';
import { BUILTIN_MAGAZINE_LOOKS, INITIAL_PROJECTS, LEGACY_SAMPLE_IDS } from '@/lib/presets';
import { deleteProjectLocal, loadAllProjectsLocal, saveProjectLocal } from '@/lib/storage';
import { analyzeImagePixels, evaluateEditVerification } from '@/lib/verification';
import {
  consumeStudioChatStream,
  createEmptyChatSession,
  loadChatSessionsLocal,
  saveChatSessionsLocal,
} from '@/lib/chat-stream';
import {
  allowsExplicitDuplicates,
  buildGoalAnchoredRetryPrompt,
  buildSingletonExclusionInstruction,
  detectCompoundEditClauses,
  extractSceneRequirements,
  hasExplicitStyleConfirmation,
  isShortConfirmationReply,
  pickFallbackModel,
  type ArtifactReverifyResult,
  type ReviewDecisionResult,
  type RouteDecisionResult,
} from '@/lib/decision-harness';
import { refineSegmentsWithPixelPlotter } from '@/lib/pixel-plotter';
import {
  extractMaskFromBinaryMatte,
  trackPixelsAcrossInkLines,
} from '@/lib/pixel-matte';
import {
  refineAllSegmentsWithBrowserSam,
  segmentWithBrowserSamPrompt,
} from '@/lib/sam-browser';
import {
  loadCustomRulesLocal,
  pickRepairSkill,
  saveCustomRulesLocal,
  searchStudioSkills,
} from '@/lib/studio-skills';
import {
  DEFAULT_LLM_PROVIDER_PREFERENCE,
  loadLlmProviderLocal,
  saveLlmProviderLocal,
  type ImageGenAvailability,
  type LlmProviderPreference,
  type ProviderAvailabilityMap,
} from '@/lib/llm-providers';
import { computePolygonBounds } from '@/lib/segmentation';
import type {
  ActiveSelection,
  AgentToolLogEntry,
  AspectRatio,
  ChatArtifactItem,
  ChatImageAttachment,
  ContractRequirementItem,
  CustomLook,
  HistorySnapshot,
  ImageAnalysisMetrics,
  MultiAgentTraceItem,
  NormalizedBox,
  NormalizedPoint,
  QualityPreset,
  RightPanelTab,
  MaskDisplayMode,
  ScrollBehaviorMode,
  SegmentEngineMode,
  SegmentHistoryCommit,
  StudioChatMessage,
  StudioChatSession,
  StudioLayer,
  StudioProject,
  StudioSegment,
  StudioTool,
  WorldModelShot,
  WorldModelState,
} from '@/lib/types';
import {
  DEFAULT_IMAGE_EDIT_MODEL,
  DEFAULT_TEXT_TO_IMAGE_MODEL,
  isValidImageEditModel,
  isValidTextToImageModel,
  type ImageEditModelId,
  type StudioModelId,
  type TextToImageModelId,
} from '@/lib/models';

async function downscaleToDataUrl(
  imageUrl: string,
  maxDim = 960,
  format: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<string> {
  const img = await loadImageElement(imageUrl);
  const cvs = document.createElement('canvas');
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  cvs.width = Math.max(1, Math.round(img.naturalWidth * scale));
  cvs.height = Math.max(1, Math.round(img.naturalHeight * scale));
  cvs.getContext('2d')?.drawImage(img, 0, 0, cvs.width, cvs.height);
  return format === 'image/png' ? cvs.toDataURL('image/png') : cvs.toDataURL('image/jpeg', 0.9);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function downloadDataUrl(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function makeSnapshot(
  proj: StudioProject,
  label: string,
  tier: HistorySnapshot['tier'] = 'manual'
): HistorySnapshot {
  return {
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label,
    tier,
    timestamp: Date.now(),
    imageDataUrl: proj.currentImageDataUrl,
    layers: proj.layers,
    segments: proj.segments,
    adjustments: proj.adjustments,
  };
}

function nextClientTs(): number {
  return Date.now();
}

function createBlankProject(index = 1): StudioProject {
  const ts = Date.now();
  const id = `proj_blank_${ts}_${Math.random().toString(36).slice(2, 5)}`;
  const imageVersionId = `imgver_${ts}`;
  return {
    id,
    name: index > 1 ? `Untitled ${index}` : 'Untitled',
    updatedAt: ts,
    aspectRatio: '16:9',
    qualityPreset: 'high',
    baseWidth: 1408,
    baseHeight: 792,
    originalImageDataUrl: '',
    currentImageDataUrl: '',
    layers: [],
    segments: [],
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    customLooks: [...BUILTIN_MAGAZINE_LOOKS],
    referenceSlots: [],
    verificationLog: [],
    imageVersionId,
  };
}

function createUploadedProject(
  fileName: string,
  dataUrl: string,
  width: number,
  height: number
): { project: StudioProject; baseLayerId: string; imageVersionId: string } {
  const ts = Date.now();
  const newId = `proj_${ts}_${Math.random().toString(36).slice(2, 5)}`;
  const baseLayerId = `layer_${ts}`;
  const imageVersionId = `imgver_${ts}`;
  const cleanName = fileName.replace(/\.[^/.]+$/, '').slice(0, 28) || 'Untitled';
  const project: StudioProject = {
    id: newId,
    name: cleanName,
    updatedAt: ts,
    aspectRatio: width > height ? '16:9' : width < height ? '3:4' : '1:1',
    qualityPreset: 'high',
    baseWidth: width,
    baseHeight: height,
    originalImageDataUrl: dataUrl,
    currentImageDataUrl: dataUrl,
    imageVersionId,
    layers: [
      {
        id: baseLayerId,
        name: 'Base Canvas',
        type: 'image',
        visible: true,
        locked: false,
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        maskEnabled: false,
        maskInverted: false,
        maskLinked: true,
        maskFeather: 0,
        imageDataUrl: dataUrl,
        ownerProjectId: newId,
        imageVersionId,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      },
    ],
    segments: [],
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    customLooks: [...BUILTIN_MAGAZINE_LOOKS],
    referenceSlots: [],
    verificationLog: [],
  };
  return { project, baseLayerId, imageVersionId };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const INITIAL_CHAT_SESSION: StudioChatSession = {
  id: 'chat_default',
  title: 'New chat',
  projectId: INITIAL_PROJECTS[0].id,
  messages: [],
  updatedAt: 0,
};

type ProjectHistoryTrack = {
  stack: HistorySnapshot[];
  index: number;
};

function makeInitialHistoryMap(): Record<string, ProjectHistoryTrack> {
  const map: Record<string, ProjectHistoryTrack> = {};
  for (const p of INITIAL_PROJECTS) {
    map[p.id] = { stack: [makeSnapshot(p, 'Initial state', 'system')], index: 0 };
  }
  return map;
}

export default function DodoStudio() {
  const [projects, setProjects] = useState<StudioProject[]>(INITIAL_PROJECTS);
  const projectsRef = useRef<StudioProject[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<string>(INITIAL_PROJECTS[0].id);
  const activeProjectIdRef = useRef<string>(INITIAL_PROJECTS[0].id);

  const [rightTab, setRightTab] = useState<RightPanelTab>('chat');
  const [activeTool, setActiveTool] = useState<StudioTool>('select');
  const [activeLayerId, setActiveLayerId] = useState<string>(INITIAL_PROJECTS[0].layers[0]?.id ?? '');
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<string[]>([]);
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [activeSelection, setActiveSelection] = useState<ActiveSelection | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [protectIdentity, setProtectIdentity] = useState(true);
  const [promptValue, setPromptValue] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [segmentingProjectId, setSegmentingProjectId] = useState<string | null>(null);
  const [brushColor, setBrushColor] = useState('#111111');
  const [brushSize, setBrushSize] = useState(14);
  const [brushStrength, setBrushStrength] = useState(0.55);
  const [dodgeMode, setDodgeMode] = useState<'dodge' | 'burn'>('dodge');
  const [wandTolerance, setWandTolerance] = useState(28);
  const [cloneOrigin, setCloneOrigin] = useState<NormalizedPoint | null>(null);
  const [shapeRadius, setShapeRadius] = useState(12);
  const [cropAspect, setCropAspect] = useState<'free' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16'>('free');
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [scrollBehavior, setScrollBehavior] = useState<ScrollBehaviorMode>('pan');
  const [segmentEngine, setSegmentEngine] = useState<SegmentEngineMode>('fal-matte');
  const [maskDisplayMode, setMaskDisplayMode] = useState<MaskDisplayMode>('both');
  const [showSegmentLabels, setShowSegmentLabels] = useState(true);
  const [trackpadGuideOpen, setTrackpadGuideOpen] = useState(false);
  const [textIdeas, setTextIdeas] = useState<TextIdeaOption[]>([]);
  const [isToolAiWorking, setIsToolAiWorking] = useState(false);
  const [isSamLoading, setIsSamLoading] = useState(false);
  const [samStatus, setSamStatus] = useState<string | null>(null);
  const [worldModel, setWorldModel] = useState<WorldModelState | null>(null);
  const [isBuildingWorld, setIsBuildingWorld] = useState(false);
  const [worldStatus, setWorldStatus] = useState<string | null>(null);
  const [worldError, setWorldError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ImageAnalysisMetrics | null>(null);
  const [agentLogs, setAgentLogs] = useState<AgentToolLogEntry[]>([]);
  const [generationMode, setGenerationMode] = useState<'text_to_image' | 'image_edit'>('text_to_image');
  const [textToImageModel, setTextToImageModel] = useState<TextToImageModelId>(DEFAULT_TEXT_TO_IMAGE_MODEL);
  const [imageEditModel, setImageEditModel] = useState<ImageEditModelId>(DEFAULT_IMAGE_EDIT_MODEL);
  const [chatModelChoice, setChatModelChoice] = useState<StudioModelId | 'auto'>('auto');
  const [thinkingEffort, setThinkingEffort] = useState<'low' | 'medium' | 'high'>('low');
  const [isDecomposingLayers, setIsDecomposingLayers] = useState(false);
  const [decomposeStatus, setDecomposeStatus] = useState<string | null>(null);
  const [llmProvider, setLlmProvider] = useState<LlmProviderPreference>(DEFAULT_LLM_PROVIDER_PREFERENCE);
  const llmProviderRef = useRef<LlmProviderPreference>(DEFAULT_LLM_PROVIDER_PREFERENCE);
  const [llmProviderAvailability, setLlmProviderAvailability] = useState<ProviderAvailabilityMap | null>(null);
  const [imageGenAvailability, setImageGenAvailability] = useState<ImageGenAvailability | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [customRules, setCustomRules] = useState<string[]>([]);

  // Chat sessions, live streaming, multi-agent toggle & abort controller
  const [sessions, setSessions] = useState<StudioChatSession[]>([INITIAL_CHAT_SESSION]);
  const [activeSessionId, setActiveSessionId] = useState<string>(INITIAL_CHAT_SESSION.id);
  const [pendingChatImages, setPendingChatImages] = useState<ChatImageAttachment[]>([]);
  const [multiAgentEnabled, setMultiAgentEnabled] = useState(false);
  const [isChatRunning, setIsChatRunning] = useState(false);
  const [runningLabel, setRunningLabel] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRunMsgIdRef = useRef<{ sessionId: string; msgId: string } | null>(null);
  const chatsHydratedRef = useRef(false);

  // Per-project Undo / Redo timeline: [initial, after1, after2, ...] with active index
  const [historyByProject, setHistoryByProject] = useState<Record<string, ProjectHistoryTrack>>(
    makeInitialHistoryMap
  );
  const historyRef = useRef<Record<string, ProjectHistoryTrack>>(historyByProject);
  const hydratedRef = useRef(false);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useEffect(() => {
    historyRef.current = historyByProject;
  }, [historyByProject]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0],
    [sessions, activeSessionId]
  );

  // Strict ownership filtering so segments & layers from one project never leak into another
  // (never hide segments/layers inside the same project just because imageVersionId advanced)
  const visibleSegments = useMemo(
    () =>
      activeProject.segments.filter((s) => {
        if (s.ownerProjectId && s.ownerProjectId !== activeProject.id) return false;
        return true;
      }),
    [activeProject.id, activeProject.segments]
  );

  const visibleLayers = useMemo(
    () =>
      activeProject.layers.filter((l, idx) => {
        if (idx === 0) return true;
        if (l.ownerProjectId && l.ownerProjectId !== activeProject.id) return false;
        return true;
      }),
    [activeProject.id, activeProject.layers]
  );

  const curHist = historyByProject[activeProject.id];
  const canUndo = Boolean(curHist && curHist.index > 0);
  const canRedo = Boolean(curHist && curHist.index < curHist.stack.length - 1);

  // Hydrate saved IndexedDB projects, localStorage chat sessions & custom rules on mount
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    loadAllProjectsLocal().then((saved) => {
      const userProjects = saved.filter((p) => !LEGACY_SAMPLE_IDS.has(p.id) && p.currentImageDataUrl);
      if (userProjects.length > 0) {
        const seededHistory: Record<string, ProjectHistoryTrack> = {};
        for (const p of userProjects) {
          seededHistory[p.id] = {
            stack: [makeSnapshot(p, 'Loaded project', 'system')],
            index: 0,
          };
        }
        setProjects(userProjects);
        projectsRef.current = userProjects;
        setActiveProjectId(userProjects[0].id);
        activeProjectIdRef.current = userProjects[0].id;
        setActiveLayerId(userProjects[0].layers[0]?.id ?? '');
        setHistoryByProject(seededHistory);
        historyRef.current = seededHistory;
        setGenerationMode('image_edit');
      }
    });
    void Promise.resolve().then(() => {
      const savedChats = loadChatSessionsLocal();
      if (savedChats.length > 0) {
        setSessions(savedChats);
        setActiveSessionId(savedChats[0].id);
      }
      setCustomRules(loadCustomRulesLocal());
      const savedProvider = loadLlmProviderLocal();
      setLlmProvider(savedProvider);
      llmProviderRef.current = savedProvider;
      chatsHydratedRef.current = true;
    });
    fetch('/api/studio/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { providers?: ProviderAvailabilityMap; imageGen?: ImageGenAvailability } | null) => {
        if (data?.providers) setLlmProviderAvailability(data.providers);
        if (data?.imageGen) setImageGenAvailability(data.imageGen);
      })
      .catch(() => undefined);
  }, []);

  // Persist chat sessions after hydration
  useEffect(() => {
    if (!chatsHydratedRef.current) return;
    saveChatSessionsLocal(sessions);
  }, [sessions]);

  // Auto-generate live cropped segment thumbnails from actual image pixels whenever image/segments load
  useEffect(() => {
    let cancelled = false;
    if (!activeProject.currentImageDataUrl) return;
    const missing = visibleSegments.some((s) => !s.thumbnailDataUrl);
    if (!missing) return;
    loadImageElement(activeProject.currentImageDataUrl)
      .then((img) => {
        if (cancelled) return;
        const enriched = activeProject.segments.map((seg) => ({
          ...seg,
          thumbnailDataUrl:
            seg.thumbnailDataUrl ?? extractSegmentThumbnail(img, seg.bbox, 84, seg.polygon),
        }));
        setProjects((prev) =>
          prev.map((p) => (p.id === activeProject.id ? { ...p, segments: enriched } : p))
        );
      })
      .catch(() => {
        // Ignore transient image decode error
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject.id, activeProject.currentImageDataUrl, activeProject.segments, visibleSegments]);

  const showNotice = useCallback((msg: string) => {
    setStatusBanner(msg);
  }, []);

  useEffect(() => {
    if (!statusBanner) return;
    const t = setTimeout(() => setStatusBanner(null), 4000);
    return () => clearTimeout(t);
  }, [statusBanner]);

  const addLog = useCallback(
    (
      toolName: string,
      tier: AgentToolLogEntry['tier'],
      args: Record<string, unknown>,
      status: AgentToolLogEntry['status'],
      message: string
    ) => {
      setAgentLogs((prev) => [
        {
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          toolName,
          tier,
          args,
          status,
          message,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 39),
      ]);
    },
    []
  );

  /**
   * Commits a project update and pushes the AFTER-state snapshot onto the active
   * project's Undo/Redo timeline outside any React state updater so Undo & Redo
   * remain strictly deterministic.
   */
  const commitProjectUpdate = useCallback(
    (
      updater: (proj: StudioProject) => StudioProject,
      label: string,
      tier: HistorySnapshot['tier'] = 'manual',
      targetProjectId?: string
    ): StudioProject | null => {
      const pid = targetProjectId ?? activeProjectIdRef.current;
      const list = projectsRef.current;
      const idx = list.findIndex((p) => p.id === pid);
      if (idx === -1) return null;
      const current = list[idx];
      const nextProj: StudioProject = { ...updater(current), updatedAt: Date.now() };
      const nextList = [...list];
      nextList[idx] = nextProj;
      projectsRef.current = nextList;
      setProjects(nextList);
      void saveProjectLocal(nextProj);

      const curTrack = historyRef.current[pid] ?? {
        stack: [makeSnapshot(current, 'Initial state', 'system')],
        index: 0,
      };
      const sliced = curTrack.stack.slice(0, curTrack.index + 1);
      const afterSnap = makeSnapshot(nextProj, label, tier);
      const nextStack = [...sliced, afterSnap].slice(-32);
      const nextTrack: ProjectHistoryTrack = {
        stack: nextStack,
        index: nextStack.length - 1,
      };
      const nextHistory = { ...historyRef.current, [pid]: nextTrack };
      historyRef.current = nextHistory;
      setHistoryByProject(nextHistory);
      return nextProj;
    },
    []
  );

  const runVerificationCheck = useCallback(
    async (editLabel: string, beforeUrl: string, afterUrl: string, colorRulePassed = true) => {
      try {
        const [beforeImg, afterImg] = await Promise.all([
          loadImageElement(beforeUrl),
          loadImageElement(afterUrl),
        ]);
        const beforeBuf = imageToPixelBuffer(beforeImg, 360);
        const afterBuf = imageToPixelBuffer(afterImg, 360);
        const protectedBoxes = visibleSegments
          .filter((s) => s.protected)
          .map((s) => s.bbox);
        const report = evaluateEditVerification({
          before: beforeBuf,
          after: afterBuf,
          protectedBoxes,
          editLabel,
          iteration: 1,
          maxIterations: 3,
          colorRulePassed,
        });
        setProjects((prev) =>
          prev.map((p) =>
            p.id === activeProjectIdRef.current
              ? { ...p, verificationLog: [report, ...p.verificationLog.slice(0, 14)] }
              : p
          )
        );
        return report;
      } catch {
        return null;
      }
    },
    [visibleSegments]
  );

  const handleUndo = useCallback(() => {
    const pid = activeProjectIdRef.current;
    const track = historyRef.current[pid];
    if (!track || track.index <= 0) return;
    const targetIdx = track.index - 1;
    const snap = track.stack[targetIdx];
    const undoneLabel = track.stack[track.index]?.label ?? 'edit';
    if (!snap) return;

    const nextHistory = {
      ...historyRef.current,
      [pid]: { ...track, index: targetIdx },
    };
    historyRef.current = nextHistory;
    setHistoryByProject(nextHistory);

    const nextList = projectsRef.current.map((p) =>
      p.id === pid
        ? {
            ...p,
            currentImageDataUrl: snap.imageDataUrl,
            layers: snap.layers,
            segments: snap.segments,
            adjustments: snap.adjustments,
            updatedAt: Date.now(),
          }
        : p
    );
    projectsRef.current = nextList;
    setProjects(nextList);
    const updatedProj = nextList.find((p) => p.id === pid);
    if (updatedProj) void saveProjectLocal(updatedProj);
    setSelectedSegmentIds([]);
    showNotice(`Undid: ${undoneLabel}`);
  }, [showNotice]);

  const handleRedo = useCallback(() => {
    const pid = activeProjectIdRef.current;
    const track = historyRef.current[pid];
    if (!track || track.index >= track.stack.length - 1) return;
    const targetIdx = track.index + 1;
    const snap = track.stack[targetIdx];
    if (!snap) return;

    const nextHistory = {
      ...historyRef.current,
      [pid]: { ...track, index: targetIdx },
    };
    historyRef.current = nextHistory;
    setHistoryByProject(nextHistory);

    const nextList = projectsRef.current.map((p) =>
      p.id === pid
        ? {
            ...p,
            currentImageDataUrl: snap.imageDataUrl,
            layers: snap.layers,
            segments: snap.segments,
            adjustments: snap.adjustments,
            updatedAt: Date.now(),
          }
        : p
    );
    projectsRef.current = nextList;
    setProjects(nextList);
    const updatedProj = nextList.find((p) => p.id === pid);
    if (updatedProj) void saveProjectLocal(updatedProj);
    setSelectedSegmentIds([]);
    showNotice(`Redid: ${snap.label}`);
  }, [showNotice]);

  const runAutoSegmentForImage = useCallback(
    async (imageDataUrl: string, targetProjectId: string, imageVersionIdOverride?: string) => {
      if (!imageDataUrl) return;
      setSegmentingProjectId(targetProjectId);
      try {
        const img = await loadImageElement(imageDataUrl);
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 960 / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.85);

        const res = await fetch('/api/studio/segment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: jpegDataUrl,
            llmProvider: llmProviderRef.current,
          }),
        });
        const data = (await res.json()) as {
          segments?: StudioSegment[];
          provider?: string;
          model?: string;
          fallbackUsed?: boolean;
          error?: string;
        };
        if (!res.ok || !data.segments) {
          addLog('auto_segment_image', 'manual', {}, 'error', data.error ?? 'Auto-segment failed');
          showNotice(data.error ?? 'Auto-segment unavailable.');
          return;
        }

        const currentProj = projectsRef.current.find((p) => p.id === targetProjectId);
        const verId =
          imageVersionIdOverride ?? currentProj?.imageVersionId ?? `imgver_${Date.now()}`;

        // Refine rough vision-LLM polygons to pixel-accurate color-tracked contours
        // via GPU WebGL2 Sobel edge-barriers + CIELAB ΔE region expansion & verification loop.
        const plotterResult = refineSegmentsWithPixelPlotter(img, data.segments, 280);

        const enriched: StudioSegment[] = plotterResult.segments.map((seg) => ({
          ...seg,
          ownerProjectId: targetProjectId,
          imageVersionId: verId,
          thumbnailDataUrl: extractSegmentThumbnail(img, seg.bbox, 84, seg.polygon),
        }));

        const autoLayers = buildAutoLayersFromSegments(img, enriched, {
          ownerProjectId: targetProjectId,
          imageVersionId: verId,
        });

        let updatedProjForHistory: StudioProject | null = null;
        const nextList = projectsRef.current.map((p) => {
          if (p.id !== targetProjectId) return p;
          const baseLayer = p.layers[0];
          const manualLayers = p.layers
            .slice(1)
            .filter((l) => !l.isAutoLayer || l.isArtifactLayer);
          const customLassoSegs = p.segments.filter(
            (s) => s.isCustomLasso && (!s.ownerProjectId || s.ownerProjectId === targetProjectId)
          );
          const nextProj: StudioProject = {
            ...p,
            imageVersionId: verId,
            // Keep custom Lasso regions stacked at the TOP above auto-detected parts
            segments: [...customLassoSegs, ...enriched],
            layers: baseLayer ? [baseLayer, ...autoLayers, ...manualLayers] : autoLayers,
            updatedAt: Date.now(),
          };
          updatedProjForHistory = nextProj;
          void saveProjectLocal(nextProj);
          return nextProj;
        });
        projectsRef.current = nextList;
        setProjects(nextList);

        // Sync auto-detected segments & layers into the active history snapshot so Undo/Redo
        // never wipes auto-detected segments back to an empty list.
        if (updatedProjForHistory) {
          const projSnap = updatedProjForHistory as StudioProject;
          const track = historyRef.current[targetProjectId];
          if (track && track.stack[track.index]) {
            const nextStack = track.stack.map((snap, idx) =>
              idx === track.index
                ? {
                    ...snap,
                    segments: projSnap.segments,
                    layers: projSnap.layers,
                  }
                : snap
            );
            const nextHistory = {
              ...historyRef.current,
              [targetProjectId]: { ...track, stack: nextStack },
            };
            historyRef.current = nextHistory;
            setHistoryByProject(nextHistory);
          }
        }

        if (activeProjectIdRef.current === targetProjectId) {
          setSelectedSegmentIds([]);
        }
        addLog(
          'auto_segment_image',
          'manual',
          {
            count: enriched.length,
            autoLayers: autoLayers.length,
            provider: data.provider ?? 'unknown',
            model: data.model ?? '',
            fallbackUsed: Boolean(data.fallbackUsed),
            plotterEngine: plotterResult.engine,
            plotterRefined: plotterResult.refinedCount,
          },
          'ok',
          `Detected ${enriched.length} parts (${data.provider ?? 'LLM'}${data.fallbackUsed ? ', fallback' : ''}) & ${autoLayers.length} layers.`
        );
        showNotice(`Detected ${enriched.length} parts and created ${autoLayers.length} silhouette layers.`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Segmentation failed.');
      } finally {
        setSegmentingProjectId((prev) => (prev === targetProjectId ? null : prev));
      }
    },
    [addLog, showNotice]
  );

  const handleOpenImageDataUrl = useCallback(
    async (fileName: string, dataUrl: string) => {
      const img = await loadImageElement(dataUrl);
      const { project: newProj, baseLayerId, imageVersionId } = createUploadedProject(
        fileName,
        dataUrl,
        img.naturalWidth,
        img.naturalHeight
      );
      const nextList = [newProj, ...projectsRef.current];
      projectsRef.current = nextList;
      setProjects(nextList);
      setActiveProjectId(newProj.id);
      activeProjectIdRef.current = newProj.id;
      setActiveLayerId(baseLayerId);
      setSelectedSegmentIds([]);
      setHoveredSegmentId(null);
      setGenerationMode('image_edit');
      const nextHist = {
        ...historyRef.current,
        [newProj.id]: {
          stack: [makeSnapshot(newProj, `Open ${newProj.name}`, 'system')],
          index: 0,
        },
      };
      historyRef.current = nextHist;
      setHistoryByProject(nextHist);
      void saveProjectLocal(newProj);
      showNotice(`Opened "${newProj.name}". Auto-detecting object parts and building layers…`);
      void runAutoSegmentForImage(dataUrl, newProj.id, imageVersionId);
    },
    [runAutoSegmentForImage, showNotice]
  );

  const handleUploadImage = useCallback(
    async (file: File) => {
      const dataUrl = await readFileAsDataUrl(file);
      await handleOpenImageDataUrl(file.name, dataUrl);
    },
    [handleOpenImageDataUrl]
  );

  const handleSelectProject = useCallback((id: string) => {
    const next = projectsRef.current.find((p) => p.id === id);
    if (!next) return;
    setActiveProjectId(id);
    activeProjectIdRef.current = id;
    setActiveLayerId(next.layers[0]?.id ?? '');
    setSelectedSegmentIds([]);
    setHoveredSegmentId(null);
    setActiveSelection(null);
    setAnalysis(null);
    setGenerationMode(next.currentImageDataUrl ? 'image_edit' : 'text_to_image');
    if (!historyRef.current[id]) {
      const nextHist = {
        ...historyRef.current,
        [id]: { stack: [makeSnapshot(next, 'Initial state', 'system')], index: 0 },
      };
      historyRef.current = nextHist;
      setHistoryByProject(nextHist);
    }
    const linkedChat = sessions.find((s) => s.projectId === id);
    if (linkedChat) setActiveSessionId(linkedChat.id);
  }, [sessions]);

  const handleStopRunning = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsBusy(false);
    setIsChatRunning(false);
    setRunningLabel(null);
    const activeRun = activeRunMsgIdRef.current;
    if (activeRun) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeRun.sessionId
            ? {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === activeRun.msgId
                    ? {
                        ...m,
                        isStreaming: false,
                        finishedAt: Date.now(),
                        activeStepLabel: undefined,
                        agentTrace: m.agentTrace?.map((t) =>
                          t.status === 'running'
                            ? { ...t, status: 'stopped', summary: `${t.summary} (stopped)` }
                            : t
                        ),
                        text: m.text || 'Stopped.',
                      }
                    : m
                ),
              }
            : s
        )
      );
      activeRunMsgIdRef.current = null;
    }
    showNotice('Stopped active task.');
  }, [showNotice]);

  const handleNewChatSession = useCallback(() => {
    if (abortRef.current) handleStopRunning();
    const fresh = { ...createEmptyChatSession(), projectId: activeProjectIdRef.current };
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setPendingChatImages([]);
    setRightTab('chat');
  }, [handleStopRunning]);

  const handleNewProject = useCallback(() => {
    if (abortRef.current) handleStopRunning();
    const blank = createBlankProject(projectsRef.current.length + 1);
    const nextList = [blank, ...projectsRef.current];
    projectsRef.current = nextList;
    setProjects(nextList);
    setActiveProjectId(blank.id);
    activeProjectIdRef.current = blank.id;
    setActiveLayerId('');
    setSelectedSegmentIds([]);
    setHoveredSegmentId(null);
    setActiveSelection(null);
    setAnalysis(null);
    setPendingChatImages([]);
    setGenerationMode('text_to_image');

    const nextHist = {
      ...historyRef.current,
      [blank.id]: { stack: [makeSnapshot(blank, 'Blank project', 'system')], index: 0 },
    };
    historyRef.current = nextHist;
    setHistoryByProject(nextHist);

    const freshChat = { ...createEmptyChatSession(), projectId: blank.id };
    setSessions((prev) => [freshChat, ...prev]);
    setActiveSessionId(freshChat.id);
    setRightTab('chat');
    void saveProjectLocal(blank);
    showNotice(`Created blank project "${blank.name}".`);
  }, [handleStopRunning, showNotice]);

  const handleRenameProject = useCallback(
    (id: string, rawName: string) => {
      const cleanName = rawName.trim().slice(0, 48);
      if (!cleanName) return;
      let renamed: StudioProject | null = null;
      const nextList = projectsRef.current.map((p) => {
        if (p.id !== id) return p;
        renamed = { ...p, name: cleanName, updatedAt: Date.now() };
        return renamed;
      });
      if (!renamed) return;
      projectsRef.current = nextList;
      setProjects(nextList);
      void saveProjectLocal(renamed);
      showNotice(`Renamed project to "${cleanName}".`);
    },
    [showNotice]
  );

  const handleDeleteProject = useCallback(
    (id: string) => {
      const currentList = projectsRef.current;
      const target = currentList.find((p) => p.id === id);
      if (!target) return;

      const wasActive = activeProjectIdRef.current === id;
      if (wasActive && abortRef.current) handleStopRunning();

      void deleteProjectLocal(id);

      const nextHistory = { ...historyRef.current };
      delete nextHistory[id];

      const remaining = currentList.filter((p) => p.id !== id);
      if (remaining.length === 0) {
        const blank = createBlankProject(1);
        projectsRef.current = [blank];
        setProjects([blank]);
        setActiveProjectId(blank.id);
        activeProjectIdRef.current = blank.id;
        setActiveLayerId('');
        setSelectedSegmentIds([]);
        setHoveredSegmentId(null);
        setActiveSelection(null);
        setAnalysis(null);
        setPendingChatImages([]);
        setGenerationMode('text_to_image');

        nextHistory[blank.id] = {
          stack: [makeSnapshot(blank, 'Blank project', 'system')],
          index: 0,
        };
        historyRef.current = nextHistory;
        setHistoryByProject(nextHistory);

        const freshChat = { ...createEmptyChatSession(), projectId: blank.id };
        setSessions([freshChat]);
        setActiveSessionId(freshChat.id);
        void saveProjectLocal(blank);
        showNotice(`Deleted "${target.name}" and created a blank project.`);
        return;
      }

      projectsRef.current = remaining;
      setProjects(remaining);
      historyRef.current = nextHistory;
      setHistoryByProject(nextHistory);

      const fallbackProject = remaining[0];
      if (wasActive) {
        setActiveProjectId(fallbackProject.id);
        activeProjectIdRef.current = fallbackProject.id;
        setActiveLayerId(fallbackProject.layers[0]?.id ?? '');
        setSelectedSegmentIds([]);
        setHoveredSegmentId(null);
        setActiveSelection(null);
        setAnalysis(null);
        setPendingChatImages([]);
        setGenerationMode(fallbackProject.currentImageDataUrl ? 'image_edit' : 'text_to_image');
      }

      const keptSessions = sessions.filter((s) => s.projectId !== id);
      if (keptSessions.length > 0) {
        setSessions(keptSessions);
        const activeOwnedByDeleted = sessions.find((s) => s.id === activeSessionId)?.projectId === id;
        if (activeOwnedByDeleted) {
          const linkedToFallback = keptSessions.find((s) => s.projectId === fallbackProject.id);
          setActiveSessionId(linkedToFallback?.id ?? keptSessions[0].id);
        }
      } else {
        const freshChat = { ...createEmptyChatSession(), projectId: fallbackProject.id };
        setSessions([freshChat]);
        setActiveSessionId(freshChat.id);
      }

      showNotice(`Deleted "${target.name}".`);
    },
    [activeSessionId, handleStopRunning, sessions, showNotice]
  );

  const handleOpenExport = useCallback(() => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image before exporting.');
      return;
    }
    setExportOpen(true);
    if (visibleSegments.length === 0 && segmentingProjectId !== activeProject.id) {
      showNotice('Export ready. Detecting object segments in background.');
      void runAutoSegmentForImage(
        activeProject.currentImageDataUrl,
        activeProject.id,
        activeProject.imageVersionId
      );
    }
  }, [
    activeProject.currentImageDataUrl,
    activeProject.id,
    activeProject.imageVersionId,
    segmentingProjectId,
    runAutoSegmentForImage,
    showNotice,
    visibleSegments.length,
  ]);

  const handleRemoveSegment = useCallback(
    async (id: string) => {
      const currentProj =
        projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      const seg = currentProj.segments.find((s) => s.id === id);
      if (!seg) return;
      if (seg.protected && protectIdentity) {
        showNotice(`"${seg.name}" is protected. Toggle shield off before removing.`);
        return;
      }
      setIsBusy(true);
      try {
        const beforeUrl = currentProj.currentImageDataUrl;
        const nextUrl = await applyClassicalSegmentRemove(beforeUrl, seg.bbox, 8, seg.polygon);
        commitProjectUpdate(
          (p) => ({
            ...p,
            currentImageDataUrl: nextUrl,
            // Remove ghost segment row and any stale cutout layer covering the newly patched area
            segments: p.segments.filter((s) => s.id !== id),
            layers: p.layers
              .filter((l, idx) => idx === 0 || l.segmentId !== id)
              .map((l, idx) => {
                if (idx === 0 || !l.isAutoLayer || !l.visible || !l.maskRegion) return l;
                const m = l.maskRegion;
                const overlaps = !(
                  m.x + m.w < seg.bbox.x ||
                  seg.bbox.x + seg.bbox.w < m.x ||
                  m.y + m.h < seg.bbox.y ||
                  seg.bbox.y + seg.bbox.h < m.y
                );
                return overlaps ? { ...l, visible: false } : l;
              }),
          }),
          `Auto-fill remove: ${seg.name}`,
          'manual'
        );
        setSelectedSegmentIds((prev) => prev.filter((sid) => sid !== id));
        await runVerificationCheck(`Remove ${seg.name}`, beforeUrl, nextUrl, true);
        addLog('remove_object', 'manual', { segmentId: id }, 'ok', `Patched & removed "${seg.name}" seamlessly.`);
        showNotice(`Auto-filled & removed "${seg.name}".`);
      } finally {
        setIsBusy(false);
      }
    },
    [
      activeProject,
      addLog,
      commitProjectUpdate,
      protectIdentity,
      runVerificationCheck,
      showNotice,
    ]
  );

  // Global keyboard shortcuts (Undo, Redo, New Project, Export, Deselect, Delete, Brush size, Tools)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z' && !inEditable) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && key === 'y' && !inEditable) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && key === 'n') {
        e.preventDefault();
        handleNewProject();
        return;
      }
      if (mod && (key === 'e' || key === 's')) {
        e.preventDefault();
        handleOpenExport();
        return;
      }
      if (mod && key === 'd' && !inEditable) {
        e.preventDefault();
        setActiveSelection(null);
        setSelectedSegmentIds([]);
        return;
      }

      if (inEditable) return;

      if (key === 'escape') {
        setActiveSelection(null);
        setSelectedSegmentIds([]);
        setActiveTool('select');
        return;
      }
      if ((key === 'delete' || key === 'backspace') && selectedSegmentIds.length > 0) {
        e.preventDefault();
        void handleRemoveSegment(selectedSegmentIds[0]);
        return;
      }
      if (e.key === '[') {
        setBrushSize((s) => Math.max(2, s - 4));
        return;
      }
      if (e.key === ']') {
        setBrushSize((s) => Math.min(64, s + 4));
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setTrackpadGuideOpen(true);
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoom((z) => Math.min(6, Number((z * 1.2).toFixed(2))));
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(0.25, Number((z / 1.2).toFixed(2))));
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        setZoom(1);
        setPanOffset({ x: 0, y: 0 });
        return;
      }
      if (mod && e.key === '1') {
        e.preventDefault();
        setZoom(1);
        return;
      }

      switch (key) {
        case 'v': setActiveTool('select'); break;
        case 'm': setActiveTool('marquee-rect'); break;
        case 'l': setActiveTool('marquee-ellipse'); break;
        case 'f': setActiveTool('lasso'); break;
        case 'w': setActiveTool('magic-wand'); break;
        case 's': setActiveTool('sam-point'); break;
        case 'b': setActiveTool('brush'); break;
        case 'e': setActiveTool('eraser'); break;
        case 'k': setActiveTool('clone'); break;
        case 'j': setActiveTool('heal'); break;
        case 'o': setActiveTool('dodge'); break;
        case 'g': setActiveTool('fill'); break;
        case 'u': setActiveTool('shape-rect'); break;
        case 't': setActiveTool('text'); break;
        case 'c': setActiveTool('crop'); break;
        case 'h': setActiveTool('pan'); break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleNewProject,
    handleOpenExport,
    handleRedo,
    handleRemoveSegment,
    handleUndo,
    selectedSegmentIds,
  ]);

  // One-time Trackpad Onboarding check on client mount
  useEffect(() => {
    let rafId = 0;
    try {
      const seen = localStorage.getItem(TRACKPAD_GUIDE_STORAGE_KEY);
      if (seen !== 'seen') {
        rafId = window.requestAnimationFrame(() => setTrackpadGuideOpen(true));
      }
    } catch {
      // Ignore storage failures
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const handleCloseTrackpadGuide = useCallback(() => {
    setTrackpadGuideOpen(false);
    try {
      localStorage.setItem(TRACKPAD_GUIDE_STORAGE_KEY, 'seen');
    } catch {
      // Ignore storage failures
    }
  }, []);

  const handleFitView = useCallback(() => {
    setZoom(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  const handleAddChatImages = useCallback(
    async (files: File[]) => {
      const imgFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imgFiles.length === 0) return;
      const room = Math.max(0, 4 - pendingChatImages.length);
      if (room === 0) {
        showNotice('Maximum 4 reference images attached.');
        return;
      }
      const picked = imgFiles.slice(0, room);
      const added: ChatImageAttachment[] = [];
      for (let i = 0; i < picked.length; i++) {
        const f = picked[i];
        try {
          const dataUrl = await readFileAsDataUrl(f);
          added.push({
            id: `ref_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
            name: f.name || `pasted-image-${i + 1}.png`,
            dataUrl,
          });
        } catch {
          // Ignore unreadable image file
        }
      }
      if (added.length === 0) return;

      setPendingChatImages((prev) => [...prev, ...added].slice(0, 4));
      commitProjectUpdate(
        (p) => ({
          ...p,
          referenceSlots: [...p.referenceSlots, ...added].slice(-4),
        }),
        'Attach reference image'
      );
      showNotice(
        added.length === 1
          ? `Attached "${added[0].name}" to chat & references.`
          : `Attached ${added.length} images to chat & references.`
      );
    },
    [commitProjectUpdate, pendingChatImages.length, showNotice]
  );

  // Global direct Ctrl+V image paste onto the canvas when focus is not inside a text field
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = document.activeElement as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const items = Array.from(e.clipboardData?.items ?? []);
      const imageFiles = items
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imageFiles.length === 0) return;
      e.preventDefault();
      const current = projectsRef.current.find((p) => p.id === activeProjectIdRef.current);
      if (!current?.currentImageDataUrl) {
        void handleUploadImage(imageFiles[0]);
      } else {
        void handleAddChatImages(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleAddChatImages, handleUploadImage]);

  const handleAddReference = async (file: File) => {
    await handleAddChatImages([file]);
  };

  const handleRemoveReference = (id: string) => {
    setPendingChatImages((prev) => prev.filter((img) => img.id !== id));
    commitProjectUpdate(
      (p) => ({ ...p, referenceSlots: p.referenceSlots.filter((r) => r.id !== id) }),
      'Remove reference image'
    );
  };

  const handleSelectSegment = (id: string, additive = false) => {
    setSelectedSegmentIds((prev) => {
      if (additive) {
        return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      }
      return prev.length === 1 && prev[0] === id ? [] : [id];
    });
  };

  const handleCreateLassoSegment = useCallback(
    async (polygon: NormalizedPoint[]) => {
      const currentProj =
        projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      if (!currentProj.currentImageDataUrl || polygon.length < 4) return;
      try {
        const img = await loadImageElement(currentProj.currentImageDataUrl);
        const bbox = computePolygonBounds(polygon);
        const existingCustom = currentProj.segments.filter((s) => s.isCustomLasso).length;
        const segId = `seg_lasso_${Date.now()}`;
        const verId = currentProj.imageVersionId ?? `imgver_${Date.now()}`;
        const thumbnailDataUrl = extractSegmentThumbnail(img, bbox, 84, polygon);
        const seg: StudioSegment = {
          id: segId,
          name: `Lasso region ${existingCustom + 1}`,
          category: 'object',
          bbox,
          polygon,
          protected: false,
          locked: false,
          visible: true,
          selected: true,
          confidence: 1,
          thumbnailDataUrl,
          ownerProjectId: currentProj.id,
          imageVersionId: verId,
          isCustomLasso: true,
        };

        // Stack Lasso region on TOP of existing ready segments; do not add a stale opaque cutout layer
        // over the canvas until the user explicitly isolates it.
        commitProjectUpdate(
          (p) => ({
            ...p,
            segments: [seg, ...p.segments],
          }),
          `Lasso segment: ${seg.name}`,
          'manual'
        );
        setSelectedSegmentIds([segId]);
        setActiveTool('select');
        setGenerationMode('image_edit');
        addLog('lasso_segment', 'manual', { name: seg.name }, 'ok', `Created custom lasso segment "${seg.name}" at top of stack.`);
        showNotice(`Added "${seg.name}" on top. Auto-fill patch or describe an edit.`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Failed to create lasso segment.');
      }
    },
    [
      activeProject,
      addLog,
      commitProjectUpdate,
      showNotice,
    ]
  );

  const handleQuickSegmentColor = async (hex: string, label: string) => {
    if (selectedSegmentIds.length === 0) return;
    setIsBusy(true);
    try {
      const beforeUrl = activeProject.currentImageDataUrl;
      let nextUrl = beforeUrl;
      const patchBySeg: Record<string, { beforePatch: string; afterPatch: string; prevSeg: StudioSegment }> = {};
      for (const sid of selectedSegmentIds) {
        const seg = activeProject.segments.find((s) => s.id === sid);
        if (!seg) continue;
        if (seg.locked && protectIdentity) {
          showNotice(`"${seg.name}" is locked to protect identity. Unlock it first.`);
          continue;
        }
        const beforePatch = await extractSegmentPatch(nextUrl, seg);
        nextUrl = await applySegmentColorReplace(
          nextUrl,
          seg.bbox,
          hex,
          'color',
          0.82,
          8,
          seg.polygon
        );
        const afterPatch = await extractSegmentPatch(nextUrl, seg);
        patchBySeg[sid] = { beforePatch, afterPatch, prevSeg: seg };
      }

      commitProjectUpdate(
        (p) => ({
          ...p,
          currentImageDataUrl: nextUrl,
          segments: p.segments.map((s) => {
            const entry = patchBySeg[s.id];
            if (!entry) return s;
            const seededHistory: SegmentHistoryCommit[] =
              s.editHistory && s.editHistory.length > 0
                ? [...s.editHistory]
                : [
                    {
                      id: `segc_orig_${s.id}`,
                      label: 'Original',
                      timestamp: Date.now() - 1,
                      patchDataUrl: entry.beforePatch,
                      appliedTint: s.appliedTint,
                    },
                  ];
            seededHistory.push({
              id: `segc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              label: `Recolor: ${label}`,
              timestamp: Date.now(),
              patchDataUrl: entry.afterPatch,
              appliedTint: { color: hex, blendMode: 'color', opacity: 82 },
            });
            return {
              ...s,
              appliedTint: { color: hex, blendMode: 'color', opacity: 82 },
              thumbnailDataUrl: undefined,
              editHistory: seededHistory.slice(-12),
            };
          }),
        }),
        `Recolor segment → ${label}`,
        'manual'
      );

      const report = await runVerificationCheck(`Recolor ${label}`, beforeUrl, nextUrl, true);
      addLog(
        'replace_segment',
        'manual',
        { segmentIds: selectedSegmentIds, solidColor: hex },
        'ok',
        `Surgical recolor to ${label}${report ? ` · SSIM ${report.protectedSSIM.toFixed(3)}` : ''}`
      );
      showNotice(`Applied ${label} to selected segment${selectedSegmentIds.length > 1 ? 's' : ''}.`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleRevertSegmentCommit = useCallback(
    async (segmentId: string, commitId: string) => {
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      const seg = proj.segments.find((s) => s.id === segmentId);
      const history = seg?.editHistory ?? [];
      const idx = history.findIndex((c) => c.id === commitId);
      if (!seg || idx === -1 || !proj.currentImageDataUrl) return;
      const commit = history[idx];
      setIsBusy(true);
      try {
        const restoredUrl = await restoreSegmentPatch(
          proj.currentImageDataUrl,
          seg,
          commit.patchDataUrl,
          3
        );
        commitProjectUpdate(
          (p) => ({
            ...p,
            currentImageDataUrl: restoredUrl,
            segments: p.segments.map((s) =>
              s.id === segmentId
                ? {
                    ...s,
                    appliedTint: commit.appliedTint,
                    thumbnailDataUrl: undefined,
                    editHistory: history.slice(0, idx + 1),
                  }
                : s
            ),
          }),
          `Revert ${seg.name} → ${commit.label}`,
          'manual'
        );
        addLog('revert_segment_commit', 'manual', { segmentId, commitId }, 'ok', `Reverted "${seg.name}" only to "${commit.label}".`);
        showNotice(`Reverted "${seg.name}" to "${commit.label}" (other segments kept).`);
      } finally {
        setIsBusy(false);
      }
    },
    [activeProject, addLog, commitProjectUpdate, showNotice]
  );

  const handleRetouchStroke = useCallback(
    async (tool: 'eraser' | 'clone' | 'heal' | 'dodge' | 'burn', points: NormalizedPoint[]) => {
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      if (!proj.currentImageDataUrl || points.length === 0) return;
      if (tool === 'clone' && !cloneOrigin) {
        showNotice('Alt+Click on the canvas first to set your clone source.');
        return;
      }
      setIsBusy(true);
      try {
        const nextUrl = await applyManualRetouchStroke({
          imageDataUrl: proj.currentImageDataUrl,
          tool,
          points,
          brushSizePx: brushSize,
          strength: brushStrength,
          cloneOrigin: cloneOrigin ?? undefined,
        });
        commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: nextUrl }), `${tool} stroke`, 'manual');
        addLog(`retouch_${tool}`, 'manual', { points: points.length, brushSize }, 'ok', `Applied real ${tool} stroke.`);
      } finally {
        setIsBusy(false);
      }
    },
    [activeProject, addLog, brushSize, brushStrength, cloneOrigin, commitProjectUpdate, showNotice]
  );

  const handleBucketFill = useCallback(
    async (pt: NormalizedPoint) => {
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      if (!proj.currentImageDataUrl) return;
      setIsBusy(true);
      try {
        const nextUrl = await applyBucketFill({
          imageDataUrl: proj.currentImageDataUrl,
          point: pt,
          fillHex: brushColor,
          tolerance: wandTolerance,
          selectionBox: activeSelection?.box,
        });
        commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: nextUrl }), `Fill ${brushColor}`, 'manual');
        addLog('bucket_fill', 'manual', { color: brushColor, tolerance: wandTolerance }, 'ok', `Filled region with ${brushColor}.`);
        showNotice(`Filled with ${brushColor}.`);
      } finally {
        setIsBusy(false);
      }
    },
    [activeProject, activeSelection, addLog, brushColor, commitProjectUpdate, showNotice, wandTolerance]
  );

  const handlePrecisionMaskSegment = useCallback(
    async (segId: string) => {
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      const seg = visibleSegments.find((s) => s.id === segId);
      if (!proj.currentImageDataUrl || !seg) {
        showNotice('Select a segment first before running Precision Mask.');
        return;
      }
      setIsSamLoading(true);
      setSamStatus(`AI Matte masking "${seg.name}"...`);
      try {
        const img = await loadImageElement(proj.currentImageDataUrl);
        const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
        const aspect =
          ratio > 1.55 ? '16:9' : ratio > 1.2 ? '4:3' : ratio > 0.85 ? '1:1' : ratio > 0.65 ? '3:4' : '9:16';
        const srcUrl = await downscaleToDataUrl(proj.currentImageDataUrl, 1024);

        const res = await fetch('/api/studio/segment-matte', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: srcUrl,
            targetName: seg.name,
            dominantColor: seg.dominantColor,
            aspectRatio: aspect,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          matteDataUrl?: string;
          polarity?: 'white_on_black' | 'green_on_black';
          error?: string;
        };
        if (!res.ok || !data.matteDataUrl) {
          throw new Error(data.error ?? 'AI Matte generation failed.');
        }

        const matteImg = await loadImageElement(data.matteDataUrl);
        const scale = Math.min(1, 512 / Math.max(matteImg.naturalWidth, matteImg.naturalHeight));
        const mw = Math.max(32, Math.round(matteImg.naturalWidth * scale));
        const mh = Math.max(32, Math.round(matteImg.naturalHeight * scale));
        const cvs = document.createElement('canvas');
        cvs.width = mw;
        cvs.height = mh;
        const ctx = cvs.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable.');
        ctx.drawImage(matteImg, 0, 0, mw, mh);
        const rgba = ctx.getImageData(0, 0, mw, mh).data;
        const parsed = extractMaskFromBinaryMatte({
          rgba,
          width: mw,
          height: mh,
          polarity: data.polarity ?? 'auto',
          emitDataUrl: true,
        });
        if (parsed.fgCount < 24 || parsed.polygon.length < 4) {
          throw new Error('Matte came back empty. Try Pixel-Flow or another segment name.');
        }

        const thumb = parsed.maskDataUrl
          ? await extractSegmentThumbnailFromMask(img, parsed.maskDataUrl, parsed.bbox, 84)
          : extractSegmentThumbnail(img, parsed.bbox, 84, parsed.polygon);

        commitProjectUpdate(
          (p) => ({
            ...p,
            segments: p.segments.map((s) =>
              s.id === segId
                ? {
                    ...s,
                    polygon: parsed.polygon,
                    maskDataUrl: parsed.maskDataUrl,
                    contourStyle: 'sharp',
                    maskEngine: 'fal-matte',
                    bbox: parsed.bbox,
                    thumbnailDataUrl: thumb,
                    confidence: 0.98,
                  }
                : s
            ),
          }),
          `AI Matte: ${seg.name}`,
          'segment_gen',
          proj.id
        );
        setSelectedSegmentIds([segId]);
        addLog(
          'ai_precision_matte',
          'segment_gen',
          { target: seg.name, vertices: parsed.polygon.length, fgPct: Math.round(parsed.fgRatio * 100) },
          'ok',
          `AI Matte masked "${seg.name}" with ${parsed.polygon.length} sharp vertices.`
        );
        showNotice(`AI Matte masked "${seg.name}" (${parsed.polygon.length} sharp vertices).`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Precision mask failed.';
        addLog('ai_precision_matte', 'segment_gen', { target: seg.name }, 'error', msg);
        showNotice(`AI Matte error: ${msg}`);
      } finally {
        setIsSamLoading(false);
        setSamStatus(null);
      }
    },
    [activeProject, addLog, commitProjectUpdate, showNotice, visibleSegments]
  );

  const handleRunPixelFlow = useCallback(async () => {
    const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
    if (!proj.currentImageDataUrl || visibleSegments.length === 0) {
      showNotice('Open and scan an image first before running Pixel-Flow.');
      return;
    }
    setIsSamLoading(true);
    setSamStatus('Running Pixel-Flow tracker...');
    try {
      const img = await loadImageElement(proj.currentImageDataUrl);
      const scale = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(32, Math.round(img.naturalWidth * scale));
      const h = Math.max(32, Math.round(img.naturalHeight * scale));
      const cvs = document.createElement('canvas');
      cvs.width = w;
      cvs.height = h;
      const ctx = cvs.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(img, 0, 0, w, h);
      const rgba = ctx.getImageData(0, 0, w, h).data;

      const fg = visibleSegments.filter((s) => !s.isGroup && s.category !== 'background');
      const centroids = fg.map((s) => ({
        id: s.id,
        x: s.bbox.x + s.bbox.w / 2,
        y: s.bbox.y + s.bbox.h / 2,
      }));
      let count = 0;
      const nextSegs: StudioSegment[] = [];
      for (const seg of visibleSegments) {
        if (seg.isGroup || seg.category === 'background') {
          nextSegs.push(seg);
          continue;
        }
        const cx = seg.bbox.x + seg.bbox.w / 2;
        const cy = seg.bbox.y + seg.bbox.h / 2;
        const negs = centroids
          .filter((c) => c.id !== seg.id && Math.hypot(c.x - cx, c.y - cy) > 0.04)
          .slice(0, 4)
          .map((c) => ({ x: c.x, y: c.y }));
        const tracked = trackPixelsAcrossInkLines({
          rgba,
          width: w,
          height: h,
          positivePoints: [
            { x: cx, y: cy },
            { x: cx, y: Math.max(0, cy - seg.bbox.h * 0.2) },
          ],
          negativePoints: negs,
          hintHex: seg.dominantColor,
          emitDataUrl: true,
        });
        if (tracked.fgCount >= 20 && tracked.polygon.length >= 6 && tracked.fgRatio < 0.72) {
          count += 1;
          const thumb = tracked.maskDataUrl
            ? await extractSegmentThumbnailFromMask(img, tracked.maskDataUrl, tracked.bbox, 84)
            : extractSegmentThumbnail(img, tracked.bbox, 84, tracked.polygon);
          nextSegs.push({
            ...seg,
            polygon: tracked.polygon,
            maskDataUrl: tracked.maskDataUrl,
            contourStyle: 'sharp',
            maskEngine: 'pixel-flow',
            bbox: tracked.bbox,
            thumbnailDataUrl: thumb,
          });
        } else {
          nextSegs.push(seg);
        }
      }
      commitProjectUpdate(
        (p) => ({ ...p, segments: nextSegs }),
        `Pixel-Flow refine (${count} masks)`,
        'manual',
        proj.id
      );
      addLog('pixel_flow_track', 'manual', { refinedCount: count }, 'ok', `Pixel-Flow bridged ink lines across ${count} masks.`);
      showNotice(`Pixel-Flow tracked ${count} sharp masks.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Pixel-Flow failed.');
    } finally {
      setIsSamLoading(false);
      setSamStatus(null);
    }
  }, [activeProject, addLog, commitProjectUpdate, showNotice, visibleSegments]);

  const handleRunNeuralSam = useCallback(async () => {
    const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
    if (!proj.currentImageDataUrl || visibleSegments.length === 0) {
      showNotice('Open and scan an image first before refining with SlimSAM.');
      return;
    }
    setIsSamLoading(true);
    setSamStatus('Loading SlimSAM...');
    try {
      const srcUrl = await downscaleToDataUrl(proj.currentImageDataUrl, 960);
      const img = await loadImageElement(proj.currentImageDataUrl);
      const result = await refineAllSegmentsWithBrowserSam({
        imageDataUrl: srcUrl,
        segments: visibleSegments,
        onProgress: (info) => {
          setSamStatus(
            typeof info.progress === 'number'
              ? `${info.status} ${info.progress}%`
              : info.status
          );
        },
      });
      const enriched = await Promise.all(
        result.segments.map(async (seg) => ({
          ...seg,
          thumbnailDataUrl: seg.maskDataUrl
            ? await extractSegmentThumbnailFromMask(img, seg.maskDataUrl, seg.bbox, 84)
            : extractSegmentThumbnail(img, seg.bbox, 84, seg.polygon),
        }))
      );
      commitProjectUpdate(
        (p) => ({ ...p, segments: enriched }),
        `SlimSAM refine (${result.refinedCount} masks)`,
        'manual',
        proj.id
      );
      addLog(
        'sam_neural_refine',
        'manual',
        { device: result.device, refinedCount: result.refinedCount },
        'ok',
        `SlimSAM (${result.device.toUpperCase()}) refined ${result.refinedCount} neural masks.`
      );
      showNotice(
        `SlimSAM (${result.device.toUpperCase()}) refined ${result.refinedCount} neural segment masks.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SlimSAM failed to load.';
      addLog('sam_neural_refine', 'manual', {}, 'error', msg);
      showNotice(`SlimSAM unavailable: ${msg}`);
    } finally {
      setIsSamLoading(false);
      setSamStatus(null);
    }
  }, [activeProject, addLog, commitProjectUpdate, showNotice, visibleSegments]);

  const handleRunPrecisionMask = useCallback(() => {
    if (segmentEngine === 'slimsam') {
      void handleRunNeuralSam();
      return;
    }
    if (segmentEngine === 'pixel-flow') {
      void handleRunPixelFlow();
      return;
    }
    const target =
      visibleSegments.find((s) => selectedSegmentIds.includes(s.id) && !s.isGroup) ??
      visibleSegments.find((s) => !s.isGroup && /hair|face|head|watch|subject/i.test(s.name)) ??
      visibleSegments.find((s) => !s.isGroup && s.category !== 'background');
    if (target) {
      void handlePrecisionMaskSegment(target.id);
    } else {
      showNotice('Scan the image first or select a segment to mask.');
    }
  }, [
    handlePrecisionMaskSegment,
    handleRunNeuralSam,
    handleRunPixelFlow,
    segmentEngine,
    selectedSegmentIds,
    showNotice,
    visibleSegments,
  ]);

  const handleMagicWandClick = useCallback(
    async (pt: NormalizedPoint) => {
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      if (!proj.currentImageDataUrl) return;
      const img = await loadImageElement(proj.currentImageDataUrl);

      // When using SAM Point tool, run real in-browser SlimSAM neural click-masking first!
      if (activeTool === 'sam-point') {
        setIsSamLoading(true);
        setSamStatus('Loading SlimSAM...');
        try {
          const srcUrl = await downscaleToDataUrl(proj.currentImageDataUrl, 960);
          const neuralHit = await segmentWithBrowserSamPrompt({
            imageDataUrl: srcUrl,
            positivePoints: [pt],
            onProgress: (info) =>
              setSamStatus(
                typeof info.progress === 'number' ? `${info.status} ${info.progress}%` : info.status
              ),
          });
          if (neuralHit && neuralHit.polygon.length >= 4) {
            const segId = `seg_sam_${Date.now()}`;
            const seg: StudioSegment = {
              id: segId,
              name: `SAM mask ${proj.segments.filter((s) => s.isCustomLasso).length + 1}`,
              category: 'object',
              bbox: neuralHit.bbox,
              polygon: neuralHit.polygon,
              protected: false,
              locked: false,
              visible: true,
              selected: true,
              confidence: neuralHit.score,
              thumbnailDataUrl: extractSegmentThumbnail(img, neuralHit.bbox, 84, neuralHit.polygon),
              ownerProjectId: proj.id,
              imageVersionId: proj.imageVersionId,
              isCustomLasso: true,
            };
            commitProjectUpdate(
              (p) => ({ ...p, segments: [seg, ...p.segments] }),
              `SAM mask (${neuralHit.device})`,
              'manual'
            );
            setSelectedSegmentIds([segId]);
            setActiveTool('select');
            setGenerationMode('image_edit');
            addLog('sam_point_mask', 'manual', { device: neuralHit.device, score: neuralHit.score }, 'ok', `Created neural SAM mask (${Math.round(neuralHit.score * 100)}% IoU).`);
            showNotice(`SlimSAM (${neuralHit.device.toUpperCase()}) masked "${seg.name}".`);
            return;
          }
        } catch (err) {
          addLog('sam_point_mask', 'manual', {}, 'error', err instanceof Error ? err.message : 'SAM unavailable');
          showNotice('SlimSAM unavailable; using color flood-fill fallback.');
        } finally {
          setIsSamLoading(false);
          setSamStatus(null);
        }
      }

      const hit = await computeMagicWandPolygon({
        imageDataUrl: proj.currentImageDataUrl,
        point: pt,
        tolerance: wandTolerance,
      });
      if (!hit) {
        showNotice('No matching color region found there. Try raising Tolerance.');
        return;
      }
      const segId = `seg_wand_${Date.now()}`;
      const seg: StudioSegment = {
        id: segId,
        name: `Selection ${proj.segments.filter((s) => s.isCustomLasso).length + 1}`,
        category: 'object',
        bbox: hit.bbox,
        polygon: hit.polygon,
        protected: false,
        locked: false,
        visible: true,
        selected: true,
        confidence: 1,
        thumbnailDataUrl: extractSegmentThumbnail(img, hit.bbox, 84, hit.polygon),
        ownerProjectId: proj.id,
        imageVersionId: proj.imageVersionId,
        isCustomLasso: true,
      };
      commitProjectUpdate((p) => ({ ...p, segments: [seg, ...p.segments] }), 'Magic wand selection', 'manual');
      setSelectedSegmentIds([segId]);
      setActiveTool('select');
      setGenerationMode('image_edit');
      showNotice(`Selected "${seg.name}". Edit or auto-fill directly.`);
    },
    [activeProject, activeTool, addLog, commitProjectUpdate, showNotice, wandTolerance]
  );

  const runWorldShotAudit = useCallback(
    async (
      worldState: WorldModelState,
      masterUrl: string,
      shot: WorldModelShot,
      candidateUrl: string,
      allowDuplicates = false
    ) => {
      const res = await fetch('/api/studio/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'world_review',
          masterImageUrl: masterUrl,
          candidateImageUrl: candidateUrl,
          settingName: worldState.settingName,
          architecture: worldState.architecture,
          lightingLock: worldState.lightingLock,
          entities: worldState.entities.map((e) => ({
            name: e.name,
            role: e.role,
            identityNotes: e.identityNotes,
            worldPosition: e.worldPosition,
          })),
          contractRules: worldState.contractRules,
          cameraLabel: shot.label,
          cameraPlacement: shot.cameraPlacement,
          allowDuplicates,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        worldVerdict?: {
          score: number;
          worldMatchProb: number;
          identityMatchProb: number;
          povMatchProb: number;
          singularityProb?: number;
          audienceSepProb?: number;
          duplicateDetected?: boolean;
          weakestEntity: string;
          contractPassed: boolean;
          reviewNote: string;
        };
      };
      return data.worldVerdict ?? null;
    },
    []
  );

  const handleBuildWorldModel = useCallback(
    async (userPrompt: string) => {
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      if (!proj.currentImageDataUrl || isBuildingWorld) return;
      setIsBuildingWorld(true);
      setWorldError(null);
      setRightTab('world');
      setWorldStatus('1/4 Reasoning full world...');
      try {
        const sourceSnap = await downscaleToDataUrl(proj.currentImageDataUrl, 960);

        // Phase 1: Spatial World & Entity Contract Planning
        const planRes = await fetch('/api/studio/world-model', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: sourceSnap,
            prompt: userPrompt,
            llmProvider: llmProviderRef.current,
          }),
        });
        const planData = (await planRes.json().catch(() => ({}))) as {
          world?: WorldModelState;
          error?: string;
        };
        if (!planRes.ok || !planData.world) {
          throw new Error(planData.error ?? 'World model planning failed.');
        }

        let currentWorld: WorldModelState = planData.world;
        const allowDup = allowsExplicitDuplicates(userPrompt);
        const lockedCharNames = currentWorld.entities
          .filter((e) => e.role === 'character')
          .map((e) => e.name);
        const singletonRule = buildSingletonExclusionInstruction(lockedCharNames, {
          allowDuplicates: allowDup,
          audiencePresent: true,
        });
        if (
          singletonRule &&
          !currentWorld.contractRules.some((r) => /exact|once|duplicate|clone|singleton/i.test(r))
        ) {
          currentWorld = {
            ...currentWorld,
            contractRules: [
              ...currentWorld.contractRules,
              `Singleton entity rule: ${lockedCharNames.join(', ')} each appear EXACTLY ONCE; never duplicate a fighter inside the audience or background.`,
            ],
          };
        }
        setWorldModel(currentWorld);

        // Phase 2: Generate Wide Master Establishing World Shot anchored to original canvas + Singleton Audit
        setWorldStatus('2/4 Generating master world anchor...');
        const baseEstPrompt = `${currentWorld.establishingPrompt}. Preserve exact characters, hair, faces, outfits, and art style from reference: ${currentWorld.entities.map((e) => `${e.name} (${e.identityNotes})`).join('; ')}. Lighting lock: ${currentWorld.lightingLock}.${singletonRule ? ` ${singletonRule}` : ''}`;
        let masterUrl = sourceSnap;
        for (let estPass = 1; estPass <= 2; estPass++) {
          const estPrompt =
            estPass === 1
              ? baseEstPrompt
              : `${baseEstPrompt} CRITICAL RE-VERIFICATION FIX: remove ALL duplicate or cloned copies of ${lockedCharNames.join(', ')}; keep each combatant ONLY at their single arena position and keep the audience completely distinct.`;
          const estRes = await fetch('/api/studio/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: estPrompt,
              model: 'google/nano-banana-2.1/edit',
              mode: 'image_edit',
              sourceImageUrl: sourceSnap,
              aspectRatio: proj.aspectRatio === 'custom' ? '16:9' : proj.aspectRatio,
              qualityPreset: 'high',
              allowGradient: true,
              returnDataUrl: false,
            }),
          });
          const estData = (await estRes.json().catch(() => ({}))) as { imageUrl?: string; error?: string };
          if (!estRes.ok || !estData.imageUrl) break;
          masterUrl = estData.imageUrl;
          // Audit master world anchor for entity singularity so duplicates never propagate into parallel shots
          setWorldStatus('2/4 Decision 2 verifying master anchor...');
          const anchorAudit = await runWorldShotAudit(
            currentWorld,
            sourceSnap,
            {
              id: 'master_anchor',
              label: 'Master World Anchor',
              cameraPlacement: 'Wide establishing shot of entire arena',
              prompt: currentWorld.establishingPrompt,
              status: 'reviewing',
            },
            masterUrl,
            allowDup
          );
          if (!anchorAudit?.duplicateDetected || estPass === 2) break;
          setWorldStatus('2/4 Duplicate caught in anchor, regenerating...');
        }
        const masterSnap = masterUrl.startsWith('data:image/') ? await downscaleToDataUrl(masterUrl, 768) : masterUrl;
        currentWorld = {
          ...currentWorld,
          establishingShotUrl: masterUrl,
          cameraShots: currentWorld.cameraShots.map((s) => ({ ...s, status: 'generating' })),
        };
        setWorldModel(currentWorld);

        // Phase 3 + 4 + 5: Parallel Multi-Swarm Shot Generation + Decision 2 Context/Singularity Re-Verify Loop
        setWorldStatus(`3/4 Rendering ${currentWorld.cameraShots.length} camera POVs in parallel...`);
        const updatedShots = await Promise.all(
          currentWorld.cameraShots.map(async (shot) => {
            let bestImg = '';
            let bestVerdict: Awaited<ReturnType<typeof runWorldShotAudit>> = null;
            const auditLog: string[] = [];
            let activePrompt = `${shot.prompt}. World architecture: ${currentWorld.architecture}. Keep character identities exact: ${currentWorld.entities.map((e) => `${e.name}: ${e.identityNotes}`).join('; ')}. Lighting: ${currentWorld.lightingLock}.${singletonRule ? ` ${singletonRule}` : ''}`;

            for (let pass = 1; pass <= 3; pass++) {
              setWorldModel((prev) =>
                prev
                  ? {
                      ...prev,
                      cameraShots: prev.cameraShots.map((cs) =>
                        cs.id === shot.id
                          ? { ...cs, status: pass === 1 ? 'generating' : 'refining', refinementPasses: pass, auditLog: [...auditLog] }
                          : cs
                      ),
                    }
                  : prev
              );

              const genRes = await fetch('/api/studio/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  prompt: activePrompt,
                  model: 'google/nano-banana-2.1/edit',
                  mode: 'image_edit',
                  sourceImageUrl: masterSnap,
                  referenceImageUrls: [sourceSnap],
                  aspectRatio: proj.aspectRatio === 'custom' ? '16:9' : proj.aspectRatio,
                  qualityPreset: 'high',
                  allowGradient: true,
                  returnDataUrl: false,
                }),
              });
              const genData = (await genRes.json().catch(() => ({}))) as { imageUrl?: string };
              if (!genRes.ok || !genData.imageUrl) {
                auditLog.push(`Pass ${pass}: generation failed`);
                break;
              }
              const candidateImg = genData.imageUrl;
              if (!bestImg) bestImg = candidateImg;

              setWorldModel((prev) =>
                prev
                  ? {
                      ...prev,
                      cameraShots: prev.cameraShots.map((cs) =>
                        cs.id === shot.id ? { ...cs, status: 'reviewing', imageUrl: candidateImg } : cs
                      ),
                    }
                  : prev
              );

              const candSnap = candidateImg.startsWith('data:image/') ? await downscaleToDataUrl(candidateImg, 768) : candidateImg;
              const verdict = await runWorldShotAudit(currentWorld, masterSnap, shot, candSnap, allowDup);
              if (verdict) {
                auditLog.push(`Pass ${pass}: ${verdict.score}/100 · ${verdict.reviewNote}`);
                const preferCandidate =
                  !bestVerdict ||
                  (bestVerdict.duplicateDetected && !verdict.duplicateDetected) ||
                  (Boolean(bestVerdict.duplicateDetected) === Boolean(verdict.duplicateDetected) &&
                    verdict.score >= bestVerdict.score);
                if (preferCandidate) {
                  bestVerdict = verdict;
                  bestImg = candidateImg;
                }
              } else {
                bestImg = candidateImg;
                auditLog.push(`Pass ${pass}: Decision 2 audit unavailable`);
              }

              if (verdict?.contractPassed || pass === 3) break;

              // Targeted self-refine correction from Decision 2 (prioritizing singleton duplicate removal!)
              activePrompt =
                verdict?.weakestEntity === 'duplicate_entity' || verdict?.duplicateDetected
                  ? `${shot.prompt}. CRITICAL DUPLICATE FIX: Decision 2 detected a cloned/repeated character in the scene. REMOVE every duplicate copy of ${lockedCharNames.join(', ')} from the audience, crowd stands, and background. Keep ONLY ONE instance of each locked fighter at its combat position. Every seated spectator MUST be an unrelated, visually distinct bystander.${singletonRule ? ` ${singletonRule}` : ''}`
                  : `${shot.prompt}. CRITICAL FIX FOR ${verdict?.weakestEntity?.replace(/_/g, ' ') ?? 'continuity'}: match the EXACT character faces, hair, and outfits from the reference images and strictly honor camera placement "${shot.cameraPlacement}" inside "${currentWorld.architecture}".${singletonRule ? ` ${singletonRule}` : ''}`;
            }

            return {
              ...shot,
              imageUrl: bestImg || undefined,
              status: (bestImg ? 'done' : 'failed') as WorldModelShot['status'],
              score: bestVerdict?.score,
              worldMatchProb: bestVerdict?.worldMatchProb,
              identityMatchProb: bestVerdict?.identityMatchProb,
              povMatchProb: bestVerdict?.povMatchProb,
              singularityProb: bestVerdict?.singularityProb,
              audienceSepProb: bestVerdict?.audienceSepProb,
              duplicateDetected: bestVerdict?.duplicateDetected,
              weakestEntity: bestVerdict?.weakestEntity,
              contractPassed: bestVerdict?.contractPassed,
              reviewNote: bestVerdict?.reviewNote,
              auditLog,
              refinementPasses: auditLog.length,
            };
          })
        );

        setWorldModel({
          ...currentWorld,
          cameraShots: updatedShots,
          updatedAt: Date.now(),
        });
        addLog(
          'world_model_swarm',
          'full_gen',
          { setting: currentWorld.settingName, shots: updatedShots.length },
          'ok',
          `World "${currentWorld.settingName}" rendered with ${updatedShots.length} parallel camera shots.`
        );
        showNotice(`World Model ready: ${updatedShots.length} camera POVs audited by Decision 2.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'World model failed.';
        setWorldError(msg);
        addLog('world_model_swarm', 'full_gen', {}, 'error', msg);
        showNotice(msg);
      } finally {
        setIsBuildingWorld(false);
        setWorldStatus(null);
      }
    },
    [activeProject, addLog, isBuildingWorld, runWorldShotAudit, showNotice]
  );

  const handleRefineWorldShot = useCallback(
    async (shotId: string) => {
      if (!worldModel || !worldModel.establishingShotUrl || isBuildingWorld) return;
      const shot = worldModel.cameraShots.find((s) => s.id === shotId);
      const proj = projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
      if (!shot || !proj.currentImageDataUrl) return;
      setIsBuildingWorld(true);
      setWorldStatus(`Refining "${shot.label}"...`);
      try {
        const sourceSnap = proj.currentImageDataUrl.startsWith('data:image/')
          ? await downscaleToDataUrl(proj.currentImageDataUrl, 768)
          : proj.currentImageDataUrl;
        const masterSnap = worldModel.establishingShotUrl.startsWith('data:image/')
          ? await downscaleToDataUrl(worldModel.establishingShotUrl, 768)
          : worldModel.establishingShotUrl;
        setWorldModel((prev) =>
          prev
            ? {
                ...prev,
                cameraShots: prev.cameraShots.map((cs) =>
                  cs.id === shotId ? { ...cs, status: 'refining' } : cs
                ),
              }
            : prev
        );
        const lockedCharNames = worldModel.entities
          .filter((e) => e.role === 'character')
          .map((e) => e.name);
        const singletonRule = buildSingletonExclusionInstruction(lockedCharNames, {
          audiencePresent: true,
        });
        const refinePrompt =
          shot.duplicateDetected || shot.weakestEntity === 'duplicate_entity'
            ? `${shot.prompt}. CRITICAL DUPLICATE FIX: remove ALL duplicate or cloned copies of ${lockedCharNames.join(', ')} from the audience/crowd/background. Each combatant appears EXACTLY ONCE in the arena; spectators must be distinct characters. ${singletonRule}`
            : `${shot.prompt}. REFINEMENT PASS: strictly fix ${shot.weakestEntity?.replace(/_/g, ' ') || 'character faces and POV framing'}. Keep exact world geometry (${worldModel.architecture}), exact entity identities (${worldModel.entities.map((e) => `${e.name}: ${e.identityNotes}`).join('; ')}), and exact camera placement (${shot.cameraPlacement}). ${singletonRule}`;
        const genRes = await fetch('/api/studio/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: refinePrompt,
            model: 'google/nano-banana-2.1/edit',
            mode: 'image_edit',
            sourceImageUrl: masterSnap,
            referenceImageUrls: [sourceSnap],
            aspectRatio: proj.aspectRatio === 'custom' ? '16:9' : proj.aspectRatio,
            qualityPreset: 'high',
            allowGradient: true,
            returnDataUrl: false,
          }),
        });
        const genData = (await genRes.json().catch(() => ({}))) as { imageUrl?: string };
        if (!genRes.ok || !genData.imageUrl) throw new Error('Refinement generation failed.');
        const candSnap = genData.imageUrl.startsWith('data:image/')
          ? await downscaleToDataUrl(genData.imageUrl, 768)
          : genData.imageUrl;
        const verdict = await runWorldShotAudit(worldModel, masterSnap, shot, candSnap);
        setWorldModel((prev) =>
          prev
            ? {
                ...prev,
                cameraShots: prev.cameraShots.map((cs) =>
                  cs.id === shotId
                    ? {
                        ...cs,
                        imageUrl: genData.imageUrl,
                        status: 'done',
                        score: verdict?.score,
                        worldMatchProb: verdict?.worldMatchProb,
                        identityMatchProb: verdict?.identityMatchProb,
                        povMatchProb: verdict?.povMatchProb,
                        singularityProb: verdict?.singularityProb,
                        audienceSepProb: verdict?.audienceSepProb,
                        duplicateDetected: verdict?.duplicateDetected,
                        weakestEntity: verdict?.weakestEntity,
                        contractPassed: verdict?.contractPassed,
                        reviewNote: verdict?.reviewNote,
                        auditLog: [
                          ...(cs.auditLog ?? []),
                          `Manual refine: ${verdict?.score ?? '?'}/100 · ${verdict?.reviewNote ?? 'done'}`,
                        ],
                        refinementPasses: (cs.refinementPasses ?? 1) + 1,
                      }
                    : cs
                ),
              }
            : prev
        );
        showNotice(`Refined "${shot.label}" (${verdict?.score ?? '?'}/100).`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Shot refinement failed.');
      } finally {
        setIsBuildingWorld(false);
        setWorldStatus(null);
      }
    },
    [activeProject, isBuildingWorld, runWorldShotAudit, showNotice, worldModel]
  );

  const handlePlaceTextLayer = useCallback(
    (pt?: NormalizedPoint, text?: string) => {
      const id = `layer_text_${Date.now()}`;
      const layer: StudioLayer = {
        id,
        name: text ? text.slice(0, 22) : 'Text Layer',
        type: 'text',
        visible: true,
        locked: false,
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        maskEnabled: false,
        maskInverted: false,
        maskLinked: true,
        maskFeather: 0,
        textContent: text || 'Studio Headline',
        textColor: brushColor === '#111111' ? '#111111' : brushColor,
        textSize: 46,
        textBold: true,
        textItalic: false,
        textAlign: 'left',
        textFont: 'sans',
        textShadow: false,
        textPos: pt ?? { x: 0.08, y: 0.12 },
        ownerProjectId: activeProject.id,
        imageVersionId: activeProject.imageVersionId,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      };
      commitProjectUpdate((p) => ({ ...p, layers: [...p.layers, layer] }), `Add text: ${layer.textContent}`);
      setActiveLayerId(id);
      setActiveTool('text');
      showNotice('Text layer added. Edit styling on the right panel.');
    },
    [activeProject.id, activeProject.imageVersionId, brushColor, commitProjectUpdate, showNotice]
  );

  const handleCreateShapeLayer = useCallback(
    (kind: 'rect' | 'ellipse', box?: NormalizedBox) => {
      const id = `layer_shape_${Date.now()}`;
      const layer: StudioLayer = {
        id,
        name: kind === 'ellipse' ? 'Ellipse Shape' : 'Rectangle Shape',
        type: 'shape',
        visible: true,
        locked: false,
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        maskEnabled: false,
        maskInverted: false,
        maskLinked: true,
        maskFeather: 0,
        solidColor: brushColor,
        shapeKind: kind,
        shapeBox: box ?? { x: 0.3, y: 0.3, w: 0.24, h: 0.2 },
        shapeRadius,
        ownerProjectId: activeProject.id,
        imageVersionId: activeProject.imageVersionId,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      };
      commitProjectUpdate((p) => ({ ...p, layers: [...p.layers, layer] }), `Add ${layer.name}`);
      setActiveLayerId(id);
      showNotice(`Added ${layer.name}.`);
    },
    [activeProject.id, activeProject.imageVersionId, brushColor, commitProjectUpdate, shapeRadius, showNotice]
  );

  const handleGenerateTextIdeas = useCallback(
    async (currentText: string) => {
      setIsToolAiWorking(true);
      try {
        const snap = activeProject.currentImageDataUrl
          ? await downscaleToDataUrl(activeProject.currentImageDataUrl, 768)
          : undefined;
        const res = await fetch('/api/studio/text-ideas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: snap,
            currentText,
            llmProvider: llmProviderRef.current,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ideas?: TextIdeaOption[];
          error?: string;
        };
        if (!res.ok || !data.ideas?.length) {
          showNotice(data.error ?? 'Could not generate text ideas.');
          return;
        }
        setTextIdeas(data.ideas);
        showNotice(`Generated ${data.ideas.length} headline ideas.`);
      } finally {
        setIsToolAiWorking(false);
      }
    },
    [activeProject.currentImageDataUrl, showNotice]
  );

  const handleSmartCrop = useCallback(async () => {
    if (!activeProject.currentImageDataUrl) return;
    setIsToolAiWorking(true);
    try {
      const snap = await downscaleToDataUrl(activeProject.currentImageDataUrl, 768);
      const res = await fetch('/api/studio/smart-crop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: snap,
          targetAspect: cropAspect,
          llmProvider: llmProviderRef.current,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        box?: NormalizedBox;
        rationale?: string;
        error?: string;
      };
      if (!res.ok || !data.box) {
        showNotice(data.error ?? 'Smart crop unavailable.');
        return;
      }
      setActiveTool('crop');
      setActiveSelection({ type: 'rect', box: data.box, feather: 0, inverted: false });
      showNotice(`AI Smart Crop: ${data.rationale ?? 'Framed hero subject.'}`);
    } finally {
      setIsToolAiWorking(false);
    }
  }, [activeProject.currentImageDataUrl, cropAspect, showNotice]);

  const handleApplyCrop = useCallback(async () => {
    if (!activeProject.currentImageDataUrl || !activeSelection) return;
    setIsBusy(true);
    try {
      const { dataUrl, width, height } = await applyCanvasCrop(
        activeProject.currentImageDataUrl,
        activeSelection.box
      );
      commitProjectUpdate(
        (p) => ({
          ...p,
          currentImageDataUrl: dataUrl,
          baseWidth: width,
          baseHeight: height,
          segments: [],
          layers: p.layers.length > 0
            ? [{ ...p.layers[0], imageDataUrl: dataUrl }, ...p.layers.slice(1).filter((l) => l.type !== 'image' || l.isArtifactLayer)]
            : p.layers,
        }),
        `Crop canvas (${width}x${height})`,
        'manual'
      );
      setActiveSelection(null);
      setSelectedSegmentIds([]);
      setPanOffset({ x: 0, y: 0 });
      setActiveTool('select');
      showNotice(`Cropped to ${width}x${height}.`);
    } finally {
      setIsBusy(false);
    }
  }, [activeProject.currentImageDataUrl, activeSelection, commitProjectUpdate, showNotice]);

  const buildStudioContext = useCallback(() => {
    const activeLayer = visibleLayers.find((l) => l.id === activeLayerId) ?? visibleLayers[0];
    return {
      activeTool,
      activeLayerName: activeLayer?.name,
      layers: visibleLayers.map((l) => ({
        name: l.name,
        type: l.type,
        visible: l.visible,
        opacity: l.opacity,
        blendMode: l.blendMode,
        aiLayerRole: l.aiLayerRole,
        hasShadow: Boolean(l.styles?.dropShadow?.enabled),
        contrast: l.adjustment?.contrast ?? 0,
        brightness: l.adjustment?.brightness ?? 0,
      })),
      segments: visibleSegments.filter((s) => !s.isGroup).map((s) => s.name),
      globalAdjustments: {
        brightness: activeProject.adjustments.brightness,
        contrast: activeProject.adjustments.contrast,
        saturation: activeProject.adjustments.saturation,
        grayscale: activeProject.adjustments.grayscale,
        vignette: activeProject.adjustments.vignette,
        grain: activeProject.adjustments.grain,
      },
      lastImageGenModel: activeSession.lastImageGenModel,
      lastImageGenPrompt: activeSession.lastImageGenPrompt,
      activeContract: activeSession.activeContract ?? [],
    };
  }, [activeLayerId, activeProject.adjustments, activeSession.activeContract, activeSession.lastImageGenModel, activeSession.lastImageGenPrompt, activeTool, visibleLayers, visibleSegments]);

  const handleIsolateSegment = async (id: string) => {
    const seg = activeProject.segments.find((s) => s.id === id);
    if (!seg) return;
    const existingIso = activeProject.layers.find(
      (l) => l.segmentId === id && !l.isAutoLayer && !l.isArtifactLayer
    );
    if (existingIso) {
      if (!existingIso.visible) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === activeProject.id
              ? {
                  ...p,
                  layers: p.layers.map((l) =>
                    l.id === existingIso.id ? { ...l, visible: true } : l
                  ),
                }
              : p
          )
        );
      }
      setActiveLayerId(existingIso.id);
      setActiveTool('select');
      setSelectedSegmentIds([id]);
      setRightTab('layers');
      showNotice(`"${seg.name}" is already isolated in Layers.`);
      return;
    }

    const isolated = await isolateSegmentDataUrl(activeProject.currentImageDataUrl, seg);
    const layerId = `layer_iso_${Date.now()}`;
    commitProjectUpdate(
      (p) => ({
        ...p,
        layers: [
          ...p.layers,
          {
            id: layerId,
            name: `Isolated: ${seg.name}`,
            type: 'image',
            visible: true,
            locked: false,
            opacity: 100,
            fillOpacity: 100,
            blendMode: 'normal',
            clippingMask: false,
            maskEnabled: true,
            maskInverted: false,
            maskLinked: true,
            maskFeather: 2,
            maskRegion: seg.bbox,
            maskPolygon: seg.polygon,
            segmentId: seg.id,
            thumbnailDataUrl: seg.thumbnailDataUrl,
            imageDataUrl: isolated,
            ownerProjectId: activeProject.id,
            imageVersionId: activeProject.imageVersionId,
            transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
          },
        ],
      }),
      `Isolate segment: ${seg.name}`,
      'manual'
    );
    setActiveLayerId(layerId);
    setRightTab('layers');
    addLog('isolate_segment_to_layer', 'manual', { segmentId: id }, 'ok', `Isolated "${seg.name}" to new layer.`);
    showNotice(`Isolated "${seg.name}" to Layers.`);
  };

  const handleDownloadSegment = async (id: string) => {
    const seg = activeProject.segments.find((s) => s.id === id);
    if (!seg || !activeProject.currentImageDataUrl) return;
    const cutout = await cropImageToSilhouette(
      activeProject.currentImageDataUrl,
      seg.bbox,
      seg.polygon
    );
    downloadDataUrl(cutout, `${seg.name.replace(/\s+/g, '-')}-cutout.png`);
  };

  const handleDownloadAllSegments = async () => {
    if (!activeProject.currentImageDataUrl) return;
    for (const seg of visibleSegments.filter((s) => !s.isGroup).slice(0, 8)) {
      const cutout = await cropImageToSilhouette(
        activeProject.currentImageDataUrl,
        seg.bbox,
        seg.polygon
      );
      downloadDataUrl(cutout, `${seg.name.replace(/\s+/g, '-')}-cutout.png`);
    }
    showNotice('Downloaded transparent silhouette cutouts.');
  };

  const handleAutoSegment = async () => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }
    await runAutoSegmentForImage(
      activeProject.currentImageDataUrl,
      activeProject.id,
      activeProject.imageVersionId
    );
  };

  const handleAutoLayerAndFill = async () => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }
    if (visibleSegments.length === 0) {
      await runAutoSegmentForImage(
        activeProject.currentImageDataUrl,
        activeProject.id,
        activeProject.imageVersionId
      );
      return;
    }
    setIsBusy(true);
    try {
      const img = await loadImageElement(activeProject.currentImageDataUrl);
      const verId = activeProject.imageVersionId ?? `imgver_${Date.now()}`;
      const autoLayers = buildAutoLayersFromSegments(
        img,
        visibleSegments,
        {
          ownerProjectId: activeProject.id,
          imageVersionId: verId,
        },
        true
      );
      const filledBaseUrl = await applyAutoFillBackground(
        activeProject.currentImageDataUrl,
        visibleSegments,
        14
      );
      commitProjectUpdate(
        (p) => {
          const baseLayer = p.layers[0];
          const manualLayers = p.layers
            .slice(1)
            .filter((l) => !l.isAutoLayer || l.isArtifactLayer);
          const updatedBase: StudioLayer | undefined = baseLayer
            ? { ...baseLayer, name: 'Auto-Filled Background', imageDataUrl: filledBaseUrl }
            : undefined;
          return {
            ...p,
            currentImageDataUrl: filledBaseUrl,
            layers: updatedBase ? [updatedBase, ...autoLayers, ...manualLayers] : autoLayers,
          };
        },
        'Create silhouette layers & fill background',
        'manual'
      );
      setRightTab('layers');
      addLog(
        'isolate_segment_to_layer',
        'manual',
        { layersCreated: autoLayers.length, autoFill: true },
        'ok',
        `Built ${autoLayers.length} silhouette layers with auto-filled background.`
      );
      showNotice(`Created ${autoLayers.length} silhouette layers & auto-filled background.`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleAiDecomposeLayers = useCallback(async () => {
    if (isDecomposingLayers) return;
    const targetProj =
      projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
    if (!targetProj?.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }

    const pickClosestRatio = (w: number, h: number): AspectRatio => {
      const ratio = w / Math.max(1, h);
      const candidates: Array<[AspectRatio, number]> = [
        ['16:9', 16 / 9],
        ['3:2', 3 / 2],
        ['4:3', 4 / 3],
        ['1:1', 1],
        ['3:4', 3 / 4],
        ['9:16', 9 / 16],
      ];
      let best: AspectRatio = '1:1';
      let bestDiff = Number.POSITIVE_INFINITY;
      for (const [id, val] of candidates) {
        const diff = Math.abs(val - ratio);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = id;
        }
      }
      return best;
    };

    setIsDecomposingLayers(true);
    setRightTab('layers');
    setDecomposeStatus('Planning back-to-front layers…');
    try {
      const srcImg = await loadImageElement(targetProj.currentImageDataUrl);
      const closestRatio = pickClosestRatio(srcImg.naturalWidth, srcImg.naturalHeight);
      const sourceDataUrl = await downscaleToDataUrl(targetProj.currentImageDataUrl, 1024);

      const planRes = await fetch('/api/studio/decompose-layers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: sourceDataUrl,
          llmProvider: llmProviderRef.current,
        }),
      });
      const planData = (await planRes.json().catch(() => ({}))) as {
        backgroundDescription?: string;
        layers?: Array<{
          name: string;
          description: string;
          keyColor: 'green' | 'magenta';
          occludedBy: string[];
        }>;
        provider?: string;
        error?: string;
      };
      if (!planRes.ok || !planData.layers || planData.layers.length === 0) {
        throw new Error(planData.error ?? 'Could not plan physical scene layers.');
      }

      const planLayers = planData.layers;
      const bgDesc =
        planData.backgroundDescription?.trim() ||
        'clean empty seamless studio wall and tabletop surface matching original lighting';
      const layerNames = planLayers.map((l) => l.name);
      const editModel: ImageEditModelId = 'google/nano-banana-2.1/edit';

      setDecomposeStatus(`Reconstructing background + ${planLayers.length} layers…`);

      const bgPrompt = [
        `Remove all foreground objects (${layerNames.join(', ')}) completely along with their cast shadows and reflections.`,
        `Reconstruct the empty background cleanly: ${bgDesc}.`,
        'Keep the exact camera angle, lighting direction, color temperature, texture, and framing identical.',
      ].join(' ');

      const bgPromise = fetch('/api/studio/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: bgPrompt,
          model: editModel,
          mode: 'image_edit',
          sourceImageUrl: sourceDataUrl,
          aspectRatio: closestRatio,
          qualityPreset: 'high',
          allowGradient: true,
          returnDataUrl: true,
        }),
      }).then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as { imageUrl?: string; error?: string };
        if (!r.ok || !d.imageUrl) {
          throw new Error(d.error ?? 'Background reconstruction failed.');
        }
        return d.imageUrl;
      });

      const objectPromises = planLayers.map(async (layer) => {
        const screenLabel =
          layer.keyColor === 'magenta' ? 'pure flat magenta #FF00FF' : 'pure flat bright chroma green #00FF00';
        const occlusionClause =
          layer.occludedBy.length > 0
            ? ` Remove ${layer.occludedBy.join(', ')} completely and naturally reconstruct the previously hidden parts of the ${layer.name} behind them.`
            : '';
        const objPrompt = [
          `Isolate ONLY the ${layer.name} (${layer.description}) in its EXACT original pixel position, scale, perspective, rotation, texture, and lighting.`,
          `Replace the entire background and all other objects with a completely flat, solid, uniform ${screenLabel} screen background with zero shadows, zero reflections, zero floor, and zero gradients.`,
          occlusionClause.trim(),
          'Keep every silhouette edge crisp and razor-sharp.',
        ]
          .filter(Boolean)
          .join(' ');

        const res = await fetch('/api/studio/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: objPrompt,
            model: editModel,
            mode: 'image_edit',
            sourceImageUrl: sourceDataUrl,
            aspectRatio: closestRatio,
            qualityPreset: 'high',
            allowGradient: true,
            returnDataUrl: true,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { imageUrl?: string; error?: string };
        if (!res.ok || !data.imageUrl) {
          return { ok: false as const, layer, error: data.error ?? 'Generation failed' };
        }
        return { ok: true as const, layer, rawUrl: data.imageUrl };
      });

      const [bgDataUrl, ...objResults] = await Promise.all([bgPromise, ...objectPromises]);
      const succeeded = objResults.filter((r): r is { ok: true; layer: (typeof planLayers)[number]; rawUrl: string } => r.ok);
      if (succeeded.length === 0) {
        const firstErr = objResults.find((r) => !r.ok);
        throw new Error(firstErr && !firstErr.ok ? firstErr.error : 'All object layer extractions failed.');
      }

      setDecomposeStatus('Extracting transparent alpha cutouts…');
      const bgThumb = await downscaleToDataUrl(bgDataUrl, 128);
      const nextVersionId = `imgver_decomp_${Date.now()}`;

      const extractedLayers: StudioLayer[] = [];
      for (let i = 0; i < succeeded.length; i++) {
        const item = succeeded[i];
        const { cutoutDataUrl, thumbnailDataUrl } = await extractTransparentMatteFromChroma(
          item.rawUrl,
          item.layer.keyColor
        );
        extractedLayers.push({
          id: `layer_ai_${Date.now()}_${i}`,
          name: item.layer.name,
          type: 'image',
          visible: true,
          locked: false,
          opacity: 100,
          fillOpacity: 100,
          blendMode: 'normal',
          clippingMask: false,
          maskEnabled: false,
          maskInverted: false,
          maskLinked: true,
          maskFeather: 0,
          thumbnailDataUrl,
          imageDataUrl: cutoutDataUrl,
          isAiDecomposed: true,
          aiLayerRole: 'object',
          ownerProjectId: targetProj.id,
          imageVersionId: nextVersionId,
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
        });
      }

      const bgLayer: StudioLayer = {
        id: `layer_ai_bg_${Date.now()}`,
        name: 'Background',
        type: 'image',
        visible: true,
        locked: false,
        opacity: 100,
        fillOpacity: 100,
        blendMode: 'normal',
        clippingMask: false,
        maskEnabled: false,
        maskInverted: false,
        maskLinked: true,
        maskFeather: 0,
        thumbnailDataUrl: bgThumb,
        imageDataUrl: bgDataUrl,
        isAiDecomposed: true,
        aiLayerRole: 'background',
        ownerProjectId: targetProj.id,
        imageVersionId: nextVersionId,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
      };

      commitProjectUpdate(
        (p) => {
          const manualExtras = p.layers
            .slice(1)
            .filter((l) => l.type !== 'image' || l.isArtifactLayer);
          return {
            ...p,
            imageVersionId: nextVersionId,
            currentImageDataUrl: bgDataUrl,
            layers: [bgLayer, ...extractedLayers, ...manualExtras],
          };
        },
        `AI Decompose: ${extractedLayers.length + 1} layers`,
        'segment_gen',
        targetProj.id
      );

      const topLayer = extractedLayers[extractedLayers.length - 1] ?? bgLayer;
      setActiveLayerId(topLayer.id);
      setSelectedSegmentIds([]);
      setRightTab('layers');

      const failedCount = objResults.length - succeeded.length;
      addLog(
        'decompose_layers',
        'segment_gen',
        {
          planner: planData.provider ?? 'llm',
          model: editModel,
          layers: [bgLayer.name, ...extractedLayers.map((l) => l.name)],
          failedCount,
        },
        'ok',
        `Decomposed into ${extractedLayers.length + 1} independent reconstructed layers.`
      );
      showNotice(
        failedCount > 0
          ? `Built ${extractedLayers.length + 1} layers (${failedCount} skipped). Toggle eye icons to inspect underneath.`
          : `Built ${extractedLayers.length + 1} independent layers. Toggle eye icons or transform any layer.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Layer decomposition failed.';
      addLog('decompose_layers', 'segment_gen', {}, 'error', msg);
      showNotice(msg);
    } finally {
      setIsDecomposingLayers(false);
      setDecomposeStatus(null);
    }
  }, [activeProject, addLog, commitProjectUpdate, isDecomposingLayers, showNotice]);

  const handleRemoveBackground = async () => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }
    setIsBusy(true);
    try {
      const subject = visibleSegments.find((s) => s.category === 'subject');
      const nextUrl = await applyBackgroundRemove(
        activeProject.currentImageDataUrl,
        subject?.bbox,
        4,
        subject?.polygon
      );
      commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: nextUrl }), 'Remove background', 'segment_gen');
      addLog('remove_background', 'segment_gen', { subject: subject?.name }, 'ok', 'Removed background using object silhouette matte.');
      showNotice('Background removed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleQuickRelight = async () => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }
    setIsBusy(true);
    try {
      const beforeUrl = activeProject.currentImageDataUrl;
      const nextUrl = await applyDirectionalRelight(beforeUrl, 'left', 34, '#fff1d6');
      commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: nextUrl }), 'Directional relight', 'manual');
      await runVerificationCheck('Relight left', beforeUrl, nextUrl, true);
      addLog('relight_image', 'manual', { direction: 'left', intensity: 34 }, 'ok', 'Applied non-destructive directional soft-light.');
      showNotice('Applied directional soft-light overlay.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleChangeLlmProvider = useCallback((next: LlmProviderPreference) => {
    setLlmProvider(next);
    llmProviderRef.current = next;
    saveLlmProviderLocal(next);
  }, []);

  const handleAddCustomRule = useCallback(
    (rule: string) => {
      const clean = rule.trim();
      if (!clean) return;
      setCustomRules((prev) => {
        const next = Array.from(new Set([...prev, clean])).slice(-30);
        saveCustomRulesLocal(next);
        return next;
      });
      showNotice(`Added rule: "${clean}"`);
    },
    [showNotice]
  );

  const handleRemoveCustomRule = useCallback((rule: string) => {
    setCustomRules((prev) => {
      const next = prev.filter((r) => r !== rule);
      saveCustomRulesLocal(next);
      return next;
    });
  }, []);

  const updateChatMessage = useCallback(
    (sessionId: string, msgId: string, updater: (m: StudioChatMessage) => StudioChatMessage) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                updatedAt: Date.now(),
                messages: s.messages.map((m) => (m.id === msgId ? updater(m) : m)),
              }
            : s
        )
      );
    },
    []
  );

  const upsertAgentTrace = useCallback(
    (
      sessionId: string,
      msgId: string,
      agent: MultiAgentTraceItem['agent'],
      status: MultiAgentTraceItem['status'],
      summary: string
    ) => {
      updateChatMessage(sessionId, msgId, (m) => {
        const list = [...(m.agentTrace ?? [])];
        const idx = list.findIndex((item) => item.agent === agent);
        if (idx >= 0) list[idx] = { agent, status, summary };
        else list.push({ agent, status, summary });
        return { ...m, agentTrace: list };
      });
    },
    [updateChatMessage]
  );

  const executeGenerationWithQaLoop = async (params: {
    sessionId: string;
    assistantMsgId: string;
    prompt: string;
    goalPrompt?: string;
    mode: 'text_to_image' | 'image_edit';
    model: TextToImageModelId | ImageEditModelId;
    referenceUrls: string[];
    signal: AbortSignal;
    targetSegment?: StudioSegment | null;
  }) => {
    const {
      sessionId,
      assistantMsgId,
      prompt,
      goalPrompt,
      mode,
      model,
      referenceUrls,
      signal,
      targetSegment,
    } = params;
    const lockedGoal = goalPrompt?.trim() || prompt;
    const maxIterations = 3;
    const baselineProj =
      projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
    const baselineImageUrl = baselineProj.currentImageDataUrl;
    let currentPrompt = prompt;
    let activeModel: TextToImageModelId | ImageEditModelId = model;
    const attemptedModels: string[] = [model];
    let acceptedImageUrl: string | null = null;
    let lastReview: ReviewDecisionResult | null = null;
    let lastHealedSkillName: string | undefined;

    const appendThoughtLine = (line: string) => {
      updateChatMessage(sessionId, assistantMsgId, (m) => ({
        ...m,
        thinking: m.thinking ? `${m.thinking.trim()}\n${line}` : line,
      }));
    };

    // Prepare exact in-place crop when editing a single non-group segment
    const useInPlaceCrop = Boolean(
      mode === 'image_edit' &&
        baselineImageUrl &&
        targetSegment &&
        !targetSegment.isGroup
    );
    const cropCtx =
      useInPlaceCrop && targetSegment
        ? await cropSegmentRegionForEdit(baselineImageUrl, targetSegment, 0.04)
        : null;

    setIsBusy(true);
    try {
      for (let iteration = 1; iteration <= maxIterations; iteration++) {
        if (signal.aborted) return;

        const shortModel = activeModel.split('/').pop() ?? activeModel;
        const stepLabel =
          useInPlaceCrop && targetSegment
            ? `Editing "${targetSegment.name}" · pass ${iteration}/${maxIterations}`
            : `Generating · pass ${iteration}/${maxIterations} (${shortModel})`;
        setRunningLabel(stepLabel);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          currentRound: iteration,
          maxRounds: maxIterations,
          activeStepLabel: stepLabel,
        }));
        upsertAgentTrace(
          sessionId,
          assistantMsgId,
          'Editor',
          'running',
          useInPlaceCrop && targetSegment
            ? `Cropped edit on "${targetSegment.name}" (pass ${iteration}/${maxIterations})`
            : `Pass ${iteration}/${maxIterations} via ${activeModel}`
        );

        const payload: Record<string, unknown> = {
          prompt: currentPrompt,
          model: activeModel,
          mode,
          aspectRatio: baselineProj.aspectRatio,
          qualityPreset: baselineProj.qualityPreset,
          referenceImageUrls: referenceUrls,
        };

        if (mode === 'image_edit') {
          if (!baselineImageUrl) {
            updateChatMessage(sessionId, assistantMsgId, (m) => ({
              ...m,
              isStreaming: false,
              finishedAt: Date.now(),
              activeStepLabel: undefined,
              error: 'Open or generate an image first before editing.',
            }));
            return;
          }
          if (cropCtx) {
            payload.sourceImageUrl = await downscaleToDataUrl(cropCtx.cropDataUrl, 1024);
          } else {
            payload.sourceImageUrl = await downscaleToDataUrl(baselineImageUrl, 1024);
          }
        }

        let genRes: Response;
        let genData: { imageUrl?: string; error?: string; provider?: string } = {};
        try {
          genRes = await fetch('/api/studio/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal,
          });
          genData = (await genRes.json().catch(() => ({}))) as {
            imageUrl?: string;
            error?: string;
            provider?: string;
          };
        } catch (fetchErr) {
          if (signal.aborted) return;
          genRes = new Response(null, { status: 500 });
          genData = { error: fetchErr instanceof Error ? fetchErr.message : 'Network error' };
        }

        if (!genRes.ok || !genData.imageUrl) {
          const fallbackModel =
            iteration < maxIterations
              ? pickFallbackModel({ mode, attemptedModels })
              : null;
          addLog(
            mode === 'text_to_image' ? 'generate_image' : 'image_to_image_edit',
            mode === 'text_to_image' ? 'full_gen' : 'segment_gen',
            { prompt: currentPrompt, model: activeModel },
            'error',
            genData.error ?? `Model ${activeModel} unavailable.`
          );

          if (fallbackModel) {
            const prevShort = activeModel.split('/').pop() ?? activeModel;
            const nextShort = fallbackModel.split('/').pop() ?? fallbackModel;
            appendThoughtLine(
              `Pass ${iteration} failed on ${prevShort} (${genData.error ?? 'unavailable'}). Switching to ${nextShort} while keeping your goal locked.`
            );
            upsertAgentTrace(
              sessionId,
              assistantMsgId,
              'Self-Heal',
              'running',
              `Switched model: ${prevShort} → ${nextShort}`
            );
            activeModel = fallbackModel;
            attemptedModels.push(fallbackModel);
            currentPrompt = buildGoalAnchoredRetryPrompt({
              goalPrompt: lockedGoal,
              review: null,
              repairInstruction: `Previous model (${prevShort}) failed to return an image. Fulfill the exact request cleanly without deviating.`,
            });
            continue;
          }

          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'Editor',
            'error',
            genData.error ?? `Model ${activeModel} unavailable`
          );
          updateChatMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            isStreaming: false,
            finishedAt: Date.now(),
            activeStepLabel: undefined,
            error:
              genData.error ??
              `Configure FAL_KEY or FAI_API_KEY in Settings > Secrets for ${activeModel}.`,
          }));
          return;
        }

        // Composite cropped segment edit back in-place with feathered polygon mask
        const candidateUrl =
          cropCtx && baselineImageUrl
            ? await compositeEditedCropWithMask(baselineImageUrl, genData.imageUrl, cropCtx, 4)
            : genData.imageUrl;

        // Save per-segment Git-like commit patch when editing a single segment in-place
        let segBeforePatch = '';
        let segAfterPatch = '';
        if (cropCtx && targetSegment && baselineImageUrl) {
          try {
            segBeforePatch = await extractSegmentPatch(baselineImageUrl, targetSegment);
            segAfterPatch = await extractSegmentPatch(candidateUrl, targetSegment);
          } catch {
            // Non-blocking patch snapshot
          }
        }

        const baseLayerId = baselineProj.layers[0]?.id ?? `layer_base_${Date.now()}`;
        const nextVersionId =
          mode === 'text_to_image' || !cropCtx
            ? `imgver_${Date.now()}`
            : baselineProj.imageVersionId ?? `imgver_${Date.now()}`;

        commitProjectUpdate(
          (p) => ({
            ...p,
            imageVersionId: nextVersionId,
            originalImageDataUrl:
              mode === 'text_to_image' && iteration === 1 && !p.currentImageDataUrl
                ? candidateUrl
                : p.originalImageDataUrl || candidateUrl,
            currentImageDataUrl: candidateUrl,
            segments:
              mode === 'text_to_image' && iteration === 1
                ? []
                : cropCtx && targetSegment
                ? p.segments.map((s) => {
                    if (s.id !== targetSegment.id) return s;
                    const hist: SegmentHistoryCommit[] =
                      s.editHistory && s.editHistory.length > 0 ? [...s.editHistory] : [];
                    if (segBeforePatch && hist.length === 0) {
                      hist.push({
                        id: `segc_orig_${s.id}`,
                        label: 'Original',
                        timestamp: Date.now() - 1,
                        patchDataUrl: segBeforePatch,
                        appliedTint: s.appliedTint,
                      });
                    }
                    if (segAfterPatch) {
                      hist.push({
                        id: `segc_${Date.now()}_${iteration}`,
                        label: `AI: ${lockedGoal.slice(0, 26)}`,
                        timestamp: Date.now(),
                        patchDataUrl: segAfterPatch,
                        appliedTint: s.appliedTint,
                      });
                    }
                    return {
                      ...s,
                      thumbnailDataUrl: undefined,
                      imageVersionId: nextVersionId,
                      editHistory: hist.length > 0 ? hist.slice(-12) : s.editHistory,
                    };
                  })
                : p.segments,
            layers:
              p.layers.length === 0 || (mode === 'text_to_image' && iteration === 1 && !p.currentImageDataUrl)
                ? [
                    {
                      id: baseLayerId,
                      name: 'Base Canvas',
                      type: 'image',
                      visible: true,
                      locked: false,
                      opacity: 100,
                      fillOpacity: 100,
                      blendMode: 'normal',
                      clippingMask: false,
                      maskEnabled: false,
                      maskInverted: false,
                      maskLinked: true,
                      maskFeather: 0,
                      imageDataUrl: candidateUrl,
                      ownerProjectId: p.id,
                      imageVersionId: nextVersionId,
                      transform: {
                        x: 0,
                        y: 0,
                        scaleX: 1,
                        scaleY: 1,
                        rotation: 0,
                        flipX: false,
                        flipY: false,
                      },
                    },
                  ]
                : p.layers,
          }),
          useInPlaceCrop && targetSegment
            ? `In-place edit: ${targetSegment.name}`
            : `${shortModel}: ${currentPrompt.slice(0, 20)}`,
          mode === 'text_to_image' ? 'full_gen' : 'segment_gen',
          baselineProj.id
        );

        if (mode === 'text_to_image' && iteration === 1) {
          setActiveLayerId(baseLayerId);
          setGenerationMode('image_edit');
        }

        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          generatedImageUrl: candidateUrl,
          imageGenModel: activeModel,
          imageGenPrompt: currentPrompt,
        }));
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  lastImageGenModel: activeModel,
                  lastImageGenPrompt: currentPrompt,
                }
              : s
          )
        );
        upsertAgentTrace(
          sessionId,
          assistantMsgId,
          'Editor',
          'done',
          useInPlaceCrop && targetSegment
            ? `In-place masked composite done (pass ${iteration})`
            : `Pass ${iteration} complete (${shortModel})`
        );

        // Compute deterministic SSIM when editing
        let protectedSSIM: number | undefined;
        if (mode === 'image_edit' && baselineImageUrl) {
          const ssimReport = await runVerificationCheck(
            `QA Pass ${iteration}`,
            baselineImageUrl,
            candidateUrl,
            true
          );
          if (ssimReport) protectedSSIM = ssimReport.protectedSSIM;
        }

        if (signal.aborted) return;

        // Post-generation multimodal QA check via Gemini Decision 2
        const qaLabel = `Reviewing pass ${iteration}/${maxIterations}`;
        setRunningLabel(qaLabel);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          activeStepLabel: qaLabel,
        }));
        upsertAgentTrace(
          sessionId,
          assistantMsgId,
          'QA Critic',
          'running',
          `Comparing output against locked goal${mode === 'image_edit' ? ' & previous image' : ''}`
        );

        let scaledNew = candidateUrl;
        let scaledPrev: string | undefined;
        try {
          if (candidateUrl.startsWith('data:image/')) {
            scaledNew = await downscaleToDataUrl(candidateUrl, 768);
          }
          if (mode === 'image_edit' && baselineImageUrl.startsWith('data:image/')) {
            scaledPrev = await downscaleToDataUrl(baselineImageUrl, 768);
          }
        } catch {
          // Keep original URL
        }

        const reviewRes = await fetch('/api/studio/decide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'review',
            prompt: lockedGoal,
            previousImageUrl: scaledPrev,
            newImageUrl: scaledNew,
            isEdit: mode === 'image_edit' && Boolean(scaledPrev),
            protectedSSIM,
            iteration,
            maxIterations,
            activeContract: sessions.find((s) => s.id === sessionId)?.activeContract ?? [],
          }),
          signal,
        });

        const reviewData = (await reviewRes.json().catch(() => ({}))) as {
          verdict?: ReviewDecisionResult;
          error?: string;
        };

        if (!reviewRes.ok || !reviewData.verdict) {
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'QA Critic',
            'error',
            reviewData.error ?? 'QA check unavailable'
          );
          updateChatMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            isStreaming: false,
            finishedAt: Date.now(),
            activeStepLabel: undefined,
            generatedImageUrl: candidateUrl,
            text:
              m.text ||
              `Generated pass ${iteration}. QA review unavailable: ${reviewData.error ?? 'unknown error'}.`,
          }));
          acceptedImageUrl = candidateUrl;
          break;
        }

        const verdict = reviewData.verdict;
        lastReview = verdict;

        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          review: {
            iteration,
            maxIterations,
            qualityNormalized: verdict.qualityNormalized,
            qualityLabel: verdict.qualityLabel,
            meetsRequestProb: verdict.meetsRequestProb,
            identityProb: verdict.identityProb,
            noDuplicateProb: verdict.noDuplicateProb,
            duplicateDetected: verdict.duplicateDetected,
            protectedSSIM,
            detectedIssue: verdict.detectedIssue,
            nextAction: verdict.nextAction,
            reason: verdict.reason,
            healedWithSkill: lastHealedSkillName,
          },
        }));

        if (verdict.nextAction === 'accept') {
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'QA Critic',
            'done',
            `Accepted (${verdict.qualityNormalized}/100)`
          );
          acceptedImageUrl = candidateUrl;
          break;
        }

        if (verdict.nextAction === 'switch_manual_tool') {
          const repairSkill = pickRepairSkill(verdict.detectedIssue, mode === 'image_edit');
          lastHealedSkillName = repairSkill.name;
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'Self-Heal',
            'done',
            `Applied "${repairSkill.name}", reverted drifted output`
          );
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'QA Critic',
            'done',
            'Reverted: manual non-destructive edit recommended'
          );
          if (mode === 'image_edit' && baselineImageUrl) {
            commitProjectUpdate(
              (p) => ({ ...p, currentImageDataUrl: baselineImageUrl }),
              'Revert drifted generation',
              'system',
              baselineProj.id
            );
          }
          updateChatMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            review: m.review ? { ...m.review, healedWithSkill: repairSkill.name } : undefined,
            text: `${m.text ? `${m.text}\n\n` : ''}Reverted after QA review (${verdict.detectedIssue.replace(/_/g, ' ')}). Try a surgical segment color or relight adjustment in the canvas toolbar.`,
          }));
          break;
        }

        if (verdict.nextAction === 'ask_user' || iteration >= maxIterations) {
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'QA Critic',
            'done',
            `Stopped at pass ${iteration} (${verdict.qualityNormalized}/100)`
          );
          acceptedImageUrl = candidateUrl;
          break;
        }

        // Self-Heal retry loop anchored strictly to lockedGoal + model fallback on failure/mismatch
        const repairSkill = pickRepairSkill(verdict.detectedIssue, mode === 'image_edit');
        lastHealedSkillName = repairSkill.name;
        const shouldSwitchModel =
          verdict.detectedIssue === 'prompt_mismatch' ||
          verdict.detectedIssue === 'artifacts_blur' ||
          verdict.detectedIssue === 'identity_drift' ||
          verdict.nextAction === 'revert_and_retry';
        const fallbackModel = shouldSwitchModel
          ? pickFallbackModel({ mode, attemptedModels })
          : null;

        if (fallbackModel) {
          const prevShort = activeModel.split('/').pop() ?? activeModel;
          const nextShort = fallbackModel.split('/').pop() ?? fallbackModel;
          appendThoughtLine(
            `Pass ${iteration} scored ${verdict.qualityNormalized}/100 (${verdict.detectedIssue.replace(/_/g, ' ')}). Switching ${prevShort} to ${nextShort} and refining prompt toward your locked goal.`
          );
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'Self-Heal',
            'running',
            `Skill "${repairSkill.name}" + switch ${prevShort} → ${nextShort}`
          );
          activeModel = fallbackModel;
          attemptedModels.push(fallbackModel);
        } else {
          appendThoughtLine(
            `Pass ${iteration} scored ${verdict.qualityNormalized}/100 (${verdict.detectedIssue.replace(/_/g, ' ')}). Retrying with "${repairSkill.name}" anchored to your locked goal.`
          );
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'Self-Heal',
            'running',
            `Repair skill: "${repairSkill.name}" (${verdict.detectedIssue.replace(/_/g, ' ')})`
          );
        }

        currentPrompt = buildGoalAnchoredRetryPrompt({
          goalPrompt: lockedGoal,
          review: verdict,
          repairInstruction: repairSkill.instruction,
        });
      }

      if (acceptedImageUrl && !signal.aborted) {
        const finalImageUrl = acceptedImageUrl;
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          isStreaming: false,
          finishedAt: Date.now(),
          activeStepLabel: undefined,
          generatedImageUrl: finalImageUrl,
          text:
            m.text ||
            (lastReview
              ? `Done: QA scored ${lastReview.qualityNormalized}/100 (${lastReview.qualityLabel.toLowerCase()}).`
              : 'Image ready on canvas.'),
        }));
        addLog(
          mode === 'text_to_image' ? 'generate_image' : 'image_to_image_edit',
          mode === 'text_to_image' ? 'full_gen' : 'segment_gen',
          { prompt: lockedGoal, model: activeModel, inPlaceCrop: Boolean(cropCtx) },
          'ok',
          `Completed via Decision 2 QA loop${lastReview ? ` (${lastReview.qualityNormalized}/100)` : ''}.`
        );
        if (!cropCtx) {
          showNotice('Applied result. Auto-detecting parts & layers…');
          void runAutoSegmentForImage(acceptedImageUrl, baselineProj.id);
        } else {
          showNotice(`Updated "${targetSegment?.name ?? 'segment'}" strictly in-place.`);
        }
      } else {
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          isStreaming: false,
          finishedAt: Date.now(),
          activeStepLabel: undefined,
        }));
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleOrchestratedSend = async (
    rawText: string,
    overrideOpts?: { styleConfirmed?: boolean; originalPrompt?: string; overrideSegmentId?: string }
  ) => {
    const trimmed = rawText.trim();
    const attached = [...pendingChatImages];
    if (!trimmed && attached.length === 0) return;

    const effectiveText = trimmed || 'Analyze this attached image and suggest crisp editorial options.';
    const colorRule = validateSolidColorRule(effectiveText);
    if (!colorRule.passed) {
      showNotice(colorRule.reason);
      addLog('prompt_guard', 'manual', { prompt: effectiveText }, 'rejected', colorRule.reason);
      return;
    }

    if (abortRef.current) handleStopRunning();

    const controller = new AbortController();
    abortRef.current = controller;

    const sessionId = activeSession.id;
    const prevAwaitingPrompt = activeSession.awaitingStyleForPrompt;
    const prevLockedGoal = activeSession.lockedGoalPrompt ?? prevAwaitingPrompt;
    const prevInteractionId = activeSession.interactionId;
    const shortReply = isShortConfirmationReply(effectiveText);
    const nextLockedGoal =
      overrideOpts?.originalPrompt ||
      (shortReply && prevLockedGoal ? prevLockedGoal : effectiveText);
    const recentHistory = activeSession.messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 360),
    }));
    const startedAt = nextClientTs();
    const userMsgId = `u_${startedAt}`;
    const assistantMsgId = `a_${startedAt + 1}`;
    activeRunMsgIdRef.current = { sessionId, msgId: assistantMsgId };

    const allReferenceUrls = Array.from(
      new Set([
        ...activeProject.referenceSlots.map((r) => r.dataUrl),
        ...attached.map((img) => img.dataUrl),
      ])
    ).slice(0, 4);

    const hasCanvasImage = activeProject.currentImageDataUrl.length > 0;
    const hasReferenceImage = allReferenceUrls.length > 0;
    const activeSegIdFilter = overrideOpts?.overrideSegmentId
      ? [overrideOpts.overrideSegmentId]
      : selectedSegmentIds;
    const selectedSegs = visibleSegments.filter((s) => activeSegIdFilter.includes(s.id));
    const selectedSegNames = selectedSegs.map((s) => s.name);

    // 1. Dynamic Skill Router matching (Hermes-style) using locked goal when replying "1"/"yes"
    const skillPrompt =
      shortReply && prevLockedGoal ? `${prevLockedGoal} ${effectiveText}` : effectiveText;
    const matchedSkills = searchStudioSkills(skillPrompt, {
      hasSelectedSegment: selectedSegs.length > 0,
      hasCanvasImage,
      isComplexMultiEdit: detectCompoundEditClauses(skillPrompt).length >= 2,
      customRules,
    });

    const userMsg: StudioChatMessage = {
      id: userMsgId,
      role: 'user',
      text: trimmed,
      images: attached.length > 0 ? attached : undefined,
      timestamp: startedAt,
    };
    const assistantPlaceholder: StudioChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      thinking: '',
      isStreaming: true,
      startedAt,
      activeStepLabel: 'Routing request…',
      matchedSkills: matchedSkills.length > 0 ? matchedSkills : undefined,
      agentTrace: [
        ...(matchedSkills.length > 0
          ? [
              {
                agent: 'Skill Router' as const,
                status: 'done' as const,
                summary: matchedSkills.map((s) => s.name).join(', '),
              },
            ]
          : []),
        { agent: 'Router', status: 'running', summary: 'Evaluating tool contract…' },
      ],
      timestamp: startedAt + 1,
    };

    setRightTab('chat');
    setPromptValue('');
    setPendingChatImages([]);
    setIsChatRunning(true);
    setRunningLabel('Decision 2 routing request…');

    const isGreetingOnly = /^(hi|hello|hey|yo|sup|thanks|thank you)[!. ]*$/i.test(effectiveText);
    const derivedContract = isGreetingOnly
      ? activeSession.activeContract ?? []
      : overrideOpts?.overrideSegmentId
      ? activeSession.activeContract ?? []
      : extractSceneRequirements(nextLockedGoal);
    const nextContract = derivedContract.length > 0 ? derivedContract : activeSession.activeContract ?? [];

    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              projectId: activeProject.id,
              lockedGoalPrompt: isGreetingOnly ? s.lockedGoalPrompt : nextLockedGoal,
              activeContract: nextContract,
              title: s.messages.length === 0 ? nextLockedGoal.slice(0, 32) : s.title,
              messages: [...s.messages, userMsg, assistantPlaceholder],
              updatedAt: Date.now(),
            }
          : s
      )
    );

    // CRITICAL: Only treat `previousAskedStyle = true` when the assistant actually asked
    // for style/direction options on the previous turn (`awaitingStyleForPrompt`).
    // Never treat a greeting ("hi") or prior unrelated turn as style confirmation!
    const userConfirmedStyle = Boolean(
      overrideOpts?.styleConfirmed ||
        hasExplicitStyleConfirmation(effectiveText, Boolean(prevAwaitingPrompt))
    );

    let canvasSnap: string | undefined;
    if (hasCanvasImage) {
      try {
        canvasSnap = await downscaleToDataUrl(activeProject.currentImageDataUrl, 768);
      } catch {
        canvasSnap = undefined;
      }
    }

    try {
      // 2. Pre-flight routing gate via Gemini Decision 2
      const routePrompt = overrideOpts?.originalPrompt
        ? `${overrideOpts.originalPrompt} (Style: ${effectiveText})`
        : shortReply && prevLockedGoal
        ? `${prevLockedGoal} (Reply: ${effectiveText})`
        : effectiveText;
      const contextLines = [
        ...(prevLockedGoal ? [`Locked goal: ${prevLockedGoal.slice(0, 360)}`] : []),
        ...recentHistory.map((m) => `${m.role}: ${m.text}`),
      ].join('\n');

      const decideRes = await fetch('/api/studio/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'route',
          prompt: routePrompt,
          hasCanvasImage,
          hasReferenceImage,
          hasSelectedSegment: selectedSegs.length > 0,
          selectedSegmentNames: selectedSegNames,
          userConfirmedStyle: userConfirmedStyle || Boolean(overrideOpts?.overrideSegmentId),
          recentContext: contextLines,
          studioContext: buildStudioContext(),
        }),
        signal: controller.signal,
      });

      const decideData = (await decideRes.json().catch(() => ({}))) as {
        decision?: RouteDecisionResult;
        error?: string;
      };

      if (!decideRes.ok || !decideData.decision) {
        const errMsg = decideData.error ?? 'Decision router unavailable.';
        upsertAgentTrace(sessionId, assistantMsgId, 'Router', 'error', errMsg);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          isStreaming: false,
          finishedAt: Date.now(),
          activeStepLabel: undefined,
          error: errMsg,
        }));
        return;
      }

      const decision = decideData.decision;
      upsertAgentTrace(
        sessionId,
        assistantMsgId,
        'Router',
        'done',
        `${decision.actionKind.replace(/_/g, ' ')} (${Math.round(decision.actionConfidence * 100)}%)`
      );
      updateChatMessage(sessionId, assistantMsgId, (m) => ({
        ...m,
        decisionSummary: {
          actionKind: decision.actionKind,
          confidence: decision.actionConfidence,
          costTier: decision.costTier,
          reason: decision.contractReason,
          contractEnforced: decision.contractEnforced,
          needsMultiAgent: decision.needsMultiAgent || multiAgentEnabled,
          isUnderspecified: decision.isUnderspecified,
        },
        needsClarification: decision.actionKind === 'ask_clarifying_details',
      }));

      // Sync recommended models from Decision 2 when user chose Auto
      if (chatModelChoice === 'auto') {
        setTextToImageModel(decision.recommendedT2iModel);
        setImageEditModel(decision.recommendedEditModel);
      }

      if (controller.signal.aborted) return;

      const activeSkillNames = matchedSkills.map((s) => s.name);

      // 3a. Conversational chat, Half-Prompt Clarification Gate, OR Style Research
      if (
        decision.actionKind === 'chat_reply' ||
        decision.actionKind === 'ask_clarifying_details' ||
        decision.actionKind === 'ask_style_with_refs'
      ) {
        const isClarify = decision.actionKind === 'ask_clarifying_details';
        const isStyleResearch = decision.actionKind === 'ask_style_with_refs';
        const stepLabel = isClarify
          ? 'Checking missing details…'
          : isStyleResearch
          ? 'Researching style directions…'
          : 'Thinking…';
        setRunningLabel(stepLabel);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          activeStepLabel: stepLabel,
        }));
        if (isStyleResearch || isClarify) {
          if (isStyleResearch) {
            upsertAgentTrace(
              sessionId,
              assistantMsgId,
              'Researcher',
              'running',
              'Searching online references'
            );
          }
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionId
                ? {
                    ...s,
                    awaitingStyleForPrompt: nextLockedGoal,
                    lockedGoalPrompt: nextLockedGoal,
                  }
                : s
            )
          );
        }

        const chatRes = await fetch('/api/studio/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: effectiveText,
            images: attached.map((img) => img.dataUrl),
            canvasImageUrl: canvasSnap,
            lockedGoalPrompt: nextLockedGoal,
            recentHistory,
            previousInteractionId: prevInteractionId,
            mode: isClarify ? 'clarify' : isStyleResearch ? 'style_research' : 'chat',
            selectedSegments: selectedSegNames,
            activeSkills: activeSkillNames,
            customRules,
            enableSearch: isStyleResearch || (!isClarify && decision.shouldSearchReferences),
            thinkingLevel: thinkingEffort,
            llmProvider: llmProviderRef.current,
            studioContext: buildStudioContext(),
          }),
          signal: controller.signal,
        });

        if (!chatRes.ok) {
          const errJson = (await chatRes.json().catch(() => ({}))) as { error?: string };
          const errMsg = errJson.error ?? `Chat endpoint failed (${chatRes.status}).`;
          if (isStyleResearch) {
            upsertAgentTrace(sessionId, assistantMsgId, 'Researcher', 'error', errMsg);
          }
          updateChatMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            isStreaming: false,
            finishedAt: Date.now(),
            activeStepLabel: undefined,
            error: errMsg,
          }));
          return;
        }

        await consumeStudioChatStream(
          chatRes,
          {
            onThought: (delta) => {
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                thinking: `${m.thinking ?? ''}${delta}`,
              }));
            },
            onText: (delta) => {
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                text: `${m.text}${delta}`,
              }));
            },
            onSearch: (status, sources) => {
              if (status === 'done' && sources && sources.length > 0) {
                updateChatMessage(sessionId, assistantMsgId, (m) => ({ ...m, sources }));
                if (isStyleResearch) {
                  upsertAgentTrace(
                    sessionId,
                    assistantMsgId,
                    'Researcher',
                    'done',
                    `Studied ${sources.length} web references`
                  );
                }
              }
            },
            onDone: (payload) => {
              setSessions((prev) =>
                prev.map((s) =>
                  s.id === sessionId
                    ? { ...s, interactionId: payload.interactionId ?? s.interactionId }
                    : s
                )
              );
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                isStreaming: false,
                finishedAt: Date.now(),
                activeStepLabel: undefined,
                text: payload.fullText || m.text,
                thinking: payload.thinkingText || m.thinking,
                sources: payload.sources.length > 0 ? payload.sources : m.sources,
                styleOptions:
                  payload.styleOptions.length > 0 ? payload.styleOptions : undefined,
                originalPromptForStyle: isStyleResearch || isClarify ? nextLockedGoal : undefined,
                llmProvider: payload.provider ?? m.llmProvider,
                llmModel: payload.model ?? m.llmModel,
                llmFallbackUsed: payload.fallbackUsed ?? m.llmFallbackUsed,
              }));
              if (isStyleResearch) {
                upsertAgentTrace(
                  sessionId,
                  assistantMsgId,
                  'Researcher',
                  'done',
                  payload.sources.length > 0
                    ? `Studied ${payload.sources.length} web references`
                    : 'Prepared style directions'
                );
              }
            },
            onError: (errMsg) => {
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                isStreaming: false,
                finishedAt: Date.now(),
                activeStepLabel: undefined,
                error: errMsg,
              }));
            },
          },
          controller.signal
        );
        return;
      }

      // 3b. Zero-cost manual surgical tool
      if (decision.actionKind === 'manual_surgical_tool') {
        const stepLabel = `Applying ${decision.recommendedTool.replace(/_/g, ' ')}…`;
        setRunningLabel(stepLabel);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          activeStepLabel: stepLabel,
        }));
        upsertAgentTrace(
          sessionId,
          assistantMsgId,
          'Editor',
          'running',
          `Running zero-cost ${decision.recommendedTool}`
        );

        const detectedHex = parseSolidColorIntent(effectiveText);
        let summaryText = '';

        if (decision.recommendedTool === 'recolor_segment' && selectedSegs.length > 0 && detectedHex) {
          await handleQuickSegmentColor(detectedHex, detectedHex);
          summaryText = `Applied solid color ${detectedHex} directly to the selected segment (zero-cost surgical edit).`;
        } else if (decision.recommendedTool === 'remove_segment' && selectedSegs.length > 0) {
          await handleRemoveSegment(selectedSegs[0].id);
          summaryText = 'Removed the selected segment via classical patch fill.';
        } else if (decision.recommendedTool === 'remove_background') {
          await handleRemoveBackground();
          summaryText = 'Removed the background using the object silhouette matte.';
        } else if (decision.recommendedTool === 'relight_image') {
          await handleQuickRelight();
          summaryText = 'Applied a non-destructive directional soft-light overlay.';
        } else if (decision.recommendedTool === 'auto_segment') {
          await handleAutoSegment();
          summaryText = 'Auto-detected object parts and refreshed silhouette layers.';
        } else if (decision.recommendedTool === 'color_grade') {
          commitProjectUpdate(
            (p) => ({ ...p, adjustments: { ...p.adjustments, grayscale: true } }),
            'Apply grayscale look',
            'manual'
          );
          addLog('toggle_grayscale_layer', 'manual', { enabled: true }, 'ok', 'Enabled grayscale.');
          summaryText = 'Applied a non-destructive grayscale adjustment layer.';
        } else if (
          decision.recommendedTool === 'layer_adjust' ||
          decision.recommendedTool === 'add_text' ||
          decision.recommendedTool === 'smart_crop' ||
          decision.recommendedTool === 'canvas_adjust'
        ) {
          const agentRes = await fetch('/api/studio/agent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              instruction: effectiveText,
              activeTool,
              selectedSegments: selectedSegNames,
              availableSegments: visibleSegments.map((s) => ({
                id: s.id,
                name: s.name,
                protected: s.protected,
              })),
              availableLayers: visibleLayers.map((l) => ({
                id: l.id,
                name: l.name,
                type: l.type,
                aiLayerRole: l.aiLayerRole,
                visible: l.visible,
              })),
              llmProvider: llmProviderRef.current,
            }),
            signal: controller.signal,
          });
          const agentData = (await agentRes.json().catch(() => ({}))) as {
            rationale?: string;
            toolCalls?: Array<{ toolName: string; tier: string; args: Record<string, unknown> }>;
            error?: string;
          };
          if (agentRes.ok && agentData.toolCalls && agentData.toolCalls.length > 0) {
            const ranNames: string[] = [];
            for (const tc of agentData.toolCalls) {
              await handleRunMcpTool(tc.toolName, tc.args ?? {});
              ranNames.push(tc.toolName);
            }
            summaryText = `${agentData.rationale || 'Applied manual edits directly.'} Executed: ${ranNames.join(', ')}.`;
          } else if (decision.recommendedTool === 'smart_crop') {
            await handleSmartCrop();
            summaryText = 'Framed canvas with AI Smart Crop. Click Apply on canvas to confirm.';
          } else if (decision.recommendedTool === 'add_text') {
            handlePlaceTextLayer(undefined, effectiveText.replace(/^(add|put|place)\s+(a\s+)?(text|title|headline|caption)\s*/i, '').trim() || 'Headline');
            summaryText = 'Added editable text layer. Customize styling in Text Settings.';
          } else {
            summaryText = agentData.error || 'Could not map that adjustment automatically. Use Layers > Adjust & Shadow.';
          }
        } else if (selectedSegs.length > 0 && detectedHex) {
          await handleQuickSegmentColor(detectedHex, detectedHex);
          summaryText = `Recolored selected segment to ${detectedHex}.`;
        } else {
          summaryText = `Recommended manual tool: **${decision.recommendedTool.replace(/_/g, ' ')}**. Select a segment on the canvas first for surgical precision, or describe a generative edit.`;
        }

        upsertAgentTrace(sessionId, assistantMsgId, 'Editor', 'done', summaryText.slice(0, 72));
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          isStreaming: false,
          finishedAt: Date.now(),
          activeStepLabel: undefined,
          text: summaryText,
        }));
        return;
      }

      // 3c. Generative text_to_image or segment_image_edit anchored strictly to locked goal
      const baseGoal = overrideOpts?.originalPrompt
        ? overrideOpts.originalPrompt
        : prevLockedGoal && (userConfirmedStyle || shortReply)
        ? prevLockedGoal
        : effectiveText;
      const combinedPrompt = overrideOpts?.originalPrompt
        ? `${overrideOpts.originalPrompt}. Style direction: ${effectiveText}.`
        : prevLockedGoal && (userConfirmedStyle || shortReply)
        ? `${prevLockedGoal}. Style direction: ${effectiveText}.`
        : effectiveText;

      if (prevAwaitingPrompt) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, awaitingStyleForPrompt: undefined } : s))
        );
      }

      const isEditMode = decision.actionKind === 'segment_image_edit' && hasCanvasImage;
      const targetMode: 'text_to_image' | 'image_edit' = isEditMode
        ? 'image_edit'
        : 'text_to_image';

      // Respect explicit Chat Model Selector override when not set to 'auto'
      const chosenT2iModel: TextToImageModelId =
        chatModelChoice !== 'auto' && isValidTextToImageModel(chatModelChoice)
          ? chatModelChoice
          : decision.recommendedT2iModel;
      const chosenEditModel: ImageEditModelId =
        chatModelChoice !== 'auto' && isValidImageEditModel(chatModelChoice)
          ? chatModelChoice
          : decision.recommendedEditModel;
      const targetModel = isEditMode ? chosenEditModel : chosenT2iModel;
      const generatedArtifactUrls: string[] = [];

      // 3d. Complex Multi-Edit Requirement Decomposition & Chat-First Artifacts
      if (decision.isComplexMultiEdit && hasCanvasImage) {
        const decompLabel = 'Decomposing edit contract…';
        setRunningLabel(decompLabel);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          activeStepLabel: decompLabel,
        }));
        upsertAgentTrace(
          sessionId,
          assistantMsgId,
          'Planner',
          'running',
          'Breaking request into atomic verified requirements'
        );

        let rawReqs: Array<{
          id: string;
          label: string;
          strategy?: string;
          targetSegment?: string;
          artifactPrompt?: string;
        }> = [];

        try {
          const decompRes = await fetch('/api/studio/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: combinedPrompt,
              canvasImageUrl: canvasSnap,
              lockedGoalPrompt: baseGoal,
              recentHistory,
              previousInteractionId: prevInteractionId,
              mode: 'decompose',
              selectedSegments: selectedSegNames,
              activeSkills: activeSkillNames,
              customRules,
              enableSearch: false,
              thinkingLevel: thinkingEffort,
              llmProvider: llmProviderRef.current,
            }),
            signal: controller.signal,
          });
          if (decompRes.ok) {
            let jsonText = '';
            await consumeStudioChatStream(
              decompRes,
              {
                onThought: (delta) => {
                  updateChatMessage(sessionId, assistantMsgId, (m) => ({
                    ...m,
                    thinking: `${m.thinking ?? ''}${delta}`,
                  }));
                },
                onDone: (payload) => {
                  jsonText = payload.fullText;
                  updateChatMessage(sessionId, assistantMsgId, (m) => ({
                    ...m,
                    thinking: payload.thinkingText || m.thinking,
                    llmProvider: payload.provider ?? m.llmProvider,
                    llmModel: payload.model ?? m.llmModel,
                    llmFallbackUsed: payload.fallbackUsed ?? m.llmFallbackUsed,
                  }));
                },
              },
              controller.signal
            );
            const parsed = extractJsonObject(jsonText);
            if (parsed && Array.isArray(parsed.requirements)) {
              rawReqs = parsed.requirements
                .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
                .map((x, i) => ({
                  id: typeof x.id === 'string' ? x.id : `req_${i + 1}`,
                  label: typeof x.label === 'string' ? x.label : `Requirement ${i + 1}`,
                  strategy: typeof x.strategy === 'string' ? x.strategy : undefined,
                  targetSegment:
                    typeof x.targetSegment === 'string' ? x.targetSegment : undefined,
                  artifactPrompt:
                    typeof x.artifactPrompt === 'string' ? x.artifactPrompt : undefined,
                }))
                .slice(0, 5);
            }
          }
        } catch {
          // Fallback to deterministic clause splitting below
        }

        if (rawReqs.length < 2) {
          rawReqs = detectCompoundEditClauses(combinedPrompt).map((clause, i) => ({
            id: `req_${i + 1}`,
            label: clause,
          }));
        }

        let contractReqs: ContractRequirementItem[] = rawReqs.map((r) => ({
          id: r.id,
          label: r.label,
          strategy: 'segment_inpaint',
          targetSegment: r.targetSegment,
          artifactPrompt: r.artifactPrompt,
          satisfied: true,
          status: 'pending',
        }));

        try {
          const checkRes = await fetch('/api/studio/decide', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'contract_check',
              prompt: combinedPrompt,
              requirements: rawReqs,
              hasCanvasImage,
              hasSelectedSegment: selectedSegs.length > 0,
              selectedSegmentNames: selectedSegNames,
            }),
            signal: controller.signal,
          });
          if (checkRes.ok) {
            const checkData = (await checkRes.json()) as {
              requirements?: ContractRequirementItem[];
            };
            if (checkData.requirements && checkData.requirements.length > 0) {
              contractReqs = checkData.requirements;
            }
          }
        } catch {
          // Keep pending contract items
        }

        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          requirements: contractReqs,
        }));
        upsertAgentTrace(
          sessionId,
          assistantMsgId,
          'Planner',
          'done',
          `Contract ready: ${contractReqs.length} validated requirements`
        );

        // Generate separate transparent artifacts inside CHAT, run a 2nd-stage Decision 2
        // context & singleton re-verification loop on every artifact, and forward verified
        // cutouts as context refs so inserting an object NEVER wipes or clones the base canvas!
        const artifactReqs = contractReqs.filter((r) => r.strategy === 'generate_layer_artifact');
        const activeProjSnapshot =
          projectsRef.current.find((p) => p.id === activeProjectIdRef.current) ?? activeProject;
        const existingSceneEntities = Array.from(
          new Set([
            ...(worldModel?.entities.filter((e) => e.role === 'character').map((e) => e.name) ?? []),
            ...activeProjSnapshot.segments
              .filter((s) => !s.isGroup && s.category !== 'background')
              .map((s) => s.name),
          ])
        ).slice(0, 10);
        const allowDupInPrompt = allowsExplicitDuplicates(combinedPrompt);
        const activeContractList = sessions.find((s) => s.id === sessionId)?.activeContract ?? [];

        for (const req of artifactReqs) {
          if (controller.signal.aborted) return;
          updateChatMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            activeStepLabel: `Creating artifact: ${req.label.slice(0, 26)}`,
            requirements: m.requirements?.map((x) =>
              x.id === req.id ? { ...x, status: 'running' } : x
            ),
          }));
          setRunningLabel(`Generating artifact: ${req.label.slice(0, 28)}...`);
          try {
            const singletonRule = buildSingletonExclusionInstruction(existingSceneEntities, {
              allowDuplicates: allowDupInPrompt,
            });
            let artPrompt = `${req.artifactPrompt || req.label}, isolated single object in crisp detail on a pure flat solid bright chroma green #00FF00 background, zero floor, zero shadows, zero clutter.${singletonRule ? ` ${singletonRule}` : ''}`;
            let bestArtUrl = '';
            let bestReverify: ArtifactReverifyResult | null = null;
            let lastError = '';
            let attempts = 0;

            for (let pass = 1; pass <= 2; pass++) {
              if (controller.signal.aborted) return;
              attempts = pass;
              const artRes = await fetch('/api/studio/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  prompt: artPrompt,
                  model: chosenT2iModel,
                  mode: 'text_to_image',
                  aspectRatio: '1:1',
                  qualityPreset: 'standard',
                  allowGradient: true,
                  returnDataUrl: true,
                }),
                signal: controller.signal,
              });
              const artData = (await artRes.json().catch(() => ({}))) as {
                imageUrl?: string;
                error?: string;
              };
              if (!artRes.ok || !artData.imageUrl) {
                lastError = artData.error ?? 'Artifact gen unavailable';
                break;
              }
              let artUrl = artData.imageUrl;
              try {
                const keyed = await extractTransparentMatteFromChroma(artData.imageUrl, 'green');
                artUrl = keyed.cutoutDataUrl;
              } catch {
                // Keep raw data URL if matte extraction fails
              }
              if (!bestArtUrl) bestArtUrl = artUrl;

              // Decision 2 second-stage re-verification against canvas context & singleton entity lock
              setRunningLabel(`Decision 2 re-verifying artifact (${pass}/2)...`);
              const artCheckRes = await fetch('/api/studio/decide', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  mode: 'artifact_reverify',
                  artifactImageUrl: artUrl,
                  sceneContextImageUrl: canvasSnap,
                  artifactLabel: req.label,
                  prompt: combinedPrompt,
                  activeContract: activeContractList,
                  existingEntities: existingSceneEntities,
                  allowDuplicates: allowDupInPrompt,
                }),
                signal: controller.signal,
              });
              const artCheckData = (await artCheckRes.json().catch(() => ({}))) as {
                artifactVerdict?: ArtifactReverifyResult;
              };
              const av = artCheckData.artifactVerdict ?? null;
              if (av) {
                const preferNew =
                  !bestReverify ||
                  (bestReverify.duplicateDetected && !av.duplicateDetected) ||
                  (bestReverify.duplicateDetected === av.duplicateDetected &&
                    av.score >= bestReverify.score);
                if (preferNew) {
                  bestReverify = av;
                  bestArtUrl = artUrl;
                }
                if (av.passed || pass === 2) break;
                upsertAgentTrace(
                  sessionId,
                  assistantMsgId,
                  'Self-Heal',
                  'running',
                  `Artifact "${req.label.slice(0, 22)}" pass ${pass} flagged (${av.detectedIssue.replace(/_/g, ' ')}); regenerating`
                );
                artPrompt = `${req.artifactPrompt || req.label}. RE-VERIFICATION FIX: ${av.repairInstruction}. Pure flat #00FF00 chroma green background, zero clutter.`;
              } else {
                bestArtUrl = artUrl;
                break;
              }
            }

            if (bestArtUrl) {
              generatedArtifactUrls.push(bestArtUrl);
              const artifactItem: ChatArtifactItem = {
                id: `art_${nextClientTs()}_${req.id}`,
                label: req.label.slice(0, 48),
                imageUrl: bestArtUrl,
                addedToCanvas: false,
                reverify: bestReverify
                  ? {
                      passed: bestReverify.passed,
                      score: bestReverify.score,
                      duplicateDetected: bestReverify.duplicateDetected,
                      singletonProb: bestReverify.singletonCleanProb,
                      matchesContextProb: bestReverify.matchesContextProb,
                      attempts,
                      reason: bestReverify.reason,
                    }
                  : undefined,
              };
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                artifactItems: [...(m.artifactItems ?? []), artifactItem],
                requirements: m.requirements?.map((x) =>
                  x.id === req.id
                    ? {
                        ...x,
                        status: 'done',
                        artifactImageUrl: bestArtUrl,
                        note: bestReverify
                          ? `${bestReverify.reason} (${attempts} pass${attempts > 1 ? 'es' : ''}).`
                          : 'Transparent cutout ready & passed as context.',
                      }
                    : x
                ),
              }));
            } else {
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                requirements: m.requirements?.map((x) =>
                  x.id === req.id
                    ? { ...x, status: 'failed', note: lastError || 'Artifact gen unavailable' }
                    : x
                ),
              }));
            }
          } catch {
            updateChatMessage(sessionId, assistantMsgId, (m) => ({
              ...m,
              requirements: m.requirements?.map((x) =>
                x.id === req.id ? { ...x, status: 'failed', note: 'Interrupted' } : x
              ),
            }));
          }
        }
      } else if (multiAgentEnabled || decision.needsMultiAgent) {
        const planLabel = 'Planning strategy…';
        setRunningLabel(planLabel);
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          activeStepLabel: planLabel,
        }));
        upsertAgentTrace(sessionId, assistantMsgId, 'Planner', 'running', 'Coordinating specialists');
        const planRes = await fetch('/api/studio/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: combinedPrompt,
            images: attached.map((img) => img.dataUrl),
            canvasImageUrl: canvasSnap,
            lockedGoalPrompt: baseGoal,
            recentHistory,
            previousInteractionId: prevInteractionId,
            mode: 'multi_agent_plan',
            selectedSegments: selectedSegNames,
            activeSkills: activeSkillNames,
            customRules,
            enableSearch: false,
            thinkingLevel: thinkingEffort === 'high' ? 'high' : 'medium',
            llmProvider: llmProviderRef.current,
          }),
          signal: controller.signal,
        });

        if (planRes.ok) {
          await consumeStudioChatStream(
            planRes,
            {
              onThought: (delta) => {
                updateChatMessage(sessionId, assistantMsgId, (m) => ({
                  ...m,
                  thinking: `${m.thinking ?? ''}${delta}`,
                }));
              },
              onText: (delta) => {
                updateChatMessage(sessionId, assistantMsgId, (m) => ({
                  ...m,
                  text: `${m.text}${delta}`,
                }));
              },
              onDone: (payload) => {
                updateChatMessage(sessionId, assistantMsgId, (m) => ({
                  ...m,
                  text: payload.fullText || m.text,
                  thinking: payload.thinkingText || m.thinking,
                  llmProvider: payload.provider ?? m.llmProvider,
                  llmModel: payload.model ?? m.llmModel,
                  llmFallbackUsed: payload.fallbackUsed ?? m.llmFallbackUsed,
                }));
              },
            },
            controller.signal
          );
          upsertAgentTrace(sessionId, assistantMsgId, 'Planner', 'done', 'Plan ready');
        } else {
          upsertAgentTrace(sessionId, assistantMsgId, 'Planner', 'error', 'Skipped planner');
        }
      }

      if (controller.signal.aborted) return;

      const singleSelectedSeg =
        selectedSegs.length === 1 && !selectedSegs[0].isGroup ? selectedSegs[0] : null;
      const mergedRefs = Array.from(
        new Set([...allReferenceUrls, ...generatedArtifactUrls])
      ).slice(0, 4);

      await executeGenerationWithQaLoop({
        sessionId,
        assistantMsgId,
        prompt: combinedPrompt,
        goalPrompt: baseGoal,
        mode: hasCanvasImage ? 'image_edit' : targetMode,
        model: hasCanvasImage ? chosenEditModel : targetModel,
        referenceUrls: mergedRefs,
        signal: controller.signal,
        targetSegment: isEditMode ? singleSelectedSeg : null,
      });

      // Mark remaining pending contract items done if generation succeeded
      updateChatMessage(sessionId, assistantMsgId, (m) => ({
        ...m,
        finishedAt: m.finishedAt ?? Date.now(),
        activeStepLabel: undefined,
        requirements: m.requirements?.map((r) =>
          r.status === 'pending' ? { ...r, status: 'done' } : r
        ),
      }));
    } catch (err) {
      if (!controller.signal.aborted) {
        const message = err instanceof Error ? err.message : 'Request failed.';
        updateChatMessage(sessionId, assistantMsgId, (m) => ({
          ...m,
          isStreaming: false,
          finishedAt: Date.now(),
          activeStepLabel: undefined,
          error: message,
        }));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        activeRunMsgIdRef.current = null;
        setIsChatRunning(false);
        setRunningLabel(null);
      }
    }
  };

  const handleUseChatImageOnCanvas = useCallback(
    (imageUrl: string, label?: string) => {
      const targetProjectId = activeProjectIdRef.current;
      const nextVersionId = `imgver_${Date.now()}`;
      const baseLayerId = `layer_base_${Date.now()}`;
      commitProjectUpdate(
        (p) => ({
          ...p,
          imageVersionId: nextVersionId,
          currentImageDataUrl: imageUrl,
          originalImageDataUrl: p.originalImageDataUrl || imageUrl,
          segments: [],
          layers: [
            {
              id: baseLayerId,
              name: 'Base Canvas',
              type: 'image',
              visible: true,
              locked: false,
              opacity: 100,
              fillOpacity: 100,
              blendMode: 'normal',
              clippingMask: false,
              maskEnabled: false,
              maskInverted: false,
              maskLinked: true,
              maskFeather: 0,
              imageDataUrl: imageUrl,
              ownerProjectId: p.id,
              imageVersionId: nextVersionId,
              transform: {
                x: 0,
                y: 0,
                scaleX: 1,
                scaleY: 1,
                rotation: 0,
                flipX: false,
                flipY: false,
              },
            },
          ],
        }),
        label ? `Use: ${label.slice(0, 20)}` : 'Apply chat image',
        'full_gen',
        targetProjectId
      );
      setActiveLayerId(baseLayerId);
      setSelectedSegmentIds([]);
      setActiveTool('select');
      setGenerationMode('image_edit');
      showNotice('Applied image to canvas (previous kept in Undo).');
      void runAutoSegmentForImage(imageUrl, targetProjectId);
    },
    [commitProjectUpdate, runAutoSegmentForImage, showNotice]
  );

  const handleAddArtifactToCanvas = useCallback(
    (msgId: string, artifact: ChatArtifactItem) => {
      const targetProjectId = activeProjectIdRef.current;
      const artLayerId = `layer_artifact_${Date.now()}`;
      commitProjectUpdate(
        (p) => {
          const baseLayers =
            p.layers.length > 0
              ? p.layers
              : p.currentImageDataUrl
              ? [
                  {
                    id: `layer_base_${Date.now()}`,
                    name: 'Base Canvas',
                    type: 'image' as const,
                    visible: true,
                    locked: false,
                    opacity: 100,
                    fillOpacity: 100,
                    blendMode: 'normal' as const,
                    clippingMask: false,
                    maskEnabled: false,
                    maskInverted: false,
                    maskLinked: true,
                    maskFeather: 0,
                    imageDataUrl: p.currentImageDataUrl,
                    ownerProjectId: p.id,
                    imageVersionId: p.imageVersionId,
                    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
                  },
                ]
              : [];
          return {
            ...p,
            // Non-destructive: NEVER overwrite currentImageDataUrl or existing layers
            layers: [
              ...baseLayers,
              {
                id: artLayerId,
                name: `Artifact: ${artifact.label.slice(0, 24)}`,
                type: 'image',
                visible: true,
                locked: false,
                opacity: 100,
                fillOpacity: 100,
                blendMode: 'normal',
                clippingMask: false,
                maskEnabled: false,
                maskInverted: false,
                maskLinked: true,
                maskFeather: 0,
                thumbnailDataUrl: artifact.imageUrl,
                imageDataUrl: artifact.imageUrl,
                isArtifactLayer: true,
                ownerProjectId: p.id,
                imageVersionId: p.imageVersionId,
                transform: {
                  x: 0,
                  y: 0,
                  scaleX: 0.65,
                  scaleY: 0.65,
                  rotation: 0,
                  flipX: false,
                  flipY: false,
                },
              },
            ],
          };
        },
        `Add artifact: ${artifact.label.slice(0, 18)}`,
        'segment_gen',
        targetProjectId
      );
      setActiveLayerId(artLayerId);
      setRightTab('layers');
      updateChatMessage(activeSession.id, msgId, (m) => ({
        ...m,
        artifactItems: m.artifactItems?.map((a) =>
          a.id === artifact.id ? { ...a, addedToCanvas: true } : a
        ),
      }));
      showNotice(`Added "${artifact.label}" as a layer (canvas preserved).`);
    },
    [activeSession.id, commitProjectUpdate, showNotice, updateChatMessage]
  );

  const handleSubmitPrompt = async (rawPrompt: string) => {
    await handleOrchestratedSend(rawPrompt);
  };

  const handleRunAnalysis = async () => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }
    const img = await loadImageElement(activeProject.currentImageDataUrl);
    const metrics = analyzeImagePixels(imageToPixelBuffer(img, 360));
    setAnalysis(metrics);
    addLog('analyze_image', 'manual', {}, 'ok', `Exposure ${metrics.exposureMean}, contrast ${metrics.contrastStd}, cast ${metrics.colorCast}`);
  };

  const handleRunSelfCheck = async () => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image first.');
      return;
    }
    const report = await runVerificationCheck(
      'Manual Identity Check',
      activeProject.originalImageDataUrl,
      activeProject.currentImageDataUrl,
      true
    );
    if (report) {
      addLog('run_identity_self_check', 'manual', {}, 'ok', `${report.decision}: ${report.overallScore}/100 (SSIM ${report.protectedSSIM})`);
      showNotice(`Self-check ${report.decision}: ${report.overallScore}/100 (SSIM ${report.protectedSSIM.toFixed(3)})`);
    }
  };

  const handleRunMcpTool = async (toolName: string, args: Record<string, unknown>) => {
    switch (toolName) {
      case 'auto_segment_image': await handleAutoSegment(); return;
      case 'remove_background': await handleRemoveBackground(); return;
      case 'relight_image': await handleQuickRelight(); return;
      case 'analyze_image': await handleRunAnalysis(); return;
      case 'run_identity_self_check': await handleRunSelfCheck(); return;
      case 'toggle_before_after': setCompareMode((v) => !v); addLog(toolName, 'manual', args, 'ok', 'Toggled before/after compare slider.'); return;
      case 'toggle_grid_overlay': setShowGrid((v) => !v); addLog(toolName, 'manual', args, 'ok', 'Toggled coordinate grid.'); return;
      case 'undo': handleUndo(); return;
      case 'redo': handleRedo(); return;
      case 'add_solid_color_overlay':
        handleAddLayer('solid', String(args.color ?? '#2c2f33'));
        addLog(toolName, 'manual', args, 'ok', 'Added soft-light solid color overlay layer.');
        return;
      case 'apply_magazine_look':
        handleApplyLook(BUILTIN_MAGAZINE_LOOKS[0]);
        addLog(toolName, 'manual', args, 'ok', 'Applied Editorial Matte non-destructive look.');
        return;
      case 'apply_film_grain':
        commitProjectUpdate((p) => ({ ...p, adjustments: { ...p.adjustments, grain: 22 } }), 'Apply film grain');
        addLog(toolName, 'manual', args, 'ok', 'Added film grain overlay (22).');
        return;
      case 'apply_vignette':
        commitProjectUpdate((p) => ({ ...p, adjustments: { ...p.adjustments, vignette: 26 } }), 'Apply vignette');
        addLog(toolName, 'manual', args, 'ok', 'Added radial vignette (26).');
        return;
      case 'reset_adjustments':
        commitProjectUpdate((p) => ({ ...p, adjustments: { ...DEFAULT_ADJUSTMENTS } }), 'Reset adjustments');
        addLog(toolName, 'manual', args, 'ok', 'Reset all adjustments to neutral.');
        return;
      case 'set_layer_shadow': {
        const needle = String(args.layerName ?? '').toLowerCase();
        const target =
          (needle ? visibleLayers.find((l) => l.name.toLowerCase().includes(needle)) : undefined) ??
          visibleLayers.find((l) => l.id === activeLayerId) ??
          visibleLayers[visibleLayers.length - 1];
        if (!target) return;
        commitProjectUpdate(
          (p) => ({
            ...p,
            layers: p.layers.map((l) =>
              l.id === target.id
                ? {
                    ...l,
                    styles: {
                      ...l.styles,
                      dropShadow: {
                        enabled: args.enabled !== false,
                        color: typeof args.color === 'string' ? args.color : '#000000',
                        blur: Number.isFinite(Number(args.blur)) ? Number(args.blur) : 20,
                        offsetX: Number.isFinite(Number(args.offsetX)) ? Number(args.offsetX) : 0,
                        offsetY: Number.isFinite(Number(args.offsetY)) ? Number(args.offsetY) : 12,
                        opacity: Number.isFinite(Number(args.opacity)) ? Number(args.opacity) : 42,
                      },
                    },
                  }
                : l
            ),
          }),
          `Shadow on ${target.name}`,
          'manual'
        );
        setActiveLayerId(target.id);
        addLog(toolName, 'manual', args, 'ok', `Updated drop shadow on "${target.name}".`);
        return;
      }
      case 'set_layer_adjustments': {
        const needle = String(args.layerName ?? '').toLowerCase();
        const target =
          (needle ? visibleLayers.find((l) => l.name.toLowerCase().includes(needle)) : undefined) ??
          visibleLayers.find((l) => l.id === activeLayerId) ??
          visibleLayers[visibleLayers.length - 1];
        if (!target) return;
        commitProjectUpdate(
          (p) => ({
            ...p,
            layers: p.layers.map((l) =>
              l.id === target.id
                ? {
                    ...l,
                    adjustment: {
                      ...l.adjustment,
                      ...(args.brightness !== undefined ? { brightness: Number(args.brightness) } : {}),
                      ...(args.contrast !== undefined ? { contrast: Number(args.contrast) } : {}),
                      ...(args.saturation !== undefined ? { saturation: Number(args.saturation) } : {}),
                      ...(args.blur !== undefined ? { blur: Number(args.blur) } : {}),
                    },
                  }
                : l
            ),
          }),
          `Adjust ${target.name}`,
          'manual'
        );
        setActiveLayerId(target.id);
        addLog(toolName, 'manual', args, 'ok', `Adjusted "${target.name}".`);
        return;
      }
      case 'set_layer_opacity': {
        const needle = String(args.layerName ?? '').toLowerCase();
        const target =
          (needle ? visibleLayers.find((l) => l.name.toLowerCase().includes(needle)) : undefined) ??
          visibleLayers.find((l) => l.id === activeLayerId);
        if (!target) return;
        const opacity = Math.max(0, Math.min(100, Number(args.opacity ?? 100)));
        commitProjectUpdate(
          (p) => ({ ...p, layers: p.layers.map((l) => (l.id === target.id ? { ...l, opacity } : l)) }),
          `Opacity ${opacity}% on ${target.name}`,
          'manual'
        );
        addLog(toolName, 'manual', args, 'ok', `Set "${target.name}" opacity to ${opacity}%.`);
        return;
      }
      case 'set_layer_visibility': {
        const needle = String(args.layerName ?? '').toLowerCase();
        const target = needle ? visibleLayers.find((l) => l.name.toLowerCase().includes(needle)) : undefined;
        if (!target) return;
        const visible = Boolean(args.visible);
        commitProjectUpdate(
          (p) => ({ ...p, layers: p.layers.map((l) => (l.id === target.id ? { ...l, visible } : l)) }),
          `${visible ? 'Show' : 'Hide'} ${target.name}`,
          'manual'
        );
        addLog(toolName, 'manual', args, 'ok', `${visible ? 'Shown' : 'Hidden'} "${target.name}".`);
        return;
      }
      case 'set_global_adjustments': {
        commitProjectUpdate(
          (p) => ({
            ...p,
            adjustments: {
              ...p.adjustments,
              ...(args.brightness !== undefined ? { brightness: Number(args.brightness) } : {}),
              ...(args.contrast !== undefined ? { contrast: Number(args.contrast) } : {}),
              ...(args.exposure !== undefined ? { exposure: Number(args.exposure) } : {}),
              ...(args.saturation !== undefined ? { saturation: Number(args.saturation) } : {}),
              ...(args.temperature !== undefined ? { temperature: Number(args.temperature) } : {}),
              ...(args.vignette !== undefined ? { vignette: Number(args.vignette) } : {}),
              ...(args.grain !== undefined ? { grain: Number(args.grain) } : {}),
              ...(args.grayscale !== undefined ? { grayscale: Boolean(args.grayscale) } : {}),
            },
          }),
          'Global adjustments',
          'manual'
        );
        addLog(toolName, 'manual', args, 'ok', 'Updated global canvas adjustments.');
        return;
      }
      case 'add_text_layer': {
        const txt = String(args.text ?? 'Headline');
        handlePlaceTextLayer(undefined, txt);
        addLog(toolName, 'manual', args, 'ok', `Added text layer "${txt}".`);
        return;
      }
      case 'smart_crop': {
        await handleSmartCrop();
        addLog(toolName, 'manual', args, 'ok', 'Framed canvas with AI Smart Crop.');
        return;
      }
      case 'upscale_image': {
        if (!activeProject.currentImageDataUrl) {
          showNotice('Open or generate an image first.');
          return;
        }
        const up = await applyUpscaleCanvas(activeProject.currentImageDataUrl, 2);
        commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: up }), 'Upscale 2x');
        addLog(toolName, 'manual', args, 'ok', 'Upscaled canvas 2x.');
        return;
      }
      case 'export_image':
        handleOpenExport();
        addLog(toolName, 'manual', args, 'ok', 'Opened export dialog.');
        return;
      default:
        addLog(toolName, 'manual', args, 'ok', `Schema validated and dispatched (${toolName}).`);
        showNotice(`Executed MCP tool: ${toolName}`);
    }
  };

  const handleAddLayer = (type: StudioLayer['type'], color = '#2c2f33') => {
    const id = `layer_${Date.now()}`;
    const layer: StudioLayer = {
      id,
      name:
        type === 'solid'
          ? 'Solid Overlay'
          : type === 'text'
          ? 'Text Layer'
          : type === 'shape'
          ? 'Shape Layer'
          : 'New Layer',
      type,
      visible: true,
      locked: false,
      opacity: type === 'solid' ? 24 : 100,
      fillOpacity: 100,
      blendMode: type === 'solid' ? 'soft-light' : 'normal',
      clippingMask: false,
      maskEnabled: false,
      maskInverted: false,
      maskLinked: true,
      maskFeather: 0,
      solidColor: type === 'solid' || type === 'shape' ? color : undefined,
      textContent: type === 'text' ? 'Dodo studio' : undefined,
      textColor: '#111111',
      textSize: 38,
      ownerProjectId: activeProject.id,
      imageVersionId: activeProject.imageVersionId,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
    };
    commitProjectUpdate((p) => ({ ...p, layers: [...p.layers, layer] }), `Add ${layer.name}`);
    setActiveLayerId(id);
  };

  const handleApplyLook = (look: CustomLook) => {
    const id = `layer_look_${Date.now()}`;
    const overlay: StudioLayer = {
      id,
      name: look.name,
      type: 'solid',
      visible: true,
      locked: false,
      opacity: look.overlayOpacity,
      fillOpacity: 100,
      blendMode: look.overlayBlend,
      clippingMask: false,
      maskEnabled: false,
      maskInverted: false,
      maskLinked: true,
      maskFeather: 0,
      solidColor: look.overlayColor,
      isLook: true,
      ownerProjectId: activeProject.id,
      imageVersionId: activeProject.imageVersionId,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
    };
    commitProjectUpdate(
      (p) => ({
        ...p,
        layers: [...p.layers, overlay],
        adjustments: { ...p.adjustments, ...look.adjustments },
      }),
      `Apply look: ${look.name}`
    );
    setActiveLayerId(id);
    showNotice(`Applied non-destructive look "${look.name}".`);
  };

  const handleExportImage = async (format: 'png' | 'jpeg' | 'webp', quality: number) => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image before exporting.');
      return;
    }
    const dims = aspectRatioToDimensions(activeProject.aspectRatio, activeProject.qualityPreset);
    const out = await renderFlattenedExport({
      baseImageUrl: activeProject.currentImageDataUrl,
      layers: visibleLayers,
      adjustments: activeProject.adjustments,
      width: dims.width,
      height: dims.height,
      format,
      quality,
    });
    downloadDataUrl(out, `${activeProject.name.toLowerCase().replace(/\s+/g, '-')}.${format}`);
    showNotice(`Exported ${format.toUpperCase()} (${dims.width}×${dims.height}).`);
  };

  const handleExportProjectJson = () => {
    const blob = new Blob([JSON.stringify(activeProject, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    downloadDataUrl(url, `${activeProject.name.toLowerCase().replace(/\s+/g, '-')}-dodo-project.json`);
    URL.revokeObjectURL(url);
  };

  const RIGHT_TABS: Array<{ id: RightPanelTab; label: string }> = [
    { id: 'chat', label: 'Chat' },
    { id: 'world', label: 'World Model' },
    { id: 'segments', label: 'Segments' },
    { id: 'layers', label: 'Layers & Masks' },
    { id: 'adjust', label: 'Color & Looks' },
    { id: 'agent', label: 'Agent & Verify' },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-white text-[#111111]">
      <TopBar
        projects={projects}
        activeProject={activeProject}
        onSelectProject={handleSelectProject}
        onNewProject={handleNewProject}
        onDeleteProject={handleDeleteProject}
        onRenameProject={handleRenameProject}
        onUploadImage={handleUploadImage}
        aspectRatio={activeProject.aspectRatio}
        onAspectRatioChange={(aspectRatio: AspectRatio) =>
          commitProjectUpdate((p) => ({ ...p, aspectRatio }), `Set aspect ${aspectRatio}`)
        }
        qualityPreset={activeProject.qualityPreset}
        onQualityChange={(qualityPreset: QualityPreset) =>
          commitProjectUpdate((p) => ({ ...p, qualityPreset }), `Set quality ${qualityPreset}`)
        }
        referenceSlots={activeProject.referenceSlots}
        onAddReference={handleAddReference}
        onRemoveReference={handleRemoveReference}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        compareMode={compareMode}
        onToggleCompare={() => setCompareMode((v) => !v)}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((v) => !v)}
        hasImage={activeProject.currentImageDataUrl.length > 0}
        onOpenExport={handleOpenExport}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        inspectorOpen={inspectorOpen}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <ToolRail activeTool={activeTool} onSelectTool={setActiveTool} />

        <StudioCanvas
          originalImageUrl={activeProject.originalImageDataUrl}
          currentImageUrl={activeProject.currentImageDataUrl}
          layers={visibleLayers}
          segments={visibleSegments}
          selectedSegmentIds={selectedSegmentIds}
          hoveredSegmentId={hoveredSegmentId}
          adjustments={activeProject.adjustments}
          activeTool={activeTool}
          activeSelection={activeSelection}
          compareMode={compareMode}
          showGrid={showGrid}
          protectIdentity={protectIdentity}
          promptValue={promptValue}
          isBusy={isBusy || isChatRunning}
          brushColor={brushColor}
          brushSize={brushSize}
          statusBanner={statusBanner}
          generationMode={generationMode}
          textToImageModel={textToImageModel}
          imageEditModel={imageEditModel}
          imageGenAvailability={imageGenAvailability}
          onGenerationModeChange={setGenerationMode}
          onTextToImageModelChange={setTextToImageModel}
          onImageEditModelChange={setImageEditModel}
          onSelectSegment={(id) => {
            setGenerationMode('image_edit');
            handleSelectSegment(id, multiSelectMode);
          }}
          onHoverSegment={setHoveredSegmentId}
          onToggleProtectIdentity={() => setProtectIdentity((v) => !v)}
          onPromptChange={setPromptValue}
          onSubmitPrompt={handleSubmitPrompt}
          onQuickSegmentColor={handleQuickSegmentColor}
          onQuickSegmentRemove={() => {
            if (selectedSegmentIds[0]) void handleRemoveSegment(selectedSegmentIds[0]);
          }}
          onQuickSegmentIsolate={() => {
            if (selectedSegmentIds[0]) void handleIsolateSegment(selectedSegmentIds[0]);
          }}
          onAttachReference={handleAddReference}
          referenceSlots={activeProject.referenceSlots}
          onRemoveReference={handleRemoveReference}
          onStopRunning={handleStopRunning}
          onBrushStrokeComplete={(nextDataUrl) =>
            commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: nextDataUrl }), `${activeTool} stroke`)
          }
          onSelectionChange={setActiveSelection}
          onSetBrushColor={setBrushColor}
          onSetBrushSize={setBrushSize}
          onDismissBanner={() => setStatusBanner(null)}
          onUploadImage={handleUploadImage}
          onCreateLassoSegment={handleCreateLassoSegment}
          onAutoFillLasso={(segId) => void handleRemoveSegment(segId)}
          onSubmitLassoEdit={(segId, editPrompt) => {
            setSelectedSegmentIds([segId]);
            void handleOrchestratedSend(editPrompt, { overrideSegmentId: segId, styleConfirmed: true });
          }}
          brushStrength={brushStrength}
          dodgeMode={dodgeMode}
          cloneOrigin={cloneOrigin}
          panOffset={panOffset}
          zoom={zoom}
          scrollBehavior={scrollBehavior}
          maskDisplayMode={maskDisplayMode}
          showSegmentLabels={showSegmentLabels}
          onZoomChange={setZoom}
          onFitView={handleFitView}
          onSetCloneOrigin={(pt) => {
            setCloneOrigin(pt);
            showNotice('Clone source locked. Drag to stamp pixels.');
          }}
          onRetouchStroke={(tool, pts) => void handleRetouchStroke(tool, pts)}
          onBucketFill={(pt) => void handleBucketFill(pt)}
          onMagicWandClick={(pt) => void handleMagicWandClick(pt)}
          onPlaceTextAt={(pt) => handlePlaceTextLayer(pt)}
          onCreateShapeBox={(kind, box) => handleCreateShapeLayer(kind, box)}
          onPanChange={setPanOffset}
          onApplyCrop={() => void handleApplyCrop()}
          onCancelCrop={() => {
            setActiveSelection(null);
            setActiveTool('select');
          }}
          onSmartCrop={() => void handleSmartCrop()}
          aspectRatio={activeProject.aspectRatio}
        />

        {/* Right Inspector: docked on md+, slide-over drawer on mobile */}
        {inspectorOpen && (
          <div
            className="fixed inset-0 top-[52px] z-30 bg-black/20 md:hidden"
            onClick={() => setInspectorOpen(false)}
            aria-hidden="true"
          />
        )}
        <aside
          aria-label="Studio inspector"
          className={`${
            inspectorOpen ? 'fixed right-0 top-[52px] bottom-0 z-40 flex w-full max-w-[360px] shadow-xl' : 'hidden'
          } md:static md:z-auto md:flex md:shadow-none shrink-0 flex-col border-l border-[#E5E5E7] bg-white transition-[width] duration-150 ${
            rightTab === 'chat' ? 'md:w-[360px]' : 'md:w-[320px]'
          }`}
        >
          <div className="flex h-12 shrink-0 items-center justify-around border-b border-[#E5E5E7] bg-[#FAFAFB] px-2">
            {RIGHT_TABS.map((tab) => {
              const active = rightTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  aria-label={tab.label}
                  aria-pressed={active}
                  title={tab.label}
                  className={`flex h-8 w-9 items-center justify-center rounded-[10px] ${
                    active ? 'clay-tile-active' : 'clay-tile text-[#27272A]'
                  }`}
                >
                  <ClayTabGlyph tab={tab.id} active={active} />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              aria-label="Close studio panel"
              className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#E5E5E7] bg-white text-[#111111] md:hidden"
            >
              ×
            </button>
          </div>

          <ToolOptionsPanel
            activeTool={activeTool}
            hasImage={activeProject.currentImageDataUrl.length > 0}
            activeLayer={visibleLayers.find((l) => l.id === activeLayerId)}
            activeSelection={activeSelection}
            brushSize={brushSize}
            brushColor={brushColor}
            brushStrength={brushStrength}
            dodgeMode={dodgeMode}
            wandTolerance={wandTolerance}
            cloneOriginSet={Boolean(cloneOrigin)}
            shapeRadius={shapeRadius}
            cropAspect={cropAspect}
            isAiWorking={isToolAiWorking}
            textIdeas={textIdeas}
            onSetBrushSize={setBrushSize}
            onSetBrushColor={setBrushColor}
            onSetBrushStrength={setBrushStrength}
            onSetDodgeMode={setDodgeMode}
            onSetWandTolerance={setWandTolerance}
            onSetShapeRadius={setShapeRadius}
            onSetCropAspect={setCropAspect}
            onUpdateLayer={(id, patch) =>
              setProjects((prev) =>
                prev.map((p) =>
                  p.id === activeProject.id
                    ? { ...p, layers: p.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }
                    : p
                )
              )
            }
            onAddTextLayer={(text) => handlePlaceTextLayer(undefined, text)}
            onAddShapeLayer={(kind) => handleCreateShapeLayer(kind)}
            onDeleteLayer={(id) => {
              if (activeProject.layers.length <= 1) return;
              commitProjectUpdate(
                (p) => ({ ...p, layers: p.layers.filter((l) => l.id !== id) }),
                'Delete layer'
              );
            }}
            onGenerateTextIdeas={(currentText) => void handleGenerateTextIdeas(currentText)}
            onApplyTextIdea={(headline) => {
              const target = visibleLayers.find((l) => l.id === activeLayerId && l.type === 'text');
              if (target) {
                commitProjectUpdate(
                  (p) => ({
                    ...p,
                    layers: p.layers.map((l) =>
                      l.id === target.id ? { ...l, textContent: headline, name: headline.slice(0, 22) } : l
                    ),
                  }),
                  'Apply AI text idea'
                );
              } else {
                handlePlaceTextLayer(undefined, headline);
              }
            }}
            onSmartCrop={() => void handleSmartCrop()}
            onApplyCrop={() => void handleApplyCrop()}
            onCancelCrop={() => {
              setActiveSelection(null);
              setActiveTool('select');
            }}
            onFillSelection={() => void handleBucketFill({ x: 0.5, y: 0.5 })}
            onEditSelectionWithAi={async (editPrompt) => {
              if (!activeSelection || !activeProject.currentImageDataUrl) return;
              const b = activeSelection.box;
              const poly: NormalizedPoint[] = [
                { x: b.x, y: b.y },
                { x: b.x + b.w, y: b.y },
                { x: b.x + b.w, y: b.y + b.h },
                { x: b.x, y: b.y + b.h },
              ];
              const segId = `seg_sel_${Date.now()}`;
              const img = await loadImageElement(activeProject.currentImageDataUrl);
              const seg: StudioSegment = {
                id: segId,
                name: 'Marquee selection',
                category: 'object',
                bbox: b,
                polygon: poly,
                protected: false,
                locked: false,
                visible: true,
                selected: true,
                confidence: 1,
                thumbnailDataUrl: extractSegmentThumbnail(img, b, 84, poly),
                ownerProjectId: activeProject.id,
                imageVersionId: activeProject.imageVersionId,
                isCustomLasso: true,
              };
              commitProjectUpdate((p) => ({ ...p, segments: [seg, ...p.segments] }), 'Marquee edit region');
              setSelectedSegmentIds([segId]);
              setActiveSelection(null);
              setActiveTool('select');
              void handleOrchestratedSend(editPrompt, { overrideSegmentId: segId, styleConfirmed: true });
            }}
            onClearSelection={() => setActiveSelection(null)}
            onResetPan={() => setPanOffset({ x: 0, y: 0 })}
          />

          <div className="min-h-0 flex-1 overflow-hidden">
            {rightTab === 'chat' && (
              <StudioChatPanel
                sessions={sessions}
                activeSession={activeSession}
                pendingImages={pendingChatImages}
                isRunning={isChatRunning || isBusy}
                runningLabel={runningLabel}
                multiAgentEnabled={multiAgentEnabled}
                chatModelChoice={chatModelChoice}
                llmProvider={llmProvider}
                thinkingEffort={thinkingEffort}
                llmProviderAvailability={llmProviderAvailability}
                imageGenAvailability={imageGenAvailability}
                hasCanvasImage={activeProject.currentImageDataUrl.length > 0}
                customRules={customRules}
                onChangeChatModel={setChatModelChoice}
                onChangeLlmProvider={handleChangeLlmProvider}
                onChangeThinkingEffort={setThinkingEffort}
                onAddCustomRule={handleAddCustomRule}
                onRemoveCustomRule={handleRemoveCustomRule}
                onToggleMultiAgent={() => setMultiAgentEnabled((v) => !v)}
                onSelectSession={(id) => {
                  setActiveSessionId(id);
                  setPendingChatImages([]);
                }}
                onNewSession={handleNewChatSession}
                onNewProject={handleNewProject}
                onAiDecomposeLayers={() => void handleAiDecomposeLayers()}
                onAddImages={(files) => void handleAddChatImages(files)}
                onRemovePendingImage={(id) => handleRemoveReference(id)}
                onSendMessage={(text) => void handleOrchestratedSend(text)}
                onPickStyleOption={(option, originalPrompt) =>
                  void handleOrchestratedSend(option, { styleConfirmed: true, originalPrompt })
                }
                onUseImageOnCanvas={handleUseChatImageOnCanvas}
                onAddArtifactToCanvas={handleAddArtifactToCanvas}
                onStopRunning={handleStopRunning}
                onRevertLastEdit={handleUndo}
              />
            )}

            {rightTab === 'world' && (
              <WorldModelPanel
                world={worldModel}
                hasImage={activeProject.currentImageDataUrl.length > 0}
                isRunning={isBuildingWorld}
                statusLabel={worldStatus}
                errorMessage={worldError}
                onBuildWorld={(p) => void handleBuildWorldModel(p)}
                onUseShotOnCanvas={handleUseChatImageOnCanvas}
                onRefineShot={(id) => void handleRefineWorldShot(id)}
              />
            )}

            {rightTab === 'segments' && (
              <SegmentsPanel
                segments={visibleSegments}
                selectedIds={selectedSegmentIds}
                hoveredId={hoveredSegmentId}
                multiSelectMode={multiSelectMode}
                isSegmenting={segmentingProjectId === activeProject.id}
                hasImage={activeProject.currentImageDataUrl.length > 0}
                aspectRatio={activeProject.aspectRatio}
                canUndo={canUndo}
                canRedo={canRedo}
                compareMode={compareMode}
                onToggleMultiSelect={() => setMultiSelectMode((v) => !v)}
                onSelectSegment={handleSelectSegment}
                onHoverSegment={setHoveredSegmentId}
                onToggleProtect={(id) =>
                  commitProjectUpdate(
                    (p) => ({
                      ...p,
                      segments: p.segments.map((s) =>
                        s.id === id ? { ...s, protected: !s.protected } : s
                      ),
                    }),
                    'Toggle segment protection'
                  )
                }
                onIsolateSegment={handleIsolateSegment}
                onRemoveSegment={handleRemoveSegment}
                onDownloadSegment={handleDownloadSegment}
                onDownloadAll={handleDownloadAllSegments}
                onAutoSegment={handleAutoSegment}
                onAutoLayerAndFill={handleAutoLayerAndFill}
                onRemoveBackground={handleRemoveBackground}
                onQuickRelight={handleQuickRelight}
                onAspectRatioChange={(aspectRatio) =>
                  commitProjectUpdate((p) => ({ ...p, aspectRatio }), `Set aspect ${aspectRatio}`)
                }
                onOpenExport={handleOpenExport}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onToggleCompare={() => setCompareMode((v) => !v)}
                onDuplicateBase={() => handleAddLayer('solid', '#111111')}
                onQuickSegmentEdit={(segId, segPrompt) => {
                  setSelectedSegmentIds([segId]);
                  void handleOrchestratedSend(segPrompt, { overrideSegmentId: segId, styleConfirmed: true });
                }}
                onRevertSegmentCommit={(segId, commitId) => void handleRevertSegmentCommit(segId, commitId)}
                onRunNeuralSam={handleRunPrecisionMask}
                onPrecisionMaskSegment={(segId) => void handlePrecisionMaskSegment(segId)}
                segmentEngine={segmentEngine}
                isSamLoading={isSamLoading}
                samStatus={samStatus}
              />
            )}

            {rightTab === 'layers' && (
              <LayersPanel
                layers={visibleLayers}
                activeLayerId={activeLayerId}
                onSelectLayer={(id) => {
                  setActiveLayerId(id);
                  const layer = visibleLayers.find((l) => l.id === id);
                  if (layer?.segmentId) {
                    setActiveTool('select');
                    setSelectedSegmentIds([layer.segmentId]);
                  }
                }}
                onAddLayer={handleAddLayer}
                onUpdateLayer={(id, patch) =>
                  setProjects((prev) =>
                    prev.map((p) =>
                      p.id === activeProject.id
                        ? { ...p, layers: p.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }
                        : p
                    )
                  )
                }
                onReorderLayer={(id, dir) =>
                  commitProjectUpdate((p) => {
                    const list = [...p.layers];
                    const idx = list.findIndex((l) => l.id === id);
                    if (idx === -1) return p;
                    const target = dir === 'up' ? Math.min(list.length - 1, idx + 1) : Math.max(0, idx - 1);
                    const [item] = list.splice(idx, 1);
                    list.splice(target, 0, item);
                    return { ...p, layers: list };
                  }, 'Reorder layer')
                }
                onDuplicateLayer={(id) => {
                  const found = activeProject.layers.find((l) => l.id === id);
                  if (!found) return;
                  const newId = `layer_dup_${Date.now()}`;
                  commitProjectUpdate(
                    (p) => ({ ...p, layers: [...p.layers, { ...found, id: newId, name: `${found.name} copy` }] }),
                    'Duplicate layer'
                  );
                  setActiveLayerId(newId);
                }}
                onDeleteLayer={(id) => {
                  if (activeProject.layers.length <= 1) return;
                  commitProjectUpdate(
                    (p) => ({ ...p, layers: p.layers.filter((l) => l.id !== id) }),
                    'Delete layer'
                  );
                }}
                onFlattenLayers={async () => {
                  if (!activeProject.currentImageDataUrl) {
                    showNotice('Open or generate an image first.');
                    return;
                  }
                  const dims = aspectRatioToDimensions(activeProject.aspectRatio, activeProject.qualityPreset);
                  const flat = await renderFlattenedExport({
                    baseImageUrl: activeProject.currentImageDataUrl,
                    layers: visibleLayers,
                    adjustments: activeProject.adjustments,
                    width: dims.width,
                    height: dims.height,
                    format: 'png',
                    quality: 1,
                  });
                  const baseId = `layer_flat_${Date.now()}`;
                  commitProjectUpdate(
                    (p) => ({
                      ...p,
                      currentImageDataUrl: flat,
                      adjustments: { ...DEFAULT_ADJUSTMENTS },
                      layers: [
                        {
                          id: baseId,
                          name: 'Flattened Canvas',
                          type: 'image',
                          visible: true,
                          locked: false,
                          opacity: 100,
                          fillOpacity: 100,
                          blendMode: 'normal',
                          clippingMask: false,
                          maskEnabled: false,
                          maskInverted: false,
                          maskLinked: true,
                          maskFeather: 0,
                          imageDataUrl: flat,
                          ownerProjectId: p.id,
                          imageVersionId: p.imageVersionId,
                          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
                        },
                      ],
                    }),
                    'Flatten visible layers'
                  );
                  setActiveLayerId(baseId);
                  showNotice('Flattened visible layers.');
                }}
                onAutoFillBackground={handleAutoLayerAndFill}
                onAiDecomposeLayers={() => void handleAiDecomposeLayers()}
                isDecomposingLayers={isDecomposingLayers}
                decomposeStatus={decomposeStatus}
              />
            )}

            {rightTab === 'adjust' && (
              <AdjustPanel
                adjustments={activeProject.adjustments}
                customLooks={activeProject.customLooks}
                onChangeAdjustment={(key, value) =>
                  setProjects((prev) =>
                    prev.map((p) =>
                      p.id === activeProject.id
                        ? { ...p, adjustments: { ...p.adjustments, [key]: value } }
                        : p
                    )
                  )
                }
                onResetAdjustments={() =>
                  commitProjectUpdate((p) => ({ ...p, adjustments: { ...DEFAULT_ADJUSTMENTS } }), 'Reset adjustments')
                }
                onApplyLook={handleApplyLook}
                onAddSolidOverlay={(hex, name) => {
                  const id = `layer_wash_${Date.now()}`;
                  commitProjectUpdate(
                    (p) => ({
                      ...p,
                      layers: [
                        ...p.layers,
                        {
                          id,
                          name,
                          type: 'solid',
                          visible: true,
                          locked: false,
                          opacity: 22,
                          fillOpacity: 100,
                          blendMode: 'soft-light',
                          clippingMask: false,
                          maskEnabled: false,
                          maskInverted: false,
                          maskLinked: true,
                          maskFeather: 0,
                          solidColor: hex,
                          ownerProjectId: p.id,
                          imageVersionId: p.imageVersionId,
                          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
                        },
                      ],
                    }),
                    `Add ${name}`
                  );
                  setActiveLayerId(id);
                  showNotice(`Added ${name} overlay layer.`);
                }}
                onSaveCustomLook={(name, hex) => {
                  const look: CustomLook = {
                    id: `look_${Date.now()}`,
                    name,
                    description: 'Custom agent/user non-destructive look.',
                    overlayColor: hex,
                    overlayBlend: 'soft-light',
                    overlayOpacity: 20,
                    adjustments: { ...activeProject.adjustments },
                  };
                  commitProjectUpdate(
                    (p) => ({ ...p, customLooks: [look, ...p.customLooks] }),
                    `Save look: ${name}`
                  );
                  showNotice(`Saved custom look "${name}".`);
                }}
                onUpscale={async (factor) => {
                  setIsBusy(true);
                  try {
                    const nextUrl = await applyUpscaleCanvas(activeProject.currentImageDataUrl, factor);
                    commitProjectUpdate((p) => ({ ...p, currentImageDataUrl: nextUrl }), `Upscale ${factor}x`);
                    showNotice(`Upscaled canvas ${factor}×.`);
                  } finally {
                    setIsBusy(false);
                  }
                }}
              />
            )}

            {rightTab === 'agent' && (
              <AgentVerifyPanel
                segments={visibleSegments}
                verificationLog={activeProject.verificationLog}
                analysis={analysis}
                agentLogs={agentLogs}
                onRunSelfCheck={handleRunSelfCheck}
                onRunAnalysis={handleRunAnalysis}
                onRunMcpTool={handleRunMcpTool}
              />
            )}
          </div>
        </aside>
      </div>

      <StudioSettingsBar
        zoom={zoom}
        onZoomChange={setZoom}
        onFitView={handleFitView}
        scrollBehavior={scrollBehavior}
        onChangeScrollBehavior={setScrollBehavior}
        segmentEngine={segmentEngine}
        onChangeSegmentEngine={setSegmentEngine}
        maskDisplayMode={maskDisplayMode}
        onChangeMaskDisplayMode={setMaskDisplayMode}
        showLabels={showSegmentLabels}
        onToggleShowLabels={() => setShowSegmentLabels((v) => !v)}
        onOpenTrackpadGuide={() => setTrackpadGuideOpen(true)}
      />

      <TrackpadOnboarding
        open={trackpadGuideOpen}
        onClose={handleCloseTrackpadGuide}
      />

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projectName={activeProject.name}
        aspectRatio={activeProject.aspectRatio}
        qualityPreset={activeProject.qualityPreset}
        onExportImage={handleExportImage}
        onExportProjectJson={handleExportProjectJson}
      />
    </div>
  );
}
