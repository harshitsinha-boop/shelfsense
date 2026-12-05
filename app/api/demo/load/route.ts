import { NextResponse } from 'next/server';
import { dbMode, query } from '@/lib/db';
import { ensureDemoData } from '@/lib/loader';
import { runEvals } from '@/evals/run';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** "Load demo data" button: migrate + load data/processed CSVs + run evals. Safe to click twice. */
export async function POST() {
  if (dbMode() === 'neon' && !process.env.ALLOW_DEMO_LOAD) {
    return NextResponse.json({ error: 'Demo loading is disabled on this deployment (use npm run db:load).' }, { status: 403 });
  }
  try {
    const r = await ensureDemoData();
    const [e] = await query<{ n: string }>('SELECT count(*) n FROM eval_results');
    if (Number(e?.n) === 0) await runEvals({ quiet: true });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
