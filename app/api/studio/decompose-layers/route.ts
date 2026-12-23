/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Plans a true back-to-front physical layer stack (NOT fine-grained segmentation):
 * - Clean Background (empty scene behind all objects)
 * - 1 to 5 coherent physical entities (e.g. "Stone plinth", "Chronograph watch")
 *   so hiding a front layer reveals the reconstructed layer underneath.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import {
  normalizeLlmProviderPreference,
  type LlmProviderPreference,
} from '@/lib/llm-providers';
import {
  CODEX_SCENE_LAYERS_SCHEMA,
  extractJsonBlock,
  getProviderAvailability,
  runWithProviderFallback,
  sanitizeSecretError,
} from '@/lib/server-llm';

export const runtime = 'nodejs';

export interface SceneLayerPlanItem {
  name: string;
  description: string;
  keyColor: 'green' | 'magenta';
  occludedBy: string[];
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

  const parsedImg = parseDataUrl(body.imageDataUrl ?? '');
  if (!parsedImg) {
    return NextResponse.json(
      { error: 'Please provide a valid PNG, JPEG, or WebP data URL.' },
      { status: 400 }
    );
  }

  const avail = getProviderAvailability();
  if (!avail.codex.available && !avail['asi-ultra'].available && !avail.gemini.available) {
    return NextResponse.json(
      { error: 'No LLM provider is available to plan scene layers.' },
      { status: 503 }
    );
  }

  const systemInstruction = [
    'You are a compositing supervisor decomposing a photograph into real independent physical layers ordered from BACK to FRONT.',
    'Do NOT fragment an object into tiny sub-parts! Keep a watch (case, dial, hands, bezel, straps, buckle, crown) as ONE layer; keep a person (face, hair, body, clothes) as ONE layer; keep a stone block/table prop as ONE separate layer.',
    'Return ONLY 1 to 4 independent physical foreground layers ordered back-to-front (supporting prop first, primary hero object last), plus a crisp description of the empty background surface/wall behind everything.',
    'Pick keyColor: "magenta" if the object itself contains green tones (plants, moss, green clothing), otherwise "green".',
    'List any front layer names inside occludedBy if those objects sit on top of or hide part of this layer.',
    'Reply ONLY with valid JSON: {"backgroundDescription":string,"layers":[{"name":string,"description":string,"keyColor":"green"|"magenta","occludedBy":string[]}]}',
  ].join(' ');

  const prompt = 'Analyze this photo and plan its clean back-to-front physical layer stack for independent generative reconstruction.';

  try {
    const result = await runWithProviderFallback({
      options: {
        task: 'segment',
        preference: normalizeLlmProviderPreference(body.llmProvider),
        systemInstruction,
        prompt,
        images: [parsedImg],
        reasoningLevel: 'low',
        outputSchema: CODEX_SCENE_LAYERS_SCHEMA,
        maxTokens: 1200,
        timeoutMs: 45_000,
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
            { type: 'text', text: `${systemInstruction}\n\n${prompt}` },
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
    let planObj: { backgroundDescription?: unknown; layers?: unknown } = {};
    try {
      planObj = JSON.parse(raw) as typeof planObj;
    } catch {
      const start = raw.indexOf('{');
      const end = raw.lastIndexOf('}');
      if (start !== -1 && end > start) {
        planObj = JSON.parse(raw.slice(start, end + 1)) as typeof planObj;
      }
    }

    const backgroundDescription =
      typeof planObj.backgroundDescription === 'string' && planObj.backgroundDescription.trim()
        ? planObj.backgroundDescription.trim().slice(0, 260)
        : 'clean empty seamless studio wall and tabletop surface matching original lighting';

    const rawLayers = Array.isArray(planObj.layers) ? planObj.layers : [];
    const layers: SceneLayerPlanItem[] = rawLayers
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 4)
      .map((item, idx) => ({
        name:
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim().slice(0, 36)
            : `Layer ${idx + 1}`,
        description:
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim().slice(0, 220)
            : String(item.name ?? `object ${idx + 1}`),
        keyColor: item.keyColor === 'magenta' ? 'magenta' : 'green',
        occludedBy: Array.isArray(item.occludedBy)
          ? item.occludedBy.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 4)
          : [],
      }));

    if (layers.length === 0) {
      return NextResponse.json(
        { error: 'Could not identify separate physical objects in this image.' },
        { status: 422 }
      );
    }

    return NextResponse.json({
      backgroundDescription,
      layers,
      provider: result.provider,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
    });
  } catch (err) {
    if (req.signal.aborted) {
      return NextResponse.json({ error: 'Layer planning cancelled.' }, { status: 499 });
    }
    return NextResponse.json(
      { error: sanitizeSecretError(err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
