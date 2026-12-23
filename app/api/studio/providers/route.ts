/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 */
import { NextResponse } from 'next/server';
import { getImageProviderAvailability } from '@/lib/server-image';
import { getProviderAvailability } from '@/lib/server-llm';

export const runtime = 'nodejs';

/**
 * Returns non-secret availability flags and model names for the studio LLM and image selectors.
 */
export async function GET() {
  return NextResponse.json({
    providers: getProviderAvailability(),
    imageGen: getImageProviderAvailability(),
  });
}
