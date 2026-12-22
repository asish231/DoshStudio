import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADJUSTMENTS,
  BLEND_MODES,
  aspectRatioToDimensions,
  blendModeToCanvasOp,
  buildCssFilterString,
  parseSolidColorIntent,
  validateSolidColorRule,
} from './blend-and-color';
import {
  analyzeImagePixels,
  computeEdgeSimilarity,
  computeHistogramSimilarity,
  computeRegionSSIM,
  evaluateEditVerification,
  type PixelBuffer,
} from './verification';
import { MCP_TOOL_REGISTRY, getToolsByPriority } from './mcp-tools';
import {
  IMAGE_EDIT_MODELS,
  TEXT_TO_IMAGE_MODELS,
  aspectRatioToFalSize,
  getModelSpec,
  isValidImageEditModel,
  isValidTextToImageModel,
  resolveModelForRequest,
} from './models';
import {
  buildFallbackContour,
  computePolygonBounds,
  groupRepeatedSegments,
  polygonToSvgPath,
  sanitizePolygon,
} from './segmentation';

function makeBuffer(w: number, h: number, fn: (x: number, y: number) => [number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

test('blend modes expose full 27-mode Photoshop set', () => {
  assert.equal(BLEND_MODES.length, 27);
  assert.equal(blendModeToCanvasOp('soft-light'), 'soft-light');
  assert.equal(blendModeToCanvasOp('multiply'), 'multiply');
  assert.equal(blendModeToCanvasOp('normal'), 'source-over');
});

test('solid color preference rejects muddy/purple gradients by default', () => {
  const bad = validateSolidColorRule('change cloak to neon gradient with cyberpunk glow');
  assert.equal(bad.passed, false);

  const overridden = validateSolidColorRule('neon gradient', true);
  assert.equal(overridden.passed, true);

  const good = validateSolidColorRule('replace with solid pink fabric');
  assert.equal(good.passed, true);
  assert.equal(parseSolidColorIntent('replace with solid pink fabric'), '#d85d87');
  assert.equal(parseSolidColorIntent('make matte black'), '#1b1b1d');
  assert.equal(parseSolidColorIntent('set to #1f6346'), '#1f6346');
});

test('aspect ratio dimensions and CSS filters compute accurately', () => {
  const dims16 = aspectRatioToDimensions('16:9', 'high');
  assert.equal(dims16.width, 1408);
  assert.equal(dims16.height, 792);

  const filter = buildCssFilterString({ ...DEFAULT_ADJUSTMENTS, grayscale: true, contrast: 20, blur: 2 });
  assert.match(filter, /saturate\(0\.000\)/);
  assert.match(filter, /contrast\(1\.200\)/);
  assert.match(filter, /blur\(2\.0px\)/);
});

test('verification SSIM, edge, and histogram detect identity preservation and drift', () => {
  const base = makeBuffer(64, 64, (x, y) => {
    const checker = ((x >> 3) + (y >> 3)) % 2 === 0 ? 180 : 60;
    return [checker, checker - 10, checker - 20];
  });
  const identical = makeBuffer(64, 64, (x, y) => {
    const checker = ((x >> 3) + (y >> 3)) % 2 === 0 ? 180 : 60;
    return [checker, checker - 10, checker - 20];
  });
  const box = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  assert.equal(computeRegionSSIM(base, identical, box), 1);
  assert.ok(computeEdgeSimilarity(base, identical, box) > 0.99);
  assert.ok(computeHistogramSimilarity(base, identical, box) > 0.99);

  const acceptReport = evaluateEditVerification({
    before: base,
    after: identical,
    protectedBoxes: [box],
    editLabel: 'No-op check',
    iteration: 1,
  });
  assert.equal(acceptReport.decision, 'accept');
  assert.equal(acceptReport.identityPreserved, true);

  const drifted = makeBuffer(64, 64, (x, y) => [255 - x * 2, y * 3, 120]);
  const retryReport = evaluateEditVerification({
    before: base,
    after: drifted,
    protectedBoxes: [box],
    editLabel: 'Heavy drift',
    iteration: 1,
    maxIterations: 3,
  });
  assert.equal(retryReport.decision, 'targeted_reedit');
  assert.equal(retryReport.identityPreserved, false);

  const fallbackReport = evaluateEditVerification({
    before: base,
    after: drifted,
    protectedBoxes: [box],
    editLabel: 'Heavy drift final',
    iteration: 3,
    maxIterations: 3,
  });
  assert.equal(fallbackReport.decision, 'switch_non_generative');
});

test('image analysis metrics calculate exposure and histograms', () => {
  const buf = makeBuffer(40, 40, () => [120, 120, 120]);
  const metrics = analyzeImagePixels(buf);
  assert.ok(Math.abs(metrics.exposureMean - 120) < 1);
  assert.equal(metrics.colorCast, 'neutral');
  assert.equal(metrics.histogramR.length, 16);
});

test('MCP tool registry covers 70+ callable tools with priority tiers', () => {
  assert.ok(MCP_TOOL_REGISTRY.length >= 70, `Expected >= 70 tools, found ${MCP_TOOL_REGISTRY.length}`);
  const tiers = getToolsByPriority();
  assert.ok(tiers.manual.length > tiers.segment_gen.length);
  assert.ok(tiers.segment_gen.length > tiers.full_gen.length);
  for (const tool of MCP_TOOL_REGISTRY) {
    assert.ok(tool.name.length > 0);
    assert.equal(tool.inputSchema.type, 'object');
  }
});

test('model catalog validates exact text-to-image and image-edit IDs and clean display names', () => {
  assert.deepEqual(
    TEXT_TO_IMAGE_MODELS.map((m) => m.id).sort(),
    ['fal-ai/flux/dev', 'fal-ai/flux/schnell', 'google/nano-banana-2.1', 'openai/gpt-image-2']
  );
  assert.deepEqual(
    IMAGE_EDIT_MODELS.map((m) => m.id).sort(),
    ['google/nano-banana-2.1/edit', 'openai/gpt-image-2/edit']
  );

  for (const m of [...TEXT_TO_IMAGE_MODELS, ...IMAGE_EDIT_MODELS]) {
    assert.ok(!m.shortName.includes('/'), `Expected shortName without provider prefix: ${m.shortName}`);
    assert.ok(['banana', 'sparkles', 'zap', 'aperture'].includes(m.iconKey));
  }
  assert.equal(getModelSpec('google/nano-banana-2.1')?.shortName, 'Nano Banana 2.1');
  assert.equal(getModelSpec('google/nano-banana-2.1')?.iconKey, 'banana');

  assert.equal(isValidTextToImageModel('fal-ai/flux/dev'), true);
  assert.equal(isValidTextToImageModel('openai/gpt-image-2/edit'), false);
  assert.equal(isValidImageEditModel('google/nano-banana-2.1/edit'), true);
  assert.equal(isValidImageEditModel('fal-ai/flux/schnell'), false);

  assert.equal(resolveModelForRequest({ requestedModel: 'fal-ai/flux/schnell', mode: 'text_to_image' }), 'fal-ai/flux/schnell');
  assert.equal(resolveModelForRequest({ requestedModel: 'openai/gpt-image-2/edit', mode: 'image_edit' }), 'openai/gpt-image-2/edit');
  assert.equal(resolveModelForRequest({ requestedModel: 'unknown/model', mode: 'text_to_image' }), null);
  assert.equal(resolveModelForRequest({ requestedModel: 'fal-ai/flux/dev', mode: 'image_edit' }), null);
  assert.equal(aspectRatioToFalSize('16:9'), 'landscape_16_9');
  assert.equal(aspectRatioToFalSize('1:1'), 'square_hd');
});

test('silhouette polygon helpers clamp bounds, trace smooth paths, and group repeated parts', () => {
  const poly = sanitizePolygon([
    { x: -0.2, y: 0.2 },
    { x: 0.5, y: 0.1 },
    { x: 0.6, y: 1.4 },
    { x: 0.2, y: 0.8 },
  ]);
  assert.ok(poly && poly.length === 4);
  const bounds = computePolygonBounds(poly);
  assert.equal(bounds.x, 0);
  assert.equal(bounds.y, 0.1);
  assert.ok(Math.abs(bounds.w - 0.6) < 0.001);
  assert.ok(Math.abs(bounds.h - 0.9) < 0.001);

  const svgPath = polygonToSvgPath(poly);
  assert.match(svgPath, /^M /);
  assert.match(svgPath, / Q /);
  assert.match(svgPath, / Z$/);

  const fallback = buildFallbackContour({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 12);
  assert.equal(fallback.length, 12);

  const grouped = groupRepeatedSegments([
    {
      id: 's1',
      name: 'mossy tree trunks',
      category: 'background',
      bbox: { x: 0.1, y: 0.1, w: 0.1, h: 0.8 },
      protected: false,
      locked: false,
      visible: true,
      selected: false,
      confidence: 0.9,
    },
    {
      id: 's2',
      name: 'mossy tree trunks',
      category: 'background',
      bbox: { x: 0.7, y: 0.1, w: 0.1, h: 0.8 },
      protected: false,
      locked: false,
      visible: true,
      selected: false,
      confidence: 0.88,
    },
    {
      id: 's3',
      name: 'long wavy hair',
      category: 'body',
      bbox: { x: 0.3, y: 0.1, w: 0.15, h: 0.35 },
      protected: true,
      locked: false,
      visible: true,
      selected: false,
      confidence: 0.95,
    },
  ]);

  const groupRow = grouped.find((s) => s.isGroup);
  assert.ok(groupRow);
  assert.equal(groupRow.name, 'mossy tree trunks');
  assert.equal(groupRow.childrenIds?.length, 2);
  assert.equal(grouped.filter((s) => s.parentId === groupRow.id).length, 2);
  assert.equal(grouped.find((s) => s.id === 's3')?.parentId, undefined);
});

import {
  buildRefinedRetryPrompt,
  combineReviewVerdict,
  evaluateToolContract,
  extractStyleOptions,
  hasExplicitStyleConfirmation,
} from './decision-harness';

test('decision harness blocks blunt text-to-image without reference or confirmed style', () => {
  const blocked = evaluateToolContract({
    hasCanvasImage: false,
    hasReferenceImage: false,
    hasSelectedSegment: false,
    userConfirmedStyle: false,
    prompt: 'create a dramatic portrait in studio lighting',
    needsToolProb: 0.92,
    rawActionKind: 'text_to_image',
    actionConfidence: 0.88,
    searchProb: 0.82,
    multiAgentProb: 0.41,
    costScore: 3,
    recommendedTool: 'text_to_image',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: { text_to_image: 0.88 },
  });
  assert.equal(blocked.actionKind, 'ask_style_with_refs');
  assert.equal(blocked.contractEnforced, true);
  assert.equal(blocked.shouldSearchReferences, true);
  assert.equal(blocked.costTier, 'chat_only');

  const allowedWithRef = evaluateToolContract({
    hasCanvasImage: false,
    hasReferenceImage: true,
    hasSelectedSegment: false,
    userConfirmedStyle: false,
    prompt: 'match this editorial style',
    needsToolProb: 0.95,
    rawActionKind: 'text_to_image',
    actionConfidence: 0.9,
    searchProb: 0.2,
    multiAgentProb: 0.65,
    costScore: 3,
    recommendedTool: 'text_to_image',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: { text_to_image: 0.9 },
  });
  assert.equal(allowedWithRef.actionKind, 'text_to_image');
  assert.equal(allowedWithRef.contractEnforced, false);
  assert.equal(allowedWithRef.needsMultiAgent, true);
  assert.equal(allowedWithRef.costTier, 'full_gen_high');

  const downgradedToManual = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: false,
    hasSelectedSegment: true,
    userConfirmedStyle: true,
    prompt: 'make cloak matte black',
    needsToolProb: 0.9,
    rawActionKind: 'segment_image_edit',
    actionConfidence: 0.78,
    searchProb: 0.1,
    multiAgentProb: 0.2,
    costScore: 1,
    recommendedTool: 'recolor_segment',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: { segment_image_edit: 0.78 },
  });
  assert.equal(downgradedToManual.actionKind, 'manual_surgical_tool');
  assert.equal(downgradedToManual.costTier, 'manual_zero_cost');
  assert.equal(downgradedToManual.contractEnforced, true);
});

test('decision harness combines multimodal QA review scores with SSIM and extracts style options', () => {
  const accepted = combineReviewVerdict({
    meetsRequestProb: 0.89,
    identityProb: 0.91,
    qualityScore: 3.4,
    detectedIssue: 'none',
    issueConfidence: 0.9,
    modelNextAction: 'accept',
    nextActionConfidence: 0.88,
    isEdit: true,
    protectedSSIM: 0.93,
    iteration: 1,
    maxIterations: 3,
  });
  assert.equal(accepted.nextAction, 'accept');
  assert.equal(accepted.identityPreserved, true);
  assert.equal(accepted.qualityNormalized, 85);

  const ssimDrift = combineReviewVerdict({
    meetsRequestProb: 0.8,
    identityProb: 0.85,
    qualityScore: 3.0,
    detectedIssue: 'none',
    issueConfidence: 0.5,
    modelNextAction: 'accept',
    nextActionConfidence: 0.7,
    isEdit: true,
    protectedSSIM: 0.65,
    iteration: 1,
    maxIterations: 3,
  });
  assert.equal(ssimDrift.identityPreserved, false);
  assert.equal(ssimDrift.nextAction, 'switch_manual_tool');

  const retryPrompt = buildRefinedRetryPrompt('blue linen jacket', {
    ...ssimDrift,
    detectedIssue: 'artifacts_blur',
  });
  assert.match(retryPrompt, /blue linen jacket/);
  assert.match(retryPrompt, /crisp edges/i);

  assert.equal(hasExplicitStyleConfirmation('go ahead with option 2', false), true);
  assert.equal(hasExplicitStyleConfirmation('Noir monochrome', true), true);
  assert.equal(hasExplicitStyleConfirmation('wait not yet', true), false);

  const options = extractStyleOptions(
    '1. What lighting style do you want—high contrast or soft?\n2. Are we keeping the original colors?\n1. **Warm Editorial Film**: soft key light, olive neutrals\n2. **Crisp Studio White**: clean shadowless lighting\n3. **High-Contrast Noir**: dramatic side light'
  );
  assert.deepEqual(options, ['Warm Editorial Film', 'Crisp Studio White', 'High-Contrast Noir']);
});

import {
  detectCompoundEditClauses,
  isHalfBakedPrompt,
} from './decision-harness';
import { pickRepairSkill, searchStudioSkills } from './studio-skills';

test('half-prompt clarification gate blocks vague requests and detects compound edits', () => {
  assert.equal(isHalfBakedPrompt('make it better'), true);
  assert.equal(isHalfBakedPrompt('fix this'), true);
  assert.equal(isHalfBakedPrompt('hi'), false);
  assert.equal(isHalfBakedPrompt('remove background'), false);
  assert.equal(
    isHalfBakedPrompt('editorial portrait of a ceramicist in warm window light with linen apron'),
    false
  );

  const gated = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: false,
    hasSelectedSegment: false,
    userConfirmedStyle: false,
    prompt: 'make it better',
    needsToolProb: 0.85,
    rawActionKind: 'segment_image_edit',
    actionConfidence: 0.72,
    searchProb: 0.3,
    multiAgentProb: 0.2,
    costScore: 2,
    recommendedTool: 'image_edit',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: { segment_image_edit: 0.72 },
    underspecifiedProb: 0.82,
  });
  assert.equal(gated.actionKind, 'ask_clarifying_details');
  assert.equal(gated.isUnderspecified, true);
  assert.equal(gated.contractEnforced, true);

  const clauses = detectCompoundEditClauses(
    'make the jacket matte black, add a brass lamp on the table, and warm up the rim light'
  );
  assert.equal(clauses.length, 3);

  const multiRoute = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: false,
    hasSelectedSegment: true,
    userConfirmedStyle: true,
    prompt: 'make the jacket matte black and add a brass lamp on the table',
    needsToolProb: 0.94,
    rawActionKind: 'segment_image_edit',
    actionConfidence: 0.88,
    searchProb: 0.1,
    multiAgentProb: 0.3,
    costScore: 1.0,
    recommendedTool: 'recolor_segment',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: { segment_image_edit: 0.88 },
  });
  assert.equal(multiRoute.isComplexMultiEdit, true);
  assert.equal(multiRoute.actionKind, 'segment_image_edit');
  assert.equal(multiRoute.needsMultiAgent, true);
});

test('dynamic studio skill router matches relevant skills and picks QA repair skills', () => {
  const recolorMatches = searchStudioSkills('make this cloak solid pink', {
    hasSelectedSegment: true,
    hasCanvasImage: true,
  });
  assert.ok(recolorMatches.length > 0);
  assert.ok(recolorMatches.some((s) => s.id === 'skill_solid_color_recolor'));
  assert.ok(recolorMatches.some((s) => s.id === 'skill_inplace_segment_edit'));

  const multiMatches = searchStudioSkills('add a glass vase and swap the chair', {
    hasCanvasImage: true,
    isComplexMultiEdit: true,
  });
  assert.ok(multiMatches.some((s) => s.id === 'skill_artifact_layering'));

  assert.equal(pickRepairSkill('identity_drift', true).id, 'skill_identity_lock');
  assert.equal(pickRepairSkill('bad_lighting_color', true).id, 'skill_manual_fallback');
  assert.equal(pickRepairSkill('unwanted_background_change', true).id, 'skill_inplace_segment_edit');
  assert.equal(pickRepairSkill('artifacts_blur', false).id, 'skill_self_heal_retry');
});

import {
  buildGoalAnchoredRetryPrompt,
  isShortConfirmationReply,
  pickFallbackModel,
} from './decision-harness';

test('single-digit confirmations unlock generation and retry fallback switches models cleanly', () => {
  assert.equal(isShortConfirmationReply('1'), true);
  assert.equal(isShortConfirmationReply('first'), true);
  assert.equal(isShortConfirmationReply('yes'), true);
  assert.equal(isShortConfirmationReply('no more questions'), true);
  assert.equal(
    isShortConfirmationReply('Indian model on solid white studio backdrop with chiaroscuro rim light'),
    false
  );

  assert.equal(hasExplicitStyleConfirmation('1', true), true);
  assert.equal(hasExplicitStyleConfirmation('2', true), true);
  assert.equal(hasExplicitStyleConfirmation('yes', true), true);
  assert.equal(hasExplicitStyleConfirmation('first chiaroscuro', true), true);
  assert.equal(hasExplicitStyleConfirmation('wait stop', true), false);

  assert.equal(
    pickFallbackModel({ mode: 'text_to_image', attemptedModels: ['google/nano-banana-2.1'] }),
    'openai/gpt-image-2'
  );
  assert.equal(
    pickFallbackModel({
      mode: 'text_to_image',
      attemptedModels: ['google/nano-banana-2.1', 'openai/gpt-image-2'],
    }),
    'fal-ai/flux/dev'
  );
  assert.equal(
    pickFallbackModel({ mode: 'image_edit', attemptedModels: ['google/nano-banana-2.1/edit'] }),
    'openai/gpt-image-2/edit'
  );
  assert.equal(
    pickFallbackModel({
      mode: 'image_edit',
      attemptedModels: ['google/nano-banana-2.1/edit', 'openai/gpt-image-2/edit'],
    }),
    null
  );

  const anchored = buildGoalAnchoredRetryPrompt({
    goalPrompt: 'Editorial portrait on crisp white backdrop with black cat',
    review: null,
    repairInstruction: 'Keep lighting balanced and crisp.',
  });
  assert.match(anchored, /Editorial portrait on crisp white backdrop with black cat/);
  assert.match(anchored, /Keep lighting balanced and crisp/);
});

import {
  getSegmentLabelPlacement,
  isSegmentationResultInsufficient,
  sortSegmentsForOverlay,
} from './segmentation';

test('segmentation guards detect background-only results, sort foreground on top, and keep labels inside frame', () => {
  const bgOnly = [
    {
      id: 'bg1',
      name: 'studio background',
      category: 'background' as const,
      bbox: { x: 0.04, y: 0.04, w: 0.92, h: 0.92 },
      protected: false,
      locked: false,
      visible: true,
      selected: false,
      confidence: 0.9,
    },
  ];
  assert.equal(isSegmentationResultInsufficient(bgOnly), true);

  const plant = {
    id: 'p1',
    name: 'potted plant',
    category: 'prop' as const,
    bbox: { x: 0.6, y: 0.3, w: 0.2, h: 0.35 },
    protected: false,
    locked: false,
    visible: true,
    selected: false,
    confidence: 0.92,
  };
  const top = {
    id: 'c1',
    name: 'swimwear top',
    category: 'clothing' as const,
    bbox: { x: 0.3, y: 0.3, w: 0.12, h: 0.1 },
    protected: false,
    locked: false,
    visible: true,
    selected: false,
    confidence: 0.94,
  };
  const combined = [top, plant, bgOnly[0]];
  assert.equal(isSegmentationResultInsufficient(combined), false);

  const sorted = sortSegmentsForOverlay(combined);
  assert.equal(sorted[0].id, 'bg1');
  assert.equal(sorted[sorted.length - 1].id, 'c1');

  const topLeftLabel = getSegmentLabelPlacement({ x: 0.08, y: 0.04 });
  assert.equal(topLeftLabel.left, '8px');
  assert.equal(topLeftLabel.top, '8px');
  assert.equal(topLeftLabel.transform, 'translate(0%, 0%)');

  const rightLabel = getSegmentLabelPlacement({ x: 0.92, y: 0.5 });
  assert.equal(rightLabel.right, '8px');
  assert.equal(rightLabel.transform, 'translate(0%, -100%)');
});

