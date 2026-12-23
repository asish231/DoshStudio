/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * AI Precision Binary Matte Endpoint (via FAL / FAI base URL):
 * Uses `google/nano-banana-2.1/edit` to paint a pixel-aligned binary segmentation
 * matte for any named target (e.g. spiky anime hair, face, hoodie, watch, stone).
 * Because a multimodal image editor understands anime hair spikes, faces, and
 * internal dark ink lines semantically, it produces clean full silhouettes without
 * missing outer spikes or leaking into skin/sky.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getImageProviderAvailability, runImageWithFallback } from '@/lib/server-image';
import { sanitizeSecretError } from '@/lib/server-llm';
import type { AspectRatio } from '@/lib/types';

export const runtime = 'nodejs';

function inferPolarity(targetName: string, dominantColor?: string): 'white_on_black' | 'green_on_black' {
  const lower = targetName.toLowerCase();
  const c = (dominantColor ?? '').toLowerCase();
  // Use green-on-black for very bright/white/silver hair so matte polarity never confuses foreground & highlight
  if (/\b(white|silver|ultra instinct|snow|cloud|clouds|shirt white)\b/.test(lower)) {
    return 'green_on_black';
  }
  if (/^#([def][0-9a-f]){3}$/i.test(c)) {
    return 'green_on_black';
  }
  return 'white_on_black';
}

export async function POST(req: NextRequest) {
  let body: {
    imageDataUrl?: string;
    overlayDataUrl?: string;
    targetName?: string;
    dominantColor?: string;
    aspectRatio?: string;
    polarity?: 'white_on_black' | 'green_on_black';
    correctionNote?: string;
    pass?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const imageUrl = (body.imageDataUrl ?? '').trim();
  const overlayUrl = (body.overlayDataUrl ?? '').trim();
  const targetName = (body.targetName ?? '').trim().slice(0, 120);
  const correctionNote = (body.correctionNote ?? '').trim().slice(0, 420);
  const passNum = Math.max(1, Math.min(4, Number(body.pass) || 1));
  if (!imageUrl || !targetName) {
    return NextResponse.json({ error: 'imageDataUrl and targetName are required.' }, { status: 400 });
  }

  const isValidImg =
    imageUrl.startsWith('data:image/png;base64,') ||
    imageUrl.startsWith('data:image/jpeg;base64,') ||
    imageUrl.startsWith('data:image/webp;base64,') ||
    /^https:\/\//i.test(imageUrl);
  if (!isValidImg) {
    return NextResponse.json({ error: 'Unsupported image input format.' }, { status: 400 });
  }

  const avail = getImageProviderAvailability();
  if (avail.activeBackend === 'none') {
    return NextResponse.json(
      { error: 'No image provider available (FAL/FAI key or local Codex/AGY CLI required).' },
      { status: 503 }
    );
  }

  const polarity = body.polarity ?? inferPolarity(targetName, body.dominantColor);
  const fgLabel =
    polarity === 'green_on_black'
      ? 'pure flat solid bright chroma green #00FF00'
      : 'pure flat solid #FFFFFF white';
  const lowerTarget = targetName.toLowerCase();
  const isWholePerson = /\b(entire person|whole person|full person|person|human|subject|model|full body|man|woman)\b/.test(
    lowerTarget
  );
  const isHeadOrFace = /\b(head|face|hair|portrait)\b/.test(lowerTarget);

  const includeRule = isWholePerson
    ? `Fill EVERY SINGLE pixel that belongs to "${targetName}" — INCLUDING the ENTIRE head, hair, face, ears, neck, shoulders, jacket/shirt, both sleeves, cuffs, both hands, fingers, watch/accessories, full pants/trousers, and BOTH shoes/feet — with ${fgLabel}. Do NOT cut off the head, hands, watch, or shoes!`
    : isHeadOrFace
    ? `Fill EVERY SINGLE pixel that belongs to "${targetName}" (every edge, hair tip, ear, chin, or contour belonging to "${targetName}") with ${fgLabel}.`
    : `Fill EVERY SINGLE pixel that belongs to "${targetName}" (every sleeve, cuff, collar, zipper, bezel, lug, strap, spike tip, strand, tuft, and outer edge of "${targetName}") with ${fgLabel}.`;

  const excludeRule = isWholePerson
    ? 'Turn ONLY the surrounding background environment (concrete walls, pillars, ramps, shadows, ground, floor, pavement, sky, clouds, trees, buildings, borders) into pure flat solid #000000 black.'
    : isHeadOrFace
    ? 'Turn EVERY OTHER pixel outside this head/face/hair target (clothing, torso, arms, hands, pants, shoes, wall, concrete, floor, sky, background, borders) into pure flat solid #000000 black.'
    : 'Turn EVERY OTHER pixel in the entire image (skin, face, ear, eyes, neck, hands, pants, shoes, wall, concrete, floor, pedestal, sky, clouds, trees, background, borders — except anything explicitly inside the target named above) into pure flat solid #000000 black.';

  const prompt = [
    `Create a pixel-exact binary segmentation mask matte for ONLY "${targetName}".`,
    includeRule,
    excludeRule,
    passNum > 1 && correctionNote
      ? `RECURSIVE QA CORRECTION (Pass ${passNum}): The previous mask attempt failed visual inspection. Fix ALL of these exact errors while keeping everything else pixel-aligned: ${correctionNote}`
      : '',
    'STRICT ALIGNMENT: Keep the EXACT same camera framing, scale, crop, dimensions, and pixel coordinates as the input image. Do not shift, zoom, or redraw the silhouette.',
    'ZERO gray gradients, ZERO soft glow, ZERO outlines, ZERO text, ZERO watermarks, ZERO extra shapes.',
  ]
    .filter(Boolean)
    .join(' ');

  try {
    const validRatio = (['1:1', '16:9', '9:16', '4:3', '3:2', '3:4'].includes(body.aspectRatio ?? '')
      ? body.aspectRatio
      : '4:3') as AspectRatio;

    const validOverlay =
      overlayUrl &&
      (overlayUrl.startsWith('data:image/png;base64,') ||
        overlayUrl.startsWith('data:image/jpeg;base64,') ||
        overlayUrl.startsWith('data:image/webp;base64,'))
        ? overlayUrl
        : undefined;

    const result = await runImageWithFallback({
      prompt,
      model: 'google/nano-banana-2.1/edit',
      mode: 'image_edit',
      sourceImageUrl: imageUrl,
      referenceImageUrls: validOverlay ? [validOverlay] : undefined,
      aspectRatio: validRatio,
      qualityPreset: 'high',
      returnDataUrl: true,
      allowFallback: true,
      signal: req.signal,
    });

    return NextResponse.json({
      matteDataUrl: result.imageUrl,
      polarity,
      targetName,
      pass: passNum,
      model: result.model,
      provider: result.provider,
      fallbackUsed: result.fallbackUsed,
    });
  } catch (err) {
    if (req.signal.aborted) {
      return NextResponse.json({ error: 'Matte request cancelled.' }, { status: 499 });
    }
    return NextResponse.json(
      { error: sanitizeSecretError(err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
