import { NextResponse } from 'next/server';
import { aiMode } from '@/lib/ai';
import { cacheSize } from '@/lib/cache';

export const dynamic = 'force-dynamic';

export async function GET() {
  // Never return key values – only whether they are set.
  return NextResponse.json({
    mode: aiMode(),
    hasKey: !!process.env.GEMINI_API_KEY,
    fastModel: process.env.GEMINI_FAST_MODEL || null,
    smartModel: process.env.GEMINI_SMART_MODEL || null,
    cachedAnswers: await cacheSize().catch(() => 0),
  });
}
