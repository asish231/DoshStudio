/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  Globe2,
  Images,
  ImagePlus,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  ThumbsUp,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ChatArtifactItem,
  ChatGeneratedVersion,
  ChatImageAttachment,
  StudioChatMessage,
  StudioChatSession,
  WorldModelState,
} from '@/lib/types';
import {
  IMAGE_EDIT_MODELS,
  TEXT_TO_IMAGE_MODELS,
  type StudioModelId,
} from '@/lib/models';
import {
  LLM_PROVIDER_LABELS,
  type ImageGenAvailability,
  type LlmProviderPreference,
  type ProviderAvailabilityMap,
} from '@/lib/llm-providers';
import ChatModelSelector from './ChatModelSelector';
import ContextRing from './ContextRing';
import ModelSelector from './ModelSelector';
import { ClayChatEmptyIcon, ClayProviderBadge } from './ClayIcon';

interface StudioChatPanelProps {
  sessions: StudioChatSession[];
  activeSession: StudioChatSession;
  pendingImages: ChatImageAttachment[];
  isRunning: boolean;
  runningLabel: string | null;
  multiAgentEnabled: boolean;
  chatModelChoice: StudioModelId | 'auto';
  llmProvider: LlmProviderPreference;
  thinkingEffort: 'low' | 'medium' | 'high';
  llmProviderAvailability?: ProviderAvailabilityMap | null;
  imageGenAvailability?: ImageGenAvailability | null;
  hasCanvasImage: boolean;
  currentCanvasImageUrl?: string;
  customRules: string[];
  onChangeChatModel: (choice: StudioModelId | 'auto') => void;
  onChangeLlmProvider: (provider: LlmProviderPreference) => void;
  onChangeThinkingEffort: (effort: 'low' | 'medium' | 'high') => void;
  onAddCustomRule: (rule: string) => void;
  onRemoveCustomRule: (rule: string) => void;
  onToggleMultiAgent: () => void;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onNewProject: () => void;
  onAiDecomposeLayers?: () => void;
  onAddImages: (files: File[]) => void;
  onRemovePendingImage: (id: string) => void;
  onSendMessage: (text: string) => void;
  onPickStyleOption: (option: string, originalPrompt?: string) => void;
  onUseImageOnCanvas?: (imageUrl: string, label?: string) => void;
  onAddArtifactToCanvas?: (msgId: string, artifact: ChatArtifactItem) => void;
  onRefineWorldShot?: (shotId: string, worldId?: string) => void;
  onVersionFeedback?: (msgId: string, pass: number, feedback: 'liked' | 'disliked') => void;
  onRetryGeneratedVersion?: (msgId: string, version: ChatGeneratedVersion, userNote: string) => void;
  isBuildingWorld?: boolean;
  onStopRunning: () => void;
  onRevertLastEdit: () => void;
}

const ACTION_BADGE_LABELS: Record<string, string> = {
  chat_reply: 'Chat reply',
  ask_clarifying_details: 'Clarify first',
  ask_style_with_refs: 'Style research',
  manual_surgical_tool: 'Manual tool',
  segment_image_edit: 'Image edit',
  text_to_image: 'Generate image',
};

const COST_LABELS: Record<string, string> = {
  chat_only: 'Chat only',
  manual_zero_cost: 'Manual (no image gen)',
  segment_edit_low: 'Segment edit',
  full_gen_high: 'Full generation',
};

const REQ_STRATEGY_LABELS: Record<string, string> = {
  manual_surgical: 'Manual',
  generate_layer_artifact: 'Artifact layer',
  segment_inpaint: 'In-place crop',
  global_edit: 'Global edit',
};

const TRACE_STATUS_LABELS: Record<string, string> = {
  running: 'Running',
  done: 'Done',
  stopped: 'Stopped',
  error: 'Error',
};

const EFFORT_STEPS: Array<'low' | 'medium' | 'high'> = ['low', 'medium', 'high'];

function formatElapsedSec(startedAt?: number, finishedAt?: number, nowTs?: number): number {
  const start = startedAt ?? nowTs ?? 0;
  const end = finishedAt ?? nowTs ?? start;
  return Math.max(1, Math.round((end - start) / 1000));
}

async function copyImageToClipboard(imageUrl: string): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    return false;
  }
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Image load failed'));
      img.src = imageUrl;
    });
    const cvs = document.createElement('canvas');
    cvs.width = img.naturalWidth || img.width || 512;
    cvs.height = img.naturalHeight || img.height || 512;
    const ctx = cvs.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob | null>((res) => cvs.toBlob(res, 'image/png'));
    if (!pngBlob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

function downloadChatImage(imageUrl: string, name = 'dodo-image.png') {
  const a = document.createElement('a');
  a.href = imageUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function startChatImageDrag(e: React.DragEvent, url: string, label: string) {
  e.dataTransfer.setData('application/x-dodo-image', JSON.stringify({ url, label }));
  e.dataTransfer.setData('text/uri-list', url);
  e.dataTransfer.effectAllowed = 'copy';
}

function CopyImageButton({
  url,
  className = '',
  label = 'Copy',
}: {
  url: string;
  className?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      data-testid="chat-copy-image-btn"
      onClick={async (e) => {
        e.stopPropagation();
        const ok = await copyImageToClipboard(url);
        if (ok) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        }
      }}
      title="Copy image to clipboard"
      className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
        copied
          ? 'bg-[#DCFCE7] text-[#166534]'
          : 'bg-[#F2F2F4] text-[#111111] hover:bg-[#E7E7EC]'
      } ${className}`}
    >
      {copied ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

function TraceStepRow({
  label,
  defaultOpen = false,
  testId,
  children,
}: {
  label: React.ReactNode;
  defaultOpen?: boolean;
  testId?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid={testId}
        className="group flex w-full items-center gap-1 rounded-md px-1.5 py-1 text-left text-[11.5px] font-normal text-[#52525B] transition-colors hover:bg-[#F5F5F7] hover:text-[#111111]"
      >
        <span className="min-w-0 truncate">{label}</span>
        <ChevronRight
          className={`h-3 w-3 shrink-0 text-[#5F6368] transition-transform duration-150 group-hover:text-[#111111] ${
            open ? 'rotate-90' : ''
          }`}
        />
      </button>
      <div className="trace-accordion" data-open={open ? 'true' : 'false'}>
        <div className="trace-accordion-inner">
          <div className="mb-1.5 ml-2.5 mt-1 border-l border-[#E5E5E7] pl-2.5 text-[11px] leading-relaxed text-[#52525B]">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

function WorkTraceDisclosure({ msg }: { msg: StudioChatMessage }) {
  const [expanded, setExpanded] = useState(false);
  const [nowTs, setNowTs] = useState(() => msg.startedAt ?? msg.timestamp);

  useEffect(() => {
    if (!msg.isStreaming) return;
    const id = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [msg.isStreaming]);

  const elapsedSec = formatElapsedSec(msg.startedAt ?? msg.timestamp, msg.finishedAt, nowTs);
  const hasSteps = Boolean(
    msg.thinking ||
      msg.decisionSummary ||
      msg.llmProvider ||
      (msg.agentTrace && msg.agentTrace.length > 0) ||
      (msg.matchedSkills && msg.matchedSkills.length > 0) ||
      (msg.sources && msg.sources.length > 0) ||
      msg.review
  );

  if (!msg.isStreaming && !hasSteps) return null;

  const isGeneratingRound = Boolean(msg.isStreaming && msg.currentRound && msg.maxRounds);
  const headerText = msg.isStreaming
    ? `Working for ${elapsedSec}s`
    : `Worked for ${elapsedSec}s`;

  const modelRowLabel = msg.llmProvider
    ? `Ran ${LLM_PROVIDER_LABELS[msg.llmProvider]}${msg.llmModel ? ` (${msg.llmModel})` : ''}${msg.llmFallbackUsed ? ' fallback' : ''}`
    : 'Thought summary';

  return (
    <div data-testid="work-trace-disclosure">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        data-testid="work-trace-toggle"
        className="group inline-flex max-w-full items-center gap-1 rounded-lg px-1.5 py-1 -ml-1.5 text-[12px] font-medium text-[#52525B] transition-colors hover:bg-[#F5F5F7] hover:text-[#111111]"
      >
        <span className="truncate">{headerText}</span>
        {msg.maxRounds && (msg.currentRound || msg.review?.iteration) && (
          <span className="font-mono text-[11px] font-normal text-[#5F6368]">
            {msg.currentRound ?? msg.review?.iteration}/{msg.maxRounds}
          </span>
        )}
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 text-[#5F6368] transition-transform duration-150 group-hover:text-[#111111] ${
            expanded ? 'rotate-90' : ''
          }`}
        />
      </button>

      {msg.isStreaming && !expanded && (
        <div className="mt-1 flex items-center gap-1.5 pl-0.5 text-[11.5px] text-[#5F6368]">
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#52525B]" />
          <span className="truncate">
            {msg.activeStepLabel ??
              (isGeneratingRound
                ? `Creating image, pass ${msg.currentRound}/${msg.maxRounds}`
                : 'Working through request')}
          </span>
        </div>
      )}

      <div className="trace-accordion" data-open={expanded ? 'true' : 'false'}>
        <div className="trace-accordion-inner">
          <div className="mt-1 ml-1 space-y-0.5 border-l border-[#E5E5E7] pl-2">
            {msg.decisionSummary && (
              <TraceStepRow
                testId="trace-step-route"
                label={`Routed with Decision 2 (${ACTION_BADGE_LABELS[msg.decisionSummary.actionKind] ?? msg.decisionSummary.actionKind}, ${Math.round(msg.decisionSummary.confidence * 100)}%)`}
              >
                <div className="space-y-1">
                  <div className="text-[#111111]">
                    {COST_LABELS[msg.decisionSummary.costTier] ?? msg.decisionSummary.costTier}
                    {' · '}
                    {msg.decisionSummary.contractEnforced ? 'Contract gated' : 'Direct route'}
                  </div>
                  <p>{msg.decisionSummary.reason}</p>
                </div>
              </TraceStepRow>
            )}

            {msg.matchedSkills && msg.matchedSkills.length > 0 && (
              <TraceStepRow
                label={`Matched ${msg.matchedSkills.length} studio ${msg.matchedSkills.length === 1 ? 'skill' : 'skills'}`}
              >
                <ul className="space-y-1">
                  {msg.matchedSkills.map((skill) => (
                    <li key={skill.id}>
                      <span className="font-medium text-[#111111]">{skill.name}</span>
                      {' · '}
                      <span>{skill.reason}</span>
                    </li>
                  ))}
                </ul>
              </TraceStepRow>
            )}

            {(msg.llmProvider || msg.thinking) && (
              <TraceStepRow
                testId="trace-step-llm"
                label={
                  <span className="inline-flex items-center gap-1.5">
                    {msg.llmProvider && <ClayProviderBadge provider={msg.llmProvider} size="xs" bare />}
                    <span className="truncate">{modelRowLabel}</span>
                  </span>
                }
              >
                {msg.thinking ? (
                  <div className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-md bg-[#FAFAFB] px-2 py-1.5 font-mono text-[10.5px] leading-relaxed text-[#52525B]">
                    {msg.thinking}
                  </div>
                ) : (
                  <p className="text-[#5F6368]">Completed without reasoning summary.</p>
                )}
              </TraceStepRow>
            )}

            {msg.sources && msg.sources.length > 0 && (
              <TraceStepRow
                label={`Searched web (${msg.sources.length} ${msg.sources.length === 1 ? 'source' : 'sources'})`}
              >
                <ul className="space-y-1">
                  {msg.sources.slice(0, 6).map((src) => (
                    <li key={src.url}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 text-[#111111] underline decoration-[#D1D1D6] underline-offset-2 hover:decoration-[#111111]"
                      >
                        <span className="min-w-0 flex-1 truncate">{src.title}</span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[#5F6368]" />
                      </a>
                    </li>
                  ))}
                </ul>
              </TraceStepRow>
            )}

            {msg.agentTrace && msg.agentTrace.length > 0 && (
              <TraceStepRow
                label={`Checked ${msg.agentTrace.length} workflow ${msg.agentTrace.length === 1 ? 'step' : 'steps'}`}
              >
                <div className="space-y-1">
                  {msg.agentTrace.map((step, i) => (
                    <div key={`${step.agent}_${i}`} className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-medium text-[#111111]">{step.agent}</span>
                        {': '}
                        <span>{step.summary}</span>
                      </div>
                      <span
                        className={`shrink-0 text-[10px] font-medium ${
                          step.status === 'done'
                            ? 'text-[#166534]'
                            : step.status === 'error'
                            ? 'text-[#991B1B]'
                            : 'text-[#52525B]'
                        }`}
                      >
                        {TRACE_STATUS_LABELS[step.status] ?? step.status}
                      </span>
                    </div>
                  ))}
                </div>
              </TraceStepRow>
            )}

            {msg.review && (
              <TraceStepRow
                label={`Reviewed pass ${msg.review.iteration}/${msg.review.maxIterations} (${msg.review.qualityNormalized}/100)`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-x-3 font-mono text-[10.5px] text-[#111111]">
                    <span>Prompt {Math.round(msg.review.meetsRequestProb * 100)}%</span>
                    <span>Identity {Math.round(msg.review.identityProb * 100)}%</span>
                    {msg.review.noDuplicateProb !== undefined && (
                      <span
                        className={
                          msg.review.duplicateDetected ? 'font-semibold text-[#991B1B]' : undefined
                        }
                      >
                        Unique {Math.round(msg.review.noDuplicateProb * 100)}%
                      </span>
                    )}
                    <span>
                      SSIM {msg.review.protectedSSIM !== undefined ? msg.review.protectedSSIM.toFixed(2) : 'n/a'}
                    </span>
                  </div>
                  <p>{msg.review.reason}</p>
                </div>
              </TraceStepRow>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function WorldModelChatCard({
  world,
  isBuildingWorld,
  onUseImageOnCanvas,
  onRefineWorldShot,
}: {
  world: WorldModelState;
  isBuildingWorld?: boolean;
  onUseImageOnCanvas?: (imageUrl: string, label?: string) => void;
  onRefineWorldShot?: (shotId: string, worldId?: string) => void;
}) {
  return (
    <div
      data-testid="chat-world-model-card"
      className="space-y-2.5 rounded-2xl border border-[#ECECEF] bg-[#FAFAFB] p-2.5 text-[11px]"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Globe2 className="h-3.5 w-3.5 shrink-0 text-[#111111]" />
          <span className="truncate font-semibold text-[#111111]">{world.settingName}</span>
        </div>
        <span className="shrink-0 font-mono text-[10px] text-[#5F6368]">
          {world.cameraShots.length} {world.cameraShots.length === 1 ? 'shot' : 'shots'}
        </span>
      </div>

      <details className="rounded-xl bg-white px-2.5 py-2 text-[10.5px] text-[#52525B]">
        <summary className="cursor-pointer font-medium text-[#111111]">
          World contract & locked entities ({world.entities.length})
        </summary>
        <div className="mt-2 space-y-1.5">
          <p>
            <span className="font-medium text-[#111111]">Architecture:</span> {world.architecture}
          </p>
          <p>
            <span className="font-medium text-[#111111]">Lighting:</span> {world.lightingLock}
          </p>
          {world.entities.length > 0 && (
            <ul className="space-y-0.5 pt-0.5">
              {world.entities.map((ent) => (
                <li key={ent.id}>
                  <span className="font-medium text-[#111111]">{ent.name}:</span>{' '}
                  {ent.identityNotes || ent.poseOrState}
                </li>
              ))}
            </ul>
          )}
          {world.contractRules.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 pt-0.5">
              {world.contractRules.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {world.establishingShotUrl && (
        <div className="overflow-hidden rounded-xl bg-white">
          <img
            src={world.establishingShotUrl}
            alt="Establishing master world shot"
            className="max-h-56 w-full bg-[#F7F7F8] object-cover"
          />
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[10.5px]">
            <span className="font-medium text-[#111111]">Master World Anchor</span>
            {onUseImageOnCanvas && (
              <button
                type="button"
                onClick={() => onUseImageOnCanvas(world.establishingShotUrl!, 'World Anchor')}
                className="rounded-lg bg-[#F2F2F4] px-2 py-0.5 text-[10px] font-medium text-[#111111] hover:bg-[#111111] hover:text-white"
              >
                Use
              </button>
            )}
          </div>
        </div>
      )}

      {world.cameraShots.length > 0 && (
        <div className="grid grid-cols-1 gap-2 @[460px]:grid-cols-2">
          {world.cameraShots.map((shot) => (
            <div
              key={shot.id}
              data-testid="world-camera-shot"
              className="overflow-hidden rounded-xl bg-white"
            >
              {shot.imageUrl ? (
                <img
                  src={shot.imageUrl}
                  alt={shot.label}
                  className="max-h-40 w-full bg-[#F7F7F8] object-cover"
                />
              ) : (
                <div className="flex h-20 items-center justify-center gap-1.5 bg-[#F2F2F4] text-[10.5px] text-[#5F6368]">
                  {(shot.status === 'generating' ||
                    shot.status === 'reviewing' ||
                    shot.status === 'refining') && (
                    <Loader2 className="h-3 w-3 animate-spin text-[#52525B]" />
                  )}
                  <span>
                    {shot.status === 'failed'
                      ? 'Generation failed'
                      : shot.status === 'generating'
                      ? 'Rendering angle...'
                      : shot.status === 'reviewing'
                      ? 'Decision 2 auditing...'
                      : shot.status === 'refining'
                      ? 'Refining mismatch...'
                      : 'Pending'}
                  </span>
                </div>
              )}

              <div className="space-y-1.5 p-2 text-[10.5px]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-semibold text-[#111111]">{shot.label}</span>
                  {shot.score !== undefined && (
                    <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-[#111111]">
                      {shot.contractPassed ? (
                        <CheckCircle2 className="h-3 w-3 text-[#166534]" />
                      ) : (
                        <XCircle className="h-3 w-3 text-[#991B1B]" />
                      )}
                      {shot.score}/100
                    </span>
                  )}
                </div>
                <p className="text-[10px] leading-snug text-[#5F6368]">{shot.cameraPlacement}</p>
                {shot.reviewNote && (
                  <p
                    className={`rounded-lg px-2 py-1 text-[10px] ${
                      shot.duplicateDetected
                        ? 'bg-[#FEF2F2] text-[#991B1B]'
                        : 'bg-[#F7F7F8] text-[#52525B]'
                    }`}
                  >
                    {shot.reviewNote}
                  </p>
                )}
                {shot.auditLog && shot.auditLog.length > 0 && (
                  <details className="rounded-lg bg-[#FAFAFB] px-2 py-1 text-[9.5px] text-[#52525B]">
                    <summary className="cursor-pointer font-medium text-[#111111]">
                      Re-verification loop ({shot.auditLog.length}{' '}
                      {shot.auditLog.length === 1 ? 'pass' : 'passes'})
                    </summary>
                    <ul className="mt-1 space-y-0.5 pl-1 font-mono leading-snug">
                      {shot.auditLog.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {shot.imageUrl && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {onUseImageOnCanvas && (
                      <button
                        type="button"
                        onClick={() => onUseImageOnCanvas(shot.imageUrl!, shot.label)}
                        className="h-6 flex-1 rounded-lg bg-[#111111] text-[10px] font-medium text-white hover:bg-[#27272A]"
                      >
                        Use on canvas
                      </button>
                    )}
                    {onRefineWorldShot && (
                      <button
                        type="button"
                        disabled={Boolean(isBuildingWorld)}
                        onClick={() => onRefineWorldShot(shot.id, world.id)}
                        className="flex h-6 items-center gap-1 rounded-lg bg-[#F2F2F4] px-2 text-[10px] font-medium text-[#111111] hover:bg-[#E7E7EC] disabled:opacity-40"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        Refine
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AssistantMessageCard({
  msg,
  isBuildingWorld,
  currentCanvasImageUrl,
  onPickStyleOption,
  onUseImageOnCanvas,
  onAddArtifactToCanvas,
  onRefineWorldShot,
  onVersionFeedback,
  onRetryGeneratedVersion,
  onPreviewImage,
  onRevertLastEdit,
}: {
  msg: StudioChatMessage;
  isBuildingWorld?: boolean;
  currentCanvasImageUrl?: string;
  onPickStyleOption: (option: string, originalPrompt?: string) => void;
  onUseImageOnCanvas?: (imageUrl: string, label?: string) => void;
  onAddArtifactToCanvas?: (msgId: string, artifact: ChatArtifactItem) => void;
  onRefineWorldShot?: (shotId: string, worldId?: string) => void;
  onVersionFeedback?: (msgId: string, pass: number, feedback: 'liked' | 'disliked') => void;
  onRetryGeneratedVersion?: (msgId: string, version: ChatGeneratedVersion, userNote: string) => void;
  onPreviewImage: (item: { url: string; label: string }) => void;
  onRevertLastEdit: () => void;
}) {
  const versions: ChatGeneratedVersion[] =
    msg.generatedVersions && msg.generatedVersions.length > 0
      ? msg.generatedVersions
      : msg.generatedImageUrl?.trim()
      ? [
          {
            pass: msg.review?.iteration ?? 1,
            imageUrl: msg.generatedImageUrl,
            model: msg.imageGenModel ?? 'Generated',
            prompt: msg.imageGenPrompt ?? '',
            score: msg.review?.qualityNormalized,
            issue: msg.review?.detectedIssue,
            reason: msg.review?.reason,
            timestamp: msg.timestamp,
          },
        ]
      : [];
  const [selectedPass, setSelectedPass] = useState<number | null>(null);
  const [fixOpen, setFixOpen] = useState(false);
  const [fixDraft, setFixDraft] = useState('');
  const activeVersion =
    (selectedPass !== null ? versions.find((v) => v.pass === selectedPass) : undefined) ??
    versions[versions.length - 1];
  const isActiveOnCanvas = Boolean(
    activeVersion && currentCanvasImageUrl && activeVersion.imageUrl === currentCanvasImageUrl
  );
  const needsCanvasRecovery = Boolean(
    activeVersion &&
      !isActiveOnCanvas &&
      (msg.error ||
        msg.review?.nextAction === 'revert_and_retry' ||
        /reverted|failed|unavailable|not applied/i.test(msg.text ?? ''))
  );

  return (
    <div className="space-y-2 text-[12.5px] text-[#111111]">
      <WorkTraceDisclosure msg={msg} />

      {msg.text && (
        <div className="space-y-2 text-[12.5px] leading-relaxed text-[#111111] [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4 [&_strong]:font-semibold">
          <Markdown>{msg.text}</Markdown>
        </div>
      )}

      {activeVersion && activeVersion.imageUrl.trim() && (
        <div className="group/gen overflow-hidden rounded-xl border border-[#ECECEF] bg-[#F7F7F8]">
          {versions.length > 1 && (
            <div
              data-testid="chat-version-strip"
              className="flex items-center gap-1 overflow-x-auto border-b border-[#ECECEF] bg-[#FAFAFB] px-2 py-1.5"
            >
              {versions.map((v) => {
                const isActive = v.pass === activeVersion.pass;
                return (
                  <button
                    key={v.pass}
                    type="button"
                    data-testid={`chat-version-tab-${v.pass}`}
                    onClick={() => setSelectedPass(v.pass)}
                    className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      isActive
                        ? 'bg-[#111111] text-white'
                        : 'bg-white text-[#52525B] hover:bg-[#E7E7EC] hover:text-[#111111]'
                    }`}
                  >
                    <span>P{v.pass}</span>
                    {v.score !== undefined && (
                      <span className="font-mono opacity-80">{v.score}</span>
                    )}
                    {v.userFeedback === 'liked' && <span>★</span>}
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative cursor-zoom-in">
            <img
              src={activeVersion.imageUrl}
              alt="Generated result"
              draggable
              onDragStart={(e) =>
                startChatImageDrag(
                  e,
                  activeVersion.imageUrl,
                  `P${activeVersion.pass} ${activeVersion.model.split('/').pop() ?? 'Chat image'}`
                )
              }
              onClick={() =>
                onPreviewImage({
                  url: activeVersion.imageUrl,
                  label: `Pass ${activeVersion.pass} · ${activeVersion.model.split('/').pop() ?? 'Generated result'}`,
                })
              }
              title="Click to open fullscreen · Drag onto canvas"
              className="max-h-[420px] w-full bg-[#F7F7F8] object-contain"
            />
            <button
              type="button"
              onClick={() =>
                onPreviewImage({
                  url: activeVersion.imageUrl,
                  label: `Pass ${activeVersion.pass} · ${activeVersion.model.split('/').pop() ?? 'Generated result'}`,
                })
              }
              aria-label="Open image fullscreen"
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-[#111111]/75 text-white opacity-0 transition-opacity group-hover/gen:opacity-100 hover:bg-[#111111]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#ECECEF] bg-white px-2.5 py-1.5 text-[11px]">
            <span className="truncate text-[#52525B]">
              {activeVersion.model ? `${activeVersion.model.split('/').pop()} · ` : ''}
              {activeVersion.score !== undefined
                ? `${activeVersion.score}/100 · P${activeVersion.pass}`
                : `Pass ${activeVersion.pass}`}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {onVersionFeedback && (
                <button
                  type="button"
                  data-testid="chat-like-version-btn"
                  aria-pressed={activeVersion.userFeedback === 'liked'}
                  onClick={() => onVersionFeedback(msg.id, activeVersion.pass, 'liked')}
                  title="Like this version (locks face/identity)"
                  className={`flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                    activeVersion.userFeedback === 'liked'
                      ? 'bg-[#DCFCE7] text-[#166534]'
                      : 'bg-[#F2F2F4] text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  <ThumbsUp className="h-2.5 w-2.5" />
                  Like
                </button>
              )}
              {onRetryGeneratedVersion && (
                <button
                  type="button"
                  data-testid="chat-fix-version-btn"
                  onClick={() => setFixOpen((v) => !v)}
                  title="Keep this face/image and fix something in a new pass"
                  className="flex items-center gap-0.5 rounded-lg bg-[#F2F2F4] px-1.5 py-0.5 text-[10.5px] font-medium text-[#111111] hover:bg-[#E7E7EC]"
                >
                  <RefreshCw className="h-2.5 w-2.5" />
                  Fix
                </button>
              )}
              <CopyImageButton url={activeVersion.imageUrl} />
              {onUseImageOnCanvas && !needsCanvasRecovery && (
                <button
                  type="button"
                  data-testid="chat-add-to-canvas-btn"
                  onClick={() =>
                    onUseImageOnCanvas(
                      activeVersion.imageUrl,
                      `Pass ${activeVersion.pass}`
                    )
                  }
                  title={
                    isActiveOnCanvas
                      ? 'Already on canvas (click to re-apply)'
                      : 'Add this generated image to the canvas'
                  }
                  className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    isActiveOnCanvas
                      ? 'bg-[#DCFCE7] text-[#166534] hover:bg-[#BBF7D0]'
                      : 'bg-[#111111] text-white hover:bg-[#27272A]'
                  }`}
                >
                  {isActiveOnCanvas ? (
                    <>
                      <Check className="h-2.5 w-2.5" />
                      On canvas
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-2.5 w-2.5" />
                      Add to canvas
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onRevertLastEdit}
                title="Revert last canvas edit"
                className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10.5px] font-medium text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111]"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            </div>
          </div>

          {needsCanvasRecovery && onUseImageOnCanvas && (
            <div
              data-testid="chat-canvas-recovery-bar"
              className="flex items-center justify-between gap-2 border-t border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-[10.5px]"
            >
              <span className="min-w-0 truncate text-[#92400E]">
                Not on canvas yet
              </span>
              <button
                type="button"
                data-testid="chat-recovery-add-btn"
                onClick={() =>
                  onUseImageOnCanvas(
                    activeVersion.imageUrl,
                    `Pass ${activeVersion.pass}`
                  )
                }
                className="flex shrink-0 items-center gap-1 rounded-lg bg-[#111111] px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-[#27272A]"
              >
                <ImagePlus className="h-3 w-3" />
                Add to canvas
              </button>
            </div>
          )}

          {fixOpen && onRetryGeneratedVersion && (
            <form
              data-testid="chat-fix-form"
              onSubmit={(e) => {
                e.preventDefault();
                setFixOpen(false);
                onRetryGeneratedVersion(msg.id, activeVersion, fixDraft.trim());
                setFixDraft('');
                setSelectedPass(null);
              }}
              className="flex items-center gap-1.5 border-t border-[#ECECEF] bg-[#FAFAFB] px-2.5 py-2"
            >
              <input
                type="text"
                value={fixDraft}
                onChange={(e) => setFixDraft(e.target.value)}
                placeholder={`Fix P${activeVersion.pass} (keeps same face & context)…`}
                aria-label="Fix instruction for retry"
                className="h-7 min-w-0 flex-1 rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px] text-[#111111] placeholder:text-[#5F6368] focus:border-[#111111] focus:outline-none"
              />
              <button
                type="submit"
                className="h-7 shrink-0 rounded-lg bg-[#111111] px-2.5 text-[10.5px] font-medium text-white hover:bg-[#27272A]"
              >
                Retry
              </button>
            </form>
          )}
        </div>
      )}

      {msg.artifactItems && msg.artifactItems.length > 0 && (
        <div className="space-y-1.5">
          {msg.artifactItems.map((art) => (
            <div
              key={art.id}
              data-testid="chat-artifact-card"
              className="flex items-center gap-2.5 rounded-xl bg-[#F7F7F8] p-2"
            >
              <img
                src={art.imageUrl}
                alt={art.label}
                className="h-12 w-12 shrink-0 rounded-lg border border-[#E5E5E7] object-cover checkerboard-bg"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11.5px] font-medium text-[#111111]">
                  {art.label}
                </div>
                <div
                  className={`truncate text-[10.5px] ${
                    art.reverify?.duplicateDetected ? 'font-medium text-[#991B1B]' : 'text-[#5F6368]'
                  }`}
                >
                  {art.reverify
                    ? `${art.reverify.passed ? 'Verified' : 'Flagged'} ${art.reverify.score}/100 · Unique ${Math.round(art.reverify.singletonProb * 100)}% (${art.reverify.attempts}p)`
                    : 'Preview only, canvas unchanged'}
                </div>
              </div>
              {onAddArtifactToCanvas && (
                <button
                  type="button"
                  onClick={() => onAddArtifactToCanvas(msg.id, art)}
                  className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
                    art.addedToCanvas
                      ? 'bg-white text-[#111111]'
                      : 'bg-[#111111] text-white hover:bg-[#27272A]'
                  }`}
                >
                  {art.addedToCanvas ? (
                    <>
                      <Check className="h-3 w-3" />
                      Added
                    </>
                  ) : (
                    <>
                      <Plus className="h-3 w-3" />
                      Add layer
                    </>
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {msg.requirements && msg.requirements.length > 0 && (
        <div className="space-y-1 border-t border-[#EFEFF2] pt-2">
          <div className="flex items-center gap-1 text-[10.5px] text-[#5F6368]">
            <Layers className="h-3 w-3" />
            Checklist ({msg.requirements.filter((r) => r.status === 'done').length}/{msg.requirements.length})
          </div>
          {msg.requirements.map((req) => (
            <div key={req.id} className="flex items-start gap-2 text-[11.5px]">
              <span className="mt-0.5 shrink-0">
                {req.status === 'done' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#166534]" />
                ) : req.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#111111]" />
                ) : req.status === 'failed' ? (
                  <XCircle className="h-3.5 w-3.5 text-[#991B1B]" />
                ) : (
                  <Circle className="h-3.5 w-3.5 text-[#71717A]" />
                )}
              </span>
              <span className="min-w-0 flex-1 leading-snug text-[#111111]">
                {req.label}{' '}
                <span className="text-[10.5px] text-[#5F6368]">
                  ({REQ_STRATEGY_LABELS[req.strategy] ?? req.strategy})
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      {msg.styleOptions && msg.styleOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {msg.styleOptions.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => onPickStyleOption(opt, msg.originalPromptForStyle)}
              className="rounded-full bg-[#F5F5F7] px-3 py-1.5 text-left text-[11px] font-medium text-[#111111] transition-colors hover:bg-[#E7E7EC]"
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      {msg.worldModel && (
        <WorldModelChatCard
          world={msg.worldModel}
          isBuildingWorld={isBuildingWorld}
          onUseImageOnCanvas={onUseImageOnCanvas}
          onRefineWorldShot={onRefineWorldShot}
        />
      )}

      {msg.error && (
        <div className="rounded-xl bg-[#FEF2F2] px-3 py-2 text-[11px] text-[#991B1B]">
          {msg.error}
        </div>
      )}
    </div>
  );
}

export default function StudioChatPanel({
  sessions,
  activeSession,
  pendingImages,
  isRunning,
  runningLabel,
  multiAgentEnabled,
  chatModelChoice,
  llmProvider,
  thinkingEffort,
  llmProviderAvailability,
  imageGenAvailability,
  hasCanvasImage,
  currentCanvasImageUrl,
  customRules,
  onChangeChatModel,
  onChangeLlmProvider,
  onChangeThinkingEffort,
  onAddCustomRule,
  onRemoveCustomRule,
  onToggleMultiAgent,
  onSelectSession,
  onNewSession,
  onNewProject,
  onAiDecomposeLayers,
  onAddImages,
  onRemovePendingImage,
  onSendMessage,
  onPickStyleOption,
  onUseImageOnCanvas,
  onAddArtifactToCanvas,
  onRefineWorldShot,
  onVersionFeedback,
  onRetryGeneratedVersion,
  isBuildingWorld,
  onStopRunning,
  onRevertLastEdit,
}: StudioChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [slashDismissedFor, setSlashDismissedFor] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [ruleInput, setRuleInput] = useState('');
  const [previewGridOpen, setPreviewGridOpen] = useState(true);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; label: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sessionGalleryImages = useMemo(() => {
    const items: Array<{ id: string; url: string; label: string; kind: 'gen' | 'ref' }> = [];
    for (const m of activeSession.messages) {
      if (m.generatedVersions && m.generatedVersions.length > 0) {
        for (const v of m.generatedVersions) {
          if (v.imageUrl?.trim()) {
            items.push({
              id: `gen_${m.id}_p${v.pass}`,
              url: v.imageUrl,
              label: `P${v.pass}`,
              kind: 'gen',
            });
          }
        }
      } else if (m.generatedImageUrl?.trim()) {
        items.push({
          id: `gen_${m.id}`,
          url: m.generatedImageUrl,
          label: m.imageGenModel ? m.imageGenModel.split('/').pop() ?? 'Generated' : 'Generated',
          kind: 'gen',
        });
      }
      if (m.images && m.images.length > 0) {
        for (const img of m.images) {
          if (img.dataUrl?.trim()) {
            items.push({
              id: `ref_${img.id}`,
              url: img.dataUrl,
              label: img.name || 'Reference',
              kind: 'ref',
            });
          }
        }
      }
    }
    return items;
  }, [activeSession.messages]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const sessionsRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const effortRef = useRef<HTMLDivElement>(null);

  const modelList = hasCanvasImage
    ? [...TEXT_TO_IMAGE_MODELS, ...IMAGE_EDIT_MODELS]
    : [...TEXT_TO_IMAGE_MODELS];

  const messageChars = useMemo(
    () =>
      activeSession.messages.reduce(
        (sum, m) => sum + (m.text?.length ?? 0) + (m.thinking?.length ?? 0),
        0
      ) + draft.length,
    [activeSession.messages, draft.length]
  );

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession.messages.length, isRunning]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.min(180, Math.max(28, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > 180 ? 'auto' : 'hidden';
  }, [draft]);

  useEffect(() => {
    if (!sessionsOpen && !plusMenuOpen && !effortOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sessionsOpen && sessionsRef.current && !sessionsRef.current.contains(target)) {
        setSessionsOpen(false);
      }
      if (plusMenuOpen && plusRef.current && !plusRef.current.contains(target)) {
        setPlusMenuOpen(false);
      }
      if (effortOpen && effortRef.current && !effortRef.current.contains(target)) {
        setEffortOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSessionsOpen(false);
        setPlusMenuOpen(false);
        setEffortOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [sessionsOpen, plusMenuOpen, effortOpen]);

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items ?? []);
    const imageFiles = items
      .filter((item) => item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (imageFiles.length > 0) {
      e.preventDefault();
      onAddImages(imageFiles);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) onAddImages(files);
  };

  const slashCommands = useMemo(() => {
    const items: Array<{
      cmd: string;
      title: string;
      description: string;
      hint?: string;
      icon: 'world' | 'layers' | 'new';
      mode: 'insert' | 'run';
    }> = [
      {
        cmd: '/world',
        title: 'World Model',
        description: hasCanvasImage
          ? 'Build world anchor & parallel camera POVs'
          : 'Open a scene image first, then describe POVs',
        hint: 'POV',
        icon: 'world',
        mode: 'insert',
      },
    ];
    if (onAiDecomposeLayers && hasCanvasImage) {
      items.push({
        cmd: '/layers',
        title: 'Decompose layers',
        description: 'Split canvas into editable layers',
        icon: 'layers',
        mode: 'run',
      });
    }
    items.push({
      cmd: '/new',
      title: 'New project',
      description: 'Start a clean blank canvas',
      icon: 'new',
      mode: 'run',
    });
    return items;
  }, [hasCanvasImage, onAiDecomposeLayers]);

  const slashQueryMatch = useMemo(() => {
    const m = draft.match(/^\/([^\s]*)$/);
    return m ? m[1].toLowerCase() : null;
  }, [draft]);

  const filteredSlashCommands = useMemo(() => {
    if (slashQueryMatch === null) return [];
    return slashCommands.filter(
      (item) =>
        item.cmd.slice(1).toLowerCase().startsWith(slashQueryMatch) ||
        item.title.toLowerCase().includes(slashQueryMatch)
    );
  }, [slashCommands, slashQueryMatch]);

  const slashMenuOpen =
    slashQueryMatch !== null &&
    slashDismissedFor !== draft &&
    filteredSlashCommands.length > 0;

  const activeSlashIdx =
    filteredSlashCommands.length > 0 ? Math.min(slashIndex, filteredSlashCommands.length - 1) : 0;

  const applySlashCommand = (item: (typeof slashCommands)[number]) => {
    setSlashDismissedFor(null);
    setSlashIndex(0);
    if (item.mode === 'insert') {
      setDraft(`${item.cmd} `);
      requestAnimationFrame(() => textareaRef.current?.focus());
      return;
    }
    setDraft('');
    if (item.cmd === '/layers' && onAiDecomposeLayers) {
      onAiDecomposeLayers();
    } else if (item.cmd === '/new') {
      onNewProject();
    }
  };

  const submit = () => {
    if (isRunning) return;
    if (!draft.trim() && pendingImages.length === 0) return;
    onSendMessage(draft.trim());
    setDraft('');
    setSlashDismissedFor(null);
    setSlashIndex(0);
  };

  const effortIdx = EFFORT_STEPS.indexOf(thinkingEffort);

  return (
    <div
      className="flex h-full flex-col bg-white"
      onDrop={handleDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      {/* Clean Borderless Header: no stacked button boxes */}
      <div className="flex shrink-0 items-center justify-between gap-1 px-2.5 py-2 border-b border-[#F0F0F2]">
        <div ref={sessionsRef} className="relative min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setSessionsOpen((v) => !v)}
            aria-expanded={sessionsOpen}
            className="flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-[12.5px] font-semibold text-[#111111] transition-colors hover:bg-[#F2F2F4]"
          >
            <span className="truncate">{activeSession.title}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#5F6368]" />
          </button>
          {sessionsOpen && (
            <div className="absolute left-0 top-full z-40 mt-1.5 w-64 space-y-2 rounded-2xl border border-[#ECECEF] bg-white p-2 shadow-[0_12px_32px_rgba(0,0,0,0.1)]">
              <div>
                <div className="px-2 py-1 text-[10.5px] font-medium text-[#5F6368]">
                  Sessions
                </div>
                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                  {sessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectSession(s.id);
                        setSessionsOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                        s.id === activeSession.id
                          ? 'bg-[#F2F2F4] font-semibold text-[#111111]'
                          : 'text-[#52525B] hover:bg-[#F7F7F8] hover:text-[#111111]'
                      }`}
                    >
                      <span className="truncate">{s.title}</span>
                      <span className="font-mono text-[10.5px] tabular-nums text-[#5F6368]">
                        {s.messages.length}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 border-t border-[#F0F0F2] pt-2">
                <div className="px-1 text-[10.5px] font-medium text-[#5F6368]">
                  Project rules ({customRules.length})
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!ruleInput.trim()) return;
                    onAddCustomRule(ruleInput.trim());
                    setRuleInput('');
                  }}
                  className="flex gap-1"
                >
                  <input
                    type="text"
                    value={ruleInput}
                    onChange={(e) => setRuleInput(e.target.value)}
                    placeholder="Add rule (e.g. keep matte)"
                    className="min-w-0 flex-1 rounded-lg bg-[#F5F5F7] px-2.5 py-1.5 text-[11px] text-[#111111] placeholder:text-[#5F6368]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#111111] px-2.5 py-1 text-[10.5px] font-medium text-white"
                  >
                    Add
                  </button>
                </form>
                {customRules.length > 0 && (
                  <div className="max-h-24 space-y-1 overflow-y-auto">
                    {customRules.map((rule) => (
                      <div
                        key={rule}
                        className="flex items-center justify-between gap-1 rounded-lg bg-[#F7F7F8] px-2 py-1 text-[10.5px] text-[#111111]"
                      >
                        <span className="truncate">{rule}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveCustomRule(rule)}
                          aria-label={`Remove rule ${rule}`}
                          className="text-[#52525B] hover:text-[#111111]"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Borderless inline controls on header */}
        <div className="flex shrink-0 items-center gap-0.5">
          <ChatModelSelector
            value={llmProvider}
            availability={llmProviderAvailability}
            onChange={onChangeLlmProvider}
            placement="down"
            compact
          />

          <button
            type="button"
            onClick={onToggleMultiAgent}
            aria-label={multiAgentEnabled ? 'Disable multi-agent planning' : 'Enable multi-agent planning'}
            aria-pressed={multiAgentEnabled}
            title={multiAgentEnabled ? 'Multi-agent planning on' : 'Multi-agent planning off'}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
              multiAgentEnabled
                ? 'bg-[#111111] text-white'
                : 'text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onNewSession}
            aria-label="New chat session"
            title="New chat session"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#52525B] transition-colors hover:bg-[#F2F2F4] hover:text-[#111111]"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Micro Preview Grid (side-by-side thumbnails of generated/attached images — click to zoom, drag to canvas) */}
      {sessionGalleryImages.length >= 2 && (
        <div
          data-testid="chat-preview-grid"
          className="shrink-0 border-b border-[#F0F0F2] bg-[#FAFAFB] px-3 py-1.5"
        >
          <button
            type="button"
            onClick={() => setPreviewGridOpen((v) => !v)}
            className="flex w-full items-center justify-between text-[10.5px] font-medium text-[#52525B] hover:text-[#111111]"
          >
            <span className="flex items-center gap-1.5">
              <Images className="h-3 w-3" />
              Gallery ({sessionGalleryImages.length})
            </span>
            <span>{previewGridOpen ? 'Hide' : 'Show'}</span>
          </button>
          {previewGridOpen && (
            <div className="mt-1.5 grid max-h-28 grid-cols-3 @[460px]:grid-cols-4 gap-1.5 overflow-y-auto pb-0.5">
              {sessionGalleryImages.map((item) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => startChatImageDrag(e, item.url, item.label)}
                  onClick={() => setLightboxImage({ url: item.url, label: item.label })}
                  title={`${item.label} · Click to view fullscreen · Drag onto canvas`}
                  className="group/thumb relative aspect-square cursor-pointer overflow-hidden rounded-lg border border-[#E5E5E7] bg-white"
                >
                  <img
                    src={item.url}
                    alt={item.label}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-0.5 left-0.5 rounded bg-[#111111]/70 px-1 py-px text-[8.5px] font-medium text-white">
                    {item.kind === 'gen' ? 'GEN' : 'REF'}
                  </span>
                  {onUseImageOnCanvas && (
                    <button
                      type="button"
                      data-testid="gallery-add-to-canvas-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUseImageOnCanvas(item.url, item.label);
                      }}
                      title="Add this image to canvas"
                      className="absolute right-0.5 top-0.5 flex items-center gap-0.5 rounded bg-[#111111]/85 px-1 py-0.5 text-[8.5px] font-medium text-white opacity-0 transition-opacity group-hover/thumb:opacity-100 hover:bg-[#111111]"
                    >
                      <ImagePlus className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Scrollable Conversation Thread (@container adapts inner grids as panel resizes) */}
      <div className="@container flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {activeSession.messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <div className="mb-3">
              <ClayChatEmptyIcon />
            </div>
            <p className="text-[13px] font-semibold text-[#111111]">Studio chat</p>
            <p className="mt-1 max-w-[340px] text-[11.5px] leading-relaxed text-[#52525B]">
              Paste a reference with Ctrl+V or describe an edit. Type{' '}
              <button
                type="button"
                onClick={() => {
                  setDraft('/world ');
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                className="rounded-md bg-[#F2F2F4] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#111111] hover:bg-[#E7E7EC]"
              >
                /world
              </button>{' '}
              for multi-camera World Model POVs.
            </p>
          </div>
        ) : (
          activeSession.messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex flex-col items-end space-y-1.5">
                {msg.images && msg.images.length > 0 && (
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {msg.images
                      .filter((img) => img.dataUrl?.trim())
                      .map((img) => (
                        <div key={img.id} className="group/ref relative">
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            draggable
                            onDragStart={(e) => startChatImageDrag(e, img.dataUrl, img.name)}
                            onClick={() => setLightboxImage({ url: img.dataUrl, label: img.name })}
                            title="Click to open fullscreen · Drag onto canvas"
                            className="h-20 w-20 cursor-zoom-in rounded-xl border border-[#ECECEF] bg-[#F7F7F8] object-cover"
                          />
                        </div>
                      ))}
                  </div>
                )}
                {msg.text && (
                  <div className="max-w-[88%] whitespace-pre-wrap rounded-2xl bg-[#111111] px-3 py-2 text-[12.5px] leading-relaxed text-white">
                    {msg.text}
                  </div>
                )}
              </div>
            ) : (
              <AssistantMessageCard
                key={msg.id}
                msg={msg}
                isBuildingWorld={isBuildingWorld}
                currentCanvasImageUrl={currentCanvasImageUrl}
                onPickStyleOption={onPickStyleOption}
                onUseImageOnCanvas={onUseImageOnCanvas}
                onAddArtifactToCanvas={onAddArtifactToCanvas}
                onRefineWorldShot={onRefineWorldShot}
                onVersionFeedback={onVersionFeedback}
                onRetryGeneratedVersion={onRetryGeneratedVersion}
                onPreviewImage={setLightboxImage}
                onRevertLastEdit={onRevertLastEdit}
              />
            )
          )
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Running Status Strip */}
      {isRunning && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 text-[11px] text-[#52525B]">
          <span className="truncate font-medium text-[#111111]">
            {runningLabel ?? 'Working...'}
          </span>
          <button
            type="button"
            onClick={onStopRunning}
            className="flex shrink-0 items-center gap-1 rounded-full bg-[#111111] px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#27272A]"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* Modern Single-Surface Borderless Composer */}
      <div className="shrink-0 bg-white px-2.5 pb-3 pt-1">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="relative rounded-[22px] border border-[#E5E5E7] bg-white px-2.5 pb-2 pt-2 shadow-[0_2px_12px_rgba(0,0,0,0.04)] transition-colors focus-within:border-[#C4C4CC]"
        >
          {pendingImages.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5 px-0.5" data-testid="chat-pending-previews">
              {pendingImages
                .filter((img) => img.dataUrl?.trim())
                .map((img) => (
                  <div
                    key={img.id}
                    className="group relative h-12 w-12 overflow-hidden rounded-xl border border-[#ECECEF] bg-[#F7F7F8]"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => onRemovePendingImage(img.id)}
                      aria-label={`Remove ${img.name}`}
                      className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#111111]/85 text-white hover:bg-[#111111]"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
            </div>
          )}

          {slashMenuOpen && (
            <div
              role="listbox"
              aria-label="Slash commands"
              data-testid="chat-slash-menu"
              className="absolute bottom-full left-0 right-0 z-50 mb-2 overflow-hidden rounded-2xl border border-[#ECECEF] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.1)]"
            >
              <div className="px-2.5 pb-1 pt-0.5 text-[10px] font-medium text-[#5F6368]">
                Commands
              </div>
              {filteredSlashCommands.map((item, idx) => {
                const selected = idx === activeSlashIdx;
                return (
                  <button
                    key={item.cmd}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-testid={`slash-cmd-${item.cmd.slice(1)}`}
                    onMouseEnter={() => setSlashIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySlashCommand(item);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      selected ? 'bg-[#F2F2F4] text-[#111111]' : 'text-[#111111] hover:bg-[#F7F7F8]'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                      {item.icon === 'world' ? (
                        <Globe2 className="h-3.5 w-3.5" />
                      ) : item.icon === 'layers' ? (
                        <Layers className="h-3.5 w-3.5" />
                      ) : (
                        <FilePlus2 className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[12px] font-medium">
                        <span className="font-mono text-[11.5px] font-semibold">{item.cmd}</span>
                        <span className="truncate text-[#52525B]">{item.title}</span>
                      </div>
                      <div className="truncate text-[10.5px] text-[#5F6368]">
                        {item.description}
                      </div>
                    </div>
                    {item.hint && (
                      <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 text-[9.5px] font-medium text-[#5F6368]">
                        {item.hint}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setSlashIndex(0);
              if (slashDismissedFor && slashDismissedFor !== e.target.value) {
                setSlashDismissedFor(null);
              }
            }}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (slashMenuOpen) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashIndex((i) => (i + 1) % filteredSlashCommands.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashIndex(
                    (i) => (i - 1 + filteredSlashCommands.length) % filteredSlashCommands.length
                  );
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSlashDismissedFor(draft);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  const picked = filteredSlashCommands[activeSlashIdx];
                  if (picked) applySlashCommand(picked);
                  return;
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Chat, paste an image, or type /world..."
            aria-label="Chat message"
            className="block max-h-[180px] min-h-[28px] w-full resize-none overflow-y-hidden bg-transparent px-1 py-1 text-[13px] leading-5 text-[#111111] placeholder:text-[#5F6368] focus:outline-none"
          />

          <input
            ref={fileRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) onAddImages(files);
              e.target.value = '';
            }}
          />

          {/* Single clean action row inside the capsule (no inner boxes) */}
          <div className="mt-1 flex items-center justify-between gap-1">
            <div ref={plusRef}>
              <button
                type="button"
                onClick={() => setPlusMenuOpen((v) => !v)}
                aria-label="Add attachment or action"
                aria-expanded={plusMenuOpen}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F2F4] text-[#111111] transition-colors hover:bg-[#E7E7EC]"
              >
                <Plus className="h-4 w-4" />
              </button>

              {plusMenuOpen && (
                <div
                  role="menu"
                  className="absolute bottom-full left-0 z-50 mb-2 w-52 rounded-2xl border border-[#ECECEF] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.1)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      fileRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-[#111111] hover:bg-[#F5F5F7]"
                  >
                    <ImagePlus className="h-4 w-4 text-[#52525B]" />
                    Upload image
                  </button>
                  {onAiDecomposeLayers && hasCanvasImage && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        onAiDecomposeLayers();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-[#111111] hover:bg-[#F5F5F7]"
                    >
                      <Layers className="h-4 w-4 text-[#52525B]" />
                      Decompose layers
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      onNewProject();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-[#111111] hover:bg-[#F5F5F7]"
                  >
                    <FilePlus2 className="h-4 w-4 text-[#52525B]" />
                    New blank project
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              {/* Context ball / ring */}
              <ContextRing
                messageCount={activeSession.messages.length}
                messageChars={messageChars}
                lockedGoalChars={activeSession.lockedGoalPrompt?.length ?? 0}
                attachedImagesCount={pendingImages.length}
                hasCanvasImage={hasCanvasImage}
                rulesCount={customRules.length}
                provider={llmProvider}
                anchorToParent
              />

              {/* Effort slider trigger (Claude / modern AI style) */}
              <div ref={effortRef}>
                <button
                  type="button"
                  onClick={() => setEffortOpen((v) => !v)}
                  aria-expanded={effortOpen}
                  aria-label="Reasoning effort"
                  data-testid="effort-slider-btn"
                  className="flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] font-medium capitalize text-[#52525B] transition-colors hover:bg-[#F2F2F4] hover:text-[#111111]"
                >
                  <span>{thinkingEffort}</span>
                  <ChevronDown className="h-3 w-3 text-[#5F6368]" />
                </button>
                {effortOpen && (
                  <div
                    role="dialog"
                    aria-label="Reasoning effort"
                    className="absolute bottom-full right-0 z-50 mb-2 w-52 rounded-2xl border border-[#ECECEF] bg-white p-3 shadow-[0_12px_32px_rgba(0,0,0,0.1)]"
                  >
                    <div className="mb-2 flex items-center justify-between text-[11.5px]">
                      <span className="font-semibold capitalize text-[#111111]">
                        {thinkingEffort}
                      </span>
                      <span className="text-[10.5px] text-[#5F6368]">Effort</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={1}
                      aria-label="Select reasoning effort"
                      value={effortIdx === -1 ? 0 : effortIdx}
                      onChange={(e) => {
                        const next = EFFORT_STEPS[Number(e.target.value)] ?? 'low';
                        onChangeThinkingEffort(next);
                      }}
                      className="studio-slider w-full"
                    />
                    <div className="mt-1.5 flex justify-between text-[10px] text-[#5F6368]">
                      <span>Low</span>
                      <span>Med</span>
                      <span>High</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Borderless inline Image Model selector */}
              <ModelSelector
                modeLabel="Image model"
                models={modelList}
                value={chatModelChoice}
                onChange={(id) => onChangeChatModel(id)}
                imageGenAvailability={imageGenAvailability}
                placement="up"
                compact
                allowAuto
              />

              {isRunning ? (
                <button
                  type="button"
                  onClick={onStopRunning}
                  aria-label="Stop active task"
                  className="ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white hover:bg-[#27272A]"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim() && pendingImages.length === 0}
                  aria-label="Send message"
                  className="ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white transition-colors hover:bg-[#27272A] disabled:opacity-30"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Fullscreen Image Lightbox Popup */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          data-testid="chat-image-lightbox"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/80 p-6 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] max-w-[92vw] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-[#E5E5E7] px-4 py-2.5">
              <span className="truncate text-[13px] font-semibold text-[#111111]">
                {lightboxImage.label}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <CopyImageButton url={lightboxImage.url} label="Copy image" />
                {onUseImageOnCanvas && (
                  <button
                    type="button"
                    onClick={() => {
                      onUseImageOnCanvas(lightboxImage.url, lightboxImage.label);
                      setLightboxImage(null);
                    }}
                    className="flex items-center gap-1 rounded-lg bg-[#111111] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#27272A]"
                  >
                    <ImagePlus className="h-3 w-3" />
                    Add to canvas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadChatImage(lightboxImage.url, `${lightboxImage.label.toLowerCase().replace(/\s+/g, '-')}.png`)}
                  className="flex items-center gap-1 rounded-lg bg-[#F2F2F4] px-2 py-1 text-[11px] font-medium text-[#111111] hover:bg-[#E7E7EC]"
                >
                  <Download className="h-3 w-3" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close fullscreen preview"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F2F2F4] hover:text-[#111111]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-center overflow-auto bg-[#F7F7F8] p-3">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.label}
                className="max-h-[76vh] max-w-[86vw] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
