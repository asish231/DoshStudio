import { NextRequest, NextResponse } from 'next/server';
import { validateSolidColorRule } from '@/lib/blend-and-color';
import { isFaiKeyConfigured, isFalKeyConfigured } from '@/lib/gemini';
import {
  buildFalRequestPayload,
  resolveModelForRequest,
  TEXT_TO_IMAGE_MODELS,
  IMAGE_EDIT_MODELS,
} from '@/lib/models';
import type { AspectRatio } from '@/lib/types';

function isSafeImageInput(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value.startsWith('data:image/png;base64,') || value.startsWith('data:image/jpeg;base64,') || value.startsWith('data:image/webp;base64,')) {
    return true;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Clean server-side adapter supporting the allowlisted text-to-image and image-editing models.
 * Keeps private keys exclusively on the server and never fabricates mock image outputs.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      model?: string;
      aspectRatio?: AspectRatio;
      qualityPreset?: string;
      mode?: 'text_to_image' | 'image_edit' | 'segment_edit' | 'inpaint' | 'outpaint' | 'replace_background';
      sourceImageUrl?: string;
      referenceImageUrls?: string[];
      allowGradient?: boolean;
      returnDataUrl?: boolean;
    };

    const prompt = (body.prompt ?? '').trim();
    if (!prompt) {
      return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });
    }

    const rule = validateSolidColorRule(prompt, Boolean(body.allowGradient));
    if (!rule.passed) {
      return NextResponse.json({ error: rule.reason, code: 'SOLID_COLOR_RULE' }, { status: 422 });
    }

    const requestMode: 'text_to_image' | 'image_edit' =
      body.mode === 'text_to_image' ? 'text_to_image' : 'image_edit';

    const resolvedModel = resolveModelForRequest({
      requestedModel: body.model,
      mode: requestMode,
    });

    if (!resolvedModel) {
      const allowed = (requestMode === 'text_to_image' ? TEXT_TO_IMAGE_MODELS : IMAGE_EDIT_MODELS).map((m) => m.id);
      return NextResponse.json(
        {
          error: `Unsupported model "${body.model ?? ''}" for ${requestMode}. Allowed: ${allowed.join(', ')}.`,
          code: 'INVALID_MODEL',
        },
        { status: 400 }
      );
    }

    const safeRefs = (body.referenceImageUrls ?? []).filter(isSafeImageInput).slice(0, 4);
    const hasValidSource = isSafeImageInput(body.sourceImageUrl);

    if (requestMode === 'image_edit' && !hasValidSource) {
      return NextResponse.json(
        { error: 'Image editing models require a valid source image data URL or HTTPS URL.', code: 'SOURCE_IMAGE_REQUIRED' },
        { status: 400 }
      );
    }

    // 1. Prefer fal.run proxy when FAL_KEY is configured (covers all 6 allowlisted model IDs).
    if (isFalKeyConfigured()) {
      const payload = buildFalRequestPayload({
        model: resolvedModel,
        prompt,
        mode: requestMode,
        aspectRatio: body.aspectRatio ?? '16:9',
        qualityPreset: body.qualityPreset ?? 'high',
        imageUrls:
          requestMode === 'image_edit' && hasValidSource
            ? [body.sourceImageUrl!, ...safeRefs]
            : undefined,
      });

      const falUrl = `https://fal.run/${resolvedModel}`;
      const falRes = await fetch(falUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Key ${process.env.FAL_KEY}`,
        },
        body: JSON.stringify(payload),
      });

      if (!falRes.ok) {
        const detail = await falRes.text().catch(() => '');
        return NextResponse.json(
          { error: `Model "${resolvedModel}" returned HTTP ${falRes.status}: ${detail.slice(0, 220)}` },
          { status: falRes.status }
        );
      }

      const data = (await falRes.json()) as {
        images?: Array<{ url?: string }>;
        image?: { url?: string };
      };
      const imageUrl = data.images?.[0]?.url ?? data.image?.url ?? null;
      if (!imageUrl) {
        return NextResponse.json(
          { error: `Model "${resolvedModel}" completed without returning an image URL.` },
          { status: 502 }
        );
      }

      let finalImageUrl = imageUrl;
      if (body.returnDataUrl && /^https:\/\//i.test(imageUrl)) {
        try {
          const host = new URL(imageUrl).hostname.toLowerCase();
          if (host.endsWith('.fal.media') || host === 'fal.media' || host.endsWith('.fal.run')) {
            const imgRes = await fetch(imageUrl, { redirect: 'error' });
            if (imgRes.ok) {
              const ct = (imgRes.headers.get('content-type') ?? 'image/png').split(';')[0].trim();
              if (/^image\/(png|jpeg|webp)$/i.test(ct)) {
                const buf = Buffer.from(await imgRes.arrayBuffer());
                if (buf.byteLength > 0 && buf.byteLength <= 15 * 1024 * 1024) {
                  finalImageUrl = `data:${ct};base64,${buf.toString('base64')}`;
                }
              }
            }
          }
        } catch {
          // Keep original HTTPS URL if server conversion fails
        }
      }

      return NextResponse.json({
        provider: 'fal-ai',
        model: resolvedModel,
        mode: requestMode,
        imageUrl: finalImageUrl,
      });
    }

    // 2. Fallback to FAI SDK endpoint when FAI_API_KEY is configured.
    if (isFaiKeyConfigured()) {
      const faiRes = await fetch('https://api.fotographer.ai/v1/images/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.FAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: resolvedModel,
          prompt,
          aspect_ratio: body.aspectRatio ?? '16:9',
          quality: body.qualityPreset ?? 'high',
          mode: requestMode,
          ...(requestMode === 'image_edit' && hasValidSource ? { image_url: body.sourceImageUrl } : {}),
          ...(safeRefs.length > 0 ? { reference_urls: safeRefs } : {}),
        }),
      });

      if (!faiRes.ok) {
        const detail = await faiRes.text().catch(() => '');
        return NextResponse.json(
          { error: `FAI SDK endpoint returned HTTP ${faiRes.status}: ${detail.slice(0, 200)}` },
          { status: faiRes.status }
        );
      }

      const data = (await faiRes.json()) as { image_url?: string; image_base64?: string };
      return NextResponse.json({
        provider: 'fai-gensdk',
        model: resolvedModel,
        mode: requestMode,
        imageUrl: data.image_url ?? (data.image_base64 ? `data:image/png;base64,${data.image_base64}` : null),
      });
    }

    // 3. Honest 503 when neither key is configured.
    return NextResponse.json(
      {
        error: `Selected model "${resolvedModel}" requires FAL_KEY (fal.ai) or FAI_API_KEY in .env.local. Manual canvas tools (recolor, remove, cutout, relight, layers, looks, upscale) work with no key required.`,
        code: 'MODEL_KEY_MISSING',
        model: resolvedModel,
        mode: requestMode,
      },
      { status: 503 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Generation request failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
