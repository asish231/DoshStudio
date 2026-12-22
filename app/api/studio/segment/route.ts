/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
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
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : trimmed;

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
  let fallbackPolygonCount = 0;
  const flatSegments: Array<StudioSegment & { groupName?: string }> = items
    .filter((s) => typeof s?.name === 'string' && s.name.trim().length > 0)
    .slice(0, 16)
    .map((s, idx) => {
      const fallbackBox = {
        x: clamp01(s.x),
        y: clamp01(s.y),
        w: Math.max(0.03, Math.min(1, Number(s.w) || 0.1)),
        h: Math.max(0.03, Math.min(1, Number(s.h) || 0.1)),
      };
      const sanitized = sanitizePolygon(s.polygon);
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

async function runVisionSegmentation(params: {
  model: 'gemini-helium' | 'gemini-3.5-flash-lite';
  mimeType: string;
  base64: string;
  isRetry?: boolean;
}) {
  const { model, mimeType, base64, isRetry } = params;
  const promptText = [
    isRetry
      ? 'IMPORTANT: Your previous attempt returned only a single background region. Do NOT return only the background! Separately detect EVERY visible foreground object, body part, clothing piece, hair, face, prop, plant, furniture item, and studio equipment.'
      : 'Analyze this image and segment ALL distinct visible parts into 8 to 14 precise object masks.',
    'List foreground elements FIRST (examples: "face", "hair", "swimwear top" or "shirt", "swimwear bottom" or "shorts", "body", "potted plant", "plinth block", "draped cloth", "light stand", "sword hilt", "mossy tree trunks") and put the overall "studio background" LAST.',
    'When two or more separate instances are the same kind of object (like multiple tree trunks or clouds), give them the SAME name and set groupName to that shared plural name so they can be grouped hierarchically.',
    'CRITICAL: For every part, return a tight ordered polygon array of 8 to 16 normalized {x, y} points (values between 0 and 1) tracing the EXACT outer silhouette contour of that object or part — NOT a square, NOT a rectangle, and NOT a generic oval!',
    'Include approximate normalized x, y, w, h, a hex dominantColor, protected: true for faces and primary subject identity, and confidence.',
  ].join(' ');

  const interaction = await ai.interactions.create({
    model,
    input: [
      {
        type: 'image',
        mime_type: mimeType,
        data: base64,
      },
      {
        type: 'text',
        text: promptText,
      },
    ],
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: SEGMENT_SCHEMA,
    },
  });

  const rawItems = parseSegmentArray(interaction.output_text ?? '[]');
  return normalizeItems(rawItems);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { imageDataUrl?: string };
    const parsed = parseDataUrl(body.imageDataUrl ?? '');
    if (!parsed) {
      return NextResponse.json(
        { error: 'Please provide a valid base64 PNG, JPEG, or WebP image data URL.' },
        { status: 400 }
      );
    }

    if (!isGeminiKeyConfigured()) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' },
        { status: 503 }
      );
    }

    // Pass 1: Use gemini-helium (stronger multimodal precision) with foreground-first prompt
    let bestModel: 'gemini-helium' | 'gemini-3.5-flash-lite' = 'gemini-helium';
    let bestResult = await runVisionSegmentation({
      model: 'gemini-helium',
      mimeType: parsed.mimeType,
      base64: parsed.base64,
      isRetry: false,
    });

    // Pass 2: If only background or < 2 segments came back, retry explicitly requesting all foreground parts
    if (isSegmentationResultInsufficient(bestResult.segments)) {
      const retryResult = await runVisionSegmentation({
        model: 'gemini-helium',
        mimeType: parsed.mimeType,
        base64: parsed.base64,
        isRetry: true,
      });
      if (retryResult.segments.length >= bestResult.segments.length) {
        bestResult = retryResult;
      }
    }

    // Pass 3: Fallback to gemini-3.5-flash-lite only if helium still returned insufficient segments
    if (isSegmentationResultInsufficient(bestResult.segments)) {
      const liteResult = await runVisionSegmentation({
        model: 'gemini-3.5-flash-lite',
        mimeType: parsed.mimeType,
        base64: parsed.base64,
        isRetry: true,
      });
      if (liteResult.segments.length > bestResult.segments.length) {
        bestResult = liteResult;
        bestModel = 'gemini-3.5-flash-lite';
      }
    }

    if (isSegmentationResultInsufficient(bestResult.segments) && bestResult.segments.length === 0) {
      return NextResponse.json(
        {
          error:
            'Could not detect individual object parts in this image. Click Scan to retry or use the Lasso tool.',
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      segments: bestResult.segments,
      model: bestModel,
      fallbackPolygonCount: bestResult.fallbackPolygonCount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Segmentation request failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
