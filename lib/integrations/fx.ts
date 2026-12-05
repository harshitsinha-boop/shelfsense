/** FX rates: Frankfurter (keyless, ECB/central-bank data), cached per day in fx_rates, fixed-rate fallback. */
import fs from 'node:fs';
import path from 'node:path';
import { query } from '../db';
import { timedFetch } from './env';

export interface FxRate { rate: number; date: string; source: 'frankfurter' | 'cache' | 'fallback' }

const today = () => new Date().toISOString().slice(0, 10);

function fallback(base: string, quote: string): FxRate {
  const cfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'config', 'fx.json'), 'utf8')) as { asOf: string; usd: Record<string, number> };
  const b = cfg.usd[base], q = cfg.usd[quote];
  if (!b || !q) throw new Error(`No fallback FX rate for ${base}/${quote}. Add it to config/fx.json.`);
  return { rate: q / b, date: cfg.asOf, source: 'fallback' };
}

/** Frankfurter v2 returns an array: [{date, base, quote, rate}]. */
export function parseFrankfurter(j: any, quote: string): { rate: number; date: string } | null {
  const row = Array.isArray(j) ? j.find((r) => r?.quote === quote) ?? j[0] : j;
  const rate = Number(row?.rate ?? row?.rates?.[quote]);
  const date = String(row?.date ?? j?.date ?? '');
  return Number.isFinite(rate) && rate > 0 && date ? { rate, date } : null;
}

export async function getRate(baseIn: string, quoteIn: string): Promise<FxRate> {
  const base = baseIn.toUpperCase(), quote = quoteIn.toUpperCase();
  if (base === quote) return { rate: 1, date: today(), source: 'cache' };
  const day = today();
  try {
    const hit = await query<{ rate: number; source: string }>('SELECT rate, source FROM fx_rates WHERE day=$1 AND base=$2 AND quote=$3', [day, base, quote]);
    if (hit[0]) return { rate: Number(hit[0].rate), date: hit[0].source.split('|')[1] ?? day, source: 'cache' };
  } catch { /* DB unavailable: go straight to the network */ }
  try {
    if (process.env.FX_OFFLINE) throw new Error('offline');
    const r = await timedFetch(`https://api.frankfurter.dev/v2/rates?base=${base}&quotes=${quote}`, {}, 4000);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const p = parseFrankfurter(await r.json(), quote);
    if (!p) throw new Error('unexpected response shape');
    try {
      await query(`INSERT INTO fx_rates(day, base, quote, rate, source) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (day, base, quote) DO UPDATE SET rate=EXCLUDED.rate, source=EXCLUDED.source`, [day, base, quote, p.rate, `frankfurter|${p.date}`]);
    } catch { /* cache write is best-effort */ }
    return { rate: p.rate, date: p.date, source: 'frankfurter' };
  } catch {
    return fallback(base, quote);
  }
}

export function describeRate(base: string, quote: string, r: FxRate): string {
  const d = new Date(r.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return r.source === 'fallback' ? `1 ${base} = ${r.rate.toFixed(2)} ${quote} (fixed fallback rate, ${d})` : `1 ${base} = ${r.rate.toFixed(2)} ${quote} at the ${d} ECB/central-bank rate`;
}
