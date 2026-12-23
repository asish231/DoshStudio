/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Unified Server-Side Image Generation & Edit Provider Adapter:
 * Supports swappable backends returning data URLs (or HTTPS URLs):
 * 1. `fal-ai`: fal.run proxy (google/nano-banana-2.1*, openai/gpt-image-2*, fal-ai/flux/*)
 * 2. `fai-gensdk`: Fotographer AI endpoint (`FAI_API_KEY`)
 * 3. `codex-cli`: Local Codex CLI native `image_generation` tool (`codex exec`)
 * 4. `agy-cli`: Local AGY CLI image generator (`agy --output-format stream-json`)
 *
 * Keeps CLI invocations bounded (max 2 concurrent spawns), cleans up temp dirs,
 * validates output file paths against strict allowed roots, and redacts secrets.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getFalKey, isFaiKeyConfigured, isFalKeyConfigured, parseDataUrl } from './gemini';
import type { ImageGenAvailability } from './llm-providers';
import { buildFalRequestPayload, type StudioModelId } from './models';
import { isCodexBinaryAvailable, sanitizeSecretError } from './server-llm';
import type { AspectRatio, QualityPreset } from './types';

export type ResolvedImageProvider = 'fal-ai' | 'fai-gensdk' | 'codex-cli' | 'agy-cli';

export interface ImageGenerationRequest {
  prompt: string;
  model: StudioModelId;
  mode: 'text_to_image' | 'image_edit';
  aspectRatio?: AspectRatio;
  qualityPreset?: QualityPreset | string;
  sourceImageUrl?: string;
  referenceImageUrls?: string[];
  returnDataUrl?: boolean;
  allowFallback?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ImageProviderAttempt {
  provider: ResolvedImageProvider;
  model: string;
  ok: boolean;
  error?: string;
}

export interface ImageGenerationResult {
  imageUrl: string;
  provider: ResolvedImageProvider;
  model: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  attemptedProviders: ImageProviderAttempt[];
}

const DEFAULT_CODEX_TIMEOUT_MS = 150_000;
const DEFAULT_AGY_TIMEOUT_MS = 180_000;
const MAX_CLI_CONCURRENCY = 2;

const ALLOWED_EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

// Simple in-process concurrency gate so parallel World Model requests don't overwhelm local CLIs
let activeCliCount = 0;
const cliWaiters: Array<() => void> = [];

async function withCliSlot<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new Error('Image generation cancelled.');
  if (activeCliCount >= MAX_CLI_CONCURRENCY) {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = cliWaiters.indexOf(wake);
        if (idx !== -1) cliWaiters.splice(idx, 1);
        reject(new Error('Image generation cancelled while waiting for local CLI slot.'));
      };
      const wake = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      cliWaiters.push(wake);
    });
  }
  activeCliCount += 1;
  try {
    return await fn();
  } finally {
    activeCliCount = Math.max(0, activeCliCount - 1);
    const next = cliWaiters.shift();
    if (next) next();
  }
}

function resolveBinary(name: string, fallbacks: string[]): string | null {
  const pathDirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of [...pathDirs, ...fallbacks]) {
    const candidate = path.join(dir, name);
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      }
    } catch {
      // Keep scanning
    }
  }
  return null;
}

export function getAgyBinaryPath(): string | null {
  return resolveBinary('agy', [
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]);
}

export function getCodexBinaryPath(): string | null {
  return resolveBinary('codex', [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(os.homedir(), '.local', 'bin'),
  ]);
}

export function isAgyImageAvailable(): boolean {
  return Boolean(getAgyBinaryPath());
}

export function getImageProviderAvailability(): ImageGenAvailability {
  const fal = isFalKeyConfigured();
  const fai = isFaiKeyConfigured();
  const codex = isCodexBinaryAvailable();
  const agy = isAgyImageAvailable();
  const activeBackend: ImageGenAvailability['activeBackend'] = fal
    ? 'fal-ai'
    : fai
    ? 'fai-gensdk'
    : codex
    ? 'codex-cli'
    : agy
    ? 'agy-cli'
    : 'none';
  return { fal, fai, codex, agy, activeBackend };
}

export function buildCodexImageArgs(params: {
  workDir: string;
  inputFiles: string[];
  prompt: string;
}): string[] {
  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox',
    'workspace-write',
    '-C',
    params.workDir,
  ];
  for (const file of params.inputFiles) {
    args.push('-i', file);
  }
  args.push('--', params.prompt);
  return args;
}

export function buildAgyImageArgs(params: {
  workDir: string;
  timeoutSec: number;
  prompt: string;
}): string[] {
  return [
    '--output-format',
    'stream-json',
    '--mode',
    'auto',
    '--print-timeout',
    `${params.timeoutSec}s`,
    '--add-dir',
    params.workDir,
    // Must attach prompt with `=` so agy doesn't swallow the next flag as prompt text.
    `-p=${params.prompt}`,
  ];
}

export function isPathInsideRoots(filePath: string, roots: string[]): boolean {
  const resolved = path.resolve(filePath);
  return roots.some((root) => {
    const absRoot = path.resolve(root);
    return resolved === absRoot || resolved.startsWith(`${absRoot}${path.sep}`);
  });
}

function extractImagePathsFromText(text: string): string[] {
  const matches = text.match(/\/[^\s"'`<>|]+\.(?:png|jpg|jpeg|webp)/gi) ?? [];
  return Array.from(new Set(matches.map((m) => m.replace(/[),.;:]+$/, ''))));
}

export function extractCodexImageResult(jsonl: string): {
  threadId: string | null;
  candidatePaths: string[];
} {
  let threadId: string | null = null;
  const candidatePaths: string[] = [];
  for (const line of jsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const evt = JSON.parse(trimmed) as {
        type?: string;
        thread_id?: string;
        item?: { type?: string; text?: string; command?: string };
      };
      if (evt.type === 'thread.started' && typeof evt.thread_id === 'string') {
        threadId = evt.thread_id;
      }
      if (evt.type === 'item.completed' && evt.item?.text) {
        candidatePaths.push(...extractImagePathsFromText(evt.item.text));
      }
    } catch {
      // Ignore malformed lines
    }
  }
  return { threadId, candidatePaths };
}

export function extractAgyImageResult(jsonl: string): {
  conversationId: string | null;
  candidatePaths: string[];
  error?: string;
} {
  let conversationId: string | null = null;
  const candidatePaths: string[] = [];
  let responseText = '';
  let error: string | undefined;
  for (const line of jsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const evt = JSON.parse(trimmed) as {
        event?: string;
        step_update?: {
          conversation_id?: string;
          tool_name?: string;
          tool_info?: { parameters?: { Path?: string } };
        };
        result?: {
          conversation_id?: string;
          status?: string;
          response?: string;
          error?: string;
        };
      };
      if (evt.step_update?.conversation_id) {
        conversationId = evt.step_update.conversation_id;
      }
      const toolPath = evt.step_update?.tool_info?.parameters?.Path;
      if (typeof toolPath === 'string' && /\.(?:png|jpg|jpeg|webp)$/i.test(toolPath)) {
        candidatePaths.push(toolPath);
      }
      if (evt.event === 'result' && evt.result) {
        if (evt.result.conversation_id) conversationId = evt.result.conversation_id;
        if (typeof evt.result.response === 'string') responseText = evt.result.response;
        if (evt.result.status && evt.result.status !== 'SUCCESS') {
          error = evt.result.error || `AGY status: ${evt.result.status}`;
        }
      }
    } catch {
      // Ignore non-JSON lines
    }
  }
  if (responseText) {
    candidatePaths.unshift(...extractImagePathsFromText(responseText));
  }
  return { conversationId, candidatePaths: Array.from(new Set(candidatePaths)), error };
}

async function fileToDataUrl(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  const mime = ALLOWED_EXT_TO_MIME[ext] ?? 'image/png';
  const buf = await fsp.readFile(filePath);
  if (buf.byteLength === 0) throw new Error(`Generated image file is empty: ${path.basename(filePath)}`);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function findNewestImageInDir(dir: string): Promise<string | null> {
  try {
    const entries = await fsp.readdir(dir);
    let bestPath: string | null = null;
    let bestMtime = -1;
    for (const entry of entries) {
      const ext = path.extname(entry).toLowerCase();
      if (!ALLOWED_EXT_TO_MIME[ext]) continue;
      const full = path.join(dir, entry);
      const stat = await fsp.stat(full);
      if (stat.isFile() && stat.size > 0 && stat.mtimeMs > bestMtime) {
        bestMtime = stat.mtimeMs;
        bestPath = full;
      }
    }
    return bestPath;
  } catch {
    return null;
  }
}

async function writeInputImages(workDir: string, urls: string[]): Promise<string[]> {
  const written: string[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (!url) continue;
    const parsed = parseDataUrl(url);
    if (parsed) {
      const ext = MIME_TO_EXT[parsed.mimeType] ?? '.png';
      const target = path.join(workDir, i === 0 ? `source${ext}` : `ref_${i}${ext}`);
      await fsp.writeFile(target, Buffer.from(parsed.base64, 'base64'));
      written.push(target);
      continue;
    }
    if (/^https:\/\//i.test(url)) {
      const res = await fetch(url, { redirect: 'error' });
      if (!res.ok) continue;
      const ct = (res.headers.get('content-type') ?? 'image/png').split(';')[0].trim().toLowerCase();
      const ext = MIME_TO_EXT[ct] ?? '.png';
      const target = path.join(workDir, i === 0 ? `source${ext}` : `ref_${i}${ext}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > 0 && buf.byteLength <= 15 * 1024 * 1024) {
        await fsp.writeFile(target, buf);
        written.push(target);
      }
    }
  }
  return written;
}

function spawnCapture(
  binary: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Image generation cancelled.'));
      return;
    }
    const child = spawn(binary, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      reject(new Error(`CLI image generation timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGTERM');
      reject(new Error('Image generation cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ stdout, stderr, code });
    });
  });
}

async function runCodexImageGen(req: ImageGenerationRequest): Promise<string> {
  const binary = getCodexBinaryPath();
  if (!binary) throw new Error('Codex CLI is not installed or not executable.');

  return withCliSlot(async () => {
    const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dodo-codex-img-'));
    try {
      const inputs =
        req.mode === 'image_edit'
          ? [req.sourceImageUrl ?? '', ...(req.referenceImageUrls ?? [])].filter(Boolean).slice(0, 4)
          : [];
      const inputFiles = await writeInputImages(workDir, inputs);
      const outputTarget = path.join(workDir, 'output.png');
      const ratio = req.aspectRatio && req.aspectRatio !== 'custom' ? req.aspectRatio : '1:1';
      const promptLines = [
        req.mode === 'image_edit' && inputFiles.length > 0
          ? `Edit the attached source image according to these instructions (keep identity and exact framing when requested): ${req.prompt}`
          : `Generate an image: ${req.prompt}`,
        `Target aspect ratio: ${ratio}. Quality: ${req.qualityPreset ?? 'high'}.`,
        `Use your image_generation tool, copy the generated PNG to "${outputTarget}", and reply with ONLY the absolute saved file path.`,
      ];
      const args = buildCodexImageArgs({
        workDir,
        inputFiles,
        prompt: promptLines.join(' '),
      });

      const { stdout, stderr, code } = await spawnCapture(
        binary,
        args,
        workDir,
        req.timeoutMs ?? DEFAULT_CODEX_TIMEOUT_MS,
        req.signal
      );
      if (code !== 0 && !fs.existsSync(outputTarget)) {
        throw new Error(sanitizeSecretError(`Codex CLI exited (${code}): ${(stderr || stdout).slice(-240)}`));
      }

      const parsed = extractCodexImageResult(stdout);
      const allowedRoots = [workDir];
      if (parsed.threadId && /^[A-Za-z0-9_-]{8,80}$/.test(parsed.threadId)) {
        allowedRoots.push(path.join(os.homedir(), '.codex', 'generated_images', parsed.threadId));
      }

      let foundPath: string | null = fs.existsSync(outputTarget) ? outputTarget : null;
      if (!foundPath) {
        const inputSet = new Set(inputFiles.map((f) => path.resolve(f)));
        for (const cand of parsed.candidatePaths) {
          const resolved = path.resolve(cand);
          if (
            isPathInsideRoots(resolved, allowedRoots) &&
            !inputSet.has(resolved) &&
            fs.existsSync(resolved)
          ) {
            foundPath = resolved;
            break;
          }
        }
      }
      if (!foundPath && parsed.threadId) {
        foundPath = await findNewestImageInDir(
          path.join(os.homedir(), '.codex', 'generated_images', parsed.threadId)
        );
      }
      if (!foundPath) {
        throw new Error('Codex CLI completed without returning a generated image file.');
      }
      return await fileToDataUrl(foundPath);
    } finally {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }, req.signal);
}

async function runAgyImageGen(req: ImageGenerationRequest): Promise<string> {
  const binary = getAgyBinaryPath();
  if (!binary) throw new Error('AGY CLI is not installed or not executable.');

  return withCliSlot(async () => {
    const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dodo-agy-img-'));
    try {
      const inputs =
        req.mode === 'image_edit'
          ? [req.sourceImageUrl ?? '', ...(req.referenceImageUrls ?? [])].filter(Boolean).slice(0, 4)
          : [];
      const inputFiles = await writeInputImages(workDir, inputs);
      const outputTarget = path.join(workDir, 'output.png');
      const ratio = req.aspectRatio && req.aspectRatio !== 'custom' ? req.aspectRatio : '1:1';
      const promptLines = [
        req.mode === 'image_edit' && inputFiles.length > 0
          ? `Use your image-generator tool to edit the source image at "${inputFiles[0]}"${
              inputFiles.length > 1 ? ` (references: ${inputFiles.slice(1).join(', ')})` : ''
            }: ${req.prompt}`
          : `Use your image-generator tool to generate an image: ${req.prompt}`,
        `Target aspect ratio: ${ratio}. Quality: ${req.qualityPreset ?? 'high'}.`,
        `Save/convert the generated image as PNG to "${outputTarget}" and reply with ONLY that exact absolute path.`,
      ];
      const timeoutMs = req.timeoutMs ?? DEFAULT_AGY_TIMEOUT_MS;
      const args = buildAgyImageArgs({
        workDir,
        timeoutSec: Math.max(60, Math.round(timeoutMs / 1000)),
        prompt: promptLines.join(' '),
      });

      const { stdout, stderr, code } = await spawnCapture(binary, args, workDir, timeoutMs, req.signal);
      const parsed = extractAgyImageResult(stdout);
      if (code !== 0 && !fs.existsSync(outputTarget)) {
        throw new Error(sanitizeSecretError(`AGY CLI exited (${code}): ${(parsed.error || stderr || stdout).slice(-240)}`));
      }

      const allowedRoots = [workDir];
      if (parsed.conversationId && /^[A-Za-z0-9_-]{8,80}$/.test(parsed.conversationId)) {
        allowedRoots.push(path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain', parsed.conversationId));
      }

      let foundPath: string | null = fs.existsSync(outputTarget) ? outputTarget : null;
      if (!foundPath) {
        const inputSet = new Set(inputFiles.map((f) => path.resolve(f)));
        for (const cand of parsed.candidatePaths) {
          const resolved = path.resolve(cand);
          if (
            isPathInsideRoots(resolved, allowedRoots) &&
            !inputSet.has(resolved) &&
            fs.existsSync(resolved)
          ) {
            foundPath = resolved;
            break;
          }
        }
      }
      if (!foundPath && parsed.conversationId) {
        foundPath = await findNewestImageInDir(
          path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain', parsed.conversationId)
        );
      }
      if (!foundPath) {
        throw new Error(parsed.error || 'AGY CLI completed without returning a generated image file.');
      }
      return await fileToDataUrl(foundPath);
    } finally {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }, req.signal);
}

async function runFalImageGen(req: ImageGenerationRequest, falModel: StudioModelId): Promise<string> {
  const key = getFalKey();
  if (!key) throw new Error('FAL_KEY / FAL_API_KEY is not configured.');
  const payload = buildFalRequestPayload({
    model: falModel,
    prompt: req.prompt,
    mode: req.mode,
    aspectRatio: req.aspectRatio ?? '16:9',
    qualityPreset: req.qualityPreset ?? 'high',
    imageUrls:
      req.mode === 'image_edit' && req.sourceImageUrl
        ? [req.sourceImageUrl, ...(req.referenceImageUrls ?? [])]
        : undefined,
  });

  const falRes = await fetch(`https://fal.run/${falModel}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Key ${key}`,
    },
    body: JSON.stringify(payload),
    signal: req.signal,
  });
  if (!falRes.ok) {
    const detail = await falRes.text().catch(() => '');
    throw new Error(sanitizeSecretError(`fal.run HTTP ${falRes.status}: ${detail.slice(0, 220)}`, key));
  }
  const data = (await falRes.json()) as {
    images?: Array<{ url?: string }>;
    image?: { url?: string };
  };
  const imageUrl = data.images?.[0]?.url ?? data.image?.url ?? null;
  if (!imageUrl) {
    throw new Error(`Model "${falModel}" returned no image URL.`);
  }
  if (req.returnDataUrl && /^https:\/\//i.test(imageUrl)) {
    try {
      const host = new URL(imageUrl).hostname.toLowerCase();
      if (host.endsWith('.fal.media') || host === 'fal.media' || host.endsWith('.fal.run')) {
        const imgRes = await fetch(imageUrl, { redirect: 'error', signal: req.signal });
        if (imgRes.ok) {
          const ct = (imgRes.headers.get('content-type') ?? 'image/png').split(';')[0].trim();
          if (/^image\/(png|jpeg|webp)$/i.test(ct)) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            if (buf.byteLength > 0 && buf.byteLength <= 15 * 1024 * 1024) {
              return `data:${ct};base64,${buf.toString('base64')}`;
            }
          }
        }
      }
    } catch {
      // Return original HTTPS URL if server conversion fails
    }
  }
  return imageUrl;
}

async function runFaiImageGen(req: ImageGenerationRequest, model: StudioModelId): Promise<string> {
  const key = (process.env.FAI_API_KEY ?? '').trim();
  if (!key) throw new Error('FAI_API_KEY is not configured.');
  const base = (process.env.FAI_BASE_URL?.trim() || 'https://api.fotographer.ai/v1').replace(/\/+$/, '');
  const faiRes = await fetch(`${base}/images/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      prompt: req.prompt,
      aspect_ratio: req.aspectRatio ?? '16:9',
      quality: req.qualityPreset ?? 'high',
      mode: req.mode,
      ...(req.mode === 'image_edit' && req.sourceImageUrl ? { image_url: req.sourceImageUrl } : {}),
      ...(req.referenceImageUrls && req.referenceImageUrls.length > 0
        ? { reference_urls: req.referenceImageUrls }
        : {}),
    }),
    signal: req.signal,
  });
  if (!faiRes.ok) {
    const detail = await faiRes.text().catch(() => '');
    throw new Error(sanitizeSecretError(`FAI SDK HTTP ${faiRes.status}: ${detail.slice(0, 200)}`, key));
  }
  const data = (await faiRes.json()) as { image_url?: string; image_base64?: string };
  const out = data.image_url ?? (data.image_base64 ? `data:image/png;base64,${data.image_base64}` : null);
  if (!out) throw new Error('FAI SDK returned no image.');
  return out;
}

export function resolveImageProviderOrder(requestedModel: StudioModelId): Array<{
  provider: ResolvedImageProvider;
  model: StudioModelId;
}> {
  const falModel: StudioModelId =
    requestedModel === 'codex/image-gen' || requestedModel === 'agy/nano-banana'
      ? 'google/nano-banana-2.1'
      : requestedModel;
  const order: Array<{ provider: ResolvedImageProvider; model: StudioModelId }> = [];

  if (requestedModel === 'codex/image-gen') {
    order.push({ provider: 'codex-cli', model: 'codex/image-gen' });
    order.push({ provider: 'agy-cli', model: 'agy/nano-banana' });
    if (isFalKeyConfigured()) order.push({ provider: 'fal-ai', model: falModel });
    if (isFaiKeyConfigured()) order.push({ provider: 'fai-gensdk', model: falModel });
  } else if (requestedModel === 'agy/nano-banana') {
    order.push({ provider: 'agy-cli', model: 'agy/nano-banana' });
    order.push({ provider: 'codex-cli', model: 'codex/image-gen' });
    if (isFalKeyConfigured()) order.push({ provider: 'fal-ai', model: falModel });
    if (isFaiKeyConfigured()) order.push({ provider: 'fai-gensdk', model: falModel });
  } else {
    if (isFalKeyConfigured()) order.push({ provider: 'fal-ai', model: requestedModel });
    if (isFaiKeyConfigured()) order.push({ provider: 'fai-gensdk', model: requestedModel });
    if (isCodexBinaryAvailable()) order.push({ provider: 'codex-cli', model: 'codex/image-gen' });
    if (isAgyImageAvailable()) order.push({ provider: 'agy-cli', model: 'agy/nano-banana' });
  }
  return order;
}

export async function runImageWithFallback(req: ImageGenerationRequest): Promise<ImageGenerationResult> {
  const candidates = resolveImageProviderOrder(req.model);
  const attempts: ImageProviderAttempt[] = [];
  if (candidates.length === 0) {
    throw new Error('No image generation provider available (configure FAL_KEY/FAI_API_KEY or install Codex/AGY CLI).');
  }

  for (let i = 0; i < candidates.length; i++) {
    const { provider, model } = candidates[i];
    if (req.signal?.aborted) throw new Error('Image generation cancelled.');
    try {
      const imageUrl =
        provider === 'codex-cli'
          ? await runCodexImageGen({ ...req, model })
          : provider === 'agy-cli'
          ? await runAgyImageGen({ ...req, model })
          : provider === 'fal-ai'
          ? await runFalImageGen(req, model)
          : await runFaiImageGen(req, model);

      attempts.push({ provider, model, ok: true });
      return {
        imageUrl,
        provider,
        model,
        fallbackUsed: i > 0,
        fallbackReason: i > 0 ? attempts[0]?.error : undefined,
        attemptedProviders: attempts,
      };
    } catch (err) {
      const msg = sanitizeSecretError(err instanceof Error ? err.message : String(err));
      attempts.push({ provider, model, ok: false, error: msg });
      if (req.signal?.aborted || req.allowFallback === false) {
        throw new Error(msg);
      }
    }
  }

  throw new Error(
    `All image providers failed: ${attempts.map((a) => `${a.provider} (${a.error ?? 'error'})`).join('; ')}`
  );
}
