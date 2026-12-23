import type { AspectRatio, QualityPreset } from './types';

export type TextToImageModelId =
  | 'fal-ai/flux/schnell'
  | 'fal-ai/flux/dev'
  | 'google/nano-banana-2.1'
  | 'openai/gpt-image-2'
  | 'codex/image-gen'
  | 'agy/nano-banana';

export type ImageEditModelId =
  | 'google/nano-banana-2.1/edit'
  | 'openai/gpt-image-2/edit'
  | 'codex/image-gen'
  | 'agy/nano-banana';

export type StudioModelId = TextToImageModelId | ImageEditModelId;

export type ModelIconKey = 'banana' | 'sparkles' | 'zap' | 'aperture' | 'codex' | 'agy';

export interface StudioModelSpec<T extends StudioModelId = StudioModelId> {
  id: T;
  label: string;
  shortName: string;
  iconKey: ModelIconKey;
  provider: 'fal-ai' | 'google' | 'openai' | 'codex' | 'agy';
  mode: 'text_to_image' | 'image_edit';
  description: string;
}

export const TEXT_TO_IMAGE_MODELS: ReadonlyArray<StudioModelSpec<TextToImageModelId>> = [
  {
    id: 'google/nano-banana-2.1',
    label: 'Nano Banana 2.1',
    shortName: 'Nano Banana 2.1',
    iconKey: 'banana',
    provider: 'google',
    mode: 'text_to_image',
    description: 'Crisp color & editorial quality',
  },
  {
    id: 'openai/gpt-image-2',
    label: 'GPT Image 2',
    shortName: 'GPT Image 2',
    iconKey: 'sparkles',
    provider: 'openai',
    mode: 'text_to_image',
    description: 'Prompt-faithful photorealism',
  },
  {
    id: 'fal-ai/flux/schnell',
    label: 'FLUX Schnell',
    shortName: 'FLUX Schnell',
    iconKey: 'zap',
    provider: 'fal-ai',
    mode: 'text_to_image',
    description: 'Ultra-fast 4-step image drafts',
  },
  {
    id: 'fal-ai/flux/dev',
    label: 'FLUX Dev',
    shortName: 'FLUX Dev',
    iconKey: 'aperture',
    provider: 'fal-ai',
    mode: 'text_to_image',
    description: 'High-detail balanced generation',
  },
  {
    id: 'codex/image-gen',
    label: 'Codex CLI Image',
    shortName: 'Codex Image',
    iconKey: 'codex',
    provider: 'codex',
    mode: 'text_to_image',
    description: 'Local Codex CLI native image gen',
  },
  {
    id: 'agy/nano-banana',
    label: 'AGY CLI Image',
    shortName: 'AGY Image',
    iconKey: 'agy',
    provider: 'agy',
    mode: 'text_to_image',
    description: 'Local AGY CLI (Nano Banana)',
  },
];

export const IMAGE_EDIT_MODELS: ReadonlyArray<StudioModelSpec<ImageEditModelId>> = [
  {
    id: 'google/nano-banana-2.1/edit',
    label: 'Nano Banana 2.1 Edit',
    shortName: 'Nano Banana 2.1',
    iconKey: 'banana',
    provider: 'google',
    mode: 'image_edit',
    description: 'Identity-aware surgical editing',
  },
  {
    id: 'openai/gpt-image-2/edit',
    label: 'GPT Image 2 Edit',
    shortName: 'GPT Image 2',
    iconKey: 'sparkles',
    provider: 'openai',
    mode: 'image_edit',
    description: 'Instruction-driven localized edits',
  },
  {
    id: 'codex/image-gen',
    label: 'Codex CLI Image Edit',
    shortName: 'Codex Image',
    iconKey: 'codex',
    provider: 'codex',
    mode: 'image_edit',
    description: 'Local Codex CLI edit with refs',
  },
  {
    id: 'agy/nano-banana',
    label: 'AGY CLI Image Edit',
    shortName: 'AGY Image',
    iconKey: 'agy',
    provider: 'agy',
    mode: 'image_edit',
    description: 'Local AGY CLI (Nano Banana) edit',
  },
];

export const DEFAULT_TEXT_TO_IMAGE_MODEL: TextToImageModelId = 'google/nano-banana-2.1';
export const DEFAULT_IMAGE_EDIT_MODEL: ImageEditModelId = 'google/nano-banana-2.1/edit';

export function getModelSpec(id: string): StudioModelSpec | undefined {
  return (
    TEXT_TO_IMAGE_MODELS.find((m) => m.id === id) ??
    IMAGE_EDIT_MODELS.find((m) => m.id === id)
  );
}

export const ALLOWED_T2I_IDS = new Set<string>(TEXT_TO_IMAGE_MODELS.map((m) => m.id));
export const ALLOWED_EDIT_IDS = new Set<string>(IMAGE_EDIT_MODELS.map((m) => m.id));

export function isValidTextToImageModel(id: string): id is TextToImageModelId {
  return ALLOWED_T2I_IDS.has(id);
}

export function isValidImageEditModel(id: string): id is ImageEditModelId {
  return ALLOWED_EDIT_IDS.has(id);
}

export function isAllowedStudioModel(id: string): id is StudioModelId {
  return ALLOWED_T2I_IDS.has(id) || ALLOWED_EDIT_IDS.has(id);
}

export function resolveModelForRequest(params: {
  requestedModel?: string;
  mode: 'text_to_image' | 'image_edit';
}): StudioModelId | null {
  const { requestedModel, mode } = params;
  if (mode === 'image_edit') {
    if (!requestedModel) return DEFAULT_IMAGE_EDIT_MODEL;
    return isValidImageEditModel(requestedModel) ? requestedModel : null;
  }
  if (!requestedModel) return DEFAULT_TEXT_TO_IMAGE_MODEL;
  return isValidTextToImageModel(requestedModel) ? requestedModel : null;
}

export function aspectRatioToFalSize(ratio: AspectRatio): string {
  switch (ratio) {
    case '16:9': return 'landscape_16_9';
    case '9:16': return 'portrait_16_9';
    case '4:3': return 'landscape_4_3';
    case '3:4': return 'portrait_4_3';
    case '3:2': return 'landscape_4_3';
    case '1:1':
    case 'custom':
    default: return 'square_hd';
  }
}

export function qualityPresetToNanoResolution(preset?: QualityPreset | string): '0.5K' | '1K' | '2K' | '4K' {
  switch (preset) {
    case 'draft': return '0.5K';
    case '2k': return '2K';
    case '4k': return '4K';
    case 'standard':
    case 'high':
    default: return '1K';
  }
}

export function qualityPresetToGptQuality(preset?: QualityPreset | string): 'low' | 'medium' | 'high' {
  switch (preset) {
    case 'draft': return 'low';
    case 'standard': return 'medium';
    case 'high':
    case '2k':
    case '4k':
    default: return 'high';
  }
}

/**
 * Builds model-specific fal.run payloads matching each endpoint's schema:
 * - google/nano-banana-2.1*: `aspect_ratio` + `resolution` (+ `image_urls` on edit)
 * - openai/gpt-image-2*: `image_size` + `quality` (+ `image_urls` on edit)
 * - fal-ai/flux/*: `image_size` + `num_inference_steps` + `num_images`
 */
export function buildFalRequestPayload(params: {
  model: StudioModelId;
  prompt: string;
  mode: 'text_to_image' | 'image_edit';
  aspectRatio?: AspectRatio;
  qualityPreset?: QualityPreset | string;
  imageUrls?: string[];
}): Record<string, unknown> {
  const ratio = params.aspectRatio ?? '16:9';
  const payload: Record<string, unknown> = {
    prompt: params.prompt,
  };

  if (params.model.startsWith('google/nano-banana-2.1')) {
    payload.aspect_ratio = ratio === 'custom' ? 'auto' : ratio;
    payload.resolution = qualityPresetToNanoResolution(params.qualityPreset);
  } else if (params.model.startsWith('openai/gpt-image-2')) {
    payload.image_size = aspectRatioToFalSize(ratio);
    payload.quality = qualityPresetToGptQuality(params.qualityPreset);
  } else if (params.model === 'fal-ai/flux/schnell') {
    payload.image_size = aspectRatioToFalSize(ratio);
    payload.num_inference_steps = 4;
    payload.num_images = 1;
  } else if (params.model === 'fal-ai/flux/dev') {
    payload.image_size = aspectRatioToFalSize(ratio);
    payload.num_inference_steps = 28;
    payload.num_images = 1;
  } else {
    payload.image_size = aspectRatioToFalSize(ratio);
  }

  if (params.mode === 'image_edit' && params.imageUrls && params.imageUrls.length > 0) {
    payload.image_urls = params.imageUrls;
  }

  return payload;
}
