/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import {
  normalizeLlmProviderPreference,
  type LlmProviderPreference,
} from '@/lib/llm-providers';
import {
  extractJsonBlock,
  getProviderAvailability,
  runWithProviderFallback,
  sanitizeSecretError,
} from '@/lib/server-llm';

export const runtime = 'nodejs';

const SMART_CROP_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    x: { type: 'number' },
    y: { type: 'number' },
    w: { type: 'number' },
    h: { type: 'number' },
    rationale: { type: 'string' },
  },
  required: ['x', 'y', 'w', 'h', 'rationale'],
  additionalProperties: false,
};

function clampCropBox(raw: { x?: unknown; y?: unknown; w?: unknown; h?: unknown }) {
  let x = Number(raw.x);
  let y = Number(raw.y);
  let w = Number(raw.w);
  let h = Number(raw.h);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
    return { x: 0.1, y: 0.08, w: 0.8, h: 0.84 };
  }
  if (Math.max(x, y, w, h) > 2) {
    x /= 100;
    y /= 100;
    w /= 100;
    h /= 100;
  }
  w = Math.max(0.25, Math.min(1, w));
  h = Math.max(0.25, Math.min(1, h));
  x = Math.max(0, Math.min(1 - w, x));
  y = Math.max(0, Math.min(1 - h, y));
  return { x, y, w, h };
}

export async function POST(req: NextRequest) {
  let body: {
    imageDataUrl?: string;
    targetAspect?: string;
    llmProvider?: LlmProviderPreference;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsedImg = parseDataUrl(body.imageDataUrl ?? '');
  if (!parsedImg) {
    return NextResponse.json({ error: 'Valid image data URL required.' }, { status: 400 });
  }

  const avail = getProviderAvailability();
  if (!avail.codex.available && !avail['asi-ultra'].available && !avail.gemini.available) {
    return NextResponse.json({ error: 'No LLM provider available.' }, { status: 503 });
  }

  const aspectNote =
    body.targetAspect && body.targetAspect !== 'free'
      ? `Respect target aspect ratio ${body.targetAspect}.`
      : 'Choose the strongest editorial framing.';
  const systemInstruction = [
    'You are a master photography editor choosing an optimal crop rectangle.',
    'Keep the hero subject completely uncropped with balanced negative space (rule of thirds).',
    aspectNote,
    'Return ONLY valid JSON: {"x":number,"y":number,"w":number,"h":number,"rationale":string} with normalized coordinates in [0, 1].',
  ].join(' ');

  try {
    const result = await runWithProviderFallback({
      options: {
        task: 'segment',
        preference: normalizeLlmProviderPreference(body.llmProvider),
        systemInstruction,
        prompt: `Propose the best smart crop box for this image. ${aspectNote}`,
        images: [parsedImg],
        reasoningLevel: 'low',
        outputSchema: SMART_CROP_SCHEMA,
        maxTokens: 400,
        timeoutMs: 30_000,
        signal: req.signal,
      },
      stream: false,
      responseFormatJson: false,
      geminiRunner: async () => {
        if (!isGeminiKeyConfigured()) throw new Error('GEMINI_API_KEY is not configured.');
        const interaction = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: [
            { type: 'image', mime_type: parsedImg.mimeType, data: parsedImg.base64 },
            { type: 'text', text: `${systemInstruction}\n\nReturn normalized smart crop JSON.` },
          ],
          store: false,
        });
        return {
          text: interaction.output_text?.trim() ?? '{}',
          thinkingText: '',
          sources: [],
          model: 'gemini-3.5-flash-lite',
        };
      },
    });

    const raw = extractJsonBlock(result.text);
    const parsed = JSON.parse(raw) as {
      x?: unknown;
      y?: unknown;
      w?: unknown;
      h?: unknown;
      rationale?: unknown;
    };
    const box = clampCropBox(parsed);
    return NextResponse.json({
      box,
      rationale:
        typeof parsed.rationale === 'string' && parsed.rationale.trim()
          ? parsed.rationale.trim().slice(0, 140)
          : 'Balanced framing centered on the primary subject.',
      provider: result.provider,
      model: result.model,
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeSecretError(err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
