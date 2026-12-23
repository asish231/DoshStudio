'use client';

import React, { useMemo, useState } from 'react';
import { ShieldCheck, Play, Search, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { MCP_CATEGORIES, MCP_TOOL_REGISTRY } from '@/lib/mcp-tools';
import type {
  AgentToolLogEntry,
  ImageAnalysisMetrics,
  StudioSegment,
  VerificationScoreReport,
} from '@/lib/types';

interface AgentVerifyPanelProps {
  segments: StudioSegment[];
  verificationLog: VerificationScoreReport[];
  analysis: ImageAnalysisMetrics | null;
  agentLogs: AgentToolLogEntry[];
  onRunSelfCheck: () => void;
  onRunAnalysis: () => void;
  onRunMcpTool: (toolName: string, args: Record<string, unknown>) => void;
}

export default function AgentVerifyPanel({
  segments,
  verificationLog,
  analysis,
  agentLogs,
  onRunSelfCheck,
  onRunAnalysis,
  onRunMcpTool,
}: AgentVerifyPanelProps) {
  const [subTab, setSubTab] = useState<'verify' | 'mcp'>('verify');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');

  const protectedSegments = segments.filter((s) => s.protected);
  const latestReport = verificationLog[0];

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MCP_TOOL_REGISTRY.filter((tool) => {
      if (category !== 'All' && tool.category !== category) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q)
      );
    });
  }, [search, category]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-[13px] font-semibold text-[#111111]">Agent & Verify</h2>
        <div className="flex items-center rounded-lg bg-[#F2F2F3] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('verify')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              subTab === 'verify' ? 'bg-white text-[#111111] shadow-sm' : 'text-[#5F6368]'
            }`}
          >
            Checks
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mcp')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              subTab === 'mcp' ? 'bg-white text-[#111111] shadow-sm' : 'text-[#5F6368]'
            }`}
          >
            MCP ({MCP_TOOL_REGISTRY.length})
          </button>
        </div>
      </div>

      {subTab === 'verify' ? (
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-4">
          {/* Protected Regions Summary */}
          <section className="rounded-xl border border-[#E5E5E7] bg-[#F7F7F8] p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#111111]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Protected Regions
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#5F6368]">
                {protectedSegments.length} locked
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-[#5F6368]">
              {protectedSegments.length > 0
                ? protectedSegments.map((s) => s.name).join(' · ')
                : 'No protected regions selected. Protect face or body in Segments.'}
            </p>
            <button
              type="button"
              onClick={onRunSelfCheck}
              className="mt-3 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#111111] text-[12px] font-medium text-white hover:bg-[#27272A]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Run Identity Self-Check
            </button>
          </section>

          {/* Latest Verification Score */}
          {latestReport && (
            <section className="rounded-xl border border-[#E5E5E7] bg-white p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#111111]">
                  {latestReport.identityPreserved ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
                  )}
                  {latestReport.decision === 'accept'
                    ? 'Accepted'
                    : latestReport.decision === 'targeted_reedit'
                    ? 'Targeted Re-edit'
                    : 'Switch Non-Generative'}
                </span>
                <span className="font-mono text-[12px] font-semibold tabular-nums text-[#111111]">
                  {latestReport.overallScore}/100
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-[#F7F7F8] p-2">
                  <div className="text-[#71717A]">SSIM</div>
                  <div className="font-mono text-[13px] font-semibold tabular-nums text-[#111111]">
                    {latestReport.protectedSSIM.toFixed(3)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F7F7F8] p-2">
                  <div className="text-[#71717A]">Edge Match</div>
                  <div className="font-mono text-[13px] font-semibold tabular-nums text-[#111111]">
                    {latestReport.edgeSimilarity.toFixed(3)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F7F7F8] p-2">
                  <div className="text-[#71717A]">Histogram</div>
                  <div className="font-mono text-[13px] font-semibold tabular-nums text-[#111111]">
                    {latestReport.histogramSimilarity.toFixed(3)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F7F7F8] p-2">
                  <div className="text-[#71717A]">Posture Drift</div>
                  <div className="font-mono text-[13px] font-semibold tabular-nums text-[#111111]">
                    {latestReport.postureDriftPct}%
                  </div>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[#5F6368]">{latestReport.reason}</p>
            </section>
          )}

          {/* Pixel Analysis */}
          <section className="rounded-xl border border-[#E5E5E7] bg-white p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#111111]">Image Analysis</span>
              <button
                type="button"
                onClick={onRunAnalysis}
                className="text-[11px] font-medium text-[#111111] underline underline-offset-2"
              >
                Measure
              </button>
            </div>
            {analysis ? (
              <>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Exposure</span>
                    <span className="font-mono tabular-nums text-[#111111]">{analysis.exposureMean}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Contrast</span>
                    <span className="font-mono tabular-nums text-[#111111]">{analysis.contrastStd}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Sharpness</span>
                    <span className="font-mono tabular-nums text-[#111111]">{analysis.sharpnessScore}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Color Cast</span>
                    <span className="text-[#111111] capitalize">{analysis.colorCast}</span>
                  </div>
                </div>
                <div className="flex h-12 items-end gap-0.5 rounded-lg bg-[#F7F7F8] p-1.5" aria-label="Luminance histogram">
                  {analysis.histogramG.map((v, i) => (
                    <div
                      key={i}
                      className="flex-1 rounded-t-sm bg-[#111111]/70"
                      style={{ height: `${Math.max(4, Math.min(100, v * 4))}%` }}
                    />
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[11px] text-[#71717A]">
                Click Measure to compute exposure, contrast, sharpness, and histogram.
              </p>
            )}
          </section>

          {/* Recent Tool Execution Log */}
          <section>
            <div className="mb-1.5 text-[11px] font-semibold text-[#5F6368]">Execution Log</div>
            {agentLogs.length === 0 ? (
              <p className="text-[11px] text-[#71717A]">No agent or tool calls recorded yet.</p>
            ) : (
              <div className="space-y-1">
                {agentLogs.slice(0, 8).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-[#E5E5E7] bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-medium text-[#111111] truncate">{log.toolName}</span>
                      <span className="text-[#71717A]">{log.tier}</span>
                    </div>
                    <div className="mt-0.5 text-[#5F6368] truncate">{log.message}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden px-3 pb-3">
          <div className="mb-2 space-y-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#71717A]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${MCP_TOOL_REGISTRY.length} MCP tools...`}
                className="h-8 w-full rounded-lg border border-[#E5E5E7] bg-white pl-8 pr-2.5 text-[12px] text-[#111111] placeholder:text-[#5F6368] focus:border-[#111111]"
              />
            </div>
            <select
              aria-label="Filter MCP category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-7 w-full rounded-lg border border-[#E5E5E7] bg-white px-2 text-[11px] font-medium text-[#111111] outline-none"
            >
              <option value="All">All categories ({MCP_TOOL_REGISTRY.length})</option>
              {MCP_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
            {filteredTools.map((tool) => (
              <div
                key={tool.name}
                className="rounded-lg border border-[#E5E5E7] bg-white p-2.5 hover:bg-[#F7F7F8] transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11px] font-semibold text-[#111111]">
                      {tool.name}
                    </div>
                    <div className="text-[11px] text-[#71717A]">
                      {tool.category} · {tool.tier === 'manual' ? 'Manual first' : tool.tier === 'segment_gen' ? 'Segment gen' : 'Full gen'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRunMcpTool(tool.name, {})}
                    aria-label={`Run ${tool.name}`}
                    className="flex h-6 shrink-0 items-center gap-1 rounded-md bg-[#111111] px-2 text-[11px] font-medium text-white hover:bg-[#27272A]"
                  >
                    <Play className="h-2.5 w-2.5" />
                    Run
                  </button>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-[#5F6368]">{tool.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
