import { GoogleGenAI } from '@google/genai';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

/**
 * Dedicated v1beta client required by the Gemini Decisions API (gemini-decision-2).
 */
export const decisionsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

export function parseDataUrl(input: string): { mimeType: string; base64: string } | null {
  if (!input || typeof input !== 'string') return null;
  const match = input.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/i);
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), base64: match[2] };
}

export function isGeminiKeyConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY ?? '';
  return key.length > 10 && key !== 'MY_GEMINI_API_KEY';
}

export function isFaiKeyConfigured(): boolean {
  const key = process.env.FAI_API_KEY ?? '';
  return key.length > 6;
}

export function getFalKey(): string {
  return (process.env.FAL_KEY ?? process.env.FAL_API_KEY ?? '').trim();
}

export function isFalKeyConfigured(): boolean {
  return getFalKey().length > 6;
}
