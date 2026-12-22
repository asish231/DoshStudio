/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Dynamic Skill Registry & Hermes-style Self-Upgrading Harness Rules.
 * Matches user requests and QA repair triggers to concrete surgical editing skills,
 * and persists learned/custom project rules locally.
 */
import type { DecisionDetectedIssue } from './decision-harness';
import type { SkillMatchBadge } from './types';

export interface StudioSkillDef {
  id: string;
  name: string;
  category: 'protection' | 'surgical' | 'layering' | 'generation' | 'repair' | 'clarification';
  keywords: string[];
  instruction: string;
  preferredTool: string;
}

export const BUILTIN_STUDIO_SKILLS: ReadonlyArray<StudioSkillDef> = [
  {
    id: 'skill_half_prompt_gate',
    name: 'Half-Prompt Clarification Gate',
    category: 'clarification',
    keywords: ['better', 'nice', 'cool', 'improve', 'fix', 'make it', 'edit this', 'something', 'awesome'],
    instruction: 'Ask 2–3 crisp targeted questions on subject, mood, lighting, and palette before generating when prompt is vague.',
    preferredTool: 'ask_clarifying_details',
  },
  {
    id: 'skill_identity_lock',
    name: 'Portrait Identity Lock',
    category: 'protection',
    keywords: ['face', 'portrait', 'person', 'woman', 'man', 'hair', 'skin', 'identity', 'pose', 'smile'],
    instruction: 'Preserve face structure, skin texture, hair contour, and exact pose. Prefer masked crop edits and verify SSIM >= 0.78.',
    preferredTool: 'segment_inpaint',
  },
  {
    id: 'skill_solid_color_recolor',
    name: 'Solid Color Fabric Recolor',
    category: 'surgical',
    keywords: ['color', 'pink', 'black', 'matte', 'navy', 'red', 'green', 'blue', 'white', 'jacket', 'cloak', 'shirt', 'dress', 'recolor', 'fabric'],
    instruction: 'Use zero-cost polygon-clipped color blend preserving original fabric folds and highlights without regenerating pixels.',
    preferredTool: 'recolor_segment',
  },
  {
    id: 'skill_inplace_segment_edit',
    name: 'In-Place Segment Replace',
    category: 'surgical',
    keywords: ['replace', 'change', 'swap', 'only', 'this part', 'selected', 'lasso', 'segment', 'region'],
    instruction: 'Crop strictly to the target segment bounding box, edit only that crop, and composite back with a feathered polygon matte so all other pixels stay untouched.',
    preferredTool: 'segment_inpaint',
  },
  {
    id: 'skill_whole_bg_fill',
    name: 'Whole Background Hole Fill',
    category: 'layering',
    keywords: ['background', 'wall', 'room', 'curtain', 'behind', 'hole', 'layer', 'separate', 'extract'],
    instruction: 'Build stacked transparent silhouette layers for each foreground object and fill the vacated background hole so the room/wall looks complete.',
    preferredTool: 'auto_fill_background',
  },
  {
    id: 'skill_artifact_layering',
    name: 'Multi-Object Artifact Layering',
    category: 'layering',
    keywords: ['add', 'put', 'place', 'vase', 'lamp', 'hat', 'glasses', 'prop', 'object', 'multiple', 'and also'],
    instruction: 'Generate each newly requested object as its own separate artifact layer rather than regenerating the entire scene, then align and composite cleanly.',
    preferredTool: 'generate_layer_artifact',
  },
  {
    id: 'skill_directional_relight',
    name: 'Directional Rim Relight',
    category: 'surgical',
    keywords: ['light', 'relight', 'sunlight', 'rim', 'warm', 'glow', 'dawn', 'golden', 'shadow', 'brightness'],
    instruction: 'Apply a non-destructive directional soft-light overlay preserving face proportions and natural contrast.',
    preferredTool: 'relight_image',
  },
  {
    id: 'skill_editorial_grade',
    name: 'Editorial Matte Grade',
    category: 'surgical',
    keywords: ['editorial', 'film', 'matte', 'grain', 'noir', 'grayscale', 'monochrome', 'vintage', 'contrast'],
    instruction: 'Prefer non-destructive adjustment layers (grayscale, contrast, grain, vignette) with crisp neutral color balance.',
    preferredTool: 'color_grade',
  },
  {
    id: 'skill_lasso_cutout',
    name: 'Lasso Custom Cutout',
    category: 'layering',
    keywords: ['lasso', 'draw', 'custom', 'cutout', 'isolate', 'mask'],
    instruction: 'Convert freehand lasso polygon strokes into a persistent project-bound segment with transparent cutout thumbnail and aligned layer.',
    preferredTool: 'lasso_segment',
  },
  {
    id: 'skill_self_heal_retry',
    name: 'Self-Heal Artifact Retry',
    category: 'repair',
    keywords: ['blur', 'artifact', 'warp', 'retry', 'fix', 'qa', 'mismatch'],
    instruction: 'Revert to the clean baseline image (never compound drift), tighten prompt constraints against the exact QA failure, and retry with a higher-detail pass.',
    preferredTool: 'revert_and_retry',
  },
  {
    id: 'skill_manual_fallback',
    name: 'Manual Non-Generative Fallback',
    category: 'repair',
    keywords: ['drift', 'tint', 'muddy', 'revert', 'preserve'],
    instruction: 'When generative edits drift identity or introduce muddy casts, revert automatically and route the task to non-destructive manual overlays.',
    preferredTool: 'switch_manual_tool',
  },
];

export interface SkillSearchResult {
  skill: StudioSkillDef;
  score: number;
  reason: string;
}

export function searchStudioSkills(
  query: string,
  context?: {
    hasSelectedSegment?: boolean;
    hasCanvasImage?: boolean;
    isComplexMultiEdit?: boolean;
    customRules?: string[];
  },
  limit = 4
): SkillMatchBadge[] {
  const lower = query.toLowerCase();
  const tokens = lower.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const scored: SkillSearchResult[] = [];

  for (const skill of BUILTIN_STUDIO_SKILLS) {
    let score = 0;
    const hits: string[] = [];
    for (const kw of skill.keywords) {
      if (kw.includes(' ')) {
        if (lower.includes(kw)) {
          score += 3;
          hits.push(kw);
        }
      } else if (tokens.includes(kw) || lower.includes(kw)) {
        score += 2;
        hits.push(kw);
      }
    }

    if (context?.hasSelectedSegment && skill.id === 'skill_inplace_segment_edit') {
      score += 3;
      hits.push('segment selected');
    }
    if (context?.isComplexMultiEdit && skill.id === 'skill_artifact_layering') {
      score += 3;
      hits.push('multi-edit');
    }
    if (context?.hasCanvasImage && skill.id === 'skill_whole_bg_fill' && /layer|bg|background|hole/.test(lower)) {
      score += 2;
      hits.push('canvas layering');
    }

    if (score > 0) {
      scored.push({
        skill,
        score,
        reason: hits.length > 0 ? `Matched: ${hits.slice(0, 3).join(', ')}` : skill.category,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => ({
    id: item.skill.id,
    name: item.skill.name,
    category: item.skill.category,
    reason: item.reason,
  }));
}

export function pickRepairSkill(issue: DecisionDetectedIssue, isEdit: boolean): StudioSkillDef {
  if (issue === 'identity_drift') {
    return BUILTIN_STUDIO_SKILLS.find((s) => s.id === 'skill_identity_lock')!;
  }
  if (issue === 'bad_lighting_color') {
    return BUILTIN_STUDIO_SKILLS.find((s) => s.id === 'skill_manual_fallback')!;
  }
  if (isEdit && issue === 'unwanted_background_change') {
    return BUILTIN_STUDIO_SKILLS.find((s) => s.id === 'skill_inplace_segment_edit')!;
  }
  return BUILTIN_STUDIO_SKILLS.find((s) => s.id === 'skill_self_heal_retry')!;
}

const RULES_STORAGE_KEY = 'dodo_studio_learned_rules_v1';

export function loadCustomRulesLocal(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((r): r is string => typeof r === 'string' && r.trim().length > 0).slice(0, 30)
      : [];
  } catch {
    return [];
  }
}

export function saveCustomRulesLocal(rules: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const dedup = Array.from(new Set(rules.map((r) => r.trim()).filter(Boolean))).slice(-30);
    window.localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(dedup));
  } catch {
    // Ignore storage errors
  }
}
