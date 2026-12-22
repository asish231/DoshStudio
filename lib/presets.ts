import { DEFAULT_ADJUSTMENTS } from './blend-and-color';
import type { CustomLook, StudioProject } from './types';

export const SOLID_BRAND_SWATCHES = [
  { name: 'Matte Black', hex: '#1b1b1d' },
  { name: 'Charcoal', hex: '#34363a' },
  { name: 'Slate', hex: '#525b66' },
  { name: 'Off White', hex: '#f2f0eb' },
  { name: 'Solid Pink', hex: '#d85d87' },
  { name: 'Crimson', hex: '#9e2329' },
  { name: 'Forest', hex: '#26422c' },
  { name: 'Olive', hex: '#515a3f' },
  { name: 'Navy', hex: '#1b2b4b' },
  { name: 'Ochre', hex: '#b47d2a' },
];

export const BUILTIN_MAGAZINE_LOOKS: CustomLook[] = [
  {
    id: 'editorial-matte',
    name: 'Editorial Matte',
    description: 'Low-contrast magazine wash with muted saturation and subtle grain.',
    overlayColor: '#2c2f33',
    overlayBlend: 'soft-light',
    overlayOpacity: 24,
    adjustments: { contrast: -8, saturation: -18, grain: 14, vignette: 18 },
  },
  {
    id: 'monochrome-film',
    name: 'Monochrome Film',
    description: 'Crisp grayscale with lifted shadows and analog grain.',
    overlayColor: '#1a1a1c',
    overlayBlend: 'soft-light',
    overlayOpacity: 18,
    adjustments: { grayscale: true, contrast: 14, exposure: 4, grain: 22, vignette: 24 },
  },
  {
    id: 'cool-daylight',
    name: 'Cool Daylight',
    description: 'Neutral slate tint for architectural clarity.',
    overlayColor: '#2f455c',
    overlayBlend: 'soft-light',
    overlayOpacity: 20,
    adjustments: { temperature: -16, contrast: 8, vibrance: -10, grain: 8 },
  },
  {
    id: 'warm-print',
    name: 'Warm Print',
    description: 'Subtle paper warmth without muddying shadows.',
    overlayColor: '#6d573e',
    overlayBlend: 'soft-light',
    overlayOpacity: 18,
    adjustments: { temperature: 18, contrast: -4, saturation: -10, grain: 16 },
  },
  {
    id: 'crush-shadows',
    name: 'Crush Shadows',
    description: 'Deep solid blacks with crisp midtone separation.',
    overlayColor: '#111113',
    overlayBlend: 'multiply',
    overlayOpacity: 16,
    adjustments: { contrast: 22, shadows: -20, highlights: 8, vignette: 28 },
  },
];

export const LEGACY_SAMPLE_IDS = new Set([
  'proj_forest_ranger',
  'proj_watch_product',
  'proj_runner_portrait',
]);

export function createBlankProject(): StudioProject {
  return {
    id: 'proj_untitled',
    name: 'Untitled',
    updatedAt: Date.now(),
    aspectRatio: '16:9',
    qualityPreset: 'high',
    baseWidth: 1408,
    baseHeight: 792,
    originalImageDataUrl: '',
    currentImageDataUrl: '',
    layers: [],
    segments: [],
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    customLooks: [...BUILTIN_MAGAZINE_LOOKS],
    referenceSlots: [],
    verificationLog: [],
  };
}

export const INITIAL_PROJECTS: StudioProject[] = [createBlankProject()];
