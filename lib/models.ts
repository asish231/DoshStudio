import type { AspectRatio } from './types';

export type TextToImageModelId =
  | 'fal-ai/flux/schnell'
  | 'fal-ai/flux/dev'
  | 'google/nano-banana-2.1'
  | 'openai/gpt-image-2';

export type ImageEditModelId =
  | 'google/nano-banana-2.1/edit'
  | 'openai/gpt-image-2/edit';

export type StudioModelId = TextToImageModelId | ImageEditModelId;

export type ModelIconKey = 'banana' | 'sparkles' | 'zap' | 'aperture';

export interface StudioModelSpec<T extends StudioModelId = StudioModelId> {
  id: T;
  label: string;
  shortName: string;
  iconKey: ModelIconKey;
  provider: 'fal-ai' | 'google' | 'openai';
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
