/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Mannequin-First Multi-Angle Pipeline & Dual-Judge Consensus Selector.
 *
 * Instead of inflating flat 2D pixels with 3D heuristics, when a different camera
 * angle or complex pose is requested:
 * 1. Builds (or accepts) a clean 2D anatomical mannequin blueprint locking exact
 *    perspective, joint angles, and foreshortening.
 * 2. Generates 2–3 controlled candidates anchored to BOTH the character reference
 *    and the approved mannequin blueprint on the SAME locked model.
 * 3. Scores EVERY candidate with BOTH independent judges:
 *    - Judge A: Gemini Decision 2 (calibrated prompt/identity/craft probabilities)
 *    - Judge B: Vision LLM Anatomy Critic (limb counts, joints, pose/outfit match)
 * 4. Picks the confidence-weighted consensus winner (hard-penalizing extra limbs
 *    or broken joints), triggers a surgical repair pass if all candidates have
 *    defects, or flags a tiebreak when judges strongly disagree.
 */
import type { AnatomyCritiqueResult } from './anatomy-critic';
import type { ReviewDecisionResult } from './decision-harness';

export interface DualJudgeCandidate {
  pass: number;
  imageUrl: string;
  model: string;
  decisionScore: number; // 0..100 from Gemini Decision 2
  decisionConfidence: number; // 0..1 confidence from Gemini Decision 2
  anatomyScore: number; // 0..100 derived from Anatomy Critic
  anatomyCritique: AnatomyCritiqueResult | null;
  reviewVerdict: ReviewDecisionResult | null;
  consensusScore: number; // 0..100 weighted + gated score
  disagreementDelta: number; // |decisionScore - anatomyScore|
  criticalDefect: boolean;
  summary: string;
}

export interface DualJudgeRankingResult {
  ranked: DualJudgeCandidate[];
  winner: DualJudgeCandidate | null;
  runnerUp: DualJudgeCandidate | null;
  needsHumanTiebreak: boolean;
  rationale: string;
}

const SIMPLE_EDIT_RE =
  /\b(recolor|color grade|brightness|exposure|contrast|saturation|vignette|crop|smart crop|remove background|grayscale|black and white|add text|watermark|drop shadow|upscale|sharpen|blur|warm|cooler|darker|brighter)\b/i;

const ANGLE_OR_POSE_RE =
  /\b(camera angle|different angle|new angle|another angle|overhead|top[- ]down|bird'?s? eye|worm'?s? eye|low[- ]angle|high[- ]angle|side view|side profile|rear view|back view|from behind|from above|from below|3\/4 view|three[- ]quarter view|turn around|turnaround|change (?:the )?pose|new pose|different pose|complex pose|twisted pose|foreshorten|reclining|crouching|kneeling|bending over|catching breath|mid[- ]air|jumping pose|dynamic pose|action pose|mannequin|pose blueprint)\b/i;

/**
 * Returns true when a prompt asks for a new camera angle or complex body pose
 * where generating a 2D anatomical mannequin blueprint first meaningfully improves accuracy.
 * Never triggers on simple recolors, lighting tweaks, crops, or text overlays.
 */
export function detectAngleOrPoseIntent(prompt: string): boolean {
  const clean = (prompt || '').trim();
  if (!clean) return false;
  if (/^\/pose\b/i.test(clean)) return true;
  if (!ANGLE_OR_POSE_RE.test(clean)) return false;
  // If user clearly asked for a simple non-pose edit without explicit angle keywords, skip
  if (SIMPLE_EDIT_RE.test(clean) && !/\b(angle|behind|overhead|reclining|pose|turnaround|from above|from below)\b/i.test(clean)) {
    return false;
  }
  return true;
}

/**
 * Detects whether the user already attached a pose/mannequin reference sketch
 * so we reuse their exact blueprint instead of generating a new mannequin.
 */
export function userProvidedPoseReference(prompt: string, referenceCount: number): boolean {
  if (referenceCount <= 0) return false;
  const lower = (prompt || '').toLowerCase();
  if (/\b(this pose|this posture|same pose|pose reference|mannequin|attached pose|in this reference|match(?:ing)? (?:the )?pose)\b/.test(lower)) {
    return true;
  }
  // When 2+ references are attached alongside an angle/pose request, treat ref #2 as pose guide
  return referenceCount >= 2;
}

/**
 * Builds the prompt for Step 1: a clean, featureless 2D anatomical mannequin blueprint
 * showing ONLY bone angles, foreshortening, joint circles, and target camera angle.
 */
export function buildMannequinBlueprintPrompt(params: {
  userRequest: string;
  hasCharacterRef: boolean;
}): string {
  const cleanedReq = params.userRequest.replace(/^\/pose\s*/i, '').trim();
  return [
    'Draw a clean, featureless 2D anatomical pose mannequin blueprint for an animation artist.',
    `TARGET POSE & CAMERA ANGLE: ${cleanedReq}`,
    'VISUAL FORMAT (strict figure-drawing lay-figure style):',
    '- Smooth matte pale lavender-grey mannequin body with clean dark outline strokes.',
    '- Subtle anatomical centerline crosshairs on head, chest, pelvis, and limbs plus soft pink joint circles at shoulders, elbows, wrists, knees, and ankles.',
    '- ZERO face features (blank oval head with crosshairs only), ZERO hair, ZERO clothing, ZERO accessories, ZERO text, ZERO watermarks, ZERO background props.',
    '- Strictly accurate human proportions and limb counts: EXACTLY 2 arms, 2 hands, 2 legs, 2 feet.',
    '- Flat uniform solid light cool-grey studio background (#E6EAF0) with generous margins on all 4 sides and zero cropping.',
    params.hasCharacterRef
      ? '- Match the approximate body proportions/build of the attached character reference, but draw ONLY the blank pose mannequin.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Builds the prompt for Step 2: rendering the final character anchored simultaneously
 * to the character/outfit reference AND the approved mannequin blueprint.
 */
export function buildMannequinGuidedRenderPrompt(params: {
  userRequest: string;
  hasCharacterRef: boolean;
  hasMannequinRef: boolean;
}): string {
  const cleanedReq = params.userRequest.replace(/^\/pose\s*/i, '').trim();
  const lines = [
    `LOCKED GOAL: ${cleanedReq}`,
    params.hasCharacterRef && params.hasMannequinRef
      ? 'REFERENCE ROLES: Use Image 1 strictly for character identity, face, hair, TRUE body build/proportions/thickness (slender/lean/athletic waist, thighs, hips, arms, chest), outfit, colors, and art style. Use Image 2 strictly for bone angles, joint positions, limb paths, foreshortening, framing, and camera angle — NEVER copy the pose sketch/mannequin body thickness, thigh/hip width, bust size, hair length, or clothing cut.'
      : params.hasMannequinRef
      ? 'POSE LOCK: Follow the exact body pose, limb angles, foreshortening, and camera angle of the attached mannequin reference.'
      : 'IDENTITY LOCK: Preserve the exact character identity, face, hair, outfit, and art style from the attached reference.',
    'STRICT ANTI-HALLUCINATION RULES:',
    '- Exactly normal human limb counts (2 arms, 2 hands, 2 legs, 2 feet total).',
    '- Never render purple mannequin lines, joint circles, crosshairs, grid overlays, or text.',
    '- Keep anatomically natural joint bends, hands/fingers, and feet/toes.',
    '- Clean neutral studio backdrop (#E6EAF0) with generous margins unless the prompt specifies another setting.',
  ];
  return lines.join('\n');
}

/**
 * Converts an Anatomy Critic result into a calibrated 0..100 score.
 */
export function computeAnatomyScore(critique: AnatomyCritiqueResult | null): number {
  if (!critique) return 65; // Neutral when critic is unavailable offline
  if (critique.passed && critique.severity === 'none') {
    return 94;
  }
  const extraCount =
    Math.max(0, critique.limbCounts.arms - 2) +
    Math.max(0, critique.limbCounts.legs - 2) +
    Math.max(0, critique.limbCounts.hands - 2) +
    Math.max(0, critique.limbCounts.feet - 2);
  if (critique.severity === 'critical' || extraCount > 0 || !critique.poseMatch || !critique.identityMatch) {
    const base = !critique.poseMatch || !critique.identityMatch ? 36 : 30;
    return Math.max(8, base - extraCount * 10 - Math.max(0, critique.defects.length - 1) * 4);
  }
  if (!critique.bodyBuildMatch) {
    return Math.max(36, 56 - critique.defects.length * 6);
  }
  // Minor localized defect
  return Math.max(38, 68 - critique.defects.length * 8);
}

/**
 * Combines Gemini Decision 2 + Vision LLM Anatomy Critic into a confidence-weighted
 * consensus score and ranks all generated candidates.
 */
export function rankDualJudgeCandidates(
  rawCandidates: Array<{
    pass: number;
    imageUrl: string;
    model: string;
    reviewVerdict: ReviewDecisionResult | null;
    anatomyCritique: AnatomyCritiqueResult | null;
  }>
): DualJudgeRankingResult {
  if (rawCandidates.length === 0) {
    return {
      ranked: [],
      winner: null,
      runnerUp: null,
      needsHumanTiebreak: false,
      rationale: 'No candidates were generated.',
    };
  }

  const scored: DualJudgeCandidate[] = rawCandidates.map((c) => {
    const decisionScore = c.reviewVerdict ? c.reviewVerdict.qualityNormalized : 65;
    const decisionConfidence = c.reviewVerdict
      ? Math.max(0.2, Math.min(1, c.reviewVerdict.meetsRequestProb * 0.5 + c.reviewVerdict.issueConfidence * 0.5))
      : 0.35;
    const anatomyScore = computeAnatomyScore(c.anatomyCritique);
    const hasAnatomy = Boolean(c.anatomyCritique);
    const criticalDefect = Boolean(
      c.anatomyCritique &&
        (c.anatomyCritique.severity === 'critical' ||
          c.anatomyCritique.limbCounts.arms > 2 ||
          c.anatomyCritique.limbCounts.legs > 2 ||
          !c.anatomyCritique.poseMatch ||
          !c.anatomyCritique.bodyBuildMatch ||
          !c.anatomyCritique.identityMatch)
    );

    const wDecision = c.reviewVerdict ? 0.45 * (0.65 + 0.35 * decisionConfidence) : 0.15;
    const wAnatomy = hasAnatomy ? 0.55 : 0.25;
    const rawWeighted = (decisionScore * wDecision + anatomyScore * wAnatomy) / (wDecision + wAnatomy);
    const gatedScore = criticalDefect ? Math.max(0, rawWeighted - 35) : rawWeighted;
    const consensusScore = Math.round(Math.max(0, Math.min(100, gatedScore)));
    const disagreementDelta = Math.round(Math.abs(decisionScore - anatomyScore));

    const summary = criticalDefect
      ? `Consensus ${consensusScore}/100 [CRITICAL] · Decision ${decisionScore} · Anatomy ${anatomyScore} (${c.anatomyCritique?.defects[0] ?? 'defect'})`
      : `Consensus ${consensusScore}/100 · Decision ${decisionScore} · Anatomy ${anatomyScore}${c.anatomyCritique ? ` (${c.anatomyCritique.limbCounts.arms}a/${c.anatomyCritique.limbCounts.legs}l)` : ''}`;

    return {
      pass: c.pass,
      imageUrl: c.imageUrl,
      model: c.model,
      decisionScore,
      decisionConfidence,
      anatomyScore,
      anatomyCritique: c.anatomyCritique,
      reviewVerdict: c.reviewVerdict,
      consensusScore,
      disagreementDelta,
      criticalDefect,
      summary,
    };
  });

  const ranked = [...scored].sort((a, b) => {
    if (a.criticalDefect !== b.criticalDefect) return a.criticalDefect ? 1 : -1;
    if (b.consensusScore !== a.consensusScore) return b.consensusScore - a.consensusScore;
    return b.anatomyScore - a.anatomyScore;
  });

  const winner = ranked[0] ?? null;
  const runnerUp = ranked[1] ?? null;
  const judgesDisagree = Boolean(
    winner &&
      winner.reviewVerdict &&
      winner.anatomyCritique &&
      winner.disagreementDelta >= 25
  );
  const closeCall = Boolean(
    winner &&
      runnerUp &&
      !winner.criticalDefect &&
      !runnerUp.criticalDefect &&
      Math.abs(winner.consensusScore - runnerUp.consensusScore) <= 5
  );
  const needsHumanTiebreak = judgesDisagree || closeCall;

  const rationale = !winner
    ? 'No winning candidate.'
    : judgesDisagree
    ? `Judges disagreed by ${winner.disagreementDelta} pts on Pass ${winner.pass} (Decision ${winner.decisionScore} vs Anatomy ${winner.anatomyScore}) — review top candidates in chat.`
    : closeCall && runnerUp
    ? `Close consensus (${winner.consensusScore} vs ${runnerUp.consensusScore}) between Pass ${winner.pass} and Pass ${runnerUp.pass} — both clean, pick your favorite in chat.`
    : `Selected Pass ${winner.pass} (${winner.consensusScore}/100 consensus · Decision ${winner.decisionScore} · Anatomy ${winner.anatomyScore}).`;

  return {
    ranked,
    winner,
    runnerUp,
    needsHumanTiebreak,
    rationale,
  };
}
