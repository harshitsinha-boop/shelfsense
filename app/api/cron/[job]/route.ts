import { NextResponse } from 'next/server';
import { bearerOk } from '@/lib/auth';
import { runJob } from '@/lib/jobs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`. Fails closed if CRON_SECRET is unset. */
export async function GET(req: Request, ctx: { params: Promise<{ job: string }> }) {
  if (!bearerOk(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { job } = await ctx.params;
  const r = await runJob(job, 'cron');
  return NextResponse.json({ ok: r.ok, summary: r.summary }, { status: r.ok ? 200 : r.runId === null && /Unknown/.test(r.summary) ? 404 : 500 });
}
