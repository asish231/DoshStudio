/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * World Model Panel:
 * Displays spatial architecture lock, entity identity contract, wide establishing
 * world shot, parallel multi-camera POV shots, Decision 2 audit badges,
 * and one-click Apply / Refine per camera shot.
 */
'use client';

import React, { useState } from 'react';
import { CheckCircle2, Globe2, Loader2, RefreshCw, XCircle } from 'lucide-react';
import type { WorldModelState } from '@/lib/types';

interface WorldModelPanelProps {
  world: WorldModelState | null;
  hasImage: boolean;
  isRunning: boolean;
  statusLabel: string | null;
  errorMessage?: string | null;
  onBuildWorld: (prompt: string) => void;
  onUseShotOnCanvas: (imageUrl: string, label: string) => void;
  onRefineShot: (shotId: string) => void;
}

export default function WorldModelPanel({
  world,
  hasImage,
  isRunning,
  statusLabel,
  errorMessage,
  onBuildWorld,
  onUseShotOnCanvas,
  onRefineShot,
}: WorldModelPanelProps) {
  const [prompt, setPrompt] = useState('');

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-[#111111]" />
          <h2 className="text-[13px] font-semibold text-[#111111]">World Model</h2>
        </div>
        {world && (
          <span className="truncate text-[10.5px] font-medium text-[#5F6368]">
            {world.cameraShots.length} shots
          </span>
        )}
      </div>

      {/* Prompt Input */}
      <form
        className="space-y-2 border-b border-[#E5E5E7] px-3 pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = prompt.trim();
          if (!clean || isRunning) return;
          onBuildWorld(clean);
        }}
      >
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. Shocked spectators sitting in the stadium seats watching the fighters clash, from their POV"
          aria-label="World model camera angle prompt"
          className="w-full resize-none rounded-xl border border-[#E5E5E7] bg-[#FAFAFB] px-2.5 py-2 text-[12px] leading-snug text-[#111111] placeholder:text-[#5F6368] focus:border-[#111111] focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          disabled={!prompt.trim() || isRunning || !hasImage}
          data-testid="build-world-model-btn"
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-[#111111] text-[12px] font-medium text-white hover:bg-[#27272A] disabled:opacity-40"
        >
          {isRunning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isRunning ? statusLabel || 'Building world...' : 'Build World & Parallel Shots'}
        </button>
        {!hasImage && (
          <p className="text-[10.5px] text-[#5F6368]">
            Open or generate a scene image first to anchor the world model.
          </p>
        )}
        {errorMessage && (
          <p
            role="alert"
            className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] leading-snug text-[#991B1B]"
          >
            {errorMessage}
          </p>
        )}
      </form>

      {/* Scrollable World State */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {!world ? (
          <div className="rounded-xl bg-[#F7F7F8] p-3 text-[11.5px] leading-relaxed text-[#52525B]">
            <p className="font-semibold text-[#111111]">How World Model works</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4">
              <li>Reasons out the full surrounding environment (hall, seating, lighting, sightlines).</li>
              <li>Locks every character identity & contract rule.</li>
              <li>Generates a wide establishing world anchor first.</li>
              <li>Renders multiple camera POVs in parallel anchored to the world.</li>
              <li>Audits every shot with Decision 2 and refines mismatches automatically.</li>
            </ol>
          </div>
        ) : (
          <>
            {/* Locked World Contract */}
            <details open className="rounded-xl border border-[#E5E5E7] bg-[#FAFAFB] p-2.5 text-[11px]">
              <summary className="cursor-pointer font-semibold text-[#111111]">
                {world.settingName}
              </summary>
              <div className="mt-2 space-y-1.5 text-[#52525B]">
                <p>
                  <span className="font-medium text-[#111111]">Architecture:</span>{' '}
                  {world.architecture}
                </p>
                <p>
                  <span className="font-medium text-[#111111]">Lighting:</span>{' '}
                  {world.lightingLock}
                </p>
                {world.entities.length > 0 && (
                  <div className="pt-1">
                    <div className="font-medium text-[#111111]">Locked entities</div>
                    <ul className="mt-0.5 space-y-0.5">
                      {world.entities.map((ent) => (
                        <li key={ent.id}>
                          <span className="font-medium text-[#111111]">{ent.name}:</span>{' '}
                          {ent.identityNotes || ent.poseOrState}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {world.contractRules.length > 0 && (
                  <div className="pt-1">
                    <div className="font-medium text-[#111111]">Contract checks</div>
                    <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                      {world.contractRules.map((rule, idx) => (
                        <li key={idx}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </details>

            {/* Establishing Master Shot */}
            {world.establishingShotUrl && (
              <div className="overflow-hidden rounded-xl border border-[#E5E5E7] bg-white">
                <img
                  src={world.establishingShotUrl}
                  alt="Establishing master world shot"
                  className="max-h-40 w-full bg-[#F7F7F8] object-cover"
                />
                <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px]">
                  <span className="font-semibold text-[#111111]">Master World Anchor</span>
                  <button
                    type="button"
                    onClick={() => onUseShotOnCanvas(world.establishingShotUrl!, 'World Anchor')}
                    className="rounded-md bg-[#F2F2F4] px-2 py-0.5 text-[10.5px] font-medium text-[#111111] hover:bg-[#111111] hover:text-white"
                  >
                    Use
                  </button>
                </div>
              </div>
            )}

            {/* Parallel Camera Shots */}
            <div className="space-y-2.5">
              {world.cameraShots.map((shot) => (
                <div
                  key={shot.id}
                  data-testid="world-camera-shot"
                  className="overflow-hidden rounded-xl border border-[#E5E5E7] bg-white"
                >
                  {shot.imageUrl ? (
                    <img
                      src={shot.imageUrl}
                      alt={shot.label}
                      className="max-h-44 w-full bg-[#F7F7F8] object-cover"
                    />
                  ) : (
                    <div className="flex h-24 items-center justify-center bg-[#F7F7F8] text-[11px] text-[#5F6368]">
                      {shot.status === 'failed'
                        ? 'Generation failed'
                        : shot.status === 'generating'
                        ? 'Rendering angle...'
                        : shot.status === 'reviewing'
                        ? 'Decision 2 auditing...'
                        : shot.status === 'refining'
                        ? 'Refining mismatch...'
                        : 'Pending'}
                    </div>
                  )}

                  <div className="space-y-1.5 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-semibold text-[#111111]">{shot.label}</span>
                      {shot.score !== undefined && (
                        <span className="flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-[#111111]">
                          {shot.contractPassed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#166534]" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-[#991B1B]" />
                          )}
                          {shot.score}/100
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] leading-snug text-[#5F6368]">
                      {shot.cameraPlacement}
                    </p>
                    {shot.reviewNote && (
                      <p
                        className={`rounded-lg px-2 py-1 text-[10.5px] ${
                          shot.duplicateDetected
                            ? 'border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                            : 'bg-[#F7F7F8] text-[#52525B]'
                        }`}
                      >
                        {shot.reviewNote}
                      </p>
                    )}
                    {shot.auditLog && shot.auditLog.length > 0 && (
                      <details className="rounded-lg bg-[#FAFAFB] px-2 py-1 text-[10px] text-[#52525B]">
                        <summary className="cursor-pointer font-medium text-[#111111]">
                          Re-verification loop ({shot.auditLog.length}{' '}
                          {shot.auditLog.length === 1 ? 'pass' : 'passes'})
                        </summary>
                        <ul className="mt-1 space-y-0.5 pl-1 font-mono text-[9.5px] leading-snug">
                          {shot.auditLog.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {shot.imageUrl && (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onUseShotOnCanvas(shot.imageUrl!, shot.label)}
                          className="h-6 flex-1 rounded-md bg-[#111111] text-[10.5px] font-medium text-white hover:bg-[#27272A]"
                        >
                          Use on canvas
                        </button>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => onRefineShot(shot.id)}
                          className="flex h-6 items-center gap-1 rounded-md border border-[#E5E5E7] px-2 text-[10.5px] font-medium text-[#111111] hover:bg-[#F2F2F4] disabled:opacity-40"
                        >
                          <RefreshCw className="h-2.5 w-2.5" />
                          Refine
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
