import { NextResponse } from 'next/server';
import { dbMode, query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [r] = await query<{ skus: string; series: string }>('SELECT (SELECT count(*) FROM skus) AS skus, (SELECT count(*) FROM policy) AS series');
    return NextResponse.json({ ok: true, db: dbMode(), skus: Number(r?.skus ?? 0), series: Number(r?.series ?? 0) });
  } catch (e) {
    return NextResponse.json({ ok: false, db: dbMode(), error: (e as Error).message }, { status: 500 });
  }
}
