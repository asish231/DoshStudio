/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * World Model Spatial & Camera Planner:
 * Reasons about the FULL 3D scene implied by a photograph/prompt (e.g. fighters clashing ->
 * full tournament hall, tiered spectator seating, lighting rig, camera sightlines),
 * locks character identities & world contract rules, plans an establishing wide anchor shot,
 * and emits parallel camera/POV shot prompts (e.g. shocked spectator POV looking at the ring).
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import {
  normalizeLlmProviderPreference,
  type LlmProviderPreference,
} from '@/lib/llm-providers';
import {
  WORLD_MODEL_PLAN_SCHEMA,
  extractJsonBlock,
  getProviderAvailability,
  runWithProviderFallback,
  sanitizeSecretError,
} from '@/lib/server-llm';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  let body: {
    imageDataUrl?: string;
    prompt?: string;
    llmProvider?: LlmProviderPreference;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const userPrompt = (body.prompt ?? '').trim();
  if (!userPrompt) {
    return NextResponse.json({ error: 'Describe the world angle or POV you want.' }, { status: 400 });
  }

  const avail = getProviderAvailability();
  if (!avail.codex.available && !avail['asi-ultra'].available && !avail.gemini.available) {
    return NextResponse.json({ error: 'No LLM provider is available.' }, { status: 503 });
  }

  const parsedImg = body.imageDataUrl ? parseDataUrl(body.imageDataUrl) : null;

  const systemInstruction = [
    'You are a film director and 3D world-model supervisor planning multi-angle scene continuity.',
    'From the reference image (if provided) and user POV request:',
    '1. Deduce the FULL surrounding world implied by the scene (e.g. fighters clashing implies a full stadium/tournament hall, tiered spectator seating, pillars, arena floor, sky/ceiling, lighting direction).',
    '2. Lock EVERY primary entity (exact face, hair color & shape, clothing, colors, injuries, build, pose, worldPosition). Keep combatants/deities strictly distinct from audience/spectators.',
    '3. Write 3 to 5 strict contractRules that a visual QA critic can check objectively, ALWAYS including an entity singularity rule stating that each named fighter/character appears EXACTLY ONCE in the entire scene and MUST NEVER be duplicated inside the spectator crowd or background.',
    '4. Write establishingPrompt: a wide master establishing shot showing the whole arena/room/stadium with the exact characters in the center.',
    '5. Write exactly 2 camera shots inside shots[]: Shot 1 fulfills the exact requested POV/angle (e.g. shocked seated spectators watching the clash from behind their shoulders). Shot 2 is a complementary dramatic reverse or flank angle proving 3D consistency.',
    'Preserve exact art style (anime cel-shading stays anime cel-shading; photo stays photo).',
    'Keep EVERY string under 180 characters. Avoid double quotes inside string values (use single quotes if needed).',
    'Reply with raw valid JSON ONLY (no markdown fences, no commentary) using these EXACT keys:',
    '{"settingName":"string","architecture":"string","lightingLock":"string","entities":[{"name":"string","role":"character|prop|environment","identityNotes":"string","poseOrState":"string","worldPosition":"string"}],"contractRules":["string"],"establishingPrompt":"string","shots":[{"label":"string","cameraPlacement":"string","prompt":"string"}]}',
  ].join(' ');

  const prompt = `World-model edit request: "${userPrompt}". Plan the full world anchor, locked entity contract, establishing shot, and 2 parallel camera shots using the exact JSON keys specified.`;

  try {
    const result = await runWithProviderFallback({
      options: {
        task: 'segment',
        preference: normalizeLlmProviderPreference(body.llmProvider),
        systemInstruction,
        prompt,
        images: parsedImg ? [parsedImg] : undefined,
        reasoningLevel: 'low',
        outputSchema: WORLD_MODEL_PLAN_SCHEMA,
        maxTokens: 4096,
        timeoutMs: 90_000,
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
          text: interaction.output_text?.trim() ?? '{}',
          thinkingText: '',
          sources: [],
          model: 'gemini-3.5-flash-lite',
        };
      },
    });

    const raw = extractJsonBlock(result.text);
    const parsed = JSON.parse(raw) as {
      settingName?: unknown;
      architecture?: unknown;
      lightingLock?: unknown;
      entities?: unknown;
      contractRules?: unknown;
      establishingPrompt?: unknown;
      shots?: unknown;
    };

    const entities = (Array.isArray(parsed.entities) ? parsed.entities : [])
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .slice(0, 8)
      .map((x, idx) => ({
        id: `ent_${idx + 1}`,
        name: String(x.name ?? `Entity ${idx + 1}`).slice(0, 40),
        role: (x.role === 'character' || x.role === 'prop' || x.role === 'environment'
          ? x.role
          : 'character') as 'character' | 'prop' | 'environment',
        identityNotes: String(x.identityNotes ?? '').slice(0, 220),
        poseOrState: String(x.poseOrState ?? '').slice(0, 160),
        worldPosition: String(x.worldPosition ?? '').slice(0, 140),
      }));

    const shots = (Array.isArray(parsed.shots) ? parsed.shots : [])
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .slice(0, 3)
      .map((x, idx) => ({
        id: `shot_${Date.now()}_${idx}`,
        label: String(x.label ?? `Angle ${idx + 1}`).slice(0, 44),
        cameraPlacement: String(x.cameraPlacement ?? '').slice(0, 160),
        prompt: String(x.prompt ?? userPrompt).slice(0, 600),
        status: 'pending' as const,
      }));

    if (shots.length === 0) {
      return NextResponse.json({ error: 'World planner returned zero camera shots.' }, { status: 422 });
    }

    return NextResponse.json({
      world: {
        id: `world_${Date.now()}`,
        settingName: String(parsed.settingName ?? 'Expanded Scene World').slice(0, 64),
        architecture: String(parsed.architecture ?? '').slice(0, 280),
        lightingLock: String(parsed.lightingLock ?? '').slice(0, 200),
        entities,
        contractRules: (Array.isArray(parsed.contractRules) ? parsed.contractRules : [])
          .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
          .slice(0, 6),
        establishingPrompt: String(parsed.establishingPrompt ?? userPrompt).slice(0, 600),
        cameraShots: shots,
        updatedAt: Date.now(),
      },
      provider: result.provider,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
    });
  } catch (err) {
    if (req.signal.aborted) {
      return NextResponse.json({ error: 'World planning cancelled.' }, { status: 499 });
    }
    return NextResponse.json(
      { error: sanitizeSecretError(err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
