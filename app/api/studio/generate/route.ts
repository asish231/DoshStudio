import { NextRequest, NextResponse } from 'next/server';
import { validateSolidColorRule } from '@/lib/blend-and-color';
import {
  IMAGE_EDIT_MODELS,
  TEXT_TO_IMAGE_MODELS,
  resolveModelForRequest,
} from '@/lib/models';
import { runImageWithFallback } from '@/lib/server-image';
import type { AspectRatio } from '@/lib/types';

export const runtime = 'nodejs';

function isSafeImageInput(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (
    value.startsWith('data:image/png;base64,') ||
    value.startsWith('data:image/jpeg;base64,') ||
    value.startsWith('data:image/webp;base64,')
  ) {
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
 * Unified server-side adapter supporting FAL, FAI, Codex CLI, and AGY CLI.
 * Automatically falls back across available providers when the primary key is
 * missing or exhausted (e.g. fal.run HTTP 403 -> Codex CLI -> AGY CLI).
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
      allowFallback?: boolean;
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

    const result = await runImageWithFallback({
      prompt,
      model: resolvedModel,
      mode: requestMode,
      aspectRatio: body.aspectRatio ?? '16:9',
      qualityPreset: body.qualityPreset ?? 'high',
      sourceImageUrl: hasValidSource ? body.sourceImageUrl : undefined,
      referenceImageUrls: safeRefs,
      returnDataUrl: Boolean(body.returnDataUrl),
      allowFallback: body.allowFallback !== false,
      signal: req.signal,
    });

    return NextResponse.json({
      provider: result.provider,
      model: result.model,
      requestedModel: resolvedModel,
      fallbackUsed: result.fallbackUsed,
      fallbackReason: result.fallbackReason,
      attemptedProviders: result.attemptedProviders,
      mode: requestMode,
      imageUrl: result.imageUrl,
    });
  } catch (err) {
    if (req.signal.aborted) {
      return NextResponse.json({ error: 'Generation cancelled.' }, { status: 499 });
    }
    const message = err instanceof Error ? err.message : 'Generation request failed.';
    const status = /No image generation provider available/i.test(message) ? 503 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
