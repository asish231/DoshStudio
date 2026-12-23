/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Anatomy & Hallucination Critic Sub-Agent endpoint.
 * Inspects a generated candidate image alongside the original prompt and optional
 * pose/character reference images using the authenticated LLM provider chain
 * (Codex CLI vision -> ASI1 Ultra -> Gemini fallback).
 *
 * Returns exact limb counts, pose/outfit/identity checks, concrete defect notes,
 * and a SURGICAL edit-only repair instruction that keeps the same pose, model,
 * character, outfit, camera angle, and background.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ai, parseDataUrl } from '@/lib/gemini';
import {
  ANATOMY_CRITIC_OUTPUT_SCHEMA,
  hasMultipleSubjects,
  parseAnatomyCritiqueJson,
} from '@/lib/anatomy-critic';
import { normalizeLlmProviderPreference } from '@/lib/llm-providers';
import {
  extractJsonBlock,
  runWithProviderFallback,
  sanitizeSecretError,
  type LlmImageInput,
} from '@/lib/server-llm';

export const runtime = 'nodejs';

interface AnatomyCriticRequestBody {
  candidateImageUrl?: string;
  originalPrompt?: string;
  referenceImageUrls?: string[];
  isEdit?: boolean;
  providerPreference?: unknown;
}

async function resolveImageSafely(rawUrl: string): Promise<LlmImageInput | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const parsed = parseDataUrl(rawUrl);
  if (parsed) return parsed;
  if (!/^https:\/\//i.test(rawUrl)) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  const allowedRemote =
    host.endsWith('.fal.media') ||
    host === 'fal.media' ||
    host.endsWith('.fal.run') ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.fotographer.ai');
  if (!allowedRemote) return null;
  try {
    const res = await fetch(parsedUrl.toString(), { redirect: 'error' });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(contentType)) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 12 * 1024 * 1024) return null;
    return {
      base64: Buffer.from(arr).toString('base64'),
      mimeType: contentType,
    };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as AnatomyCriticRequestBody;
    const candidateRaw = typeof body.candidateImageUrl === 'string' ? body.candidateImageUrl : '';
    const originalPrompt =
      typeof body.originalPrompt === 'string' ? body.originalPrompt.trim() : '';

    const candidateImg = await resolveImageSafely(candidateRaw);
    if (!candidateImg) {
      return NextResponse.json(
        { error: 'A valid candidate image URL or data URL is required.' },
        { status: 400 }
      );
    }

    const refsRaw = Array.isArray(body.referenceImageUrls)
      ? body.referenceImageUrls.filter((u): u is string => typeof u === 'string').slice(0, 2)
      : [];
    const refImgs: LlmImageInput[] = [];
    for (const r of refsRaw) {
      const resolved = await resolveImageSafely(r);
      if (resolved) refImgs.push(resolved);
    }

    const multiSubject = hasMultipleSubjects(originalPrompt);
    const images: LlmImageInput[] = [candidateImg, ...refImgs];
    const preference = normalizeLlmProviderPreference(body.providerPreference);

    const systemInstruction = [
      'You are a strict animation & photography Anatomy Critic sub-agent inside Dodo studio.',
      'Image 1 is ALWAYS the newly generated candidate image you must audit.',
      refImgs.length > 0
        ? `Images 2..${refImgs.length + 1} are the original character/outfit/pose reference image(s).`
        : 'No extra reference images were supplied; audit Image 1 against the prompt alone.',
      'Audit Checklist:',
      multiSubject
        ? '1. Check EVERY character in the scene individually for extra/missing/floating/disconnected limbs, hands, feet, or fused bodies. Report counts for the PRIMARY focal character in limbCounts.'
        : '1. Count visible human arms, legs, hands, and feet strictly on the subject in Image 1. Flag ANY extra/duplicate/floating third arm, leg, hand, or foot as severity="critical". Note: a partially occluded limb resting naturally behind a knee or torso still counts as 1 limb (do not hallucinate missing limbs from normal occlusion).',
      '2. Check joint connectivity, head/neck twist direction (ensure the face is not twisted impossibly backward), shoulder/hip alignment, and severe hand/foot warping.',
      refImgs.length > 0
        ? '3. Compare pose angles/framing against the pose reference, and compare character identity (face/hair), outfit/colors, AND TRUE BODY BUILD/THICKNESS (waist, hips, thighs, arms, bust/chest width) strictly against the character reference. Set bodyBuildMatch=false if the generated character became noticeably thicker, curvier, bulkier, or slimmer because the pose sketch leaked its body thickness into the character!'
        : '3. Check that pose, body proportions, identity, and outfit match the user prompt.',
      '4. If ANY defect is found, write surgicalRepairInstruction as an EDIT-ONLY command telling the image editor EXACTLY what to remove or fix in Image 1 while STRICTLY keeping the exact same pose, camera angle, character identity, hair, outfit, and background unchanged. NEVER suggest changing the pose or drawing a different character.',
      '5. If Image 1 is anatomically clean and faithful to the pose/references, set passed=true, severity="none", defects=[], and surgicalRepairInstruction="".',
      'Reply ONLY with valid JSON matching the exact schema.',
    ].join('\n');

    const prompt = JSON.stringify({
      task: 'Inspect Image 1 for anatomy hallucinations, extra/missing limbs, broken joints, pose mismatch, or identity/outfit drift.',
      userPrompt: originalPrompt || '(no prompt provided)',
      isEdit: Boolean(body.isEdit),
      referenceCount: refImgs.length,
      multiSubjectScene: multiSubject,
    });

    const llmResult = await runWithProviderFallback({
      options: {
        task: 'segment',
        preference,
        systemInstruction,
        prompt,
        images,
        outputSchema: ANATOMY_CRITIC_OUTPUT_SCHEMA,
        reasoningLevel: 'medium',
        timeoutMs: 45_000,
      },
      responseFormatJson: true,
      geminiRunner: async () => {
        const parts: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
        > = [{ text: `${systemInstruction}\n\n${prompt}` }];
        for (const img of images) {
          parts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
        }
        const res = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: [{ role: 'user', parts }],
          config: { responseMimeType: 'application/json' },
        });
        return {
          text: res.text ?? '{}',
          thinkingText: '',
          sources: [],
          model: 'gemini-2.5-flash',
        };
      },
    });

    const jsonStr = extractJsonBlock(llmResult.text);
    const parsedObj = JSON.parse(jsonStr) as unknown;
    const critique = parseAnatomyCritiqueJson(parsedObj, {
      allowMultipleSubjects: multiSubject,
    });

    return NextResponse.json({
      critique: {
        ...critique,
        provider: llmResult.provider,
        model: llmResult.model,
      },
    });
  } catch (err) {
    const message = sanitizeSecretError(err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { error: message || 'Anatomy critic sub-agent failed.' },
      { status: 502 }
    );
  }
}
