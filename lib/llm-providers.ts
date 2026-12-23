/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Client-safe LLM provider types, fallback order resolution, and local preference storage.
 * Note: Image generation models live in `lib/models.ts`; Gemini Decision 2 stays in
 * `app/api/studio/decide/route.ts`.
 */

export type LlmProviderPreference = 'auto' | 'codex' | 'asi-ultra';

export type ResolvedLlmProvider = 'codex' | 'asi-ultra' | 'gemini';

export type LlmTaskKind = 'chat' | 'search' | 'clarify' | 'multi_agent_plan' | 'decompose' | 'segment' | 'agent';

export interface LlmProviderOption {
  id: LlmProviderPreference;
  label: string;
  shortLabel: string;
  description: string;
}

export interface ProviderAvailabilityMap {
  codex: { available: boolean; model: string };
  'asi-ultra': { available: boolean; model: string };
  gemini: { available: boolean; model: string };
}

export interface ImageGenAvailability {
  fal: boolean;
  fai: boolean;
  codex?: boolean;
  agy?: boolean;
  activeBackend: 'fal-ai' | 'fai-gensdk' | 'codex-cli' | 'agy-cli' | 'none';
}

export const DEFAULT_LLM_PROVIDER_PREFERENCE: LlmProviderPreference = 'auto';

export const LLM_PROVIDER_OPTIONS: ReadonlyArray<LlmProviderOption> = [
  {
    id: 'auto',
    label: 'Auto',
    shortLabel: 'Auto',
    description: 'ASI1 Ultra for fast chat; Codex for search, segmentation & planning; Gemini last resort',
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    shortLabel: 'Codex',
    description: 'Local Codex CLI (gpt-6-luna) with vision, web search & strict schemas',
  },
  {
    id: 'asi-ultra',
    label: 'ASI1 Ultra',
    shortLabel: 'ASI1 Ultra',
    description: 'Direct ASI:One API (asi1-ultra) using OpenCode config key',
  },
];

export const LLM_PROVIDER_LABELS: Record<ResolvedLlmProvider, string> = {
  codex: 'Codex',
  'asi-ultra': 'ASI1 Ultra',
  gemini: 'Gemini (fallback)',
};

export function isValidLlmProviderPreference(value: unknown): value is LlmProviderPreference {
  return value === 'auto' || value === 'codex' || value === 'asi-ultra';
}

export function normalizeLlmProviderPreference(value: unknown): LlmProviderPreference {
  return isValidLlmProviderPreference(value) ? value : DEFAULT_LLM_PROVIDER_PREFERENCE;
}

/**
 * Resolves the strict fallback order. Gemini is always the last resort if primary
 * local/configured providers are unavailable or fail.
 */
export function resolveProviderChain(params: {
  preference?: unknown;
  task: LlmTaskKind;
  hasSearch?: boolean;
}): ResolvedLlmProvider[] {
  const preference = normalizeLlmProviderPreference(params.preference);
  if (preference === 'codex') {
    return ['codex', 'asi-ultra', 'gemini'];
  }
  if (preference === 'asi-ultra') {
    return ['asi-ultra', 'codex', 'gemini'];
  }
  // Auto: route vision segmentation, structured planning/decomposition, and live web search
  // to Codex first (faster & pixel-accurate schemas + live citations), and fast token-streamed
  // conversation to ASI1 Ultra first. Gemini is strictly last resort in all cases.
  if (
    params.hasSearch ||
    params.task === 'search' ||
    params.task === 'segment' ||
    params.task === 'agent' ||
    params.task === 'decompose'
  ) {
    return ['codex', 'asi-ultra', 'gemini'];
  }
  return ['asi-ultra', 'codex', 'gemini'];
}

const LLM_PROVIDER_STORAGE_KEY = 'dodo_studio_llm_provider_v1';

export function loadLlmProviderLocal(): LlmProviderPreference {
  if (typeof window === 'undefined') return DEFAULT_LLM_PROVIDER_PREFERENCE;
  try {
    const raw = window.localStorage.getItem(LLM_PROVIDER_STORAGE_KEY);
    return normalizeLlmProviderPreference(raw);
  } catch {
    return DEFAULT_LLM_PROVIDER_PREFERENCE;
  }
}

export function saveLlmProviderLocal(preference: LlmProviderPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LLM_PROVIDER_STORAGE_KEY, preference);
  } catch {
    // Ignore storage quota / privacy mode errors cleanly
  }
}
