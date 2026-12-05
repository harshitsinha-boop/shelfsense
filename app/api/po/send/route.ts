import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/auth';
import { emailLive } from '@/lib/integrations/env';
import { PoError, sendPo } from '@/lib/po';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * "Approve & email me". Mock mode: open to everyone (it only writes to the Outbox).
 * Once real email is on, it needs DEMO_PASSCODE so strangers cannot trigger sends to the owner's inbox.
 * The body is only { lines: [{skuId, storeId, qty}], budgetInr?, passcode? }; prices and suppliers are re-read from the database.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { lines?: unknown; budgetInr?: number; passcode?: string };
  if (emailLive()) {
    const expected = process.env.DEMO_PASSCODE;
    if (!expected) return NextResponse.json({ error: 'Live email is on but DEMO_PASSCODE is not set, so sending is disabled.' }, { status: 403 });
    if (!body.passcode || !safeEqual(body.passcode, expected)) return NextResponse.json({ error: 'Wrong or missing passcode.' }, { status: 401 });
  }
  try {
    const r = await sendPo(body.lines, typeof body.budgetInr === 'number' ? body.budgetInr : undefined);
    return NextResponse.json({ ok: r.result.status !== 'failed', result: r.result, totals: r.totals, notes: r.notes }, { status: r.result.status === 'failed' ? 502 : 200 });
  } catch (e) {
    if (e instanceof PoError) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: 'Could not build the purchase order.' }, { status: 500 });
  }
}
