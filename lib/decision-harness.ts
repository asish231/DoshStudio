/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import type { ImageEditModelId, TextToImageModelId } from './models';

export type DecisionActionKind =
  | 'chat_reply'
  | 'ask_clarifying_details'
  | 'ask_style_with_refs'
  | 'manual_surgical_tool'
  | 'segment_image_edit'
  | 'text_to_image';

export type DecisionRecommendedTool =
  | 'none'
  | 'recolor_segment'
  | 'remove_segment'
  | 'remove_background'
  | 'relight_image'
  | 'color_grade'
  | 'auto_segment'
  | 'image_edit'
  | 'text_to_image';

export type DecisionCostTier =
  | 'chat_only'
  | 'manual_zero_cost'
  | 'segment_edit_low'
  | 'full_gen_high';

export type DecisionReviewAction =
  | 'accept'
  | 'surgical_crop_edit'
  | 'revert_and_retry'
  | 'switch_manual_tool'
  | 'ask_user';

export type DecisionDetectedIssue =
  | 'none'
  | 'identity_drift'
  | 'prompt_mismatch'
  | 'artifacts_blur'
  | 'bad_lighting_color'
  | 'unwanted_background_change';

export interface RouteDecisionResult {
  needsTool: boolean;
  needsToolProb: number;
  actionKind: DecisionActionKind;
  rawActionKind: DecisionActionKind;
  actionConfidence: number;
  actionProbabilities: Record<string, number>;
  shouldSearchReferences: boolean;
  searchProb: number;
  needsMultiAgent: boolean;
  multiAgentProb: number;
  costScore: number; // 0..3
  costTier: DecisionCostTier;
  recommendedTool: DecisionRecommendedTool;
  recommendedT2iModel: TextToImageModelId;
  recommendedEditModel: ImageEditModelId;
  contractEnforced: boolean;
  contractReason: string;
  isUnderspecified: boolean;
  underspecifiedProb: number;
  isComplexMultiEdit: boolean;
  model: 'gemini-decision-2';
}

export interface ReviewDecisionResult {
  meetsRequest: boolean;
  meetsRequestProb: number;
  identityPreserved: boolean;
  identityProb: number;
  qualityScore: number; // 0..4 expected index
  qualityNormalized: number; // 0..100
  qualityLabel: string;
  detectedIssue: DecisionDetectedIssue;
  issueConfidence: number;
  nextAction: DecisionReviewAction;
  nextActionConfidence: number;
  reason: string;
  model: 'gemini-decision-2';
}

export interface ToolContractInput {
  hasCanvasImage: boolean;
  hasReferenceImage: boolean;
  hasSelectedSegment: boolean;
  userConfirmedStyle: boolean;
  prompt: string;
  needsToolProb: number;
  rawActionKind: DecisionActionKind;
  actionConfidence: number;
  searchProb: number;
  multiAgentProb: number;
  costScore: number;
  recommendedTool: DecisionRecommendedTool;
  recommendedT2iModel: TextToImageModelId;
  recommendedEditModel: ImageEditModelId;
  actionProbabilities: Record<string, number>;
  underspecifiedProb?: number;
}

const COST_TIERS: DecisionCostTier[] = [
  'chat_only',
  'manual_zero_cost',
  'segment_edit_low',
  'full_gen_high',
];

export const QUALITY_RUBRIC_LABELS = [
  'Broken artifacts or unreadable output',
  'Poor quality — needs retry',
  'Acceptable with minor flaws',
  'Good clean studio quality',
  'Exceptional magazine-grade result',
] as const;

export function mapCostScoreToTier(score: number): DecisionCostTier {
  const idx = Math.max(0, Math.min(3, Math.round(score)));
  return COST_TIERS[idx];
}

/**
 * Detects whether a reply is a short confirmation/selection (like "1", "yes", "first",
 * "no more questions") so the studio never overwrites the locked creative brief with it.
 */
export function isShortConfirmationReply(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  if (!lower) return true;
  if (/^[1-9]$/.test(lower)) return true;
  if (/^(option\s*\d+|style\s*\d+|first|second|third|fourth|1st|2nd|3rd|4th)\b/.test(lower)) {
    return true;
  }
  if (
    /^(yes|yep|yeah|sure|ok|okay|go|go ahead|proceed|create it|generate|generate it|do it|make it|just do it|no more questions)\b/.test(
      lower
    ) &&
    lower.length < 64
  ) {
    return true;
  }
  return false;
}

/**
 * Detects whether a user reply clearly picks/confirms a style direction so the
 * harness unlocks generation instead of asking again.
 */
export function hasExplicitStyleConfirmation(prompt: string, previousAskedStyle: boolean): boolean {
  const lower = prompt.trim().toLowerCase();
  if (!lower) return false;
  if (
    /\b(generate now|go ahead|just generate|use option|pick option|style \d|option \d|proceed with|looks good, generate|make it now|skip references|no more questions|create it now|just create it)\b/.test(
      lower
    )
  ) {
    return true;
  }
  if (previousAskedStyle) {
    if (/\b(wait|cancel|stop|hold on|not yet)\b/.test(lower)) return false;
    // Accept single digits ("1", "2", "3"), ordinals ("first"), or any non-cancel direct answer
    if (isShortConfirmationReply(lower) || lower.length >= 1) return true;
  }
  return false;
}

export function isHalfBakedPrompt(prompt: string): boolean {
  const clean = prompt.trim().toLowerCase();
  if (!clean) return true;
  const words = clean.split(/\s+/).filter(Boolean);
  if (
    /^(hi|hello|hey|help|thanks|thank you|ok|okay|yes|no|undo|redo|stop)\b/.test(clean)
  ) {
    return false;
  }
  if (
    words.length <= 3 &&
    /\b(make|edit|fix|change|improve|better|cool|nice|image|photo|pic|art|something|this|it)\b/.test(
      clean
    ) &&
    !/(remove background|grayscale|black and white|relight|auto segment|solid pink|matte black)/.test(
      clean
    )
  ) {
    return true;
  }
  return false;
}

export function detectCompoundEditClauses(prompt: string): string[] {
  const raw = prompt.trim();
  if (!raw) return [];
  const parts = raw
    .split(/\s*(?:,|;|\band also\b|\band then\b|\bplus\b|\balso\b|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  // Keep compound list only when >= 2 genuinely distinct editing clauses exist
  if (parts.length >= 2) {
    return parts.slice(0, 6);
  }
  return [raw];
}

/**
 * Deterministic Tool Contract enforced on top of Gemini Decision 2 probabilities:
 * - Never run image generation blindly without a reference image or confirmed style choice.
 * - Never act on a half-baked/vague prompt — ask clarifying details first.
 * - Prefer cheapest capable path (chat -> manual surgical tool -> segment edit -> full gen).
 * - Never run image_edit without a canvas image.
 */
export function evaluateToolContract(input: ToolContractInput): RouteDecisionResult {
  const needsTool = input.needsToolProb >= 0.45;
  const underspecifiedProb = input.underspecifiedProb ?? 0;
  const heuristicHalf = !input.userConfirmedStyle && isHalfBakedPrompt(input.prompt);
  const isUnderspecified =
    !input.userConfirmedStyle && (underspecifiedProb >= 0.68 || heuristicHalf);
  const clauses = detectCompoundEditClauses(input.prompt);
  const isComplexMultiEdit = clauses.length >= 2;

  let actionKind: DecisionActionKind = input.rawActionKind;
  let recommendedTool: DecisionRecommendedTool = input.recommendedTool;
  let contractEnforced = false;
  let contractReason = `Decision 2 routed to ${input.rawActionKind} (${Math.round(
    input.actionConfidence * 100
  )}% confidence).`;

  if (
    isUnderspecified &&
    input.rawActionKind !== 'chat_reply' &&
    input.rawActionKind !== 'manual_surgical_tool'
  ) {
    actionKind = 'ask_clarifying_details';
    recommendedTool = 'none';
    contractEnforced = true;
    contractReason =
      'Prompt is underspecified — asking concise clarifying details before touching the canvas.';
  } else if (!needsTool && input.actionConfidence < 0.72) {
    actionKind = 'chat_reply';
    recommendedTool = 'none';
    contractEnforced = input.rawActionKind !== 'chat_reply';
    contractReason = 'Tool probability below gate — replying conversationally first.';
  } else if (actionKind === 'text_to_image' && !input.hasReferenceImage && !input.userConfirmedStyle) {
    actionKind = 'ask_style_with_refs';
    recommendedTool = 'none';
    contractEnforced = true;
    contractReason =
      'No reference image or style choice yet — researching online references and asking style before generating.';
  } else if (
    (actionKind === 'segment_image_edit' || actionKind === 'manual_surgical_tool') &&
    !input.hasCanvasImage
  ) {
    if (input.hasReferenceImage || input.userConfirmedStyle) {
      actionKind = 'text_to_image';
      recommendedTool = 'text_to_image';
    } else {
      actionKind = 'ask_style_with_refs';
      recommendedTool = 'none';
    }
    contractEnforced = true;
    contractReason = 'Canvas is blank — cannot run edit tool yet; switching to reference + style research first.';
  } else if (
    actionKind === 'segment_image_edit' &&
    !isComplexMultiEdit &&
    input.costScore <= 1.25 &&
    input.hasSelectedSegment &&
    ['recolor_segment', 'remove_segment', 'relight_image', 'color_grade'].includes(recommendedTool)
  ) {
    actionKind = 'manual_surgical_tool';
    contractEnforced = true;
    contractReason = 'Cheaper zero-cost surgical tool can handle this segment edit without regeneration.';
  }

  const shouldSearchReferences =
    actionKind === 'ask_style_with_refs' ||
    actionKind === 'ask_clarifying_details' ||
    (input.searchProb >= 0.55 && !input.hasReferenceImage);

  return {
    needsTool,
    needsToolProb: Number(input.needsToolProb.toFixed(3)),
    actionKind,
    rawActionKind: input.rawActionKind,
    actionConfidence: Number(input.actionConfidence.toFixed(3)),
    actionProbabilities: input.actionProbabilities,
    shouldSearchReferences,
    searchProb: Number(input.searchProb.toFixed(3)),
    needsMultiAgent: input.multiAgentProb >= 0.58 || isComplexMultiEdit,
    multiAgentProb: Number(input.multiAgentProb.toFixed(3)),
    costScore: Number(input.costScore.toFixed(2)),
    costTier: mapCostScoreToTier(
      actionKind === 'chat_reply' ||
        actionKind === 'ask_style_with_refs' ||
        actionKind === 'ask_clarifying_details'
        ? 0
        : actionKind === 'manual_surgical_tool'
        ? 1
        : actionKind === 'segment_image_edit'
        ? 2
        : 3
    ),
    recommendedTool,
    recommendedT2iModel: input.recommendedT2iModel,
    recommendedEditModel: input.recommendedEditModel,
    contractEnforced,
    contractReason,
    isUnderspecified,
    underspecifiedProb: Number(underspecifiedProb.toFixed(3)),
    isComplexMultiEdit,
    model: 'gemini-decision-2',
  };
}

/**
 * Combines Gemini Decision 2 visual QA probabilities with deterministic pixel SSIM
 * checks so the auto-upgrade loop makes calibrated accept / crop-edit / revert-retry decisions.
 */
export function combineReviewVerdict(params: {
  meetsRequestProb: number;
  identityProb: number;
  qualityScore: number; // 0..4
  detectedIssue: DecisionDetectedIssue;
  issueConfidence: number;
  modelNextAction: DecisionReviewAction;
  nextActionConfidence: number;
  isEdit: boolean;
  protectedSSIM?: number; // 0..1
  iteration: number;
  maxIterations: number;
}): ReviewDecisionResult {
  const meetsRequest = params.meetsRequestProb >= 0.62;
  const ssimOk = !params.isEdit || params.protectedSSIM === undefined || params.protectedSSIM >= 0.78;
  const identityPreserved = !params.isEdit || (params.identityProb >= 0.62 && ssimOk);
  const qualityNormalized = Math.round(Math.max(0, Math.min(100, (params.qualityScore / 4) * 100)));
  const qIdx = Math.max(0, Math.min(4, Math.round(params.qualityScore)));
  const qualityLabel = QUALITY_RUBRIC_LABELS[qIdx];

  let nextAction: DecisionReviewAction = params.modelNextAction;
  let reason = `Quality ${qualityNormalized}/100 · matches prompt ${Math.round(
    params.meetsRequestProb * 100
  )}%`;

  if (meetsRequest && identityPreserved && params.qualityScore >= 2.6) {
    nextAction = 'accept';
    reason += ' — accepted as clean studio output.';
  } else if (params.iteration >= params.maxIterations) {
    nextAction = params.isEdit && !identityPreserved ? 'switch_manual_tool' : 'ask_user';
    reason += ` — reached max ${params.maxIterations} auto-upgrade loops; handing back control.`;
  } else if (!identityPreserved) {
    nextAction = params.protectedSSIM !== undefined && params.protectedSSIM < 0.72
      ? 'switch_manual_tool'
      : 'surgical_crop_edit';
    reason += ' — identity/posture drift detected; isolating region or reverting to manual tool.';
  } else if (params.detectedIssue === 'bad_lighting_color') {
    nextAction = 'switch_manual_tool';
    reason += ' — lighting/color mismatch can be corrected cleanly with non-destructive adjustments.';
  } else if (
    params.detectedIssue === 'artifacts_blur' ||
    params.detectedIssue === 'prompt_mismatch' ||
    params.detectedIssue === 'unwanted_background_change'
  ) {
    nextAction = params.isEdit ? 'surgical_crop_edit' : 'revert_and_retry';
    reason += ` — detected ${params.detectedIssue.replace(/_/g, ' ')}; auto-upgrading.`;
  }

  return {
    meetsRequest,
    meetsRequestProb: Number(params.meetsRequestProb.toFixed(3)),
    identityPreserved,
    identityProb: Number(params.identityProb.toFixed(3)),
    qualityScore: Number(params.qualityScore.toFixed(2)),
    qualityNormalized,
    qualityLabel,
    detectedIssue: params.detectedIssue,
    issueConfidence: Number(params.issueConfidence.toFixed(3)),
    nextAction,
    nextActionConfidence: Number(params.nextActionConfidence.toFixed(3)),
    reason,
    model: 'gemini-decision-2',
  };
}

/**
 * Extracts clickable style option pills from a structured Gemini response when
 * asking the user to pick a style direction before generating.
 */
export function extractStyleOptions(text: string): string[] {
  const boldOptions: string[] = [];
  const plainOptions: string[] = [];
  const isQuestionLine = (raw: string, candidate: string) =>
    raw.includes('?') ||
    candidate.includes('?') ||
    /^(what|which|how|where|when|why|are|is|do|does|did|should|would|could|can|will)\b/i.test(
      candidate
    );

  for (const raw of text.split('\n')) {
    const boldMatch = raw.match(/^\s*(?:[-*]|\d+[.)])\s+\*\*([^*:\n]{3,44})\*\*\s*(?::|—|-|$)/);
    if (boldMatch) {
      const candidate = boldMatch[1].trim();
      if (!isQuestionLine(raw, candidate) && !boldOptions.includes(candidate)) {
        boldOptions.push(candidate);
      }
      if (boldOptions.length >= 4) break;
      continue;
    }
    const plainMatch = raw.match(/^\s*(?:[-*]|\d+[.)])\s+([^:*\n]{4,44}):\s+\S/);
    if (plainMatch) {
      const candidate = plainMatch[1].trim();
      if (!isQuestionLine(raw, candidate) && !plainOptions.includes(candidate)) {
        plainOptions.push(candidate);
      }
    }
  }
  return (boldOptions.length > 0 ? boldOptions : plainOptions).slice(0, 4);
}

export function buildRefinedRetryPrompt(
  originalPrompt: string,
  review: ReviewDecisionResult
): string {
  const fixes: Record<DecisionDetectedIssue, string> = {
    none: 'sharper detail and cleaner solid color separation',
    identity_drift: 'strictly preserve the original face, expression, hair, and exact body pose',
    prompt_mismatch: 'follow every requested subject, object, and color detail accurately',
    artifacts_blur: 'crisp edges, clean anatomy, high sharpness, zero blur or warping',
    bad_lighting_color: 'intentional solid colors, balanced studio exposure, natural contrast, no muddy tint',
    unwanted_background_change: 'preserve the original background lighting, depth, and geometry exactly',
  };
  return `${originalPrompt.trim()}. Refinement: ${fixes[review.detectedIssue]}.`;
}

/**
 * Picks the next allowlisted model to try on failure or QA mismatch so retries
 * stay productive without leaving the approved model catalog.
 */
export function pickFallbackModel(params: {
  mode: 'text_to_image' | 'image_edit';
  attemptedModels: string[];
}): TextToImageModelId | ImageEditModelId | null {
  const order: Array<TextToImageModelId | ImageEditModelId> =
    params.mode === 'image_edit'
      ? ['google/nano-banana-2.1/edit', 'openai/gpt-image-2/edit']
      : [
          'google/nano-banana-2.1',
          'openai/gpt-image-2',
          'fal-ai/flux/dev',
          'fal-ai/flux/schnell',
        ];
  const attempted = new Set(params.attemptedModels);
  return order.find((m) => !attempted.has(m)) ?? null;
}

/**
 * Anchors retry prompts directly to the locked creative goal so multi-round
 * retries never drift away from the user's original intent.
 */
export function buildGoalAnchoredRetryPrompt(params: {
  goalPrompt: string;
  review: ReviewDecisionResult | null;
  repairInstruction?: string;
}): string {
  const base = params.goalPrompt.trim();
  const parts = [base];
  if (params.review) {
    parts.push(
      `Strictly satisfy every element requested above (${params.review.detectedIssue.replace(/_/g, ' ')} fix).`
    );
  }
  if (params.repairInstruction?.trim()) {
    parts.push(params.repairInstruction.trim());
  }
  return parts.join(' ');
}
