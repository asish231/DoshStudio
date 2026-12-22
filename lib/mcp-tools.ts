import type { MCPToolDefinition } from './types';

const t = (
  name: string,
  category: MCPToolDefinition['category'],
  tier: MCPToolDefinition['tier'],
  description: string,
  properties: MCPToolDefinition['inputSchema']['properties'] = {},
  required?: string[]
): MCPToolDefinition => ({
  name,
  category,
  tier,
  description,
  inputSchema: { type: 'object', properties, ...(required ? { required } : {}) },
});

/**
 * Complete registry of 76+ agent-callable MCP / function tools across all 10 studio domains.
 * Execution priority enforced by Dodo studio:
 *   1. tier: "manual" (surgical non-generative)
 *   2. tier: "segment_gen" (masked / component-level generative)
 *   3. tier: "full_gen" (full image generation as last resort)
 */
export const MCP_TOOL_REGISTRY: MCPToolDefinition[] = [
  // 1. Generation & Core AI (17)
  t('generate_image', 'Generation & AI', 'full_gen', 'Text-to-image generation through server adapter with aspect ratio, quality preset, and model selector.', {
    prompt: { type: 'string', description: 'Image generation prompt enforcing solid intentional colors.' },
    model: {
      type: 'string',
      enum: ['fal-ai/flux/schnell', 'fal-ai/flux/dev', 'google/nano-banana-2.1', 'openai/gpt-image-2'],
      default: 'google/nano-banana-2.1',
      description: 'Text-to-image model ID.',
    },
    aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:2', '3:4'], default: '16:9', description: 'Canvas aspect ratio.' },
    quality: { type: 'string', enum: ['draft', 'standard', 'high', '2k', '4k'], default: 'high', description: 'Resolution preset.' },
  }, ['prompt']),
  t('image_to_image_edit', 'Generation & AI', 'full_gen', 'Global prompt edit with denoise strength, model selection, and identity protection.', {
    prompt: { type: 'string', description: 'Global edit instruction.' },
    model: {
      type: 'string',
      enum: ['google/nano-banana-2.1/edit', 'openai/gpt-image-2/edit'],
      default: 'google/nano-banana-2.1/edit',
      description: 'Image editing model ID.',
    },
    strength: { type: 'number', description: '0.0 to 1.0 edit strength.', default: 0.45 },
    protectIdentity: { type: 'boolean', description: 'Freeze face/pose protected regions.', default: true },
  }, ['prompt']),
  t('inpaint_region', 'Generation & AI', 'segment_gen', 'Inpaint masked selection or bounding box without altering outside pixels.', {
    prompt: { type: 'string', description: 'Replacement description for masked region.' },
    model: {
      type: 'string',
      enum: ['google/nano-banana-2.1/edit', 'openai/gpt-image-2/edit'],
      default: 'google/nano-banana-2.1/edit',
      description: 'Image editing model ID.',
    },
    featherPx: { type: 'number', description: 'Mask edge feathering in pixels.', default: 8 },
  }, ['prompt']),
  t('outpaint_expand_canvas', 'Generation & AI', 'segment_gen', 'Expand canvas edges directionally or to a target aspect ratio.', {
    direction: { type: 'string', enum: ['left', 'right', 'top', 'bottom', 'all'], default: 'all', description: 'Expansion direction.' },
    aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:2'], description: 'Target aspect ratio.' },
  }),
  t('generative_fill_selection', 'Generation & AI', 'segment_gen', 'Fill active marquee/lasso selection with matched lighting.', {
    prompt: { type: 'string', description: 'Fill content.' },
  }, ['prompt']),
  t('remove_background', 'Generation & AI', 'segment_gen', 'Isolate primary subject and output clean transparent PNG canvas.', {
    featherPx: { type: 'number', description: 'Edge feather radius.', default: 2 },
  }),
  t('replace_background', 'Generation & AI', 'segment_gen', 'Replace background with solid color or prompt while preserving subject.', {
    solidColor: { type: 'string', description: 'Hex solid color background.' },
    prompt: { type: 'string', description: 'Background description if generative.' },
  }),
  t('remove_object', 'Generation & AI', 'segment_gen', 'Remove selected object/segment using shadow-aware classical or generative fill.', {
    segmentId: { type: 'string', description: 'Target segment ID to erase.' },
  }),
  t('insert_object', 'Generation & AI', 'segment_gen', 'Insert new object within selection matching ambient lighting.', {
    prompt: { type: 'string', description: 'Object to insert.' },
    placement: { type: 'string', description: 'Normalized x,y,w,h box.' },
  }, ['prompt']),
  t('replace_segment', 'Generation & AI', 'segment_gen', 'Replace named segment with solid color, material, or new prompt.', {
    segmentId: { type: 'string', description: 'Target segment ID or name.' },
    prompt: { type: 'string', description: 'Replacement material/color/description.' },
    model: {
      type: 'string',
      enum: ['google/nano-banana-2.1/edit', 'openai/gpt-image-2/edit'],
      default: 'google/nano-banana-2.1/edit',
      description: 'Image editing model ID when generative.',
    },
    solidColor: { type: 'string', description: 'Optional solid hex override.' },
  }, ['segmentId', 'prompt']),
  t('relight_image', 'Generation & AI', 'manual', 'Non-destructive directional relight overlay preserving identity.', {
    direction: { type: 'string', enum: ['left', 'right', 'top', 'rim', 'soft-front'], default: 'left', description: 'Light direction.' },
    intensity: { type: 'number', description: '0..100 light intensity.', default: 32 },
    color: { type: 'string', description: 'Light hex color.', default: '#f5ead6' },
  }),
  t('style_transfer', 'Generation & AI', 'full_gen', 'Strength-controlled editorial restyle while protecting face.', {
    style: { type: 'string', description: 'Target style or look.' },
    strength: { type: 'number', description: '0..1 blend strength.', default: 0.35 },
  }, ['style']),
  t('upscale_image', 'Generation & AI', 'manual', 'Upscale canvas 2x or 4x with detail-preserving sharpen kernel.', {
    factor: { type: 'number', enum: [2, 4], default: 2, description: 'Upscale multiplier.' },
  }),
  t('enhance_face_skin', 'Generation & AI', 'manual', 'Subtle identity-preserving local contrast and tone recovery on face segment.', {
    strength: { type: 'number', description: '0..100 strength.', default: 25 },
  }),
  t('edit_text_region', 'Generation & AI', 'segment_gen', 'Regenerate or overlay text preserving font style.', {
    text: { type: 'string', description: 'Replacement text.' },
  }, ['text']),
  t('apply_color_grade_lut', 'Generation & AI', 'manual', 'Apply named editorial color grade / LUT non-destructively.', {
    lookId: { type: 'string', description: 'Look preset ID.' },
  }, ['lookId']),
  t('reference_conditioned_edit', 'Generation & AI', 'segment_gen', 'Edit active canvas conditioned on up to 4 reference image slots.', {
    prompt: { type: 'string', description: 'Edit instruction referencing @1..@4.' },
    referenceIds: { type: 'array', description: 'Reference slot IDs.' },
  }, ['prompt']),

  // 2. Segmentation & Component Control (7)
  t('auto_segment_image', 'Segmentation', 'manual', 'Run vision/SAM auto-segmentation to extract named bounding masks.', {}),
  t('list_segments', 'Segmentation', 'manual', 'List all current segments with bounding boxes, protection flags, and thumbnails.', {}),
  t('select_segment', 'Segmentation', 'manual', 'Select a segment by ID, name, or normalized canvas point.', {
    segmentId: { type: 'string', description: 'Segment ID or exact name.' },
    x: { type: 'number', description: 'Normalized x coordinate (0..1).' },
    y: { type: 'number', description: 'Normalized y coordinate (0..1).' },
  }),
  t('isolate_segment_to_layer', 'Segmentation', 'manual', 'Extract selected segment onto its own masked editable layer.', {
    segmentId: { type: 'string', description: 'Segment ID.' },
  }, ['segmentId']),
  t('regenerate_segment', 'Segmentation', 'segment_gen', 'Regenerate only the masked region of a single segment.', {
    segmentId: { type: 'string', description: 'Segment ID.' },
    prompt: { type: 'string', description: 'Edit instruction for this component.' },
  }, ['segmentId', 'prompt']),
  t('merge_segments', 'Segmentation', 'manual', 'Merge two or more selected segments into one unified component.', {
    segmentIds: { type: 'array', description: 'Array of segment IDs to combine.' },
  }, ['segmentIds']),
  t('toggle_segment_state', 'Segmentation', 'manual', 'Hide, lock, protect, or delete a segment.', {
    segmentId: { type: 'string', description: 'Segment ID.' },
    action: { type: 'string', enum: ['hide', 'show', 'lock', 'unlock', 'protect', 'unprotect', 'delete'], description: 'State change.' },
  }, ['segmentId', 'action']),

  // 3. Selection & Masking (9)
  t('select_marquee_rect', 'Selection & Masking', 'manual', 'Create rectangular marquee selection.', {
    x: { type: 'number', description: 'Normalized x.' },
    y: { type: 'number', description: 'Normalized y.' },
    w: { type: 'number', description: 'Normalized width.' },
    h: { type: 'number', description: 'Normalized height.' },
  }, ['x', 'y', 'w', 'h']),
  t('select_marquee_ellipse', 'Selection & Masking', 'manual', 'Create elliptical marquee selection.', {
    x: { type: 'number', description: 'Normalized x.' },
    y: { type: 'number', description: 'Normalized y.' },
    w: { type: 'number', description: 'Normalized width.' },
    h: { type: 'number', description: 'Normalized height.' },
  }),
  t('select_magic_wand', 'Selection & Masking', 'manual', 'Color-range magic wand selection at point with tolerance.', {
    x: { type: 'number', description: 'Sample x (0..1).' },
    y: { type: 'number', description: 'Sample y (0..1).' },
    tolerance: { type: 'number', description: '0..100 color tolerance.', default: 28 },
  }),
  t('select_subject_quick', 'Selection & Masking', 'manual', 'Select primary subject bounding region automatically.', {}),
  t('modify_selection', 'Selection & Masking', 'manual', 'Expand, contract, feather, or invert current selection.', {
    operation: { type: 'string', enum: ['expand', 'contract', 'feather', 'invert', 'clear'], description: 'Selection transform.' },
    pixels: { type: 'number', description: 'Radius in pixels.', default: 8 },
  }, ['operation']),
  t('load_selection_as_mask', 'Selection & Masking', 'manual', 'Convert active selection into layer mask on active layer.', {}),
  t('add_layer_mask', 'Selection & Masking', 'manual', 'Attach a non-destructive mask to a layer.', { layerId: { type: 'string', description: 'Layer ID.' } }),
  t('invert_layer_mask', 'Selection & Masking', 'manual', 'Invert mask polarity on active layer.', { layerId: { type: 'string', description: 'Layer ID.' } }),
  t('paint_mask_stroke', 'Selection & Masking', 'manual', 'Add or subtract freehand brush strokes on active mask.', {
    mode: { type: 'string', enum: ['add', 'subtract'], description: 'Mask brush mode.' },
  }),

  // 4. Layers & Compositing (10)
  t('create_layer', 'Layers & Compositing', 'manual', 'Create a new empty, solid color, text, or adjustment layer.', {
    name: { type: 'string', description: 'Layer name.' },
    type: { type: 'string', enum: ['image', 'solid', 'adjustment', 'text', 'shape', 'group'], default: 'solid', description: 'Layer type.' },
    solidColor: { type: 'string', description: 'Hex fill for solid layer.' },
  }),
  t('duplicate_layer', 'Layers & Compositing', 'manual', 'Duplicate specified layer.', { layerId: { type: 'string', description: 'Layer ID.' } }),
  t('delete_layer', 'Layers & Compositing', 'manual', 'Delete specified layer.', { layerId: { type: 'string', description: 'Layer ID.' } }),
  t('rename_layer', 'Layers & Compositing', 'manual', 'Rename layer.', { layerId: { type: 'string', description: 'Layer ID.' }, name: { type: 'string', description: 'New name.' } }, ['name']),
  t('reorder_layer', 'Layers & Compositing', 'manual', 'Move layer up, down, top, or bottom.', {
    layerId: { type: 'string', description: 'Layer ID.' },
    direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'], description: 'Stack direction.' },
  }, ['direction']),
  t('set_layer_blend', 'Layers & Compositing', 'manual', 'Set layer opacity, fill opacity, and blend mode (27 modes).', {
    layerId: { type: 'string', description: 'Layer ID.' },
    opacity: { type: 'number', description: '0..100 opacity.' },
    blendMode: { type: 'string', description: 'Blend mode identifier.' },
  }),
  t('toggle_clipping_mask', 'Layers & Compositing', 'manual', 'Clip layer to the layer directly below.', { layerId: { type: 'string', description: 'Layer ID.' } }),
  t('toggle_layer_lock', 'Layers & Compositing', 'manual', 'Lock or unlock layer editing.', { layerId: { type: 'string', description: 'Layer ID.' } }),
  t('merge_layers_down', 'Layers & Compositing', 'manual', 'Merge active layer down or flatten visible stack.', {
    mode: { type: 'string', enum: ['merge_down', 'flatten'], default: 'merge_down', description: 'Merge mode.' },
  }),
  t('set_layer_style', 'Layers & Compositing', 'manual', 'Configure drop shadow, inner shadow, stroke, or outer glow.', {
    layerId: { type: 'string', description: 'Layer ID.' },
    styleType: { type: 'string', enum: ['dropShadow', 'stroke', 'outerGlow', 'innerShadow'], description: 'Style effect.' },
  }),

  // 5. Transform & Geometry (6)
  t('transform_layer', 'Transform & Geometry', 'manual', 'Move, scale, or rotate active layer non-destructively.', {
    x: { type: 'number', description: 'Offset X px.' },
    y: { type: 'number', description: 'Offset Y px.' },
    scaleX: { type: 'number', description: 'Scale X multiplier.' },
    rotation: { type: 'number', description: 'Rotation degrees.' },
  }),
  t('flip_layer', 'Transform & Geometry', 'manual', 'Flip active layer horizontally or vertically.', {
    axis: { type: 'string', enum: ['horizontal', 'vertical'], description: 'Flip axis.' },
  }, ['axis']),
  t('rotate_canvas_90', 'Transform & Geometry', 'manual', 'Rotate canvas 90 degrees clockwise or counter-clockwise.', {
    direction: { type: 'string', enum: ['cw', 'ccw'], default: 'cw', description: 'Rotation direction.' },
  }),
  t('crop_canvas', 'Transform & Geometry', 'manual', 'Crop canvas to normalized box or aspect ratio.', {
    aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:2', '3:4'], description: 'Crop ratio.' },
  }),
  t('align_layer', 'Transform & Geometry', 'manual', 'Align active layer left, center, right, top, middle, or bottom.', {
    alignment: { type: 'string', enum: ['left', 'center', 'right', 'top', 'middle', 'bottom'], description: 'Alignment edge.' },
  }),
  t('resize_canvas', 'Transform & Geometry', 'manual', 'Resize working canvas dimensions.', {
    width: { type: 'number', description: 'Width px.' },
    height: { type: 'number', description: 'Height px.' },
  }),

  // 6. Paint, Retouch & Pixel (7)
  t('brush_stroke', 'Paint & Retouch', 'manual', 'Paint with configurable brush size, hardness, opacity, and solid color.', {
    color: { type: 'string', description: 'Solid hex color.' },
    size: { type: 'number', description: 'Brush size px.', default: 24 },
  }),
  t('eraser_stroke', 'Paint & Retouch', 'manual', 'Erase pixels or mask area with soft or hard brush.', {
    size: { type: 'number', description: 'Eraser size px.', default: 28 },
  }),
  t('clone_stamp', 'Paint & Retouch', 'manual', 'Classical aligned clone stamp from source point.', {
    sourceX: { type: 'number', description: 'Source x (0..1).' },
    sourceY: { type: 'number', description: 'Source y (0..1).' },
  }),
  t('spot_heal', 'Paint & Retouch', 'manual', 'Spot healing brush using neighboring pixel median blend.', {
    x: { type: 'number', description: 'Target x (0..1).' },
    y: { type: 'number', description: 'Target y (0..1).' },
    radius: { type: 'number', description: 'Heal radius px.', default: 18 },
  }),
  t('dodge_burn', 'Paint & Retouch', 'manual', 'Lighten (dodge) or darken (burn) local tonal range.', {
    mode: { type: 'string', enum: ['dodge', 'burn'], description: 'Tone mode.' },
    exposure: { type: 'number', description: 'Strength 0..100.', default: 25 },
  }),
  t('fill_solid_color', 'Paint & Retouch', 'manual', 'Fill selection or segment with intentional solid color.', {
    color: { type: 'string', description: 'Hex solid color.', default: '#1b1b1d' },
    blendMode: { type: 'string', description: 'Blend mode.', default: 'color' },
    opacity: { type: 'number', description: '0..100 opacity.', default: 75 },
  }, ['color']),
  t('add_shape_or_text', 'Paint & Retouch', 'manual', 'Add crisp vector shape or text layer.', {
    kind: { type: 'string', enum: ['rect', 'ellipse', 'text'], description: 'Element type.' },
    text: { type: 'string', description: 'Text content if text.' },
    color: { type: 'string', description: 'Hex color.', default: '#111111' },
  }),

  // 7. Color & Tone (6)
  t('add_solid_color_overlay', 'Color & Tone', 'manual', 'Add non-destructive solid color wash overlay layer (magazine lighting).', {
    color: { type: 'string', description: 'Solid hex color.', default: '#222428' },
    blendMode: { type: 'string', enum: ['soft-light', 'multiply', 'overlay', 'screen', 'color'], default: 'soft-light', description: 'Overlay blend.' },
    opacity: { type: 'number', description: '0..100 opacity.', default: 22 },
  }),
  t('set_adjustments', 'Color & Tone', 'manual', 'Update global Brightness, Contrast, Exposure, Highlights, Shadows, Vibrance, Saturation, Temperature, Hue.', {
    brightness: { type: 'number', description: '-100..100' },
    contrast: { type: 'number', description: '-100..100' },
    exposure: { type: 'number', description: '-100..100' },
    saturation: { type: 'number', description: '-100..100' },
    vibrance: { type: 'number', description: '-100..100' },
    temperature: { type: 'number', description: '-100..100' },
    hue: { type: 'number', description: '-180..180' },
  }),
  t('apply_magazine_look', 'Color & Tone', 'manual', 'Stack a non-destructive editorial magazine look (soft-light wash, muted saturation, grain) without regenerating person.', {
    lookName: { type: 'string', enum: ['editorial-matte', 'monochrome-film', 'cool-daylight', 'warm-print', 'crush-shadows'], description: 'Preset look.' },
  }, ['lookName']),
  t('toggle_grayscale_layer', 'Color & Tone', 'manual', 'Non-destructively toggle grayscale/desaturation adjustment.', {
    enabled: { type: 'boolean', description: 'Enable grayscale.' },
  }),
  t('save_custom_look', 'Color & Tone', 'manual', 'Define and save a reusable custom agent look preset.', {
    name: { type: 'string', description: 'Look name.' },
    overlayColor: { type: 'string', description: 'Solid hex tint.' },
    overlayBlend: { type: 'string', description: 'Blend mode.' },
  }, ['name', 'overlayColor']),
  t('reset_adjustments', 'Color & Tone', 'manual', 'Reset all global color and tone sliders to neutral.', {}),

  // 8. Filters & Effects (5)
  t('apply_blur_filter', 'Filters & Effects', 'manual', 'Apply Gaussian blur filter radius non-destructively.', {
    radius: { type: 'number', description: '0..30 px radius.', default: 4 },
  }),
  t('apply_sharpen_filter', 'Filters & Effects', 'manual', 'Apply unsharp mask detail recovery.', {
    amount: { type: 'number', description: '0..100 sharpen strength.', default: 30 },
  }),
  t('apply_film_grain', 'Filters & Effects', 'manual', 'Add controlled non-destructive film grain texture overlay.', {
    amount: { type: 'number', description: '0..100 grain intensity.', default: 18 },
  }),
  t('apply_vignette', 'Filters & Effects', 'manual', 'Add subtle non-destructive radial edge vignette.', {
    amount: { type: 'number', description: '0..100 vignette intensity.', default: 24 },
  }),
  t('apply_stylize_filter', 'Filters & Effects', 'manual', 'Toggle invert, posterize, emboss, or edge detect.', {
    filter: { type: 'string', enum: ['invert', 'emboss', 'edgeDetect', 'posterize'], description: 'Stylize filter.' },
  }, ['filter']),

  // 9. Analysis & Verification (6)
  t('analyze_image', 'Analysis & Verification', 'manual', 'Measure exposure mean, contrast, clipping %, sharpness, color cast, and RGB histograms.', {}),
  t('run_identity_self_check', 'Analysis & Verification', 'manual', 'Compare current canvas vs original using SSIM, Sobel edge structure, and histogram correlation on protected regions.', {
    iteration: { type: 'number', description: 'Loop iteration (1..3).', default: 1 },
  }),
  t('toggle_before_after', 'Analysis & Verification', 'manual', 'Toggle visual split diff compare slider against original image.', {}),
  t('toggle_grid_overlay', 'Analysis & Verification', 'manual', 'Toggle coordinate grid overlay for precision agent placement.', {}),
  t('get_pixel_color', 'Analysis & Verification', 'manual', 'Sample exact hex RGB pixel color at normalized coordinate.', {
    x: { type: 'number', description: '0..1 x.' },
    y: { type: 'number', description: '0..1 y.' },
  }),
  t('measure_segment_boxes', 'Analysis & Verification', 'manual', 'Return bounding boxes and protected status for all detected components.', {}),

  // 10. Project, History & Export (6)
  t('undo', 'Project & Export', 'manual', 'Step backward in named undo history.', {}),
  t('redo', 'Project & Export', 'manual', 'Step forward in named undo history.', {}),
  t('create_snapshot', 'Project & Export', 'manual', 'Save named project snapshot locally in IndexedDB.', {
    label: { type: 'string', description: 'Snapshot label.' },
  }),
  t('get_canvas_state', 'Project & Export', 'manual', 'Inspect active aspect ratio, layers, segments, adjustments, and undo stack.', {}),
  t('set_aspect_ratio', 'Project & Export', 'manual', 'Change project aspect ratio and quality preset.', {
    aspectRatio: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:2', '3:4'], description: 'Aspect ratio.' },
    qualityPreset: { type: 'string', enum: ['draft', 'standard', 'high', '2k', '4k'], description: 'Resolution preset.' },
  }),
  t('export_image', 'Project & Export', 'manual', 'Export flattened PNG, JPEG, or WebP with quality setting.', {
    format: { type: 'string', enum: ['png', 'jpeg', 'webp'], default: 'png', description: 'Export format.' },
    quality: { type: 'number', description: '0.1..1.0 lossy quality.', default: 0.92 },
  }),
];

export const MCP_CATEGORIES = Array.from(new Set(MCP_TOOL_REGISTRY.map((tool) => tool.category)));

export function getToolsByPriority() {
  return {
    manual: MCP_TOOL_REGISTRY.filter((tool) => tool.tier === 'manual'),
    segment_gen: MCP_TOOL_REGISTRY.filter((tool) => tool.tier === 'segment_gen'),
    full_gen: MCP_TOOL_REGISTRY.filter((tool) => tool.tier === 'full_gen'),
  };
}
