import type { AdjustmentParams, AspectRatio, BlendMode, QualityPreset } from './types';

export const DEFAULT_ADJUSTMENTS: AdjustmentParams = {
  brightness: 0,
  contrast: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  hue: 0,
  sharpness: 0,
  blur: 0,
  grain: 0,
  vignette: 0,
  grayscale: false,
  invert: false,
  posterize: 0,
  emboss: false,
  edgeDetect: false,
};

export const BLEND_MODES: Array<{ value: BlendMode; label: string; group: string }> = [
  { value: 'normal', label: 'Normal', group: 'Basic' },
  { value: 'dissolve', label: 'Dissolve', group: 'Basic' },
  { value: 'darken', label: 'Darken', group: 'Darken' },
  { value: 'multiply', label: 'Multiply', group: 'Darken' },
  { value: 'color-burn', label: 'Color Burn', group: 'Darken' },
  { value: 'linear-burn', label: 'Linear Burn', group: 'Darken' },
  { value: 'darker-color', label: 'Darker Color', group: 'Darken' },
  { value: 'lighten', label: 'Lighten', group: 'Lighten' },
  { value: 'screen', label: 'Screen', group: 'Lighten' },
  { value: 'color-dodge', label: 'Color Dodge', group: 'Lighten' },
  { value: 'linear-dodge', label: 'Linear Dodge', group: 'Lighten' },
  { value: 'lighter-color', label: 'Lighter Color', group: 'Lighten' },
  { value: 'overlay', label: 'Overlay', group: 'Contrast' },
  { value: 'soft-light', label: 'Soft Light', group: 'Contrast' },
  { value: 'hard-light', label: 'Hard Light', group: 'Contrast' },
  { value: 'vivid-light', label: 'Vivid Light', group: 'Contrast' },
  { value: 'linear-light', label: 'Linear Light', group: 'Contrast' },
  { value: 'pin-light', label: 'Pin Light', group: 'Contrast' },
  { value: 'hard-mix', label: 'Hard Mix', group: 'Contrast' },
  { value: 'difference', label: 'Difference', group: 'Compare' },
  { value: 'exclusion', label: 'Exclusion', group: 'Compare' },
  { value: 'subtract', label: 'Subtract', group: 'Compare' },
  { value: 'divide', label: 'Divide', group: 'Compare' },
  { value: 'hue', label: 'Hue', group: 'Component' },
  { value: 'saturation', label: 'Saturation', group: 'Component' },
  { value: 'color', label: 'Color', group: 'Component' },
  { value: 'luminosity', label: 'Luminosity', group: 'Component' },
];

export function blendModeToCanvasOp(mode: BlendMode): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply': return 'multiply';
    case 'screen': return 'screen';
    case 'overlay': return 'overlay';
    case 'darken':
    case 'darker-color': return 'darken';
    case 'lighten':
    case 'lighter-color': return 'lighten';
    case 'color-dodge':
    case 'linear-dodge': return 'color-dodge';
    case 'color-burn':
    case 'linear-burn': return 'color-burn';
    case 'hard-light':
    case 'vivid-light':
    case 'linear-light':
    case 'pin-light':
    case 'hard-mix': return 'hard-light';
    case 'soft-light': return 'soft-light';
    case 'difference':
    case 'subtract': return 'difference';
    case 'exclusion':
    case 'divide': return 'exclusion';
    case 'hue': return 'hue';
    case 'saturation': return 'saturation';
    case 'color': return 'color';
    case 'luminosity': return 'luminosity';
    case 'dissolve':
    case 'normal':
    default: return 'source-over';
  }
}

export function buildCssFilterString(adj: AdjustmentParams): string {
  const brightness = Math.max(0.1, 1 + (adj.brightness + adj.exposure * 0.65) / 100);
  const contrast = Math.max(0.1, 1 + (adj.contrast + adj.highlights * 0.15 - adj.shadows * 0.1) / 100);
  const saturate = adj.grayscale ? 0 : Math.max(0, 1 + (adj.saturation + adj.vibrance * 0.6) / 100);
  const parts: string[] = [
    `brightness(${brightness.toFixed(3)})`,
    `contrast(${contrast.toFixed(3)})`,
    `saturate(${saturate.toFixed(3)})`,
  ];
  if (adj.hue !== 0) {
    parts.push(`hue-rotate(${adj.hue}deg)`);
  }
  if (adj.blur > 0) {
    parts.push(`blur(${adj.blur.toFixed(1)}px)`);
  }
  if (adj.invert) {
    parts.push('invert(1)');
  }
  if (adj.temperature > 0) {
    parts.push(`sepia(${(adj.temperature / 300).toFixed(3)})`);
  }
  return parts.join(' ');
}

export function aspectRatioToDimensions(ratio: AspectRatio, preset: QualityPreset): { width: number; height: number } {
  const scaleMap: Record<QualityPreset, number> = {
    draft: 768,
    standard: 1024,
    high: 1408,
    '2k': 2048,
    '4k': 3840,
  };
  const base = scaleMap[preset] ?? 1024;
  switch (ratio) {
    case '16:9': return { width: base, height: Math.round((base * 9) / 16) };
    case '9:16': return { width: Math.round((base * 9) / 16), height: base };
    case '4:3': return { width: base, height: Math.round((base * 3) / 4) };
    case '3:4': return { width: Math.round((base * 3) / 4), height: base };
    case '3:2': return { width: base, height: Math.round((base * 2) / 3) };
    case '1:1':
    case 'custom':
    default: return { width: base, height: base };
  }
}

export interface SolidColorCheckResult {
  passed: boolean;
  reason: string;
}

const SLOP_KEYWORDS = ['purple gradient', 'neon gradient', 'cyberpunk glow', 'rainbow gradient', 'muddy gradient', 'magenta glow'];

/**
 * Enforces Dodo studio's intentional solid-color rule unless the user explicitly asks for a gradient/purple tone.
 */
export function validateSolidColorRule(prompt: string, explicitGradientAllowed = false): SolidColorCheckResult {
  const lower = prompt.toLowerCase();
  if (explicitGradientAllowed) {
    return { passed: true, reason: 'Explicit gradient override enabled by caller.' };
  }
  const hit = SLOP_KEYWORDS.find((kw) => lower.includes(kw));
  if (hit) {
    return {
      passed: false,
      reason: `Rejected "${hit}" by default solid-color quality rule. Specify a solid intentional color or enable explicit gradient override.`,
    };
  }
  return { passed: true, reason: 'Passed solid intentional color rule.' };
}

/**
 * Parses common natural-language color requests for non-generative segment recolor edits.
 */
export function parseSolidColorIntent(prompt: string): string | null {
  const lower = prompt.toLowerCase();
  const hexMatch = lower.match(/#[0-9a-f]{6}\b/);
  if (hexMatch) return hexMatch[0];
  const colorMap: Array<[string, string]> = [
    ['solid pink', '#d85d87'],
    ['matte black', '#1b1b1d'],
    ['charcoal', '#2d2f33'],
    ['off-white', '#f2f0eb'],
    ['solid white', '#f5f5f5'],
    ['crimson', '#9e2329'],
    ['burgundy', '#6b1d2f'],
    ['navy', '#1b2b4b'],
    ['cobalt', '#1e4fa3'],
    ['olive', '#515a3f'],
    ['forest green', '#26422c'],
    ['emerald', '#1f6346'],
    ['ochre', '#b47d2a'],
    ['tan', '#b89b72'],
    ['brown', '#5e4028'],
    ['slate', '#4e5964'],
    ['pink', '#d85d87'],
    ['red', '#b22222'],
    ['blue', '#214d8d'],
    ['green', '#2b5836'],
    ['black', '#1c1c1e'],
    ['white', '#f4f4f6'],
    ['yellow', '#c9a227'],
    ['orange', '#c75d24'],
  ];
  for (const [label, hex] of colorMap) {
    if (lower.includes(label)) return hex;
  }
  return null;
}
