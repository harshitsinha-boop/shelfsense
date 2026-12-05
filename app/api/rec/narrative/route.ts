import { NextResponse } from 'next/server';
import { getRate } from '@/lib/integrations/fx';
import { recFacts, generateRecNarrative } from '@/lib/tasks';
import { query } from '@/lib/db';
import { topActionsForSku } from '@/lib/queries';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** POST { recId } -> the AI-phrased (or template) write-up for one recommendation, plus the facts it was given. Only phrases what the planner computed. */
export async function POST(req: Request) {
  const { recId } = (await req.json().catch(() => ({}))) as { recId?: string };
  if (typeof recId !== 'string' || !/^[A-Za-z0-9_-]{3,80}$/.test(recId)) return NextResponse.json({ error: 'recId is required' }, { status: 400 });
  const [row] = await query<{ sku_id: string }>('SELECT sku_id FROM recommendations WHERE rec_id = $1', [recId]);
  if (!row) return NextResponse.json({ error: 'Unknown recommendation' }, { status: 404 });
  const rec = (await topActionsForSku(row.sku_id)).find((a) => a.recId === recId)!;
  const fx = await getRate('USD', 'INR');
  const { data, meta } = await generateRecNarrative(rec, fx.rate);
  return NextResponse.json({ narrative: data, meta, basedOn: recFacts(rec, fx.rate).lines });
}
