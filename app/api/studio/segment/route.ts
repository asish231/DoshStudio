/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import {
  normalizeLlmProviderPreference,
  resolveProviderChain,
  type LlmProviderPreference,
  type ResolvedLlmProvider,
} from '@/lib/llm-providers';
import {
  CODEX_SEGMENT_OUTPUT_SCHEMA,
  extractJsonBlock,
  getProviderAvailability,
  isCodexBinaryAvailable,
  runAsiOne,
  runCodexExec,
  sanitizeSecretError,
} from '@/lib/server-llm';
import {
  buildFallbackContour,
  clamp01,
  computePolygonBounds,
  groupRepeatedSegments,
  isSegmentationResultInsufficient,
  sanitizePolygon,
  sortSegmentsForOverlay,
} from '@/lib/segmentation';
import type { StudioSegment } from '@/lib/types';

export const runtime = 'nodejs';

interface RawSegmentItem {
  name: string;
  groupName?: string;
  category: 'subject' | 'body' | 'clothing' | 'prop' | 'background' | 'object';
  x: number;
  y: number;
  w: number;
  h: number;
  polygon?: Array<{ x: number; y: number }>;
  dominantColor?: string;
  protected: boolean;
  confidence?: number;
}

const SEGMENT_SCHEMA = {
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
        },
      },
      dominantColor: { type: 'string' },
      protected: { type: 'boolean' },
      confidence: { type: 'number' },
    },
    required: ['name', 'category', 'x', 'y', 'w', 'h', 'polygon', 'protected'],
  },
} as const;

function parseSegmentArray(rawText: string): RawSegmentItem[] {
  const candidate = extractJsonBlock(rawText);
  if (!candidate) return [];

  // Handle direct JSON array or object wrapper `{ segments: [...] }`
  try {
    const direct = JSON.parse(candidate) as unknown;
    if (Array.isArray(direct)) return direct as RawSegmentItem[];
    if (
      direct &&
      typeof direct === 'object' &&
      'segments' in direct &&
      Array.isArray((direct as { segments: unknown }).segments)
    ) {
      return (direct as { segments: RawSegmentItem[] }).segments;
    }
  } catch {
    // Fall through to bracket slicing for partially fenced output
  }

  const arrStart = candidate.indexOf('[');
  const arrEnd = candidate.lastIndexOf(']');
  if (arrStart === -1 || arrEnd <= arrStart) return [];
  try {
    const sliced = JSON.parse(candidate.slice(arrStart, arrEnd + 1)) as unknown;
    return Array.isArray(sliced) ? (sliced as RawSegmentItem[]) : [];
  } catch {
    return [];
  }
}

function normalizeItems(items: RawSegmentItem[]): {
  segments: StudioSegment[];
  fallbackPolygonCount: number;
} {
  // Detect providers (e.g. Gemini Flash fallback) that occasionally emit 0–1000 coords.
  let maxCoord = 0;
  for (const s of items) {
    if (Number.isFinite(s?.x)) maxCoord = Math.max(maxCoord, Number(s.x));
    if (Number.isFinite(s?.y)) maxCoord = Math.max(maxCoord, Number(s.y));
    if (Number.isFinite(s?.w)) maxCoord = Math.max(maxCoord, Number(s.w));
    if (Number.isFinite(s?.h)) maxCoord = Math.max(maxCoord, Number(s.h));
    if (Array.isArray(s?.polygon)) {
      for (const pt of s.polygon) {
        if (pt && Number.isFinite(pt.x)) maxCoord = Math.max(maxCoord, Number(pt.x));
        if (pt && Number.isFinite(pt.y)) maxCoord = Math.max(maxCoord, Number(pt.y));
      }
    }
  }
  const coordScale = maxCoord > 2 && maxCoord <= 1000 ? 1000 : 1;

  let fallbackPolygonCount = 0;
  const flatSegments: Array<StudioSegment & { groupName?: string }> = items
    .filter((s) => typeof s?.name === 'string' && s.name.trim().length > 0)
    .slice(0, 16)
    .map((s, idx) => {
      const scaledPoly = Array.isArray(s.polygon)
        ? s.polygon.map((pt) => ({ x: Number(pt.x) / coordScale, y: Number(pt.y) / coordScale }))
        : undefined;
      const fallbackBox = {
        x: clamp01(Number(s.x) / coordScale),
        y: clamp01(Number(s.y) / coordScale),
        w: Math.max(0.03, Math.min(1, Number(s.w) / coordScale || 0.1)),
        h: Math.max(0.03, Math.min(1, Number(s.h) / coordScale || 0.1)),
      };
      const sanitized = sanitizePolygon(scaledPoly);
      if (!sanitized) fallbackPolygonCount += 1;
      const poly = sanitized ?? buildFallbackContour(fallbackBox, 16);
      const bbox = computePolygonBounds(poly);
      const lowerName = s.name.trim().toLowerCase();

      return {
        id: `seg_ai_${Date.now()}_${idx}`,
        name: s.name.trim().slice(0, 42),
        groupName:
          typeof s.groupName === 'string' && s.groupName.trim()
            ? s.groupName.trim().slice(0, 42)
            : undefined,
        category: s.category ?? 'object',
        bbox,
        polygon: poly,
        dominantColor:
          typeof s.dominantColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.dominantColor)
            ? s.dominantColor
            : undefined,
        protected: Boolean(s.protected),
        locked: s.category === 'body' && lowerName.includes('face'),
        visible: true,
        selected: false,
        confidence:
          typeof s.confidence === 'number'
            ? Math.max(0.5, Math.min(1, s.confidence))
            : 0.92,
      };
    })
    .filter((seg) => seg.bbox.w >= 0.025 && seg.bbox.h >= 0.025);

  const grouped = groupRepeatedSegments(flatSegments);
  return {
    segments: sortSegmentsForOverlay(grouped),
    fallbackPolygonCount,
  };
}

function buildSegmentPrompt(isRetry?: boolean, promptOnlyJson?: boolean): string {
  return [
    isRetry
      ? 'IMPORTANT: Your previous attempt returned only a single background region. Do NOT return only the background! Separately detect EVERY visible foreground object, body part, clothing piece, hair, face, prop, plant, furniture item, and studio equipment.'
      : 'Analyze this image and segment ALL distinct visible parts into 8 to 14 precise object masks.',
    'List foreground elements FIRST (examples: "face", "hair", "swimwear top" or "shirt", "swimwear bottom" or "shorts", "body", "potted plant", "plinth block", "draped cloth", "light stand", "sword hilt", "mossy tree trunks") and put the overall "studio background" LAST.',
    'When two or more separate instances are the same kind of object (like multiple tree trunks or clouds), give them the SAME name and set groupName to that shared plural name so they can be grouped hierarchically.',
    'CRITICAL: For every part, return a tight ordered polygon array of 8 to 16 normalized {x, y} points (values between 0 and 1) tracing the EXACT outer silhouette contour of that object or part — NOT a square, NOT a rectangle, and NOT a generic oval!',
    'Include approximate normalized x, y, w, h, a hex dominantColor, protected: true for faces and primary subject identity, and confidence.',
    promptOnlyJson
      ? 'Reply ONLY with a raw valid JSON array (no markdown fences, no commentary). Each object must have: {"name":string,"groupName":string,"category":"subject"|"body"|"clothing"|"prop"|"background"|"object","x":number,"y":number,"w":number,"h":number,"polygon":[{"x":number,"y":number}],"dominantColor":"#RRGGBB","protected":boolean,"confidence":number}.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

async function runGeminiVisionSegmentation(params: {
  model: 'gemini-helium' | 'gemini-3.5-flash-lite';
  mimeType: string;
  base64: string;
  isRetry?: boolean;
  timeoutMs?: number;
}) {
  const { model, mimeType, base64, isRetry, timeoutMs = 15_000 } = params;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const interaction = await Promise.race([
    ai.interactions.create({
      model,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64,
        },
        {
          type: 'text',
          text: buildSegmentPrompt(isRetry, false),
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SEGMENT_SCHEMA,
      },
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${model} timed out after ${Math.round(timeoutMs / 1000)}s.`)),
        timeoutMs
      );
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });

  const rawItems = parseSegmentArray(interaction.output_text ?? '[]');
  return normalizeItems(rawItems);
}

export async function POST(req: NextRequest) {
  let body: {
    imageDataUrl?: string;
    llmProvider?: LlmProviderPreference;
  };
  try {
    body = (await req.json()) as {
      imageDataUrl?: string;
      llmProvider?: LlmProviderPreference;
    };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
    const parsed = parseDataUrl(body.imageDataUrl ?? '');
    if (!parsed) {
      return NextResponse.json(
        { error: 'Please provide a valid base64 PNG, JPEG, or WebP image data URL.' },
        { status: 400 }
      );
    }

    const avail = getProviderAvailability();
    if (!avail.codex.available && !avail['asi-ultra'].available && !avail.gemini.available) {
      return NextResponse.json(
        {
          error:
            'No LLM provider is available. Install Codex CLI, configure asi-one in ~/.config/opencode/opencode.json, or set GEMINI_API_KEY as fallback.',
        },
        { status: 503 }
      );
    }

    const chain = resolveProviderChain({
      preference: normalizeLlmProviderPreference(body.llmProvider),
      task: 'segment',
    });

    let bestResult: { segments: StudioSegment[]; fallbackPolygonCount: number } = {
      segments: [],
      fallbackPolygonCount: 0,
    };
    let bestProvider: ResolvedLlmProvider | null = null;
    let bestModel = '';
    const errors: string[] = [];

    for (let idx = 0; idx < chain.length; idx += 1) {
      if (req.signal.aborted) {
        return NextResponse.json({ error: 'Segmentation cancelled.' }, { status: 499 });
      }
      const provider = chain[idx];
      try {
        let candidate: { segments: StudioSegment[]; fallbackPolygonCount: number } | null = null;
        let candidateModel = '';

        if (provider === 'codex') {
          if (!isCodexBinaryAvailable()) {
            throw new Error('Codex CLI binary not found on PATH.');
          }
          const pass1 = await runCodexExec({
            task: 'segment',
            prompt: buildSegmentPrompt(false, false),
            images: [parsed],
            reasoningLevel: 'low',
            outputSchema: CODEX_SEGMENT_OUTPUT_SCHEMA,
            timeoutMs: 60_000,
            signal: req.signal,
          });
          candidate = normalizeItems(parseSegmentArray(pass1.text));
          candidateModel = pass1.model;

          if (isSegmentationResultInsufficient(candidate.segments)) {
            const pass2 = await runCodexExec({
              task: 'segment',
              prompt: buildSegmentPrompt(true, false),
              images: [parsed],
              reasoningLevel: 'low',
              outputSchema: CODEX_SEGMENT_OUTPUT_SCHEMA,
              timeoutMs: 60_000,
              signal: req.signal,
            });
            const retryParsed = normalizeItems(parseSegmentArray(pass2.text));
            if (retryParsed.segments.length >= candidate.segments.length) {
              candidate = retryParsed;
              candidateModel = pass2.model;
            }
          }
        } else if (provider === 'asi-ultra') {
          // CRITICAL: Never send `response_format` with images on ASI:One — prompt-only JSON only.
          const pass1 = await runAsiOne(
            {
              task: 'segment',
              prompt: buildSegmentPrompt(false, true),
              images: [parsed],
              reasoningLevel: 'low',
              maxTokens: 4096,
              timeoutMs: 65_000,
              signal: req.signal,
            },
            undefined,
            { stream: false, responseFormatJson: false }
          );
          candidate = normalizeItems(parseSegmentArray(pass1.text));
          candidateModel = pass1.model;
        } else {
          if (!isGeminiKeyConfigured()) {
            throw new Error('GEMINI_API_KEY is not configured.');
          }
          // Last-resort Gemini passes: try helium with a bounded timeout, falling back
          // promptly to fast gemini-3.5-flash-lite if helium hangs or returns too few parts.
          candidate = { segments: [], fallbackPolygonCount: 0 };
          candidateModel = 'gemini-helium';
          try {
            candidate = await runGeminiVisionSegmentation({
              model: 'gemini-helium',
              mimeType: parsed.mimeType,
              base64: parsed.base64,
              isRetry: false,
              timeoutMs: 12_000,
            });
            if (isSegmentationResultInsufficient(candidate.segments)) {
              const retryResult = await runGeminiVisionSegmentation({
                model: 'gemini-helium',
                mimeType: parsed.mimeType,
                base64: parsed.base64,
                isRetry: true,
                timeoutMs: 12_000,
              });
              if (retryResult.segments.length >= candidate.segments.length) {
                candidate = retryResult;
              }
            }
          } catch {
            // Fall through to fast gemini-3.5-flash-lite below
          }
          if (isSegmentationResultInsufficient(candidate.segments)) {
            const liteResult = await runGeminiVisionSegmentation({
              model: 'gemini-3.5-flash-lite',
              mimeType: parsed.mimeType,
              base64: parsed.base64,
              isRetry: true,
              timeoutMs: 25_000,
            });
            if (liteResult.segments.length > candidate.segments.length) {
              candidate = liteResult;
              candidateModel = 'gemini-3.5-flash-lite';
            }
          }
        }

        if (candidate && candidate.segments.length > bestResult.segments.length) {
          bestResult = candidate;
          bestProvider = provider;
          bestModel = candidateModel;
        }

        if (candidate && !isSegmentationResultInsufficient(candidate.segments)) {
          return NextResponse.json({
            segments: candidate.segments,
            provider,
            model: candidateModel,
            fallbackUsed: idx > 0,
            fallbackPolygonCount: candidate.fallbackPolygonCount,
          });
        }
        errors.push(`${provider}: insufficient segments (${candidate?.segments.length ?? 0})`);
      } catch (err) {
        if (req.signal.aborted) {
          return NextResponse.json({ error: 'Segmentation cancelled.' }, { status: 499 });
        }
        errors.push(`${provider}: ${sanitizeSecretError(err instanceof Error ? err.message : String(err))}`);
      }
    }

    if (bestResult.segments.length > 0 && bestProvider) {
      return NextResponse.json({
        segments: bestResult.segments,
        provider: bestProvider,
        model: bestModel,
        fallbackUsed: bestProvider !== chain[0],
        fallbackPolygonCount: bestResult.fallbackPolygonCount,
      });
    }

    return NextResponse.json(
      {
        error: `Could not detect individual object parts in this image (${errors.join(' | ')}). Click Scan to retry or use the Lasso tool.`,
      },
      { status: 422 }
    );
  } catch (err) {
    const message = sanitizeSecretError(
      err instanceof Error ? err.message : 'Segmentation request failed.'
    );
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
