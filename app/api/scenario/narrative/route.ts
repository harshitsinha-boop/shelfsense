import { NextResponse } from 'next/server';
import { generateScenarioNarrative } from '@/lib/tasks';
import { runScenario } from '@/lib/scenario-run';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * POST { params } -> the AI-phrased (or template) narration of a scenario, plus the facts it was given.
 * The server re-runs the scenario itself from the saved tables, so the facts are never taken from the browser and the model only sees computed numbers.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { params?: Record<string, unknown> } | null;
  if (!body || typeof body.params !== 'object' || body.params === null || Array.isArray(body.params)) return NextResponse.json({ error: 'params is required' }, { status: 400 });
  const run = await runScenario(body.params);
  const { data, meta } = await generateScenarioNarrative(run.preset ?? 'custom', run.facts, run.template);
  return NextResponse.json({ narrative: data, meta, basedOn: run.facts, preset: run.preset });
}
