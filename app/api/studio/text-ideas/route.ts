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

const TEXT_IDEAS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          styleHint: { type: 'string' },
        },
        required: ['headline', 'styleHint'],
        additionalProperties: false,
      },
    },
  },
  required: ['ideas'],
  additionalProperties: false,
};

export async function POST(req: NextRequest) {
  let body: {
    imageDataUrl?: string;
    currentText?: string;
    tone?: string;
    llmProvider?: LlmProviderPreference;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const avail = getProviderAvailability();
  if (!avail.codex.available && !avail['asi-ultra'].available && !avail.gemini.available) {
    return NextResponse.json({ error: 'No LLM provider available.' }, { status: 503 });
  }

  const parsedImg = body.imageDataUrl ? parseDataUrl(body.imageDataUrl) : null;
  const systemInstruction = [
    'You are an editorial art director writing short, punchy on-image headlines and captions.',
    'Return ONLY valid JSON: {"ideas":[{"headline":string,"styleHint":string}]} with 4 distinct ideas (2 to 6 words each).',
    'Avoid cheesy clichés and em dashes.',
  ].join(' ');
  const prompt = `Suggest 4 crisp headline options for this image.${
    body.currentText?.trim() ? ` Current draft: "${body.currentText.trim()}".` : ''
  }${body.tone?.trim() ? ` Tone: ${body.tone.trim()}.` : ''}`;

  try {
    const result = await runWithProviderFallback({
      options: {
        task: 'chat',
        preference: normalizeLlmProviderPreference(body.llmProvider),
        systemInstruction,
        prompt,
        images: parsedImg ? [parsedImg] : undefined,
        reasoningLevel: 'low',
        outputSchema: TEXT_IDEAS_SCHEMA,
        maxTokens: 600,
        timeoutMs: 30_000,
        signal: req.signal,
      },
      stream: false,
      responseFormatJson: !parsedImg,
      geminiRunner: async () => {
        if (!isGeminiKeyConfigured()) throw new Error('GEMINI_API_KEY is not configured.');
        const input: Array<
          { type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }
        > = [];
        if (parsedImg) {
          input.push({ type: 'image', mime_type: parsedImg.mimeType, data: parsedImg.base64 });
        }
        input.push({ type: 'text', text: `${systemInstruction}\n\n${prompt}` });
        const interaction = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input,
          store: false,
        });
        return {
          text: interaction.output_text?.trim() ?? '{"ideas":[]}',
          thinkingText: '',
          sources: [],
          model: 'gemini-3.5-flash-lite',
        };
      },
    });

    const raw = extractJsonBlock(result.text);
    const parsed = JSON.parse(raw) as {
      ideas?: Array<{ headline?: unknown; styleHint?: unknown }>;
    };
    const ideas = (Array.isArray(parsed.ideas) ? parsed.ideas : [])
      .filter((x) => typeof x?.headline === 'string' && x.headline.trim())
      .slice(0, 4)
      .map((x) => ({
        headline: String(x.headline).trim().slice(0, 56),
        styleHint: typeof x.styleHint === 'string' ? x.styleHint.trim().slice(0, 48) : 'Clean sans',
      }));

    if (ideas.length === 0) {
      return NextResponse.json({ error: 'Could not generate text ideas.' }, { status: 422 });
    }
    return NextResponse.json({ ideas, provider: result.provider, model: result.model });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeSecretError(err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
