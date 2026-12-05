import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/auth';
import { anyMessagingLive } from '@/lib/integrations/env';
import { runJob } from '@/lib/jobs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** "Run now". Mock mode: open to everyone (only writes to the Outbox). Live sends need DEMO_PASSCODE. */
export async function POST(req: Request) {
  const { job, passcode } = (await req.json().catch(() => ({}))) as { job?: string; passcode?: string };
  if (!job) return NextResponse.json({ error: 'job is required' }, { status: 400 });
  if (anyMessagingLive()) {
    const expected = process.env.DEMO_PASSCODE;
    if (!expected) return NextResponse.json({ error: 'Live sending is on but DEMO_PASSCODE is not set, so manual runs are disabled.' }, { status: 403 });
    if (!passcode || !safeEqual(passcode, expected)) return NextResponse.json({ error: 'Wrong or missing passcode.' }, { status: 401 });
  }
  const r = await runJob(job, 'manual');
  return NextResponse.json({ ok: r.ok, summary: r.summary, outbox: r.outbox }, { status: r.ok ? 200 : 500 });
}
