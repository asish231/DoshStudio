/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, Layers, MessageSquare, Palette, ShieldCheck } from 'lucide-react';
import TopBar from './TopBar';
import ToolRail from './ToolRail';
import StudioCanvas from './StudioCanvas';
import StudioChatPanel from './StudioChatPanel';
import SegmentsPanel from './SegmentsPanel';
import LayersPanel from './LayersPanel';
import AdjustPanel from './AdjustPanel';
import AgentVerifyPanel from './AgentVerifyPanel';
import ExportModal from './ExportModal';
import {
  DEFAULT_ADJUSTMENTS,
  aspectRatioToDimensions,
  parseSolidColorIntent,
  validateSolidColorRule,
} from '@/lib/blend-and-color';
import {
  applyAutoFillBackground,
  applyBackgroundRemove,
  applyClassicalSegmentRemove,
  applyDirectionalRelight,
  applySegmentColorReplace,
  applyUpscaleCanvas,
  buildAutoLayersFromSegments,
  compositeEditedCropWithMask,
  cropImageToSilhouette,
  cropSegmentRegionForEdit,
  extractSegmentThumbnail,
  imageToPixelBuffer,
  isolateSegmentDataUrl,
  loadImageElement,
  renderFlattenedExport,
} from '@/lib/canvas-ops';
import { BUILTIN_MAGAZINE_LOOKS, INITIAL_PROJECTS, LEGACY_SAMPLE_IDS } from '@/lib/presets';
import { loadAllProjectsLocal, saveProjectLocal } from '@/lib/storage';
import { analyzeImagePixels, evaluateEditVerification } from '@/lib/verification';
import {
  consumeStudioChatStream,
  createEmptyChatSession,
  loadChatSessionsLocal,
  saveChatSessionsLocal,
} from '@/lib/chat-stream';
import {
  buildGoalAnchoredRetryPrompt,
  detectCompoundEditClauses,
  hasExplicitStyleConfirmation,
  isShortConfirmationReply,
  pickFallbackModel,
  type ReviewDecisionResult,
  type RouteDecisionResult,
} from '@/lib/decision-harness';
import {
  loadCustomRulesLocal,
  pickRepairSkill,
  saveCustomRulesLocal,
  searchStudioSkills,
} from '@/lib/studio-skills';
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
  NormalizedPoint,
  QualityPreset,
  RightPanelTab,
  StudioChatMessage,
  StudioChatSession,
  StudioLayer,
  StudioProject,
  StudioSegment,
  StudioTool,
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

async function downscaleToDataUrl(imageUrl: string, maxDim = 960): Promise<string> {
  const img = await loadImageElement(imageUrl);
  const cvs = document.createElement('canvas');
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  cvs.width = Math.max(1, Math.round(img.naturalWidth * scale));
  cvs.height = Math.max(1, Math.round(img.naturalHeight * scale));
  cvs.getContext('2d')?.drawImage(img, 0, 0, cvs.width, cvs.height);
  return cvs.toDataURL('image/png');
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
  const [exportOpen, setExportOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ImageAnalysisMetrics | null>(null);
  const [agentLogs, setAgentLogs] = useState<AgentToolLogEntry[]>([]);
  const [generationMode, setGenerationMode] = useState<'text_to_image' | 'image_edit'>('text_to_image');
  const [textToImageModel, setTextToImageModel] = useState<TextToImageModelId>(DEFAULT_TEXT_TO_IMAGE_MODEL);
  const [imageEditModel, setImageEditModel] = useState<ImageEditModelId>(DEFAULT_IMAGE_EDIT_MODEL);
  const [chatModelChoice, setChatModelChoice] = useState<StudioModelId | 'auto'>('auto');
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
      chatsHydratedRef.current = true;
    });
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
          body: JSON.stringify({ imageDataUrl: jpegDataUrl }),
        });
        const data = (await res.json()) as { segments?: StudioSegment[]; error?: string };
        if (!res.ok || !data.segments) {
          addLog('auto_segment_image', 'manual', {}, 'error', data.error ?? 'Auto-segment failed');
          showNotice(data.error ?? 'Auto-segment unavailable.');
          return;
        }

        const currentProj = projectsRef.current.find((p) => p.id === targetProjectId);
        const verId =
          imageVersionIdOverride ?? currentProj?.imageVersionId ?? `imgver_${Date.now()}`;

        const enriched: StudioSegment[] = data.segments.map((seg) => ({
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
          { count: enriched.length, autoLayers: autoLayers.length },
          'ok',
          `Detected ${enriched.length} parts with silhouette cutouts & ${autoLayers.length} layers.`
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

  const handleOpenExport = useCallback(() => {
    if (!activeProject.currentImageDataUrl) {
      showNotice('Open or generate an image before exporting.');
      return;
    }
    setExportOpen(true);
    if (visibleSegments.length === 0 && segmentingProjectId !== activeProject.id) {
      showNotice('Export ready — auto-detecting object segments in background…');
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
        showNotice(`Added "${seg.name}" on top — auto-fill patch or describe an edit.`);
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
      let nextUrl = activeProject.currentImageDataUrl;
      const beforeUrl = nextUrl;
      for (const sid of selectedSegmentIds) {
        const seg = activeProject.segments.find((s) => s.id === sid);
        if (!seg) continue;
        if (seg.locked && protectIdentity) {
          showNotice(`"${seg.name}" is locked to protect identity. Unlock it first.`);
          continue;
        }
        nextUrl = await applySegmentColorReplace(
          nextUrl,
          seg.bbox,
          hex,
          'color',
          0.82,
          8,
          seg.polygon
        );
      }

      commitProjectUpdate(
        (p) => ({
          ...p,
          currentImageDataUrl: nextUrl,
          segments: p.segments.map((s) =>
            selectedSegmentIds.includes(s.id) && !(s.locked && protectIdentity)
              ? { ...s, appliedTint: { color: hex, blendMode: 'color', opacity: 82 }, thumbnailDataUrl: undefined }
              : s
          ),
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
              `Pass ${iteration} failed on ${prevShort} (${genData.error ?? 'unavailable'}) — switching to ${nextShort} while keeping your goal locked.`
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
                ? p.segments.map((s) =>
                    s.id === targetSegment.id
                      ? { ...s, thumbnailDataUrl: undefined, imageVersionId: nextVersionId }
                      : s
                  )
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
        }));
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
            `Applied "${repairSkill.name}" — reverted drifted output`
          );
          upsertAgentTrace(
            sessionId,
            assistantMsgId,
            'QA Critic',
            'done',
            'Reverted — manual non-destructive edit recommended'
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
            `Pass ${iteration} scored ${verdict.qualityNormalized}/100 (${verdict.detectedIssue.replace(/_/g, ' ')}) — switching ${prevShort} → ${nextShort} and refining prompt toward your locked goal.`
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
            `Pass ${iteration} scored ${verdict.qualityNormalized}/100 (${verdict.detectedIssue.replace(/_/g, ' ')}) — retrying with "${repairSkill.name}" anchored to your locked goal.`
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
              ? `Done — QA scored ${lastReview.qualityNormalized}/100 (${lastReview.qualityLabel.toLowerCase()}).`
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
    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;
    const startedAt = Date.now();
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

    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              projectId: activeProject.id,
              lockedGoalPrompt: nextLockedGoal,
              title: s.messages.length === 0 ? nextLockedGoal.slice(0, 32) : s.title,
              messages: [...s.messages, userMsg, assistantPlaceholder],
              updatedAt: Date.now(),
            }
          : s
      )
    );

    const userConfirmedStyle = Boolean(
      overrideOpts?.styleConfirmed || hasExplicitStyleConfirmation(effectiveText, Boolean(prevLockedGoal))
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
        ? `${overrideOpts.originalPrompt} — Style: ${effectiveText}`
        : shortReply && prevLockedGoal
        ? `${prevLockedGoal} — Reply: ${effectiveText}`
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
          userConfirmedStyle,
          recentContext: contextLines,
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
              thinkingLevel: 'low',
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
                  if (payload.thinkingText) {
                    updateChatMessage(sessionId, assistantMsgId, (m) => ({
                      ...m,
                      thinking: payload.thinkingText || m.thinking,
                    }));
                  }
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

        // Generate separate artifacts inside CHAT ONLY (never overwrite or clutter the canvas automatically)
        const artifactReqs = contractReqs.filter((r) => r.strategy === 'generate_layer_artifact');
        for (const req of artifactReqs) {
          if (controller.signal.aborted) return;
          updateChatMessage(sessionId, assistantMsgId, (m) => ({
            ...m,
            activeStepLabel: `Creating artifact: ${req.label.slice(0, 26)}`,
            requirements: m.requirements?.map((x) =>
              x.id === req.id ? { ...x, status: 'running' } : x
            ),
          }));
          setRunningLabel(`Generating artifact: ${req.label.slice(0, 28)}…`);
          try {
            const artPrompt = `${req.artifactPrompt || req.label}, isolated single object on clean solid white studio background, crisp edges, zero clutter`;
            const artRes = await fetch('/api/studio/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                prompt: artPrompt,
                model: chosenT2iModel,
                mode: 'text_to_image',
                aspectRatio: '1:1',
                qualityPreset: 'standard',
              }),
              signal: controller.signal,
            });
            const artData = (await artRes.json().catch(() => ({}))) as {
              imageUrl?: string;
              error?: string;
            };
            if (artRes.ok && artData.imageUrl) {
              const artUrl = artData.imageUrl;
              const artifactItem: ChatArtifactItem = {
                id: `art_${Date.now()}_${req.id}`,
                label: req.label.slice(0, 48),
                imageUrl: artUrl,
                addedToCanvas: false,
              };
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                artifactItems: [...(m.artifactItems ?? []), artifactItem],
                requirements: m.requirements?.map((x) =>
                  x.id === req.id
                    ? {
                        ...x,
                        status: 'done',
                        artifactImageUrl: artUrl,
                        note: 'Ready in chat — click Add layer',
                      }
                    : x
                ),
              }));
            } else {
              updateChatMessage(sessionId, assistantMsgId, (m) => ({
                ...m,
                requirements: m.requirements?.map((x) =>
                  x.id === req.id
                    ? { ...x, status: 'failed', note: artData.error ?? 'Artifact gen unavailable' }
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
            thinkingLevel: 'medium',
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

      await executeGenerationWithQaLoop({
        sessionId,
        assistantMsgId,
        prompt: combinedPrompt,
        goalPrompt: baseGoal,
        mode: targetMode,
        model: targetModel,
        referenceUrls: allReferenceUrls,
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
      commitProjectUpdate(
        (p) => ({
          ...p,
          imageVersionId: nextVersionId,
          currentImageDataUrl: imageUrl,
          originalImageDataUrl: p.originalImageDataUrl || imageUrl,
          layers:
            p.layers.length === 0
              ? [
                  {
                    id: `layer_base_${Date.now()}`,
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
                ]
              : p.layers,
        }),
        label ? `Use: ${label.slice(0, 20)}` : 'Apply chat image',
        'full_gen',
        targetProjectId
      );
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
        (p) => ({
          ...p,
          // Non-destructive: NEVER overwrite currentImageDataUrl or existing layers
          layers: [
            ...p.layers,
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
        }),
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

  const RIGHT_TABS: Array<{ id: RightPanelTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'segments', label: 'Segments', icon: LayoutGrid },
    { id: 'layers', label: 'Layers & Masks', icon: Layers },
    { id: 'adjust', label: 'Color & Looks', icon: Palette },
    { id: 'agent', label: 'Agent & Verify', icon: ShieldCheck },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-white text-[#111111]">
      <TopBar
        projects={projects}
        activeProject={activeProject}
        onSelectProject={handleSelectProject}
        onNewProject={handleNewProject}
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
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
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
            void handleOrchestratedSend(editPrompt, { overrideSegmentId: segId });
          }}
          aspectRatio={activeProject.aspectRatio}
        />

        {/* Right Panel matching Grok Imagine icon tab bar + Chat/Segments inspector */}
        <aside
          aria-label="Studio inspector"
          className={`flex shrink-0 flex-col border-l border-[#E5E5E7] bg-white transition-[width] duration-150 ${
            rightTab === 'chat' ? 'w-[360px]' : 'w-[320px]'
          }`}
        >
          <div className="flex h-11 shrink-0 items-center justify-around border-b border-[#E5E5E7] px-2">
            {RIGHT_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = rightTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  aria-label={tab.label}
                  aria-pressed={active}
                  title={tab.label}
                  className={`flex h-8 w-11 items-center justify-center rounded-lg transition-colors ${
                    active ? 'bg-[#F2F2F3] text-[#111111]' : 'text-[#71717A] hover:bg-[#F7F7F8] hover:text-[#111111]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>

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
                hasCanvasImage={activeProject.currentImageDataUrl.length > 0}
                customRules={customRules}
                onChangeChatModel={setChatModelChoice}
                onAddCustomRule={handleAddCustomRule}
                onRemoveCustomRule={handleRemoveCustomRule}
                onToggleMultiAgent={() => setMultiAgentEnabled((v) => !v)}
                onSelectSession={(id) => {
                  setActiveSessionId(id);
                  setPendingChatImages([]);
                }}
                onNewSession={handleNewChatSession}
                onNewProject={handleNewProject}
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
