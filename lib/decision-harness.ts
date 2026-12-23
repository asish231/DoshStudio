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
  | 'layer_adjust'
  | 'add_text'
  | 'smart_crop'
  | 'canvas_adjust'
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
  | 'duplicate_entity'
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
  noDuplicateProb?: number;
  duplicateDetected?: boolean;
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

export interface ArtifactReverifyResult {
  passed: boolean;
  score: number; // 0..100
  matchesContextProb: number;
  singletonCleanProb: number;
  cleanIsolationProb: number;
  duplicateDetected: boolean;
  detectedIssue: 'none' | 'duplicate_entity' | 'context_mismatch' | 'cluttered_edges' | 'artifacts_blur';
  reason: string;
  repairInstruction: string;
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

export function allowsExplicitDuplicates(prompt: string): boolean {
  return /\b(clone|clones|cloned|twin|twins|duplicate|duplicates|copies|multiple of the same|shadow clone|mirror copy)\b/i.test(
    prompt
  );
}

/**
 * Builds a strict singleton exclusion instruction preventing unique characters/fighters
 * from being cloned into the spectator crowd, audience, or background.
 */
export function buildSingletonExclusionInstruction(
  entityNames: string[],
  options?: { allowDuplicates?: boolean; audiencePresent?: boolean }
): string {
  const unique = Array.from(
    new Set(entityNames.map((n) => n.trim()).filter((n) => n.length >= 2))
  ).slice(0, 8);
  if (unique.length === 0 || options?.allowDuplicates) return '';
  const list = unique.join(', ');
  const crowdClause = options?.audiencePresent
    ? ' Every spectator, judge, or audience member MUST be a completely distinct background character who does NOT look like, wear the outfit of, or copy any of those locked characters.'
    : '';
  return `SINGLETON IDENTITY LOCK: Each named entity (${list}) MUST appear EXACTLY ONCE in the entire frame at its assigned position. ZERO clones, ZERO duplicates, ZERO second copy sitting in the crowd, foreground, or background.${crowdClause}`;
}

export function extractSceneRequirements(prompt: string): string[] {
  const raw = prompt.trim();
  if (!raw) return [];
  const lower = raw.toLowerCase();
  const reqs: string[] = [];
  reqs.push(`Core request: ${raw.slice(0, 140)}`);

  const actionMatch = lower.match(
    /\b(fighting|battle|battling|punching|kicking|clashing|dodging|attacking|charging|flying|running|jumping|chasing|exploding|firing|casting|racing|swimming|dancing)\b/
  );
  if (actionMatch) {
    reqs.push(
      `Action MUST clearly show "${actionMatch[1]}" with dynamic motion poses, tension, and energy, NOT standing calmly, smiling, or posing still`
    );
  }
  const vsMatch = raw.match(/\b([a-z0-9']+)\s+(?:fighting|vs\.?|versus|battling|against)\s+([a-z0-9']+)/i);
  if (vsMatch) {
    reqs.push(`Both characters clearly visible and interacting in combat: ${vsMatch[1]} and ${vsMatch[2]}`);
  }
  if (
    !allowsExplicitDuplicates(raw) &&
    (vsMatch || /\b(audience|spectators?|crowd|stadium|tournament|universe|fighters?|contestants?|arena|stands|seats)\b/i.test(lower))
  ) {
    reqs.push(
      'Singleton entity rule: each named fighter/contestant appears EXACTLY ONCE in the scene; never duplicate a fighter inside the audience, crowd, or background'
    );
  }
  if (/\b(anime|manga|cel[- ]shad|cartoon|photoreal|realistic|cinematic|editorial|oil paint|watercolor)\b/i.test(raw)) {
    const m = raw.match(/\b(anime|manga|cel[- ]shad\w*|cartoon|photoreal\w*|realistic|cinematic|editorial|oil paint\w*|watercolor)\b/i);
    if (m) reqs.push(`Visual style: ${m[1]}`);
  }
  return Array.from(new Set(reqs)).slice(0, 6);
}

/**
 * Detects whether a user reply clearly picks/confirms a style direction so the
 * harness unlocks generation instead of asking again.
 * IMPORTANT: Only pass `previousAskedStyle = true` when the assistant genuinely asked
 * for style/direction options on the previous turn (`session.awaitingStyleForPrompt`),
 * NEVER just because `lockedGoalPrompt` exists (e.g. from "hi").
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
    // Accept single digits ("1", "2", "3"), ordinals ("first"), or concise style picks
    if (isShortConfirmationReply(lower)) return true;
    // Also accept focused style selection phrases (<= 14 words) that aren't a fresh "create/make me a..." request
    const words = lower.split(/\s+/).filter(Boolean);
    const looksLikeNewRequest = /\b(create me|generate a|make me a|draw me|can you make)\b/.test(lower);
    if (words.length <= 14 && !looksLikeNewRequest) return true;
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
  const lowerPrompt = input.prompt.trim().toLowerCase();
  const isLayerOrManualCommand =
    input.hasCanvasImage &&
    /\b(drop shadow|shadow|contrast|brightness|exposure|saturation|blur|opacity|blend mode|dark|darker|brighter|sharper|crop|smart crop|add text|add title|add headline|add caption|watermark|font|bold)\b/i.test(
      lowerPrompt
    );
  const isAddingObjectToCanvas =
    input.hasCanvasImage &&
    !isLayerOrManualCommand &&
    /\b(add|put|place|insert|drop|overlay|include)\s+(?:a|an|the|some)?\s*[a-z]/i.test(lowerPrompt);
  const hasConcreteSegmentColorOrEdit =
    input.hasSelectedSegment &&
    input.prompt.trim().length > 0 &&
    !/^(hi|hello|hey|help|what|why|how)\b/i.test(lowerPrompt);
  const heuristicHalf =
    !input.userConfirmedStyle &&
    !hasConcreteSegmentColorOrEdit &&
    !isLayerOrManualCommand &&
    !isAddingObjectToCanvas &&
    isHalfBakedPrompt(input.prompt);
  const isUnderspecified =
    !input.userConfirmedStyle &&
    !hasConcreteSegmentColorOrEdit &&
    !isLayerOrManualCommand &&
    !isAddingObjectToCanvas &&
    (underspecifiedProb >= 0.68 || heuristicHalf);
  const clauses = detectCompoundEditClauses(input.prompt);
  const isComplexMultiEdit = clauses.length >= 2;

  let actionKind: DecisionActionKind = input.rawActionKind;
  let recommendedTool: DecisionRecommendedTool = input.recommendedTool;
  let contractEnforced = false;
  let contractReason = `Decision 2 routed to ${input.rawActionKind} (${Math.round(
    input.actionConfidence * 100
  )}% confidence).`;

  if (
    input.hasCanvasImage &&
    isLayerOrManualCommand &&
    !isAddingObjectToCanvas &&
    input.rawActionKind !== 'chat_reply' &&
    !/\b(explain|what is|how do|suggest|ideas?)\b/i.test(lowerPrompt)
  ) {
    actionKind = 'manual_surgical_tool';
    if (/\b(crop|smart crop|frame|reframe)\b/i.test(lowerPrompt)) {
      recommendedTool = 'smart_crop';
    } else if (/\b(text|title|headline|caption|watermark|label)\b/i.test(lowerPrompt)) {
      recommendedTool = 'add_text';
    } else if (/\b(shadow|layer|opacity|blend|watch|stone|background|object)\b/i.test(lowerPrompt)) {
      recommendedTool = 'layer_adjust';
    } else {
      recommendedTool = 'canvas_adjust';
    }
    contractEnforced = true;
    contractReason = `Direct studio command routed to zero-cost manual tool (${recommendedTool}).`;
  } else if (isAddingObjectToCanvas && actionKind === 'text_to_image') {
    actionKind = 'segment_image_edit';
    recommendedTool = 'image_edit';
    contractEnforced = true;
    contractReason =
      'Canvas already has an image — preserving base canvas and routing object insertion to layered edit instead of replacing the canvas.';
  } else if (
    hasConcreteSegmentColorOrEdit &&
    (input.rawActionKind === 'ask_clarifying_details' || input.rawActionKind === 'ask_style_with_refs')
  ) {
    actionKind = 'segment_image_edit';
    recommendedTool = 'image_edit';
    contractEnforced = true;
    contractReason = 'Segment is explicitly selected — editing that segment directly without redundant clarification.';
  } else if (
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
  noDuplicateProb?: number;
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
  const duplicateDetected =
    params.detectedIssue === 'duplicate_entity' ||
    (params.noDuplicateProb !== undefined && params.noDuplicateProb < 0.62);
  const resolvedIssue: DecisionDetectedIssue =
    duplicateDetected ? 'duplicate_entity' : params.detectedIssue;
  const qualityNormalized = Math.round(Math.max(0, Math.min(100, (params.qualityScore / 4) * 100)));
  // Honest calibrated label bands aligned strictly with the 0..100 normalized score
  const qualityLabel =
    qualityNormalized >= 88
      ? 'Exceptional magazine-grade result'
      : qualityNormalized >= 74
      ? 'Good clean studio quality'
      : qualityNormalized >= 55
      ? 'Acceptable with minor flaws (needs refinement)'
      : qualityNormalized >= 35
      ? 'Poor quality (needs retry)'
      : 'Broken artifacts or unreadable output';

  let nextAction: DecisionReviewAction = params.modelNextAction;
  let reason = `Quality ${qualityNormalized}/100 · matches prompt ${Math.round(
    params.meetsRequestProb * 100
  )}%`;
  if (params.noDuplicateProb !== undefined) {
    reason += ` · unique ${Math.round(params.noDuplicateProb * 100)}%`;
  }

  if (meetsRequest && identityPreserved && !duplicateDetected && qualityNormalized >= 72) {
    nextAction = 'accept';
    reason += ' accepted as clean studio output.';
  } else if (params.iteration >= params.maxIterations) {
    nextAction = params.isEdit && !identityPreserved ? 'switch_manual_tool' : 'ask_user';
    reason += ` reached max ${params.maxIterations} auto-upgrade loops; handing back control.`;
  } else if (duplicateDetected) {
    nextAction = 'revert_and_retry';
    reason += ' duplicate/cloned entity detected in scene; retrying with singleton lock.';
  } else if (!identityPreserved) {
    nextAction = params.protectedSSIM !== undefined && params.protectedSSIM < 0.72
      ? 'switch_manual_tool'
      : 'surgical_crop_edit';
    reason += ' identity/posture drift detected; isolating region or reverting to manual tool.';
  } else if (resolvedIssue === 'bad_lighting_color') {
    nextAction = 'switch_manual_tool';
    reason += ' lighting/color mismatch can be corrected cleanly with non-destructive adjustments.';
  } else if (
    !meetsRequest ||
    qualityNormalized < 72 ||
    resolvedIssue === 'artifacts_blur' ||
    resolvedIssue === 'prompt_mismatch' ||
    resolvedIssue === 'unwanted_background_change'
  ) {
    nextAction = params.isEdit ? 'surgical_crop_edit' : 'revert_and_retry';
    reason += ` detected ${
      !meetsRequest ? 'contract/prompt mismatch' : resolvedIssue.replace(/_/g, ' ')
    }; auto-upgrading.`;
  }

  return {
    meetsRequest,
    meetsRequestProb: Number(params.meetsRequestProb.toFixed(3)),
    identityPreserved,
    identityProb: Number(params.identityProb.toFixed(3)),
    noDuplicateProb:
      params.noDuplicateProb !== undefined ? Number(params.noDuplicateProb.toFixed(3)) : undefined,
    duplicateDetected,
    qualityScore: Number(params.qualityScore.toFixed(2)),
    qualityNormalized,
    qualityLabel,
    detectedIssue: resolvedIssue,
    issueConfidence: Number(params.issueConfidence.toFixed(3)),
    nextAction,
    nextActionConfidence: Number(params.nextActionConfidence.toFixed(3)),
    reason,
    model: 'gemini-decision-2',
  };
}

export function combineArtifactReverifyVerdict(params: {
  matchesContextProb: number;
  singletonCleanProb: number;
  cleanIsolationProb: number;
  qualityScore: number; // 0..4
  detectedIssue: 'none' | 'duplicate_entity' | 'context_mismatch' | 'cluttered_edges' | 'artifacts_blur';
  artifactLabel: string;
  existingEntities?: string[];
}): ArtifactReverifyResult {
  const score = Math.round(Math.max(0, Math.min(100, (params.qualityScore / 4) * 100)));
  const duplicateDetected =
    params.detectedIssue === 'duplicate_entity' || params.singletonCleanProb < 0.62;
  const resolvedIssue = duplicateDetected ? 'duplicate_entity' : params.detectedIssue;
  const passed =
    !duplicateDetected &&
    params.matchesContextProb >= 0.6 &&
    params.cleanIsolationProb >= 0.55 &&
    score >= 68;

  const existing = (params.existingEntities ?? []).filter(Boolean).slice(0, 6);
  const repairMap: Record<ArtifactReverifyResult['detectedIssue'], string> = {
    none: 'sharper silhouette and cleaner detail',
    duplicate_entity: existing.length
      ? `generate ONLY a single unique "${params.artifactLabel}" object; DO NOT clone or repeat existing scene entities (${existing.join(', ')})`
      : `generate EXACTLY ONE single isolated "${params.artifactLabel}" with zero duplicate copies`,
    context_mismatch: `match the exact style, proportions, and lighting implied by "${params.artifactLabel}" and the active scene context`,
    cluttered_edges: 'strictly pure flat #00FF00 background with zero floor, zero shadows, and clean outer silhouette',
    artifacts_blur: 'crisp focused edges, intact proportions, zero warping or cut-off parts',
  };

  const reason = passed
    ? `Verified ${score}/100 · Context ${Math.round(params.matchesContextProb * 100)}% · Unique ${Math.round(params.singletonCleanProb * 100)}%`
    : `Flagged (${resolvedIssue.replace(/_/g, ' ')}): ${score}/100 · Context ${Math.round(params.matchesContextProb * 100)}% · Unique ${Math.round(params.singletonCleanProb * 100)}%`;

  return {
    passed,
    score,
    matchesContextProb: Number(params.matchesContextProb.toFixed(3)),
    singletonCleanProb: Number(params.singletonCleanProb.toFixed(3)),
    cleanIsolationProb: Number(params.cleanIsolationProb.toFixed(3)),
    duplicateDetected,
    detectedIssue: resolvedIssue,
    reason,
    repairInstruction: repairMap[resolvedIssue],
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
    duplicate_entity:
      'remove ALL duplicate or cloned copies of existing fighters/characters; each named character appears EXACTLY ONCE at its assigned position and any audience/crowd contains only completely distinct non-duplicate figures',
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

export interface RetryAttemptMemory {
  pass: number;
  model?: string;
  score?: number;
  issue?: string;
  reason?: string;
  userNote?: string;
}

/**
 * Anchors retry prompts directly to the locked creative goal AND full pass-by-pass
 * context memory so Pass 2 and Pass 3 never forget the character identity, previous
 * image, or flaws already caught in earlier attempts.
 */
export function buildGoalAnchoredRetryPrompt(params: {
  goalPrompt: string;
  review: ReviewDecisionResult | null;
  repairInstruction?: string;
  attemptHistory?: RetryAttemptMemory[];
  hasPreviousImageAnchor?: boolean;
  userFeedbackNote?: string;
}): string {
  const base = params.goalPrompt.trim();
  const parts = [`LOCKED GOAL (never drop or alter the requested character/subject): ${base}`];

  if (params.hasPreviousImageAnchor) {
    parts.push(
      'PREVIOUS IMAGE ANCHOR: Keep the EXACT same character identity, face likeness, hair, art style, and everything that already worked in the attached previous image. Do NOT redraw a random different person or stranger.'
    );
  }

  if (params.attemptHistory && params.attemptHistory.length > 0) {
    const historyLines = params.attemptHistory.map((h) => {
      const meta = [
        h.score !== undefined ? `${h.score}/100` : '',
        h.issue ? `issue: ${h.issue.replace(/_/g, ' ')}` : '',
        h.reason ? `note: ${h.reason}` : '',
        h.userNote ? `USER FEEDBACK: "${h.userNote}"` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      return `- Pass ${h.pass}${h.model ? ` (${h.model})` : ''}: ${meta || 'attempted'}`;
    });
    parts.push(
      `CONTEXT MEMORY (do NOT repeat mistakes from earlier passes):\n${historyLines.join('\n')}`
    );
  }

  if (params.userFeedbackNote?.trim()) {
    parts.push(
      `USER REQUESTED FIX (highest priority): ${params.userFeedbackNote.trim()}`
    );
  }
  if (params.review) {
    parts.push(
      `QA FOCUS: Strictly satisfy every element requested above (${params.review.detectedIssue.replace(/_/g, ' ')} fix).`
    );
  }
  if (params.repairInstruction?.trim()) {
    parts.push(params.repairInstruction.trim());
  }
  return parts.join('\n');
}

export interface HierarchyEditSegmentInput {
  id: string;
  name: string;
  category: string;
  parentId?: string;
  isGroup?: boolean;
  protected?: boolean;
  locked?: boolean;
}

export interface HierarchyEditContext {
  enrichedPrompt: string;
  contractRules: string[];
  parentName?: string;
  excludedNames: string[];
  protectedNames: string[];
}

/**
 * Grounds a segment edit inside the full picture and segment hierarchy so the
 * image editor & QA verifier never blindly recolor adjacent cement, background,
 * skin, hands, shoes, or neighboring clothing that happen to overlap the mask.
 */
export function buildHierarchyAwareSegmentEditPrompt(params: {
  userPrompt: string;
  targetSegment: HierarchyEditSegmentInput;
  allSegments: HierarchyEditSegmentInput[];
}): HierarchyEditContext {
  const { userPrompt, targetSegment, allSegments } = params;
  const parent = targetSegment.parentId
    ? allSegments.find((s) => s.id === targetSegment.parentId)
    : undefined;
  const others = allSegments.filter(
    (s) => s.id !== targetSegment.id && !s.isGroup
  );
  const excludedNames = Array.from(new Set(others.map((s) => s.name.trim()).filter(Boolean))).slice(0, 14);
  const protectedNames = Array.from(
    new Set(
      others
        .filter((s) => s.protected || s.locked)
        .map((s) => s.name.trim())
        .filter(Boolean)
    )
  ).slice(0, 8);

  const isBackgroundTarget = targetSegment.category === 'background';
  const targetLabel = parent
    ? `"${targetSegment.name}" (part of "${parent.name}", category: ${targetSegment.category})`
    : `"${targetSegment.name}" (category: ${targetSegment.category})`;

  const lines: string[] = [
    `USER EDIT REQUEST: ${userPrompt.trim()}`,
    `HIERARCHY & TARGET LOCK: Use the full-scene reference image for complete context. Apply this edit ONLY to the actual physical object ${targetLabel}.`,
  ];

  if (excludedNames.length > 0) {
    lines.push(
      `KEEP 100% UNCHANGED (do not recolor, whiten, tint, erase, or modify): ${excludedNames.join(', ')}.`
    );
  }
  if (protectedNames.length > 0) {
    lines.push(
      `IDENTITY-PROTECTED REGIONS (strictly preserve original pixels): ${protectedNames.join(', ')}.`
    );
  }
  lines.push(
    isBackgroundTarget
      ? 'ANTI-BLEED RULE: Edit ONLY the background surfaces themselves (wall, concrete, floor, sky). Keep the ENTIRE foreground subject, clothing, face, skin, hands, watch, and shoes 100% untouched even if any part of the crop/mask overlaps them.'
      : `ANTI-BLEED RULE: Even if the crop or mask accidentally overlaps nearby background cement, walls, floor, concrete, shadows, sky, skin, hands, face, watch, shoes, or other clothing, DO NOT recolor or alter those surrounding pixels. Edit ONLY "${targetSegment.name}" itself.`
  );

  const contractRules: string[] = [
    `Target ONLY "${targetSegment.name}" (${targetSegment.category}); keep every non-target element unchanged.`,
  ];
  if (excludedNames.length > 0) {
    contractRules.push(
      `Zero color/edit bleed onto: ${excludedNames.slice(0, 8).join(', ')}.`
    );
  }
  if (isBackgroundTarget) {
    contractRules.push('Foreground person, hands, skin, watch, clothing, and shoes must stay untouched.');
  } else {
    contractRules.push('Background walls, cement, floor, and shadows must NOT be recolored or altered.');
  }

  return {
    enrichedPrompt: lines.join('\n'),
    contractRules,
    parentName: parent?.name,
    excludedNames,
    protectedNames,
  };
}
