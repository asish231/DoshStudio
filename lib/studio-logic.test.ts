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
  buildFalRequestPayload,
  getModelSpec,
  isValidImageEditModel,
  isValidTextToImageModel,
  qualityPresetToGptQuality,
  qualityPresetToNanoResolution,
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
    [
      'agy/nano-banana',
      'codex/image-gen',
      'fal-ai/flux/dev',
      'fal-ai/flux/schnell',
      'google/nano-banana-2.1',
      'openai/gpt-image-2',
    ]
  );
  assert.deepEqual(
    IMAGE_EDIT_MODELS.map((m) => m.id).sort(),
    [
      'agy/nano-banana',
      'codex/image-gen',
      'google/nano-banana-2.1/edit',
      'openai/gpt-image-2/edit',
    ]
  );

  for (const m of [...TEXT_TO_IMAGE_MODELS, ...IMAGE_EDIT_MODELS]) {
    assert.ok(!m.shortName.includes('/'), `Expected shortName without provider prefix: ${m.shortName}`);
    assert.ok(['banana', 'sparkles', 'zap', 'aperture', 'codex', 'agy'].includes(m.iconKey));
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

  assert.equal(qualityPresetToNanoResolution('draft'), '0.5K');
  assert.equal(qualityPresetToNanoResolution('2k'), '2K');
  assert.equal(qualityPresetToNanoResolution('4k'), '4K');
  assert.equal(qualityPresetToGptQuality('draft'), 'low');
  assert.equal(qualityPresetToGptQuality('standard'), 'medium');
  assert.equal(qualityPresetToGptQuality('high'), 'high');

  const nanoPayload = buildFalRequestPayload({
    model: 'google/nano-banana-2.1/edit',
    prompt: 'matte ceramic mug',
    mode: 'image_edit',
    aspectRatio: '16:9',
    qualityPreset: '2k',
    imageUrls: ['https://v3b.fal.media/test.png'],
  });
  assert.equal(nanoPayload.aspect_ratio, '16:9');
  assert.equal(nanoPayload.resolution, '2K');
  assert.equal('image_size' in nanoPayload, false);
  assert.deepEqual(nanoPayload.image_urls, ['https://v3b.fal.media/test.png']);

  const gptPayload = buildFalRequestPayload({
    model: 'openai/gpt-image-2',
    prompt: 'studio watch',
    mode: 'text_to_image',
    aspectRatio: '1:1',
    qualityPreset: 'standard',
  });
  assert.equal(gptPayload.image_size, 'square_hd');
  assert.equal(gptPayload.quality, 'medium');
  assert.equal('image_urls' in gptPayload, false);

  const fluxPayload = buildFalRequestPayload({
    model: 'fal-ai/flux/schnell',
    prompt: 'white mug',
    mode: 'text_to_image',
    aspectRatio: '4:3',
    qualityPreset: 'high',
  });
  assert.equal(fluxPayload.image_size, 'landscape_4_3');
  assert.equal(fluxPayload.num_inference_steps, 4);
  assert.equal(fluxPayload.num_images, 1);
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

import { applyChromaKeyToBuffer } from './canvas-ops';
import { CODEX_SCENE_LAYERS_SCHEMA } from './server-llm';

test('applyChromaKeyToBuffer removes pure green/magenta screens, despills edges, and keeps subjects opaque', () => {
  const w = 16;
  const h = 16;
  const greenData = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x >= 6 && x <= 9 && y >= 6 && y <= 9) {
        // Dark chronograph watch face pixel
        greenData[i] = 24;
        greenData[i + 1] = 24;
        greenData[i + 2] = 28;
        greenData[i + 3] = 255;
      } else if (x === 5 && y === 7) {
        // Anti-aliased edge pixel with green spill
        greenData[i] = 30;
        greenData[i + 1] = 72;
        greenData[i + 2] = 30;
        greenData[i + 3] = 255;
      } else if (x === 6 && y === 6) {
        // Bright beige stone fringe pixel next to green screen
        greenData[i] = 195;
        greenData[i + 1] = 228;
        greenData[i + 2] = 188;
        greenData[i + 3] = 255;
      } else {
        // Pure chroma green screen
        greenData[i] = 4;
        greenData[i + 1] = 250;
        greenData[i + 2] = 8;
        greenData[i + 3] = 255;
      }
    }
  }
  const keyedGreen = applyChromaKeyToBuffer(greenData, w, h, 'green');
  assert.equal(keyedGreen[3], 0); // top-left corner transparent
  assert.equal(keyedGreen[(7 * w + 7) * 4 + 3], 255); // subject opaque
  const edgeIdx = (7 * w + 5) * 4;
  assert.ok(keyedGreen[edgeIdx + 3] > 0 && keyedGreen[edgeIdx + 3] < 255); // feathered alpha
  assert.ok(keyedGreen[edgeIdx + 1] <= 34); // green spill suppressed
  const stoneEdgeIdx = (6 * w + 6) * 4;
  assert.ok(keyedGreen[stoneEdgeIdx + 1] <= 195); // lime fringe completely removed from bright stone edge

  const magData = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x >= 6 && x <= 9 && y >= 6 && y <= 9) {
        // Green plant pixel preserved on magenta screen
        magData[i] = 36;
        magData[i + 1] = 148;
        magData[i + 2] = 42;
        magData[i + 3] = 255;
      } else {
        magData[i] = 252;
        magData[i + 1] = 6;
        magData[i + 2] = 248;
        magData[i + 3] = 255;
      }
    }
  }
  const keyedMag = applyChromaKeyToBuffer(magData, w, h, 'magenta');
  assert.equal(keyedMag[3], 0); // corner transparent
  assert.equal(keyedMag[(7 * w + 7) * 4 + 3], 255); // green plant opaque
});

test('CODEX_SCENE_LAYERS_SCHEMA enforces strict structured JSON contract', () => {
  assert.equal(CODEX_SCENE_LAYERS_SCHEMA.type, 'object');
  assert.equal(CODEX_SCENE_LAYERS_SCHEMA.additionalProperties, false);
  assert.deepEqual(CODEX_SCENE_LAYERS_SCHEMA.required, ['backgroundDescription', 'layers']);
  const props = CODEX_SCENE_LAYERS_SCHEMA.properties as Record<string, { items?: { required?: string[]; additionalProperties?: boolean } }>;
  assert.equal(props.layers.items?.additionalProperties, false);
  assert.deepEqual(props.layers.items?.required, ['name', 'description', 'keyColor', 'occludedBy']);
});

import { buildLayerFilterCss, hexToRgba } from './canvas-ops';

test('evaluateToolContract protects canvas on object insertion, unlocks short segment edits, and routes layer/text/crop commands', () => {
  const segEdit = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: false,
    hasSelectedSegment: true,
    userConfirmedStyle: false,
    prompt: 'make it white',
    needsToolProb: 0.9,
    rawActionKind: 'ask_clarifying_details',
    actionConfidence: 0.7,
    searchProb: 0.1,
    multiAgentProb: 0.1,
    costScore: 2,
    recommendedTool: 'image_edit',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: {},
    underspecifiedProb: 0.85,
  });
  assert.equal(segEdit.actionKind, 'segment_image_edit');
  assert.equal(segEdit.isUnderspecified, false);

  const addCar = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: true,
    hasSelectedSegment: false,
    userConfirmedStyle: true,
    prompt: 'add a red sports car in the image',
    needsToolProb: 0.95,
    rawActionKind: 'text_to_image',
    actionConfidence: 0.8,
    searchProb: 0.1,
    multiAgentProb: 0.4,
    costScore: 3,
    recommendedTool: 'text_to_image',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: {},
  });
  assert.equal(addCar.actionKind, 'segment_image_edit');
  assert.equal(addCar.contractEnforced, true);

  const shadowCmd = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: false,
    hasSelectedSegment: false,
    userConfirmedStyle: false,
    prompt: 'add drop shadow to the watch layer',
    needsToolProb: 0.9,
    rawActionKind: 'segment_image_edit',
    actionConfidence: 0.7,
    searchProb: 0,
    multiAgentProb: 0.1,
    costScore: 1,
    recommendedTool: 'image_edit',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: {},
  });
  assert.equal(shadowCmd.actionKind, 'manual_surgical_tool');
  assert.equal(shadowCmd.recommendedTool, 'layer_adjust');

  const cropCmd = evaluateToolContract({
    hasCanvasImage: true,
    hasReferenceImage: false,
    hasSelectedSegment: false,
    userConfirmedStyle: false,
    prompt: 'smart crop to 1:1',
    needsToolProb: 0.9,
    rawActionKind: 'segment_image_edit',
    actionConfidence: 0.8,
    searchProb: 0,
    multiAgentProb: 0.1,
    costScore: 1,
    recommendedTool: 'image_edit',
    recommendedT2iModel: 'google/nano-banana-2.1',
    recommendedEditModel: 'google/nano-banana-2.1/edit',
    actionProbabilities: {},
  });
  assert.equal(cropCmd.actionKind, 'manual_surgical_tool');
  assert.equal(cropCmd.recommendedTool, 'smart_crop');
});

test('buildLayerFilterCss and hexToRgba emit valid per-layer CSS filters and shadows', () => {
  assert.equal(hexToRgba('#000000', 0.4), 'rgba(0,0,0,0.400)');
  const css = buildLayerFilterCss({
    id: 'l1',
    name: 'Watch',
    type: 'image',
    visible: true,
    locked: false,
    opacity: 100,
    fillOpacity: 100,
    blendMode: 'normal',
    clippingMask: false,
    maskEnabled: false,
    maskInverted: false,
    maskLinked: true,
    maskFeather: 0,
    adjustment: { brightness: 10, contrast: 25, saturation: -15, blur: 2 },
    styles: {
      dropShadow: { enabled: true, color: '#000000', blur: 16, offsetX: 0, offsetY: 8, opacity: 40 },
    },
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false },
  });
  assert.match(css, /brightness\(1\.100\)/);
  assert.match(css, /contrast\(1\.250\)/);
  assert.match(css, /saturate\(0\.850\)/);
  assert.match(css, /blur\(2\.0px\)/);
  assert.match(css, /drop-shadow\(0px 8px 16px rgba\(0,0,0,0\.400\)\)/);
});

import { extractSceneRequirements } from './decision-harness';
import { refineSegmentPolygonFromPixels } from './pixel-plotter';

test('extractSceneRequirements locks fighting action and both characters; fresh requests never auto-confirm style', () => {
  const reqs = extractSceneRequirements('create me a pic of goku fighting yamushi in anime style');
  assert.ok(reqs.some((r) => /fighting/i.test(r) && /NOT standing calmly/i.test(r)));
  assert.ok(reqs.some((r) => /goku/i.test(r) && /yamushi/i.test(r)));
  assert.ok(reqs.some((r) => /anime/i.test(r)));

  // Previously a greeting ("hi") caused false style confirmation on turn 2; verify false!
  assert.equal(hasExplicitStyleConfirmation('hey well i need you to create me a pic of goku fighting yamushi', false), false);
  // Even when awaitingStyleForPrompt is true, a brand new "create me a..." request stays unconfirmed
  assert.equal(hasExplicitStyleConfirmation('create me a pic of goku fighting yamushi', true), false);
  // Short option replies still confirm cleanly
  assert.equal(hasExplicitStyleConfirmation('2', true), true);
});

test('combineReviewVerdict rejects 66/100 score instead of mislabeling it good clean studio quality', () => {
  const verdict = combineReviewVerdict({
    meetsRequestProb: 0.72,
    identityProb: 0.9,
    qualityScore: 2.64, // 66/100
    detectedIssue: 'none',
    issueConfidence: 0.8,
    modelNextAction: 'accept',
    nextActionConfidence: 0.7,
    isEdit: false,
    iteration: 1,
    maxIterations: 3,
  });
  assert.equal(verdict.qualityNormalized, 66);
  assert.equal(verdict.nextAction, 'revert_and_retry');
  assert.match(verdict.qualityLabel, /needs refinement/i);
});

test('refineSegmentPolygonFromPixels expands across matching spiky hair pixels and excludes sky background', () => {
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Spiky dark anime hair region (including outer spike sticking up to y=8)
      const inCore = x >= 20 && x <= 44 && y >= 22 && y <= 40;
      const inSpike = x >= 29 && x <= 35 && y >= 8 && y <= 24;
      const inSkin = x >= 24 && x <= 40 && y >= 41 && y <= 54;
      if (inCore || inSpike) {
        rgba[i] = 28;
        rgba[i + 1] = 30;
        rgba[i + 2] = 36;
      } else if (inSkin) {
        rgba[i] = 240;
        rgba[i + 1] = 200;
        rgba[i + 2] = 165;
      } else {
        // Bright blue sky background
        rgba[i] = 78;
        rgba[i + 1] = 168;
        rgba[i + 2] = 245;
      }
      rgba[i + 3] = 255;
    }
  }
  // Rough oversized seed polygon covering hair core + bit of sky & skin, missing top spike
  const seed = [
    { x: 0.28, y: 0.34 },
    { x: 0.72, y: 0.34 },
    { x: 0.72, y: 0.72 },
    { x: 0.28, y: 0.72 },
  ];
  const res = refineSegmentPolygonFromPixels({
    rgba,
    width: w,
    height: h,
    seedPolygon: seed,
    bbox: { x: 0.28, y: 0.34, w: 0.44, h: 0.38 },
    hintHex: '#1c1e24',
    category: 'object',
  });
  assert.equal(res.stats.refined, true);
  assert.ok(res.stats.purityScore >= 0.85, `Expected high color purity, got ${res.stats.purityScore}`);
  // Expanded upward past rough y=0.34 seed into spike tip (y <= 0.25)!
  assert.ok(res.bbox.y < 0.25, `Expected contour to expand upward to spike tip, got y=${res.bbox.y}`);
  // Excluded lower tan skin region (bottom <= 0.68)!
  assert.ok(res.bbox.y + res.bbox.h <= 0.70, `Expected contour to exclude skin, got bottom=${res.bbox.y + res.bbox.h}`);
});

import { traceMaskOuterContour } from './pixel-plotter';
import {
  buildSegmentsFromTaxonomy,
  buildSnappedTargetMaskFromProbabilities,
  computeSlicSuperpixels,
  refineBinaryMaskWithGrabCut,
  smoothContourStaircases,
} from './som-segment';
import { WORLD_MODEL_PLAN_SCHEMA, extractJsonBlock } from './server-llm';

test('traceMaskOuterContour traces closed normalized contour around binary mask', () => {
  const w = 32;
  const h = 32;
  const mask = new Uint8Array(w * h);
  for (let y = 8; y < 24; y++) {
    for (let x = 10; x < 22; x++) {
      mask[y * w + x] = 1;
    }
  }
  const poly = traceMaskOuterContour(mask, w, h, 48);
  assert.ok(poly.length >= 4 && poly.length <= 48, `Expected 4..48 vertices, got ${poly.length}`);
  const minX = Math.min(...poly.map((p) => p.x));
  const maxX = Math.max(...poly.map((p) => p.x));
  const minY = Math.min(...poly.map((p) => p.y));
  const maxY = Math.max(...poly.map((p) => p.y));
  assert.ok(minX >= 0.25 && minX <= 0.4, `Unexpected minX=${minX}`);
  assert.ok(maxX >= 0.6 && maxX <= 0.75, `Unexpected maxX=${maxX}`);
  assert.ok(minY >= 0.2 && minY <= 0.35, `Unexpected minY=${minY}`);
  assert.ok(maxY >= 0.68 && maxY <= 0.82, `Unexpected maxY=${maxY}`);
});

test('SoM superpixels, trimap snapping, and taxonomy merging segment contrasting regions cleanly', () => {
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const inCenter = x >= 20 && x < 44 && y >= 18 && y < 46;
      rgba[o] = inCenter ? 215 : 25;
      rgba[o + 1] = inCenter ? 45 : 40;
      rgba[o + 2] = inCenter ? 60 : 75;
      rgba[o + 3] = 255;
    }
  }
  const sp = computeSlicSuperpixels(rgba, w, h, 16, 16);
  assert.ok(sp.regions.length >= 4 && sp.regions.length <= 40, `Got ${sp.regions.length} regions`);
  const probs: Record<string, number> = {};
  const choices: Record<string, string> = {};
  for (const r of sp.regions) {
    const isRed = r.dominantColor.startsWith('#d') || r.dominantColor.startsWith('#c') || r.dominantColor.startsWith('#e');
    probs[String(r.id)] = isRed ? 0.92 : 0.08;
    choices[String(r.id)] = isRed ? 'product' : 'wall_backdrop';
  }
  const snapped = buildSnappedTargetMaskFromProbabilities({ superpixels: sp, probabilities: probs });
  assert.ok(snapped.fgCount > 300, `Expected substantial FG mask, got ${snapped.fgCount}`);
  assert.ok(snapped.polygon.length >= 4, 'Expected sharp contour polygon');

  const segs = buildSegmentsFromTaxonomy({ superpixels: sp, choices });
  assert.ok(segs.length >= 2, `Expected >=2 merged taxonomy segments, got ${segs.length}`);
  assert.equal(segs[0].category, 'subject', 'Foreground segment must sort ahead of background');
  assert.equal(segs[segs.length - 1].category, 'background');
  assert.equal(segs[0].maskEngine, 'decision-som');
});

test('GrabCut border-band refinement recovers sunlit matching pixels and preserves sharp corners', () => {
  const w = 48;
  const h = 48;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const coarse = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const isJacket = x >= 12 && x < 36 && y >= 12 && y < 36;
      const isSunlitShoulder = isJacket && y < 17 && x >= 24;
      if (isSunlitShoulder) {
        // Same olive hue, brighter luminance (simulating sunlit shoulder)
        rgba[o] = 108;
        rgba[o + 1] = 118;
        rgba[o + 2] = 88;
      } else if (isJacket) {
        rgba[o] = 74;
        rgba[o + 1] = 84;
        rgba[o + 2] = 60;
      } else {
        // Neutral concrete wall
        rgba[o] = 162;
        rgba[o + 1] = 158;
        rgba[o + 2] = 150;
      }
      rgba[o + 3] = 255;
      // Intentionally drop the sunlit shoulder from the coarse mask
      if (isJacket && !isSunlitShoulder) coarse[y * w + x] = 1;
    }
  }
  const refined = refineBinaryMaskWithGrabCut({
    binary: coarse,
    rgba,
    width: w,
    height: h,
    borderRadius: 6,
    iterations: 3,
  });
  let recoveredShoulder = 0;
  for (let y = 12; y < 17; y++) {
    for (let x = 24; x < 36; x++) {
      if (refined[y * w + x] === 1) recoveredShoulder += 1;
    }
  }
  assert.ok(recoveredShoulder >= 40, `Expected sunlit shoulder recovery >=40px, got ${recoveredShoulder}`);

  // Sharp 90-degree corner must stay anchored while gentle diagonal staircase points smooth slightly
  const square = [
    { x: 0.2, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.8, y: 0.2 },
    { x: 0.8, y: 0.5 },
    { x: 0.8, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ];
  const smoothed = smoothContourStaircases(square, 1);
  assert.equal(smoothed[0].x, 0.2);
  assert.equal(smoothed[0].y, 0.2);
  assert.equal(smoothed[2].x, 0.8);
  assert.equal(smoothed[2].y, 0.2);
});

test('buildInverseBackgroundBinary computes whole image minus union of foreground masks', () => {
  const fg1 = new Uint8Array([1, 1, 0, 0, 0, 0, 0, 0, 0]);
  const fg2 = new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 1]);
  const bg = buildInverseBackgroundBinary([fg1, fg2], 3, 3);
  assert.deepEqual(Array.from(bg), [0, 0, 1, 1, 0, 1, 1, 1, 0]);
});

test('buildHierarchyAwareSegmentEditPrompt anchors segment edits to full-scene hierarchy and prevents bleed', () => {
  const segs = [
    { id: 'grp_person', name: 'person', category: 'subject', isGroup: true },
    { id: 's_face', name: 'face', category: 'body', parentId: 'grp_person', protected: true, locked: true },
    { id: 's_jacket', name: 'upper clothing', category: 'clothing', parentId: 'grp_person' },
    { id: 's_pants', name: 'lower clothing', category: 'clothing', parentId: 'grp_person' },
    { id: 's_bg', name: 'background', category: 'background' },
  ];
  const ctx = buildHierarchyAwareSegmentEditPrompt({
    userPrompt: 'Make it white',
    targetSegment: segs[3],
    allSegments: segs,
  });
  assert.equal(ctx.parentName, 'person');
  assert.ok(ctx.enrichedPrompt.includes('full-scene reference image'));
  assert.ok(ctx.enrichedPrompt.includes('part of "person"'));
  assert.ok(ctx.excludedNames.includes('upper clothing'));
  assert.ok(ctx.excludedNames.includes('background'));
  assert.ok(ctx.protectedNames.includes('face'));
  assert.ok(ctx.enrichedPrompt.includes('DO NOT recolor or alter those surrounding pixels'));
  assert.ok(ctx.contractRules.some((r) => /background|cement/i.test(r)));

  const bgCtx = buildHierarchyAwareSegmentEditPrompt({
    userPrompt: 'Make it white',
    targetSegment: segs[4],
    allSegments: segs,
  });
  assert.ok(bgCtx.enrichedPrompt.includes('Keep the ENTIRE foreground subject'));
});

test('buildGoalAnchoredRetryPrompt preserves full attemptHistory and previous image anchor', () => {
  const retry = buildGoalAnchoredRetryPrompt({
    goalPrompt: 'Anime portrait of Bulma smiling',
    review: null,
    attemptHistory: [
      { pass: 1, model: 'codex/image-gen', score: 78, issue: 'minor_lighting', reason: 'Flat light' },
      { pass: 2, model: 'codex/image-gen', score: 65, issue: 'identity_drift', reason: 'Changed face', userNote: 'Keep Pass 1 Bulma face' },
    ],
    hasPreviousImageAnchor: true,
    userFeedbackNote: 'Fix hair highlight only, keep exact Pass 1 face',
  });
  assert.ok(retry.includes('PREVIOUS IMAGE ANCHOR'));
  assert.ok(retry.includes('Pass 1 (codex/image-gen)'));
  assert.ok(retry.includes('Pass 2 (codex/image-gen)'));
  assert.ok(retry.includes('Keep Pass 1 Bulma face'));
  assert.ok(retry.includes('Fix hair highlight only, keep exact Pass 1 face'));
});

test('WORLD_MODEL_PLAN_SCHEMA enforces strict JSON schema for entities and camera shots', () => {
  assert.equal(WORLD_MODEL_PLAN_SCHEMA.type, 'object');
  assert.equal(WORLD_MODEL_PLAN_SCHEMA.additionalProperties, false);
  assert.deepEqual(WORLD_MODEL_PLAN_SCHEMA.required, [
    'settingName',
    'architecture',
    'lightingLock',
    'entities',
    'contractRules',
    'establishingPrompt',
    'shots',
  ]);
  const props = WORLD_MODEL_PLAN_SCHEMA.properties as Record<
    string,
    { items?: { required?: string[]; additionalProperties?: boolean } }
  >;
  assert.equal(props.entities.items?.additionalProperties, false);
  assert.deepEqual(props.entities.items?.required, [
    'name',
    'role',
    'identityNotes',
    'poseOrState',
    'worldPosition',
  ]);
  assert.equal(props.shots.items?.additionalProperties, false);
  assert.deepEqual(props.shots.items?.required, ['label', 'cameraPlacement', 'prompt']);
});

test('extractJsonBlock handles closed fences, unclosed fences, and prose wrappers', () => {
  assert.equal(extractJsonBlock('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(extractJsonBlock('```json\n{"a":1}'), '{"a":1}');
  assert.equal(extractJsonBlock('Plan:\n{"a":1}\nDone.'), '{"a":1}');
});

import {
  allowsExplicitDuplicates,
  buildHierarchyAwareSegmentEditPrompt,
  buildSingletonExclusionInstruction,
  combineArtifactReverifyVerdict,
} from './decision-harness';

test('singleton entity contract blocks Fighter A/B cloned in audience and allows explicit clone prompts', () => {
  assert.equal(allowsExplicitDuplicates('Goku fighting Zeno with shocked spectators'), false);
  assert.equal(allowsExplicitDuplicates('Goku shadow clone jutsu'), true);

  const lock = buildSingletonExclusionInstruction(['Goku', 'Zeno-sama'], {
    audiencePresent: true,
  });
  assert.match(lock, /EXACTLY ONCE/);
  assert.match(lock, /Goku, Zeno-sama/);
  assert.match(lock, /spectator/i);
  assert.equal(
    buildSingletonExclusionInstruction(['Goku'], { allowDuplicates: true }),
    ''
  );

  const reqs = extractSceneRequirements('Universe 7 Goku fighting Zeno in tournament stadium');
  assert.ok(reqs.some((r) => /Singleton entity rule/i.test(r)));

  const dupReview = combineReviewVerdict({
    meetsRequestProb: 0.9,
    identityProb: 0.9,
    noDuplicateProb: 0.22,
    qualityScore: 3.4,
    detectedIssue: 'none',
    issueConfidence: 0.7,
    modelNextAction: 'accept',
    nextActionConfidence: 0.8,
    isEdit: false,
    iteration: 1,
    maxIterations: 3,
  });
  assert.equal(dupReview.duplicateDetected, true);
  assert.equal(dupReview.detectedIssue, 'duplicate_entity');
  assert.equal(dupReview.nextAction, 'revert_and_retry');
  assert.match(buildRefinedRetryPrompt('Tournament arena', dupReview), /remove ALL duplicate/i);

  const artFail = combineArtifactReverifyVerdict({
    matchesContextProb: 0.88,
    singletonCleanProb: 0.31,
    cleanIsolationProb: 0.85,
    qualityScore: 3.2,
    detectedIssue: 'none',
    artifactLabel: 'Shocked audience member',
    existingEntities: ['Goku', 'Zeno-sama'],
  });
  assert.equal(artFail.passed, false);
  assert.equal(artFail.duplicateDetected, true);
  assert.match(artFail.repairInstruction, /DO NOT clone/i);

  const artPass = combineArtifactReverifyVerdict({
    matchesContextProb: 0.9,
    singletonCleanProb: 0.93,
    cleanIsolationProb: 0.88,
    qualityScore: 3.3,
    detectedIssue: 'none',
    artifactLabel: 'Energy pillar',
  });
  assert.equal(artPass.passed, true);
  assert.equal(artPass.score, 83);
});

import {
  buildInverseBackgroundBinary,
  extractMaskFromBinaryMatte,
  trackPixelsAcrossInkLines,
} from './pixel-matte';

test('pixel-matte preserves sharp anime spikes, removes specks, bridges ink lines, and emits L-path SVG', () => {
  const w = 64;
  const h = 64;
  // White-on-black matte with triangle spike + 1px noise speck
  const matte = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inBody = x >= 20 && x <= 44 && y >= 24 && y <= 44;
      const inSpike = y >= 6 && y <= 24 && Math.abs(x - 32) <= Math.round((y - 6) * 0.35);
      const isSpeck = x === 4 && y === 4;
      const val = inBody || inSpike || isSpeck ? 255 : 0;
      matte[i] = val;
      matte[i + 1] = val;
      matte[i + 2] = val;
      matte[i + 3] = 255;
    }
  }
  const parsed = extractMaskFromBinaryMatte({
    rgba: matte,
    width: w,
    height: h,
    polarity: 'white_on_black',
    emitDataUrl: false,
  });
  assert.ok(parsed.bbox.y <= 0.14, `Expected top spike captured, got y=${parsed.bbox.y}`);
  assert.ok(parsed.bbox.x >= 0.28, `Expected isolated speck dropped, got x=${parsed.bbox.x}`);
  const sharpPath = polygonToSvgPath(parsed.polygon, true);
  assert.match(sharpPath, / L /);
  assert.equal(sharpPath.includes(' Q '), false);

  // Multi-seed ink-bridge tracker leaps across a 1px dark anime ink line splitting two yellow tufts
  const anime = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inLeftTuft = x >= 14 && x <= 30 && y >= 18 && y <= 38;
      const inInkLine = x === 31 && y >= 18 && y <= 38;
      const inRightTuft = x >= 32 && x <= 48 && y >= 18 && y <= 38;
      const inSkin = x >= 18 && x <= 44 && y >= 40 && y <= 54;
      if (inInkLine) {
        anime[i] = 15; anime[i + 1] = 15; anime[i + 2] = 15;
      } else if (inLeftTuft || inRightTuft) {
        anime[i] = 240; anime[i + 1] = 200; anime[i + 2] = 90;
      } else if (inSkin) {
        anime[i] = 235; anime[i + 1] = 185; anime[i + 2] = 150;
      } else {
        anime[i] = 70; anime[i + 1] = 165; anime[i + 2] = 245;
      }
      anime[i + 3] = 255;
    }
  }
  const tracked = trackPixelsAcrossInkLines({
    rgba: anime,
    width: w,
    height: h,
    positivePoints: [{ x: 0.34, y: 0.44 }],
    negativePoints: [{ x: 0.5, y: 0.72 }],
    hintHex: '#f0c85a',
    emitDataUrl: false,
  });
  assert.ok(tracked.bbox.x + tracked.bbox.w >= 0.7, `Expected bridge across ink line into right tuft, got right=${tracked.bbox.x + tracked.bbox.w}`);
  assert.ok(tracked.bbox.y + tracked.bbox.h <= 0.64, `Expected skin excluded, got bottom=${tracked.bbox.y + tracked.bbox.h}`);
});

import {
  buildAgyImageArgs,
  buildCodexImageArgs,
  extractAgyImageResult,
  extractCodexImageResult,
  isPathInsideRoots,
  resolveImageProviderOrder,
} from './server-image';

test('server-image builds safe Codex/AGY CLI args, parses output paths, checks path roots, and orders fallbacks', () => {
  const codexArgs = buildCodexImageArgs({
    workDir: '/tmp/dodo-test',
    inputFiles: ['/tmp/dodo-test/source.png'],
    prompt: 'Make it studio white',
  });
  const dashDashIdx = codexArgs.indexOf('--');
  assert.ok(dashDashIdx > codexArgs.indexOf('-i'));
  assert.equal(codexArgs[dashDashIdx + 1], 'Make it studio white');

  const agyArgs = buildAgyImageArgs({
    workDir: '/tmp/dodo-test',
    timeoutSec: 120,
    prompt: 'Generate icon',
  });
  assert.equal(agyArgs[agyArgs.length - 1], '-p=Generate icon');
  assert.ok(agyArgs.includes('--output-format') && agyArgs.includes('stream-json'));

  const cx = extractCodexImageResult(
    '{"type":"thread.started","thread_id":"thr_abc12345"}\n{"type":"item.completed","item":{"type":"agent_message","text":"/tmp/dodo-test/output.png"}}'
  );
  assert.equal(cx.threadId, 'thr_abc12345');
  assert.deepEqual(cx.candidatePaths, ['/tmp/dodo-test/output.png']);

  const ag = extractAgyImageResult(
    '{"event":"result","result":{"conversation_id":"conv_12345678","status":"SUCCESS","response":"Done\\n/tmp/dodo-test/out.png"}}'
  );
  assert.equal(ag.conversationId, 'conv_12345678');
  assert.deepEqual(ag.candidatePaths, ['/tmp/dodo-test/out.png']);

  assert.equal(isPathInsideRoots('/tmp/dodo-test/out.png', ['/tmp/dodo-test']), true);
  assert.equal(isPathInsideRoots('/etc/passwd', ['/tmp/dodo-test']), false);

  const codexOrder = resolveImageProviderOrder('codex/image-gen');
  assert.equal(codexOrder[0].provider, 'codex-cli');
  assert.equal(codexOrder[1].provider, 'agy-cli');

  const agyOrder = resolveImageProviderOrder('agy/nano-banana');
  assert.equal(agyOrder[0].provider, 'agy-cli');
  assert.equal(agyOrder[1].provider, 'codex-cli');
});


