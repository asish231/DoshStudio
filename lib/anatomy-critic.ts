/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Anatomy & Hallucination Critic Sub-Agent helpers.
 * Inspects a generated image alongside the original prompt & reference image(s),
 * catches concrete hallucinations (extra/missing limbs, twisted joints, pose drift,
 * broken hands/feet), and builds a SURGICAL in-place repair instruction that
 * keeps the exact same model, pose, character, outfit, camera angle, and background.
 */

export type AnatomySeverity = 'none' | 'minor' | 'critical';

export interface AnatomyLimbCounts {
  arms: number;
  legs: number;
  hands: number;
  feet: number;
}

export interface AnatomyCritiqueResult {
  passed: boolean;
  severity: AnatomySeverity;
  limbCounts: AnatomyLimbCounts;
  poseMatch: boolean;
  bodyBuildMatch: boolean;
  outfitMatch: boolean;
  identityMatch: boolean;
  defects: string[];
  surgicalRepairInstruction: string;
  summary: string;
  provider?: string;
  model?: string;
}

export const ANATOMY_CRITIC_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: [
    'passed',
    'severity',
    'limbCounts',
    'poseMatch',
    'bodyBuildMatch',
    'outfitMatch',
    'identityMatch',
    'defects',
    'surgicalRepairInstruction',
    'summary',
  ],
  properties: {
    passed: { type: 'boolean' },
    severity: { type: 'string', enum: ['none', 'minor', 'critical'] },
    limbCounts: {
      type: 'object',
      additionalProperties: false,
      required: ['arms', 'legs', 'hands', 'feet'],
      properties: {
        arms: { type: 'integer', minimum: 0, maximum: 12 },
        legs: { type: 'integer', minimum: 0, maximum: 12 },
        hands: { type: 'integer', minimum: 0, maximum: 12 },
        feet: { type: 'integer', minimum: 0, maximum: 12 },
      },
    },
    poseMatch: { type: 'boolean' },
    bodyBuildMatch: { type: 'boolean' },
    outfitMatch: { type: 'boolean' },
    identityMatch: { type: 'boolean' },
    defects: {
      type: 'array',
      items: { type: 'string' },
      maxItems: 6,
    },
    surgicalRepairInstruction: { type: 'string' },
    summary: { type: 'string' },
  },
};

function clampCount(value: unknown, fallback = 2): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(0, Math.min(12, n));
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Returns true when a prompt likely depicts 2+ distinct people/characters so we count
 * limbs per character instead of flagging 4 total arms across two fighters.
 */
export function hasMultipleSubjects(prompt: string): boolean {
  const lower = (prompt || '').toLowerCase();
  return /\b(vs\.?|versus|fighting|fight|duel|battle|crowd|audience|group|two\s+(?:people|characters|fighters|persons|girls|boys|men|women)|three\s+|couple|friends|team)\b/.test(
    lower
  );
}

/**
 * Normalizes and validates raw JSON text returned by the Anatomy Critic sub-agent.
 * Enforces hard limb-count invariants on single-subject scenes so extra arms/legs
 * can never silently pass.
 */
export function parseAnatomyCritiqueJson(
  rawObj: unknown,
  opts?: { allowMultipleSubjects?: boolean }
): AnatomyCritiqueResult {
  const obj =
    rawObj && typeof rawObj === 'object' ? (rawObj as Record<string, unknown>) : {};
  const countsRaw =
    obj.limbCounts && typeof obj.limbCounts === 'object'
      ? (obj.limbCounts as Record<string, unknown>)
      : {};

  const limbCounts: AnatomyLimbCounts = {
    arms: clampCount(countsRaw.arms, 2),
    legs: clampCount(countsRaw.legs, 2),
    hands: clampCount(countsRaw.hands, 2),
    feet: clampCount(countsRaw.feet, 2),
  };

  const defects = Array.isArray(obj.defects)
    ? obj.defects
        .map((d) => (typeof d === 'string' ? d.trim() : ''))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  // Hard sanity checks for extra limbs on single-subject scenes
  const extraLimbs: string[] = [];
  if (!opts?.allowMultipleSubjects) {
    if (limbCounts.arms > 2) extraLimbs.push(`Extra arm detected (${limbCounts.arms} arms total, expected 2)`);
    if (limbCounts.legs > 2) extraLimbs.push(`Extra leg detected (${limbCounts.legs} legs total, expected 2)`);
    if (limbCounts.hands > 2) extraLimbs.push(`Extra hand detected (${limbCounts.hands} hands total, expected 2)`);
    if (limbCounts.feet > 2) extraLimbs.push(`Extra foot detected (${limbCounts.feet} feet total, expected 2)`);
  }

  for (const msg of extraLimbs) {
    if (!defects.some((d) => d.toLowerCase().includes(msg.split(' ')[1]))) {
      defects.unshift(msg);
    }
  }

  const poseMatch = asBool(obj.poseMatch, true);
  const bodyBuildMatch = asBool(obj.bodyBuildMatch, true);
  const outfitMatch = asBool(obj.outfitMatch, true);
  const identityMatch = asBool(obj.identityMatch, true);

  let severity: AnatomySeverity =
    obj.severity === 'critical' || obj.severity === 'minor' || obj.severity === 'none'
      ? obj.severity
      : defects.length > 0
      ? 'minor'
      : 'none';

  if (extraLimbs.length > 0 || !poseMatch || !identityMatch) {
    severity = 'critical';
  } else if (!bodyBuildMatch && severity === 'none') {
    severity = 'minor';
  } else if (defects.length > 0 && severity === 'none') {
    severity = 'minor';
  }

  if (!bodyBuildMatch && !defects.some((d) => /build|thick|slim|proportion|body/i.test(d))) {
    defects.push('Body build/thickness drifted from the character reference (pose guide thickness leaked into character)');
  }

  const passed =
    extraLimbs.length === 0 &&
    severity === 'none' &&
    poseMatch &&
    bodyBuildMatch &&
    outfitMatch &&
    identityMatch &&
    asBool(obj.passed, true);

  const rawRepair =
    typeof obj.surgicalRepairInstruction === 'string' ? obj.surgicalRepairInstruction.trim() : '';
  const surgicalRepairInstruction =
    rawRepair ||
    (defects.length > 0
      ? `Remove/fix ONLY: ${defects.join('; ')}. Keep the exact same pose, camera angle, character identity, hair, outfit, and background unchanged.`
      : '');

  const rawSummary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  const summary =
    rawSummary ||
    (passed
      ? `Clean anatomy (${limbCounts.arms} arms, ${limbCounts.legs} legs, pose & identity locked)`
      : `Flagged (${severity}): ${defects[0] || 'anatomy or pose defect detected'}`);

  return {
    passed,
    severity,
    limbCounts,
    poseMatch,
    bodyBuildMatch,
    outfitMatch,
    identityMatch,
    defects: defects.slice(0, 6),
    surgicalRepairInstruction,
    summary,
  };
}

/**
 * Returns true when the Anatomy Critic found a concrete hallucination worth repairing
 * via a surgical in-place edit pass on the SAME locked model.
 */
export function shouldRunAnatomyRepair(critique: AnatomyCritiqueResult | null | undefined): boolean {
  if (!critique || critique.passed) return false;
  return critique.severity === 'critical' || critique.defects.length > 0;
}

/**
 * Builds a strict surgical edit-only prompt anchored directly to the flawed image
 * so the image generator fixes ONLY the hallucinated defect without changing the
 * posture, character identity, outfit, camera angle, or model.
 */
export function buildSurgicalRepairPrompt(params: {
  originalGoal: string;
  critique: AnatomyCritiqueResult;
  hasReferenceImages?: boolean;
  userFeedbackNote?: string;
}): string {
  const defectBullets = params.critique.defects.length
    ? params.critique.defects.map((d) => `- ${d}`).join('\n')
    : '- Fix the detected anatomical or pose hallucination cleanly.';

  const lines = [
    'SURGICAL IN-PLACE ANATOMY REPAIR (do NOT regenerate from scratch, do NOT change the pose or character):',
    `DEFECTS FOUND IN THE ATTACHED IMAGE:\n${defectBullets}`,
    `EXACT FIX TO APPLY:\n${params.critique.surgicalRepairInstruction}`,
    'STRICT PRESERVATION LOCK (keep 100% identical to the attached image & references):',
    '- Keep the EXACT same character face, hair, expression, body build/thickness (slimness, waist, thighs, hips, arms, bust), outfit, colors, and art style from the character reference.',
    '- Keep the EXACT same body posture, joint angles, camera angle, framing, and background.',
    '- Ensure strictly normal human limb counts (2 arms, 2 hands, 2 legs, 2 feet total).',
    params.hasReferenceImages
      ? '- Use the additional attached reference image(s) only to confirm the true pose angles and outfit details.'
      : '',
    params.userFeedbackNote?.trim() ? `USER REQUESTED FIX: ${params.userFeedbackNote.trim()}` : '',
    `ORIGINAL LOCKED GOAL: ${params.originalGoal.trim()}`,
  ].filter(Boolean);

  return lines.join('\n');
}
