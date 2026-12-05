import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/auth';
import { emailLive } from '@/lib/integrations/env';
import { sendMemo } from '@/lib/memo';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** "Email me" for the weekly memo. Mock mode is open (it only writes to the Outbox); live email needs DEMO_PASSCODE, like the PO route. The memo is always rebuilt on the server. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { passcode?: string };
  if (emailLive()) {
    const expected = process.env.DEMO_PASSCODE;
    if (!expected) return NextResponse.json({ error: 'Live email is on but DEMO_PASSCODE is not set, so sending is disabled.' }, { status: 403 });
    if (!body.passcode || !safeEqual(body.passcode, expected)) return NextResponse.json({ error: 'Wrong or missing passcode.' }, { status: 401 });
  }
  try {
    const { result } = await sendMemo();
    return NextResponse.json({ ok: result.status !== 'failed', result }, { status: result.status === 'failed' ? 502 : 200 });
  } catch {
    return NextResponse.json({ error: 'Could not build the memo.' }, { status: 500 });
  }
}
