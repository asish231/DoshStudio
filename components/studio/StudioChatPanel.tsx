/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FilePlus2,
  Globe,
  Layers,
  MessageSquare,
  Plus,
  RotateCcw,
  Square,
  Users,
  X,
  AlertTriangle,
  Circle,
  Loader2,
  XCircle,
} from 'lucide-react';
import type {
  ChatArtifactItem,
  ChatImageAttachment,
  StudioChatMessage,
  StudioChatSession,
} from '@/lib/types';
import {
  IMAGE_EDIT_MODELS,
  TEXT_TO_IMAGE_MODELS,
  type StudioModelId,
} from '@/lib/models';
import ModelSelector from './ModelSelector';

interface StudioChatPanelProps {
  sessions: StudioChatSession[];
  activeSession: StudioChatSession;
  pendingImages: ChatImageAttachment[];
  isRunning: boolean;
  runningLabel: string | null;
  multiAgentEnabled: boolean;
  chatModelChoice: StudioModelId | 'auto';
  hasCanvasImage: boolean;
  customRules: string[];
  onChangeChatModel: (choice: StudioModelId | 'auto') => void;
  onAddCustomRule: (rule: string) => void;
  onRemoveCustomRule: (rule: string) => void;
  onToggleMultiAgent: () => void;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onNewProject: () => void;
  onAddImages: (files: File[]) => void;
  onRemovePendingImage: (id: string) => void;
  onSendMessage: (text: string) => void;
  onPickStyleOption: (option: string, originalPrompt?: string) => void;
  onUseImageOnCanvas?: (imageUrl: string, label?: string) => void;
  onAddArtifactToCanvas?: (msgId: string, artifact: ChatArtifactItem) => void;
  onStopRunning: () => void;
  onRevertLastEdit: () => void;
}

const ACTION_BADGE_LABELS: Record<string, string> = {
  chat_reply: 'Chat',
  ask_clarifying_details: 'Clarify First',
  ask_style_with_refs: 'Ask Style + Refs',
  manual_surgical_tool: 'Surgical Tool',
  segment_image_edit: 'Image Edit',
  text_to_image: 'Generate',
};

const COST_LABELS: Record<string, string> = {
  chat_only: 'Low · Chat',
  manual_zero_cost: 'Zero-Cost · Manual',
  segment_edit_low: 'Low · Segment Edit',
  full_gen_high: 'Full Gen + QA',
};

const REQ_STRATEGY_LABELS: Record<string, string> = {
  manual_surgical: 'Manual',
  generate_layer_artifact: 'Artifact Layer',
  segment_inpaint: 'In-Place Crop',
  global_edit: 'Global Edit',
};

function formatElapsedSec(startedAt?: number, finishedAt?: number, nowTs?: number): number {
  const start = startedAt ?? nowTs ?? 0;
  const end = finishedAt ?? nowTs ?? start;
  return Math.max(1, Math.round((end - start) / 1000));
}

function AssistantMessageCard({
  msg,
  onPickStyleOption,
  onUseImageOnCanvas,
  onAddArtifactToCanvas,
  onRevertLastEdit,
}: {
  msg: StudioChatMessage;
  onPickStyleOption: (option: string, originalPrompt?: string) => void;
  onUseImageOnCanvas?: (imageUrl: string, label?: string) => void;
  onAddArtifactToCanvas?: (msgId: string, artifact: ChatArtifactItem) => void;
  onRevertLastEdit: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [nowTs, setNowTs] = useState(() => msg.startedAt ?? msg.timestamp);

  useEffect(() => {
    if (!msg.isStreaming) return;
    const id = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [msg.isStreaming]);

  const elapsedSec = formatElapsedSec(msg.startedAt ?? msg.timestamp, msg.finishedAt, nowTs);
  const hasDetails = Boolean(
    msg.thinking ||
      msg.decisionSummary ||
      (msg.agentTrace && msg.agentTrace.length > 0) ||
      (msg.matchedSkills && msg.matchedSkills.length > 0) ||
      (msg.sources && msg.sources.length > 0) ||
      msg.review
  );
  const isGeneratingRound = Boolean(msg.isStreaming && msg.currentRound && msg.maxRounds);

  return (
    <div className="space-y-2.5 text-[12.5px] text-[#111111]">
      {/* Grok-style minimal collapsible header: Working for Xs -> Thought for Xs > */}
      {(msg.isStreaming || hasDetails) && (
        <div className="border-b border-[#EFEFF1] pb-2">
          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            aria-expanded={detailsOpen}
            className="group flex items-center gap-1.5 text-[12px] font-normal text-[#71717A] transition-colors hover:text-[#111111]"
          >
            <span>
              {msg.isStreaming
                ? `Working for ${elapsedSec}s`
                : `Thought for ${elapsedSec}s`}
            </span>
            {msg.maxRounds && (msg.currentRound || msg.review?.iteration) && (
              <span className="font-mono text-[11px] text-[#A1A1AA]">
                · {msg.currentRound ?? msg.review?.iteration}/{msg.maxRounds}
              </span>
            )}
            <ChevronRight
              className={`h-3.5 w-3.5 text-[#A1A1AA] transition-transform duration-150 group-hover:text-[#111111] ${
                detailsOpen ? 'rotate-90' : ''
              }`}
            />
          </button>

          {/* Compact live activity row while streaming (calm, minimal, no boxes) */}
          {msg.isStreaming && (
            <div className="mt-2 space-y-1.5">
              {msg.sources && msg.sources.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11.5px] text-[#71717A]">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                  <span>Searched the web · {msg.sources.length} sources</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11.5px] text-[#71717A]">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#71717A]" />
                <span className="truncate">
                  {msg.activeStepLabel ??
                    (isGeneratingRound
                      ? `Creating image · Round ${msg.currentRound}/${msg.maxRounds}`
                      : 'Thinking through your request')}
                </span>
              </div>
              {isGeneratingRound && !msg.generatedImageUrl && (
                <div className="h-12 w-12 animate-pulse rounded-lg bg-[#F2F2F3]" />
              )}
            </div>
          )}

          {/* Collapsed-by-default internals inside ">" disclosure */}
          {detailsOpen && (
            <div className="mt-2 space-y-2.5 pl-2.5 border-l border-[#E5E5E7] text-[11px] text-[#5F6368]">
              {msg.decisionSummary && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#71717A]">
                  <span className="font-medium text-[#111111]">
                    {ACTION_BADGE_LABELS[msg.decisionSummary.actionKind] ??
                      msg.decisionSummary.actionKind}
                  </span>
                  <span className="font-mono text-[10px]">
                    {Math.round(msg.decisionSummary.confidence * 100)}%
                  </span>
                  <span>·</span>
                  <span>{COST_LABELS[msg.decisionSummary.costTier] ?? msg.decisionSummary.costTier}</span>
                  <span>·</span>
                  <span>{msg.decisionSummary.contractEnforced ? 'Contract gated' : 'Direct'}</span>
                  <p className="w-full text-[11px] leading-snug text-[#71717A]">
                    {msg.decisionSummary.reason}
                  </p>
                </div>
              )}

              {msg.thinking && (
                <div className="max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed text-[#5F6368]">
                  {msg.thinking}
                </div>
              )}

              {msg.agentTrace && msg.agentTrace.length > 0 && (
                <div className="space-y-1">
                  {msg.agentTrace.map((step, i) => (
                    <div key={`${step.agent}_${i}`} className="flex items-start gap-1.5">
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          step.status === 'running'
                            ? 'bg-[#111111] animate-pulse'
                            : step.status === 'done'
                            ? 'bg-[#16A34A]'
                            : step.status === 'error'
                            ? 'bg-[#DC2626]'
                            : 'bg-[#A1A1AA]'
                        }`}
                      />
                      <span className="leading-snug">
                        <span className="font-medium text-[#111111]">{step.agent}</span>
                        <span className="text-[#71717A]"> · {step.summary}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {msg.matchedSkills && msg.matchedSkills.length > 0 && (
                <div className="text-[10.5px] text-[#71717A]">
                  <span className="font-medium text-[#111111]">Skills: </span>
                  {msg.matchedSkills.map((s) => s.name).join(' · ')}
                </div>
              )}

              {msg.sources && msg.sources.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.sources.slice(0, 5).map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 rounded border border-[#E5E5E7] bg-[#F7F7F8] px-1.5 py-0.5 text-[10px] text-[#111111] hover:bg-white"
                    >
                      <Globe className="h-2.5 w-2.5 shrink-0 text-[#71717A]" />
                      <span className="truncate max-w-[150px]">{src.title}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[#71717A]" />
                    </a>
                  ))}
                </div>
              )}

              {msg.review && (
                <div className="space-y-1.5 pt-1 border-t border-[#F0F0F2]">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1 font-medium text-[#111111]">
                      {msg.review.nextAction === 'accept' ? (
                        <CheckCircle2 className="h-3 w-3 text-[#16A34A]" />
                      ) : (
                        <AlertTriangle className="h-3 w-3 text-[#D97706]" />
                      )}
                      QA · Round {msg.review.iteration}/{msg.review.maxIterations}
                    </span>
                    <span className="font-mono font-medium text-[#111111]">
                      {msg.review.qualityNormalized}/100
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[10px] text-[#71717A]">
                    <span>Prompt {Math.round(msg.review.meetsRequestProb * 100)}%</span>
                    <span>Identity {Math.round(msg.review.identityProb * 100)}%</span>
                    <span>
                      SSIM {msg.review.protectedSSIM !== undefined ? msg.review.protectedSSIM.toFixed(2) : '—'}
                    </span>
                  </div>
                  <p className="text-[10.5px] leading-snug text-[#71717A]">{msg.review.reason}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Markdown Reply (clean unboxed Grok flow) */}
      {msg.text && (
        <div className="text-[12.5px] leading-relaxed text-[#111111] space-y-2 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4 [&_strong]:font-semibold">
          <Markdown>{msg.text}</Markdown>
        </div>
      )}

      {/* Inline Generated Image Card right inside chat */}
      {msg.generatedImageUrl?.trim() && (
        <div className="group relative overflow-hidden rounded-xl border border-[#E5E5E7] bg-[#F7F7F8]">
          <img
            src={msg.generatedImageUrl}
            alt="Generated result"
            className="max-h-64 w-full object-contain bg-[#F7F7F8]"
          />
          <div className="flex items-center justify-between gap-2 border-t border-[#E5E5E7] bg-white px-2.5 py-1.5 text-[11px]">
            <span className="truncate text-[#71717A]">
              {msg.review ? `${msg.review.qualityNormalized}/100 · Pass ${msg.review.iteration}/${msg.review.maxIterations}` : 'Generated'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {onUseImageOnCanvas && (
                <button
                  type="button"
                  onClick={() => onUseImageOnCanvas(msg.generatedImageUrl!, 'Chat image')}
                  className="rounded-md border border-[#E5E5E7] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#111111] hover:border-[#111111]"
                >
                  Use
                </button>
              )}
              <button
                type="button"
                onClick={onRevertLastEdit}
                className="flex items-center gap-1 rounded-md border border-[#E5E5E7] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#111111] hover:bg-[#F7F7F8]"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Revert
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Artifacts kept in chat first — Add layer places cleanly without erasing previous canvas */}
      {msg.artifactItems && msg.artifactItems.length > 0 && (
        <div className="space-y-1.5">
          {msg.artifactItems.map((art) => (
            <div
              key={art.id}
              data-testid="chat-artifact-card"
              className="flex items-center gap-2.5 rounded-xl border border-[#E5E5E7] bg-white p-2"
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
                <div className="text-[10.5px] text-[#71717A]">
                  Artifact preview · canvas untouched
                </div>
              </div>
              {onAddArtifactToCanvas && (
                <button
                  type="button"
                  onClick={() => onAddArtifactToCanvas(msg.id, art)}
                  className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium transition-colors ${
                    art.addedToCanvas
                      ? 'border border-[#E5E5E7] bg-[#F7F7F8] text-[#111111]'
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

      {/* Minimal Edit Contract Checklist (shown only when multi-edit decomposition ran) */}
      {msg.requirements && msg.requirements.length > 0 && (
        <div className="space-y-1 border-t border-[#F0F0F2] pt-2">
          <div className="flex items-center justify-between text-[10.5px] text-[#71717A]">
            <span className="flex items-center gap-1">
              <Layers className="h-3 w-3" />
              Checklist ({msg.requirements.filter((r) => r.status === 'done').length}/{msg.requirements.length})
            </span>
          </div>
          {msg.requirements.map((req) => (
            <div key={req.id} className="flex items-start gap-2 text-[11.5px]">
              <span className="mt-0.5 shrink-0">
                {req.status === 'done' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                ) : req.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#111111]" />
                ) : req.status === 'failed' ? (
                  <XCircle className="h-3.5 w-3.5 text-[#DC2626]" />
                ) : (
                  <Circle className="h-3.5 w-3.5 text-[#D4D4D8]" />
                )}
              </span>
              <span className="min-w-0 flex-1 leading-snug text-[#111111]">
                {req.label}{' '}
                <span className="text-[10.5px] text-[#71717A]">
                  · {REQ_STRATEGY_LABELS[req.strategy] ?? req.strategy}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Clickable Style Options (before generating) */}
      {msg.styleOptions && msg.styleOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {msg.styleOptions.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => onPickStyleOption(opt, msg.originalPromptForStyle)}
              className="rounded-lg border border-[#E5E5E7] bg-[#F7F7F8] px-2.5 py-1.5 text-left text-[11px] font-medium text-[#111111] hover:border-[#111111] hover:bg-white transition-colors"
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      {/* Error Banner */}
      {msg.error && (
        <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-2.5 py-2 text-[11px] text-[#991B1B]">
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
  hasCanvasImage,
  customRules,
  onChangeChatModel,
  onAddCustomRule,
  onRemoveCustomRule,
  onToggleMultiAgent,
  onSelectSession,
  onNewSession,
  onNewProject,
  onAddImages,
  onRemovePendingImage,
  onSendMessage,
  onPickStyleOption,
  onUseImageOnCanvas,
  onAddArtifactToCanvas,
  onStopRunning,
  onRevertLastEdit,
}: StudioChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [ruleInput, setRuleInput] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const modelList = hasCanvasImage
    ? [...TEXT_TO_IMAGE_MODELS, ...IMAGE_EDIT_MODELS]
    : [...TEXT_TO_IMAGE_MODELS];

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession.messages.length, isRunning]);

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

  const submit = () => {
    if (isRunning) return;
    if (!draft.trim() && pendingImages.length === 0) return;
    onSendMessage(draft.trim());
    setDraft('');
  };

  return (
    <div
      className="flex h-full flex-col bg-white"
      onDrop={handleDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      {/* Header: Session Switcher (+ New Project & Custom Rules), Model Selector, Multi-Agent, + New Chat */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-[#E5E5E7] px-2.5 py-2">
        <div className="relative min-w-0">
          <button
            type="button"
            onClick={() => setSessionsOpen((v) => !v)}
            aria-expanded={sessionsOpen}
            className="flex max-w-[120px] items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-semibold text-[#111111] hover:bg-[#F2F2F3]"
          >
            <span className="truncate">{activeSession.title}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
          </button>
          {sessionsOpen && (
            <div className="absolute left-0 top-full z-40 mt-1 w-64 rounded-xl border border-[#E5E5E7] bg-white p-2 shadow-lg space-y-2">
              <div>
                <div className="px-1.5 py-1 text-[10px] font-medium text-[#71717A]">
                  Chat sessions
                </div>
                <div className="max-h-40 overflow-y-auto space-y-0.5">
                  {sessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectSession(s.id);
                        setSessionsOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[12px] ${
                        s.id === activeSession.id
                          ? 'bg-[#F2F2F3] font-semibold text-[#111111]'
                          : 'text-[#5F6368] hover:bg-[#F7F7F8] hover:text-[#111111]'
                      }`}
                    >
                      <span className="truncate">{s.title}</span>
                      <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                        {s.messages.length}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#E5E5E7] pt-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setSessionsOpen(false);
                    onNewProject();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-medium text-[#111111] hover:bg-[#F7F7F8]"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-[#5F6368]" />
                  New blank project (Ctrl+N)
                </button>
              </div>

              <div className="border-t border-[#E5E5E7] pt-1.5 space-y-1.5">
                <div className="px-1 text-[10px] font-medium text-[#71717A]">
                  Harness custom rules ({customRules.length})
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
                    className="min-w-0 flex-1 rounded-md border border-[#E5E5E7] px-2 py-1 text-[11px] outline-none focus:border-[#111111]"
                  />
                  <button
                    type="submit"
                    className="rounded-md bg-[#111111] px-2 py-1 text-[10px] font-medium text-white"
                  >
                    Add
                  </button>
                </form>
                {customRules.length > 0 && (
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {customRules.map((rule) => (
                      <div
                        key={rule}
                        className="flex items-center justify-between gap-1 rounded bg-[#F7F7F8] px-2 py-1 text-[10px] text-[#111111]"
                      >
                        <span className="truncate">{rule}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveCustomRule(rule)}
                          aria-label={`Remove rule ${rule}`}
                          className="text-[#71717A] hover:text-[#111111]"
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

        <div className="flex items-center gap-1 shrink-0">
          <ModelSelector
            modeLabel="Chat image model"
            models={modelList}
            value={chatModelChoice}
            onChange={(id) => onChangeChatModel(id)}
            placement="down"
            compact
            allowAuto
          />

          <button
            type="button"
            onClick={onToggleMultiAgent}
            aria-pressed={multiAgentEnabled}
            title={multiAgentEnabled ? 'Multi-agent editing enabled' : 'Enable multi-agent editing'}
            className={`flex h-7 items-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              multiAgentEnabled
                ? 'bg-[#111111] text-white'
                : 'border border-[#E5E5E7] bg-white text-[#5F6368] hover:text-[#111111]'
            }`}
          >
            <Users className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={onNewSession}
            aria-label="New chat session"
            title="New chat session"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5E5E7] bg-white text-[#111111] hover:bg-[#F7F7F8]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {activeSession.messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 text-center">
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E5E7] bg-[#F7F7F8]">
              <MessageSquare className="h-4 w-4 text-[#111111]" />
            </div>
            <p className="text-[13px] font-semibold text-[#111111]">Dodo creative chat</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#71717A]">
              Paste or attach a reference image with Ctrl+V or +, or ask for an idea. Dodo researches styles and asks before generating.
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
                      <img
                        key={img.id}
                        src={img.dataUrl}
                        alt={img.name}
                        className="h-20 w-20 rounded-lg border border-[#E5E5E7] object-cover bg-[#F7F7F8]"
                      />
                    ))}
                  </div>
                )}
                {msg.text && (
                  <div className="max-w-[88%] rounded-2xl bg-[#111111] px-3 py-2 text-[12px] leading-relaxed text-white whitespace-pre-wrap">
                    {msg.text}
                  </div>
                )}
              </div>
            ) : (
              <AssistantMessageCard
                key={msg.id}
                msg={msg}
                onPickStyleOption={onPickStyleOption}
                onUseImageOnCanvas={onUseImageOnCanvas}
                onAddArtifactToCanvas={onAddArtifactToCanvas}
                onRevertLastEdit={onRevertLastEdit}
              />
            )
          )
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Running Status Strip with Stop Button */}
      {isRunning && (
        <div className="flex items-center justify-between gap-2 border-t border-[#E5E5E7] bg-[#F7F7F8] px-3 py-1.5 text-[11px]">
          <span className="truncate text-[#111111] font-medium">
            {runningLabel ?? 'Working…'}
          </span>
          <button
            type="button"
            onClick={onStopRunning}
            className="flex shrink-0 items-center gap-1 rounded-md bg-[#111111] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#27272A]"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop
          </button>
        </div>
      )}

      {/* Composer with Live Paste & Attach Image Previews */}
      <div className="shrink-0 border-t border-[#E5E5E7] bg-white p-2.5">
        {pendingImages.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5" data-testid="chat-pending-previews">
            {pendingImages
              .filter((img) => img.dataUrl?.trim())
              .map((img) => (
              <div
                key={img.id}
                className="group relative h-14 w-14 overflow-hidden rounded-lg border border-[#E5E5E7] bg-[#F7F7F8]"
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

        <div className="flex items-center gap-1.5 rounded-xl border border-[#E5E5E7] bg-white px-2 py-1.5 focus-within:border-[#111111]">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach image to chat"
            title="Attach image"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#5F6368] hover:bg-[#F2F2F3] hover:text-[#111111]"
          >
            <Plus className="h-4 w-4" />
          </button>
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

          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Chat or paste image (Ctrl+V)…"
            aria-label="Chat message"
            className="h-7 max-h-24 min-w-0 flex-1 resize-none bg-transparent py-1 text-[12px] leading-5 text-[#111111] placeholder:text-[#86868B] outline-none"
          />

          {isRunning ? (
            <button
              type="button"
              onClick={onStopRunning}
              aria-label="Stop active task"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white hover:bg-[#27272A]"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim() && pendingImages.length === 0}
              aria-label="Send message"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white hover:bg-[#27272A] disabled:opacity-30"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
