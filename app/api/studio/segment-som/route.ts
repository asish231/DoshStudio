/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Set-of-Mark (SoM) Batched Oracle Endpoint using `gemini-decision-2` (per idea.md).
 * Evaluates the shared [original, somOverlay] image prefix ONCE across all numbered
 * superpixel region questions in parallel, returning calibrated probabilities (`target`)
 * or taxonomy choices + protection scores (`scene`).
 */
import { NextRequest, NextResponse } from 'next/server';
import { decisionsAi, isGeminiKeyConfigured, parseDataUrl } from '@/lib/gemini';
import { sanitizeSecretError } from '@/lib/server-llm';

export const runtime = 'nodejs';

const SCENE_CHOICE_CRITERIA: Record<string, string> = {
  face: 'Human or character face, eyes, nose, mouth, or ears.',
  hair: 'Hair on head (including spiky anime hair, bangs, braids, ponytail, sideburns).',
  body_skin: 'Exposed skin, neck, arms, hands, legs, or torso.',
  upper_clothing: 'Shirt, jacket, hoodie, sweater, top, vest, or coat.',
  lower_clothing: 'Pants, jeans, shorts, skirt, or belt area.',
  footwear: 'Shoes, sneakers, boots, sandals, or socks.',
  accessory: 'Watch, glasses, jewelry, hat, bag, helmet, or wearable item.',
  held_prop: 'Object held in hand or foreground prop (phone, cup, sword, tool, ball).',
  plant: 'Plant, flowers, leaves, tree, grass, or foliage.',
  furniture: 'Chair, table, desk, bed, couch, shelf, plinth, or stone pedestal.',
  product: 'Primary isolated product or focal manufactured object.',
  animal: 'Animal, pet, bird, or creature.',
  wall_backdrop: 'Studio backdrop, wall, curtain, or interior flat background.',
  sky_ground: 'Sky, clouds, floor, pavement, road, water, or terrain.',
  other_fg: 'Distinct foreground object that does not fit the categories above.',
};

export async function POST(req: NextRequest) {
  let body: {
    mode?: 'target' | 'scene';
    originalImageUrl?: string;
    overlayImageUrl?: string;
    regionIds?: number[];
    targetName?: string;
    seedRegionId?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!isGeminiKeyConfigured()) {
    return NextResponse.json(
      { error: 'GEMINI_API_KEY is required for gemini-decision-2 SoM segmentation.' },
      { status: 503 }
    );
  }

  const orig = parseDataUrl(body.originalImageUrl ?? '');
  const overlay = parseDataUrl(body.overlayImageUrl ?? '');
  const mode = body.mode === 'target' ? 'target' : 'scene';
  const regionIds = Array.isArray(body.regionIds)
    ? body.regionIds.filter((n) => Number.isInteger(n) && n >= 1 && n <= 99).slice(0, 40)
    : [];

  if (!orig || !overlay || regionIds.length === 0) {
    return NextResponse.json(
      { error: 'originalImageUrl, overlayImageUrl, and non-empty regionIds (1..40) are required.' },
      { status: 400 }
    );
  }

  const t0 = Date.now();
  try {
    if (mode === 'target') {
      const targetName = (body.targetName ?? '').trim().slice(0, 80);
      const seedNote =
        typeof body.seedRegionId === 'number'
          ? ` The user clicked inside region #${body.seedRegionId}, so classify every numbered region belonging to the SAME physical object/part as region #${body.seedRegionId}.`
          : '';
      if (!targetName && typeof body.seedRegionId !== 'number') {
        return NextResponse.json(
          { error: 'targetName or seedRegionId is required for target mode.' },
          { status: 400 }
        );
      }

      const questions: Record<string, {
        type: 'noul';
        instructions: string;
        criteria: { true_description: string; false_description: string };
      }> = {};
      for (const id of regionIds) {
        questions[`r_${id}`] = {
          type: 'noul',
          instructions: targetName
            ? `Look at the numbered tag "${id}" in the second image (outlined in yellow). Does region #${id} belong to "${targetName}"?`
            : `Look at the numbered tag "${id}" in the second image (outlined in yellow). Does region #${id} belong to the exact same object/part as clicked region #${body.seedRegionId}?`,
          criteria: {
            true_description: `The majority of region #${id} is clearly part of ${targetName || `the same object as region #${body.seedRegionId}`}.`,
            false_description: `Region #${id} is mostly background, skin, clothing, or a different object.`,
          },
        };
      }

      const res = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: [
          {
            type: 'text',
            text: `Image 1 is the clean original image. Image 2 is the exact same frame overlaid with yellow borders and black numbered pills (1..${Math.max(...regionIds)}).${seedNote} For each asked region ID, judge carefully based on the pixels inside its yellow border.`,
          },
          { type: 'image', mime_type: orig.mimeType, data: orig.base64 },
          { type: 'image', mime_type: overlay.mimeType, data: overlay.base64 },
        ],
        questions,
      });

      const probabilities: Record<string, number> = {};
      for (const id of regionIds) {
        const ans = res.answers?.[`r_${id}`];
        probabilities[String(id)] = ans?.type === 'noul' ? ans.noul : 0;
      }

      return NextResponse.json({
        mode: 'target',
        probabilities,
        regionCount: regionIds.length,
        latencyMs: Date.now() - t0,
      });
    }

    // Scene mode: batched choice classification over closed studio taxonomy + protected check
    const questions: Record<
      string,
      | {
          type: 'choice';
          instructions: string;
          criteria: Record<string, string>;
        }
      | {
          type: 'noul';
          instructions: string;
          criteria: { true_description: string; false_description: string };
        }
    > = {};

    for (const id of regionIds) {
      questions[`c_${id}`] = {
        type: 'choice',
        instructions: `Classify numbered region #${id} (outlined in yellow in image 2) into the single best category.`,
        criteria: SCENE_CHOICE_CRITERIA,
      };
    }

    const res = await decisionsAi.decisions.create({
      model: 'gemini-decision-2',
      input: [
        {
          type: 'text',
          text: `Image 1 is the clean original image. Image 2 overlays yellow borders and black numbered tags (1..${Math.max(...regionIds)}). Classify what occupies the majority of each numbered region. Pay close attention to lighting variations: sunlit shoulders, highlights, or shadows on the same garment/object belong to that garment/object, not the wall or background.`,
        },
        { type: 'image', mime_type: orig.mimeType, data: orig.base64 },
        { type: 'image', mime_type: overlay.mimeType, data: overlay.base64 },
      ],
      questions,
    });

    const choices: Record<string, string> = {};
    const confidences: Record<string, number> = {};
    const probabilitiesByRegion: Record<string, Record<string, number>> = {};
    const protectedFlags: Record<string, number> = {};
    for (const id of regionIds) {
      const ans = res.answers?.[`c_${id}`];
      const cls = ans?.type === 'choice' ? ans.choice : 'other_fg';
      choices[String(id)] = cls;
      confidences[String(id)] = ans?.type === 'choice' ? ans.confidence : 0.5;
      probabilitiesByRegion[String(id)] =
        ans?.type === 'choice' && ans.probabilities ? ans.probabilities : { [cls]: 1 };
      protectedFlags[String(id)] = cls === 'face' || cls === 'hair' ? 1 : 0;
    }

    return NextResponse.json({
      mode: 'scene',
      choices,
      confidences,
      probabilitiesByRegion,
      protectedFlags,
      regionCount: regionIds.length,
      latencyMs: Date.now() - t0,
    });
  } catch (err) {
    if (req.signal.aborted) {
      return NextResponse.json({ error: 'SoM segmentation cancelled.' }, { status: 499 });
    }
    return NextResponse.json(
      { error: sanitizeSecretError(err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
