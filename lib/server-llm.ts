/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Server-only LLM adapter supporting:
 * 1. Codex CLI (`codex exec`, default `gpt-6-luna`) with native vision (`-i`), strict
 *    `--output-schema`, and live `web_search="live"` citations.
 * 2. Direct ASI:One API (`asi1-ultra`), reading its key at runtime from OpenCode config
 *    (`~/.config/opencode/opencode.json`) — never hardcoded, printed, or routed through
 *    `llm-pool-proxy`.
 * 3. Gemini API (`GEMINI_API_KEY`) strictly as the last-resort fallback.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isGeminiKeyConfigured } from './gemini';
import {
  resolveProviderChain,
  type LlmProviderPreference,
  type LlmTaskKind,
  type ProviderAvailabilityMap,
  type ResolvedLlmProvider,
} from './llm-providers';

export interface LlmImageInput {
  mimeType: string;
  base64: string;
}

export interface SearchSourceItem {
  title: string;
  url: string;
}

export interface AsiOneConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  source: 'env' | 'opencode_config';
}

export interface ProviderAttempt {
  provider: ResolvedLlmProvider;
  model: string;
  ok: boolean;
  error?: string;
}

export interface LlmTextResult {
  text: string;
  thinkingText: string;
  sources: SearchSourceItem[];
  provider: ResolvedLlmProvider;
  model: string;
  fallbackUsed: boolean;
  attemptedProviders: ProviderAttempt[];
}

export interface LlmStreamCallbacks {
  onThought?: (delta: string) => void;
  onText?: (delta: string) => void;
  onSearch?: (status: 'searching' | 'done' | 'unavailable', detail?: unknown, sources?: SearchSourceItem[]) => void;
}

export interface LlmCallOptions {
  task: LlmTaskKind;
  preference?: LlmProviderPreference;
  systemInstruction?: string;
  prompt: string;
  images?: LlmImageInput[];
  reasoningLevel?: 'low' | 'medium' | 'high';
  enableSearch?: boolean;
  outputSchema?: Record<string, unknown>;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_ASI_BASE_URL = 'https://api.asi1.ai/v1';
const DEFAULT_ASI_MODEL = 'asi1-ultra';
const DEFAULT_CODEX_MODEL = 'gpt-6-luna';
const MAX_IMAGE_COUNT = 5;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_INLINE_PROMPT_BYTES = 32 * 1024;

const ALLOWED_IMAGE_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export function sanitizeSecretError(raw: string, extraSecret?: string): string {
  let msg = raw || 'Unknown provider error.';
  if (extraSecret && extraSecret.length > 6) {
    msg = msg.split(extraSecret).join('[REDACTED]');
  }
  msg = msg.replace(/\bsk[_-][A-Za-z0-9_-]{8,}\b/g, '[REDACTED]');
  msg = msg.replace(/\bAIza[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]');
  msg = msg.replace(/Bearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]');
  return msg.slice(0, 400);
}

function getOpenCodeConfigPath(): string {
  const override = process.env.OPENCODE_CONFIG_PATH?.trim();
  if (override) return override;
  return path.join(os.homedir(), '.config', 'opencode', 'opencode.json');
}

function isAllowedAsiBaseUrl(rawUrl: string, allowLoopback: boolean): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (
      allowLoopback &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Loads ASI:One credentials dynamically on the server from env override (if provided) or
 * `~/.config/opencode/opencode.json`. Never caches secret values in logs or errors.
 */
export function loadAsiOneConfig(): AsiOneConfig | null {
  const model = process.env.ASI_ONE_MODEL?.trim() || DEFAULT_ASI_MODEL;
  const envKey = process.env.ASI_ONE_API_KEY?.trim();
  const envBase = process.env.ASI_ONE_BASE_URL?.trim();
  if (envKey) {
    const baseURL = (envBase || DEFAULT_ASI_BASE_URL).replace(/\/+$/, '');
    if (!isAllowedAsiBaseUrl(baseURL, Boolean(envBase))) return null;
    return { baseURL, apiKey: envKey, model, source: 'env' };
  }

  const configPath = getOpenCodeConfigPath();
  try {
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as {
      provider?: Record<string, { options?: { baseURL?: unknown; apiKey?: unknown } }>;
      providers?: Record<string, { options?: { baseURL?: unknown; apiKey?: unknown } }>;
    };
    const options =
      parsed.provider?.['asi-one']?.options ?? parsed.providers?.['asi-one']?.options;
    const apiKey = typeof options?.apiKey === 'string' ? options.apiKey.trim() : '';
    if (!apiKey) return null;
    const rawBase =
      typeof options?.baseURL === 'string' && options.baseURL.trim()
        ? options.baseURL.trim()
        : DEFAULT_ASI_BASE_URL;
    const baseURL = rawBase.replace(/\/+$/, '');
    const allowLoopback = Boolean(process.env.OPENCODE_CONFIG_PATH?.trim());
    if (!isAllowedAsiBaseUrl(baseURL, allowLoopback)) return null;
    return { baseURL, apiKey, model, source: 'opencode_config' };
  } catch {
    return null;
  }
}

export function getCodexBin(): string {
  return process.env.CODEX_BIN?.trim() || 'codex';
}

export function getCodexModel(): string {
  return process.env.CODEX_MODEL?.trim() || DEFAULT_CODEX_MODEL;
}

export function isCodexBinaryAvailable(): boolean {
  const bin = getCodexBin();
  if (bin.includes(path.sep)) {
    try {
      fs.accessSync(bin, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, bin);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      // continue searching
    }
  }
  return false;
}

export function getProviderAvailability(): ProviderAvailabilityMap {
  const asiCfg = loadAsiOneConfig();
  return {
    codex: {
      available: isCodexBinaryAvailable(),
      model: getCodexModel(),
    },
    'asi-ultra': {
      available: Boolean(asiCfg),
      model: asiCfg?.model ?? DEFAULT_ASI_MODEL,
    },
    gemini: {
      available: isGeminiKeyConfigured(),
      model: 'gemini-3.5-flash-lite / gemini-helium',
    },
  };
}

export function extractJsonBlock(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  const closedFence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (closedFence) return closedFence[1].trim();
  const unclosedFence = trimmed.match(/^```(?:json)?\s*([\s\S]*)$/i);
  const candidate = unclosedFence ? unclosedFence[1].trim() : trimmed;
  if (candidate.startsWith('{') || candidate.startsWith('[')) return candidate;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

function collectHttpSources(obj: unknown, out: SearchSourceItem[], seen: Set<string>): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) collectHttpSources(item, out, seen);
    return;
  }
  const rec = obj as Record<string, unknown>;
  const rawUrl =
    typeof rec.url === 'string' ? rec.url : typeof rec.uri === 'string' ? rec.uri : null;
  if (rawUrl && /^https?:\/\//i.test(rawUrl) && !seen.has(rawUrl)) {
    seen.add(rawUrl);
    const title = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : rawUrl;
    out.push({ title: title.slice(0, 90), url: rawUrl });
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') collectHttpSources(val, out, seen);
  }
}

export function buildCodexExecArgs(params: {
  cwd: string;
  model: string;
  reasoningLevel: 'low' | 'medium' | 'high';
  enableSearch?: boolean;
  schemaPath?: string;
  imagePaths: string[];
  promptArg: string;
}): string[] {
  const args: string[] = [
    'exec',
    '--ignore-user-config',
    '--skip-git-repo-check',
    '--ephemeral',
    '-s',
    'read-only',
    '-C',
    params.cwd,
    '-m',
    params.model,
    '-c',
    `model_reasoning_effort=${params.reasoningLevel}`,
    '-c',
    'approval_policy=never',
  ];
  if (params.enableSearch) {
    args.push('-c', 'web_search="live"');
  }
  if (params.schemaPath) {
    args.push('--output-schema', params.schemaPath);
  }
  for (const imgPath of params.imagePaths) {
    args.push('-i', imgPath);
  }
  args.push('--json', '--', params.promptArg);
  return args;
}

/**
 * Builds the OpenAI-compatible request payload for direct ASI:One (`asi1-ultra`).
 * Enforces two verified upstream quirks:
 * - Never sends `max_reasoning_tokens` (upstream returns HTTP 400).
 * - Never sends `response_format` when images are attached (upstream hallucinates
 *   wrong objects/colors and drops image tokens when combining them).
 */
export function buildAsiOneRequestBody(params: {
  model: string;
  systemInstruction?: string;
  prompt: string;
  images?: LlmImageInput[];
  reasoningLevel?: 'low' | 'medium' | 'high';
  enableSearch?: boolean;
  stream?: boolean;
  maxTokens?: number;
  responseFormatJson?: boolean;
}): Record<string, unknown> {
  const safeImages = (params.images ?? []).slice(0, MAX_IMAGE_COUNT);
  const messages: Array<Record<string, unknown>> = [];
  if (params.systemInstruction?.trim()) {
    messages.push({ role: 'system', content: params.systemInstruction.trim() });
  }
  if (safeImages.length > 0) {
    const content: Array<Record<string, unknown>> = safeImages.map((img) => ({
      type: 'image_url',
      image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
    }));
    content.push({ type: 'text', text: params.prompt });
    messages.push({ role: 'user', content });
  } else {
    messages.push({ role: 'user', content: params.prompt });
  }

  const body: Record<string, unknown> = {
    model: params.model,
    messages,
    reasoning_effort: params.reasoningLevel ?? 'low',
    max_tokens: params.maxTokens ?? 2048,
    stream: Boolean(params.stream),
  };

  if (params.enableSearch) {
    body.web_search_options = { search_context_size: 'low' };
  }

  // Only allow JSON response_format on text-only calls; vision calls MUST stay prompt-only JSON.
  if (params.responseFormatJson && safeImages.length === 0) {
    body.response_format = { type: 'json_object' };
  }

  return body;
}

function combineSystemAndPrompt(systemInstruction: string | undefined, prompt: string): string {
  const sys = systemInstruction?.trim();
  if (!sys) return prompt;
  return `System instructions:\n${sys}\n\nUser request:\n${prompt}`;
}

export async function runCodexExec(
  options: LlmCallOptions,
  callbacks?: LlmStreamCallbacks
): Promise<{ text: string; thinkingText: string; sources: SearchSourceItem[]; model: string }> {
  const model = getCodexModel();
  const bin = getCodexBin();
  const timeoutMs = options.timeoutMs ?? (options.task === 'segment' ? 60_000 : 45_000);
  const combinedPrompt = combineSystemAndPrompt(options.systemInstruction, options.prompt);

  if (options.signal?.aborted) {
    throw new Error('Request aborted.');
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dodo-codex-'));
  let child: ReturnType<typeof spawn> | null = null;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  let aborted = false;

  const terminateChild = () => {
    if (!child || child.exitCode !== null) return;
    try {
      child.kill('SIGTERM');
    } catch {
      return;
    }
    killTimer = setTimeout(() => {
      try {
        if (child && child.exitCode === null) child.kill('SIGKILL');
      } catch {
        // already dead
      }
    }, 1500);
    killTimer.unref?.();
  };

  const onAbort = () => {
    aborted = true;
    terminateChild();
  };

  options.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const imagePaths: string[] = [];
    for (const [idx, img] of (options.images ?? []).slice(0, MAX_IMAGE_COUNT).entries()) {
      if (aborted || options.signal?.aborted) {
        throw new Error('Request aborted.');
      }
      const ext = ALLOWED_IMAGE_EXT[img.mimeType.toLowerCase()];
      if (!ext) continue;
      const buf = Buffer.from(img.base64, 'base64');
      if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) continue;
      const imgPath = path.join(tmpDir, `img_${idx}${ext}`);
      await fsp.writeFile(imgPath, buf);
      imagePaths.push(imgPath);
    }

    if (aborted || options.signal?.aborted) {
      throw new Error('Request aborted.');
    }

    let schemaPath: string | undefined;
    if (options.outputSchema) {
      schemaPath = path.join(tmpDir, 'schema.json');
      await fsp.writeFile(schemaPath, JSON.stringify(options.outputSchema), 'utf8');
    }

    if (aborted || options.signal?.aborted) {
      throw new Error('Request aborted.');
    }

    const useStdin = Buffer.byteLength(combinedPrompt, 'utf8') > MAX_INLINE_PROMPT_BYTES;
    const args = buildCodexExecArgs({
      cwd: tmpDir,
      model,
      reasoningLevel: options.reasoningLevel ?? 'low',
      enableSearch: options.enableSearch,
      schemaPath,
      imagePaths,
      promptArg: useStdin ? '-' : combinedPrompt,
    });

    const sources: SearchSourceItem[] = [];
    const seenUrls = new Set<string>();
    let thinkingText = '';
    const agentMessages: Array<{ phase?: string; text: string }> = [];
    let turnError = '';
    let stderrBuf = '';
    let stdoutRemainder = '';
    let timedOut = false;

    await new Promise<void>((resolve, reject) => {
      try {
        child = spawn(bin, args, {
          stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        });
      } catch (err) {
        reject(err);
        return;
      }

      if (useStdin && child.stdin) {
        child.stdin.on('error', () => undefined);
        child.stdin.write(combinedPrompt, 'utf8');
        child.stdin.end();
      }

      timeoutTimer = setTimeout(() => {
        timedOut = true;
        terminateChild();
      }, timeoutMs);
      timeoutTimer.unref?.();

      const processLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          return;
        }
        const evType = String(ev.type ?? '');
        if (evType === 'turn.failed' || evType === 'error') {
          const errObj = ev.error as { message?: unknown } | undefined;
          const msg =
            typeof ev.message === 'string'
              ? ev.message
              : typeof errObj?.message === 'string'
              ? errObj.message
              : JSON.stringify(ev);
          turnError = sanitizeSecretError(msg);
          return;
        }
        const item = ev.item as Record<string, unknown> | undefined;
        if (!item) return;
        const itemType = String(item.type ?? '');
        if (evType === 'item.started' && itemType === 'web_search') {
          callbacks?.onSearch?.('searching', item.query ?? '');
        } else if (evType === 'item.completed' && itemType === 'web_search') {
          collectHttpSources(item.results, sources, seenUrls);
          callbacks?.onSearch?.('done', item.query ?? '', sources);
        } else if (evType === 'item.completed' && itemType === 'reasoning') {
          const rText = typeof item.text === 'string' ? item.text : '';
          if (rText) {
            thinkingText += (thinkingText ? '\n' : '') + rText;
            callbacks?.onThought?.(rText);
          }
        } else if (evType === 'item.completed' && itemType === 'agent_message') {
          const msgText = typeof item.text === 'string' ? item.text : '';
          if (msgText) {
            agentMessages.push({
              phase: typeof item.phase === 'string' ? item.phase : undefined,
              text: msgText,
            });
          }
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutRemainder += chunk.toString('utf8');
        let nl = stdoutRemainder.indexOf('\n');
        while (nl !== -1) {
          const line = stdoutRemainder.slice(0, nl);
          stdoutRemainder = stdoutRemainder.slice(nl + 1);
          processLine(line);
          nl = stdoutRemainder.indexOf('\n');
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderrBuf.length < 2000) stderrBuf += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        reject(new Error(`Codex CLI failed to launch: ${sanitizeSecretError(err.message)}`));
      });

      child.on('close', (code) => {
        if (stdoutRemainder.trim()) {
          processLine(stdoutRemainder);
          stdoutRemainder = '';
        }
        if (aborted) {
          reject(new Error('Request aborted.'));
          return;
        }
        if (timedOut) {
          reject(new Error(`Codex CLI timed out after ${Math.round(timeoutMs / 1000)}s.`));
          return;
        }
        if (code !== 0) {
          const cleanStderr = stderrBuf.trim() ? sanitizeSecretError(stderrBuf.trim()) : '';
          reject(
            new Error(turnError || cleanStderr || `Codex CLI exited with status ${code}.`)
          );
          return;
        }
        resolve();
      });
    });

    const finalPhase = [...agentMessages].reverse().find((m) => m.phase === 'final_answer');
    const finalText = finalPhase?.text ?? agentMessages[agentMessages.length - 1]?.text ?? '';
    if (!finalText.trim()) {
      throw new Error(turnError || 'Codex CLI returned an empty response.');
    }
    callbacks?.onText?.(finalText);
    return { text: finalText, thinkingText, sources, model };
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    terminateChild();
    if (killTimer) clearTimeout(killTimer);
    options.signal?.removeEventListener('abort', onAbort);
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function combineAbortSignals(
  timeoutMs: number,
  external?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`)),
    timeoutMs
  );
  timer.unref?.();
  const onExternal = () => controller.abort(external?.reason ?? new Error('Request aborted.'));
  if (external) {
    if (external.aborted) {
      onExternal();
    } else {
      external.addEventListener('abort', onExternal, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onExternal);
    },
  };
}

export async function runAsiOne(
  options: LlmCallOptions,
  callbacks?: LlmStreamCallbacks,
  opts?: { stream?: boolean; responseFormatJson?: boolean }
): Promise<{ text: string; thinkingText: string; sources: SearchSourceItem[]; model: string }> {
  const cfg = loadAsiOneConfig();
  if (!cfg) {
    throw new Error('ASI:One API key not found in OpenCode config (~/.config/opencode/opencode.json).');
  }
  const wantStream = Boolean(opts?.stream);
  const timeoutMs = options.timeoutMs ?? (options.task === 'segment' ? 65_000 : 45_000);
  const { signal, cleanup } = combineAbortSignals(timeoutMs, options.signal);

  try {
    const body = buildAsiOneRequestBody({
      model: cfg.model,
      systemInstruction: options.systemInstruction,
      prompt: options.prompt,
      images: options.images,
      reasoningLevel: options.reasoningLevel ?? 'low',
      enableSearch: options.enableSearch,
      stream: wantStream,
      maxTokens: options.maxTokens ?? (options.task === 'segment' ? 4096 : 2048),
      responseFormatJson: opts?.responseFormatJson,
    });

    const res = await fetch(`${cfg.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `ASI1 Ultra HTTP ${res.status}: ${sanitizeSecretError(errText, cfg.apiKey)}`
      );
    }

    const sources: SearchSourceItem[] = [];
    const seenUrls = new Set<string>();
    let fullText = '';
    let thinkingText = '';

    if (wantStream) {
      if (!res.body) {
        throw new Error('ASI1 Ultra returned an empty stream body.');
      }
      if (options.enableSearch) {
        callbacks?.onSearch?.('searching', 'ASI1 Ultra web search');
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleBlock = (rawBlock: string) => {
        for (const line of rawBlock.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          let chunk: Record<string, unknown>;
          try {
            chunk = JSON.parse(dataStr) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (chunk.error && typeof chunk.error === 'object') {
            const msg = String((chunk.error as { message?: unknown }).message ?? 'Stream error');
            throw new Error(`ASI1 Ultra stream error: ${sanitizeSecretError(msg, cfg.apiKey)}`);
          }
          if (chunk.citations) {
            collectHttpSources(chunk.citations, sources, seenUrls);
          }
          const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
          const first = choices[0] as Record<string, unknown> | undefined;
          const delta = first?.delta as Record<string, unknown> | undefined;
          if (!delta) continue;
          if (delta.annotations) {
            collectHttpSources(delta.annotations, sources, seenUrls);
          }
          if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
            thinkingText += delta.reasoning_content;
            callbacks?.onThought?.(delta.reasoning_content);
          }
          if (typeof delta.content === 'string' && delta.content) {
            fullText += delta.content;
            callbacks?.onText?.(delta.content);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sepMatch = /\r?\n\r?\n/.exec(buffer);
        while (sepMatch !== null) {
          handleBlock(buffer.slice(0, sepMatch.index));
          buffer = buffer.slice(sepMatch.index + sepMatch[0].length);
          sepMatch = /\r?\n\r?\n/.exec(buffer);
        }
      }
      if (buffer.trim()) handleBlock(buffer);
      if (options.enableSearch) {
        if (sources.length > 0) {
          callbacks?.onSearch?.('done', undefined, sources);
        } else {
          callbacks?.onSearch?.('unavailable', 'No live citations returned by ASI1 Ultra.');
        }
      }
    } else {
      const json = (await res.json()) as Record<string, unknown>;
      if (json.citations) collectHttpSources(json.citations, sources, seenUrls);
      const choices = Array.isArray(json.choices) ? json.choices : [];
      const first = choices[0] as Record<string, unknown> | undefined;
      const msg = first?.message as Record<string, unknown> | undefined;
      if (msg?.annotations) collectHttpSources(msg.annotations, sources, seenUrls);
      if (typeof msg?.reasoning_content === 'string') thinkingText = msg.reasoning_content;
      if (typeof msg?.content === 'string') fullText = msg.content;
      if (fullText) callbacks?.onText?.(fullText);
    }

    if (!fullText.trim()) {
      throw new Error('ASI1 Ultra returned an empty response.');
    }

    return { text: fullText, thinkingText, sources, model: cfg.model };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    throw new Error(sanitizeSecretError(raw, cfg.apiKey));
  } finally {
    cleanup();
  }
}

export async function runWithProviderFallback(params: {
  options: LlmCallOptions;
  callbacks?: LlmStreamCallbacks;
  stream?: boolean;
  responseFormatJson?: boolean;
  geminiRunner?: (
    callbacks?: LlmStreamCallbacks
  ) => Promise<{ text: string; thinkingText: string; sources: SearchSourceItem[]; model: string }>;
  // Optional overrides for clean unit testing
  runners?: Partial<
    Record<
      ResolvedLlmProvider,
      (
        options: LlmCallOptions,
        callbacks?: LlmStreamCallbacks
      ) => Promise<{ text: string; thinkingText: string; sources: SearchSourceItem[]; model: string }>
    >
  >;
}): Promise<LlmTextResult> {
  const chain = resolveProviderChain({
    preference: params.options.preference,
    task: params.options.task,
    hasSearch: params.options.enableSearch,
  });

  const attemptedProviders: ProviderAttempt[] = [];
  let lastError = 'No LLM provider is available.';

  for (let idx = 0; idx < chain.length; idx += 1) {
    const provider = chain[idx];
    if (params.options.signal?.aborted) {
      throw new Error('Request aborted.');
    }

    let emittedAnyText = false;
    const wrappedCallbacks: LlmStreamCallbacks | undefined = params.callbacks
      ? {
          onThought: (delta) => params.callbacks?.onThought?.(delta),
          onSearch: (status, detail, sources) => params.callbacks?.onSearch?.(status, detail, sources),
          onText: (delta) => {
            if (delta) emittedAnyText = true;
            params.callbacks?.onText?.(delta);
          },
        }
      : undefined;

    const customRunner = params.runners?.[provider];

    try {
      let out: { text: string; thinkingText: string; sources: SearchSourceItem[]; model: string };
      if (customRunner) {
        out = await customRunner(params.options, wrappedCallbacks);
      } else if (provider === 'codex') {
        if (!isCodexBinaryAvailable()) {
          throw new Error('Codex CLI binary not found on PATH.');
        }
        out = await runCodexExec(params.options, wrappedCallbacks);
      } else if (provider === 'asi-ultra') {
        out = await runAsiOne(params.options, wrappedCallbacks, {
          stream: params.stream,
          responseFormatJson: params.responseFormatJson,
        });
      } else {
        if (!params.geminiRunner || !isGeminiKeyConfigured()) {
          throw new Error('Gemini fallback is unavailable (GEMINI_API_KEY not configured).');
        }
        out = await params.geminiRunner(wrappedCallbacks);
      }

      attemptedProviders.push({ provider, model: out.model, ok: true });
      return {
        text: out.text,
        thinkingText: out.thinkingText,
        sources: out.sources,
        provider,
        model: out.model,
        fallbackUsed: idx > 0,
        attemptedProviders,
      };
    } catch (err) {
      const msg = sanitizeSecretError(err instanceof Error ? err.message : String(err));
      lastError = msg;
      const modelName =
        provider === 'codex'
          ? getCodexModel()
          : provider === 'asi-ultra'
          ? loadAsiOneConfig()?.model ?? DEFAULT_ASI_MODEL
          : 'gemini';
      attemptedProviders.push({ provider, model: modelName, ok: false, error: msg });

      // Never splice a second provider's answer onto a half-streamed text response,
      // and never retry if the caller cancelled the request.
      if (params.options.signal?.aborted || emittedAnyText) {
        throw new Error(msg);
      }

      if (idx < chain.length - 1) {
        const nextProvider = chain[idx + 1];
        params.callbacks?.onThought?.(
          `[${provider} unavailable: ${msg} — trying ${nextProvider}]\n`
        );
      }
    }
  }

  throw new Error(`All LLM providers failed (${attemptedProviders.map((a) => `${a.provider}: ${a.error}`).join(' | ') || lastError})`);
}

/**
 * Strict JSON Schema wrapper required by `codex exec --output-schema` for segmentation.
 * Root must be `type: "object"` with `additionalProperties: false` and all properties required.
 */
export const CODEX_SEGMENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          groupName: { type: 'string' },
          category: {
            type: 'string',
            enum: ['subject', 'body', 'clothing', 'prop', 'background', 'object'],
          },
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          polygon: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                x: { type: 'number' },
                y: { type: 'number' },
              },
              required: ['x', 'y'],
              additionalProperties: false,
            },
          },
          dominantColor: { type: 'string' },
          protected: { type: 'boolean' },
          confidence: { type: 'number' },
        },
        required: [
          'name',
          'groupName',
          'category',
          'x',
          'y',
          'w',
          'h',
          'polygon',
          'dominantColor',
          'protected',
          'confidence',
        ],
        additionalProperties: false,
      },
    },
  },
  required: ['segments'],
  additionalProperties: false,
};

export const CODEX_DECOMPOSE_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    requirements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          strategy: {
            type: 'string',
            enum: ['manual_surgical', 'generate_layer_artifact', 'segment_inpaint', 'global_edit'],
          },
          targetSegment: { type: 'string' },
          artifactPrompt: { type: 'string' },
        },
        required: ['id', 'label', 'strategy', 'targetSegment', 'artifactPrompt'],
        additionalProperties: false,
      },
    },
  },
  required: ['requirements'],
  additionalProperties: false,
};

export const CODEX_AGENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    rationale: { type: 'string' },
    toolCalls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          toolName: { type: 'string' },
          tier: { type: 'string', enum: ['manual', 'segment_gen', 'full_gen'] },
          argsJson: { type: 'string' },
        },
        required: ['toolName', 'tier', 'argsJson'],
        additionalProperties: false,
      },
    },
  },
  required: ['rationale', 'toolCalls'],
  additionalProperties: false,
};

export const CODEX_SCENE_LAYERS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    backgroundDescription: { type: 'string' },
    layers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          keyColor: { type: 'string', enum: ['green', 'magenta'] },
          occludedBy: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['name', 'description', 'keyColor', 'occludedBy'],
        additionalProperties: false,
      },
    },
  },
  required: ['backgroundDescription', 'layers'],
  additionalProperties: false,
};

export const WORLD_MODEL_PLAN_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    settingName: { type: 'string' },
    architecture: { type: 'string' },
    lightingLock: { type: 'string' },
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          role: { type: 'string', enum: ['character', 'prop', 'environment'] },
          identityNotes: { type: 'string' },
          poseOrState: { type: 'string' },
          worldPosition: { type: 'string' },
        },
        required: ['name', 'role', 'identityNotes', 'poseOrState', 'worldPosition'],
        additionalProperties: false,
      },
    },
    contractRules: {
      type: 'array',
      items: { type: 'string' },
    },
    establishingPrompt: { type: 'string' },
    shots: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          cameraPlacement: { type: 'string' },
          prompt: { type: 'string' },
        },
        required: ['label', 'cameraPlacement', 'prompt'],
        additionalProperties: false,
      },
    },
  },
  required: [
    'settingName',
    'architecture',
    'lightingLock',
    'entities',
    'contractRules',
    'establishingPrompt',
    'shots',
  ],
  additionalProperties: false,
};
