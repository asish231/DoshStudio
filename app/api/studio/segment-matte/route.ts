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
import { isFaiKeyConfigured, isFalKeyConfigured } from '@/lib/gemini';
import { sanitizeSecretError } from '@/lib/server-llm';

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
    targetName?: string;
    dominantColor?: string;
    aspectRatio?: string;
    polarity?: 'white_on_black' | 'green_on_black';
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const imageUrl = (body.imageDataUrl ?? '').trim();
  const targetName = (body.targetName ?? '').trim().slice(0, 64);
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

  if (!isFalKeyConfigured() && !isFaiKeyConfigured()) {
    return NextResponse.json(
      { error: 'FAL_KEY or FAI_API_KEY is required for AI precision matte generation.' },
      { status: 503 }
    );
  }

  const polarity = body.polarity ?? inferPolarity(targetName, body.dominantColor);
  const fgLabel =
    polarity === 'green_on_black'
      ? 'pure flat solid bright chroma green #00FF00'
      : 'pure flat solid #FFFFFF white';
  const prompt = [
    `Create a pixel-exact binary segmentation mask matte for ONLY "${targetName}".`,
    `Fill EVERY SINGLE pixel that belongs to "${targetName}" (every single outer spike tip, strand, tuft, edge, and sideburn of "${targetName}") with ${fgLabel}.`,
    'Turn EVERY OTHER pixel in the entire image (skin, face, ear, eyes, eyebrows, neck, mouth, clothing, sky, clouds, trees, background, borders) into pure flat solid #000000 black.',
    'STRICT ALIGNMENT: Keep the EXACT same camera framing, scale, crop, dimensions, and pixel coordinates as the input image. Do not shift, zoom, or redraw the silhouette.',
    'ZERO gray gradients, ZERO soft glow, ZERO outlines, ZERO text, ZERO watermarks, ZERO extra shapes.',
  ].join(' ');

  try {
    const modelId = 'google/nano-banana-2.1/edit';
    const validRatio = ['1:1', '16:9', '9:16', '4:3', '3:2', '3:4'].includes(body.aspectRatio ?? '')
      ? body.aspectRatio
      : '4:3';

    let matteUrl: string | null = null;
    if (isFalKeyConfigured()) {
      const falRes = await fetch(`https://fal.run/${modelId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Key ${process.env.FAL_KEY}`,
        },
        body: JSON.stringify({
          prompt,
          image_urls: [imageUrl],
          aspect_ratio: validRatio,
          resolution: '1K',
        }),
        signal: req.signal,
      });
      if (!falRes.ok) {
        const errText = await falRes.text().catch(() => '');
        return NextResponse.json(
          { error: sanitizeSecretError(`FAL matte failed (${falRes.status}): ${errText.slice(0, 180)}`) },
          { status: 502 }
        );
      }
      const data = (await falRes.json()) as {
        images?: Array<{ url?: string }>;
        image?: { url?: string };
      };
      matteUrl = data.images?.[0]?.url ?? data.image?.url ?? null;
    } else if (isFaiKeyConfigured()) {
      const faiBase = process.env.FAI_BASE_URL?.replace(/\/$/, '') || 'https://api.fai.ai/v1';
      const faiRes = await fetch(`${faiBase}/images/edits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.FAI_API_KEY}`,
        },
        body: JSON.stringify({ prompt, image: imageUrl, model: modelId }),
        signal: req.signal,
      });
      if (!faiRes.ok) {
        const errText = await faiRes.text().catch(() => '');
        return NextResponse.json(
          { error: sanitizeSecretError(`FAI matte failed (${faiRes.status}): ${errText.slice(0, 180)}`) },
          { status: 502 }
        );
      }
      const data = (await faiRes.json()) as { data?: Array<{ url?: string; b64_json?: string }> };
      matteUrl =
        data.data?.[0]?.url ??
        (data.data?.[0]?.b64_json ? `data:image/png;base64,${data.data[0].b64_json}` : null);
    }

    if (!matteUrl) {
      return NextResponse.json({ error: 'Matte provider returned no image.' }, { status: 502 });
    }

    // Proxy back as data URL so browser canvas `getImageData` is never tainted by CORS!
    let matteDataUrl = matteUrl;
    if (/^https:\/\//i.test(matteUrl)) {
      const host = new URL(matteUrl).hostname.toLowerCase();
      if (host.endsWith('.fal.media') || host === 'fal.media' || host.endsWith('.fal.run')) {
        const imgRes = await fetch(matteUrl, { redirect: 'error' });
        if (imgRes.ok) {
          const ct = (imgRes.headers.get('content-type') ?? 'image/png').split(';')[0].trim();
          const buf = Buffer.from(await imgRes.arrayBuffer());
          matteDataUrl = `data:${ct};base64,${buf.toString('base64')}`;
        }
      }
    }

    return NextResponse.json({
      matteDataUrl,
      polarity,
      targetName,
      model: modelId,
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
