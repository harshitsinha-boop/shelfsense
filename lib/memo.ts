/**
 * Weekly S&OP memo. Every figure is computed from the saved tables here; the SMART model only writes the opening paragraph and the
 * "decisions needed" sentences from those figures (lib/tasks.ts checks every number it writes). Tables, counts and rupees never come from a model.
 */
import { query } from './db';
import { addDays, fmtDay, actionSentence } from './actions';
import { inr, pct } from './format';
import { describeRate, getRate } from './integrations/fx';
import { sendEmail } from './integrations/email';
import type { SendResult } from './integrations/types';
import { asOfDate, getKpis, stockoutLines, topActions } from './queries';
import { generateMemoNarrative, type MemoNarrative } from './tasks';
import type { AiMeta } from './ai';
import { waLink } from './integrations/walink';

export interface MemoRisk { name: string; storeName: string; abc: string; stockout: string; coverDays: number; revenueAtRiskInr: number; action: string }
export interface Memo {
  asOf: string;
  weekLabel: string;
  fxNote: string;
  usdToInr: number;
  risks: MemoRisk[];
  actions: { sentence: string; impactInr: number; kind: string }[];
  accuracy: { wape: number | null; wapeNaive: number | null; better: number | null };
  capital: { overstockInr: number; markdownLines: number };
  atRisk: { lines: number; revenueInr: number; total: number };
  decisions: string[];
  /** every fact the narrative may use */
  facts: string[];
}

export async function buildMemo(): Promise<Memo> {
  const [asOf, fx, kpis, lines, acts, counts, curve] = await Promise.all([
    asOfDate(), getRate('USD', 'INR'), getKpis(), stockoutLines(7), Promise.all([topActions(3, ['ORDER', 'TRANSFER', 'PAUSE_PROMO']), topActions(2, ['MARKDOWN'])]).then(([a, b]) => [...a, ...b]),
    query<any>('SELECT action_type, count(*) AS n, coalesce(sum(impact_usd), 0) AS usd FROM recommendations GROUP BY action_type'),
    query<any>('SELECT min(budget_inr) AS b FROM po_curve WHERE floor_breaches = 0'),
  ]);
  const rate = fx.rate;
  const by = Object.fromEntries(counts.map((r) => [r.action_type, { n: Number(r.n), usd: Number(r.usd) }])) as Record<string, { n: number; usd: number } | undefined>;
  const need = await query<any>('SELECT coalesce(sum(order_cost_usd), 0) AS usd, count(*) FILTER (WHERE needs_order) AS n FROM policy');
  const needInr = Number(need[0].usd) * rate;

  const risks: MemoRisk[] = lines.slice(0, 5).map((l) => ({
    name: l.name, storeName: l.storeName, abc: l.abc, stockout: fmtDay(addDays(asOf, l.stockoutDay)), coverDays: l.coverDays, revenueAtRiskInr: l.revenueAtRiskUsd * rate,
    action: l.action === 'TRANSFER' ? `move ${l.actionQty} from another store` : l.action === 'ORDER' ? `order ${l.actionQty}${l.orderByDate ? ` by ${fmtDay(l.orderByDate)}` : ''}` : 'no action suggested',
  }));
  const actions = acts.map((a) => ({ sentence: actionSentence(a, rate), impactInr: a.impactUsd * rate, kind: a.impactKind }));

  const decisions: string[] = [];
  const noShort = curve[0]?.b ? Number(curve[0].b) : null;
  decisions.push(`Set this week's purchase budget. The full policy order costs ${inr(needInr)} on ${Number(need[0].n)} lines${noShort ? `, and from ${inr(noShort)} no top-seller line is left short` : ''}.`);
  if (by.TRANSFER?.n) decisions.push(`Approve ${by.TRANSFER.n} transfers between stores, which protect ${inr(by.TRANSFER.usd * rate)} of revenue faster than a supplier order can.`);
  if (by.MARKDOWN?.n) decisions.push(`Pick a markdown for ${by.MARKDOWN.n} overstocked lines to release up to ${inr(by.MARKDOWN.usd * rate)} of cash.`);
  if (by.PAUSE_PROMO?.n) decisions.push(`Decide on ${by.PAUSE_PROMO.n} promos that would sell out before the next delivery.`);

  const memo: Memo = {
    asOf, weekLabel: `Week of ${fmtDay(addDays(asOf, 1))}`, fxNote: describeRate('USD', 'INR', fx), usdToInr: rate, risks, actions,
    accuracy: { wape: kpis.wape, wapeNaive: kpis.wapeNaive, better: kpis.betterThanNaive },
    capital: { overstockInr: kpis.overstockUsd * rate, markdownLines: by.MARKDOWN?.n ?? 0 },
    atRisk: { lines: kpis.atRiskLines, revenueInr: kpis.revenueAtRiskUsd * rate, total: kpis.seriesTotal },
    decisions, facts: [],
  };
  memo.facts = memoFacts(memo);
  return memo;
}

/** The lines the model may use. */
export function memoFacts(m: Memo): string[] {
  const f = [
    `Week of ${fmtDay(addDays(m.asOf, 1))}; data to ${fmtDay(m.asOf)}`,
    `${m.atRisk.lines} of ${m.atRisk.total} SKU × store lines run out within 7 days, putting ${inr(m.atRisk.revenueInr)} of revenue at risk`,
    ...m.risks.map((r, i) => `Risk ${i + 1}: ${r.name} at ${r.storeName} runs out ${r.stockout}, ${inr(r.revenueAtRiskInr)} at risk; ${r.action}`),
    ...m.actions.map((a, i) => `Action ${i + 1}: ${a.sentence}`),
    m.accuracy.wape !== null && m.accuracy.wapeNaive !== null
      ? `Forecast accuracy on the 28-day holdout: the model misses ${pct(m.accuracy.wape)} of units (WAPE), a naive same-day-last-week guess misses ${pct(m.accuracy.wapeNaive)}; ${pct(m.accuracy.better ?? 0)} better`
      : 'Forecast accuracy: not available',
    `Capital stuck in overstock (stock beyond 28 days of demand plus safety stock, at cost): ${inr(m.capital.overstockInr)}`,
    ...m.decisions.map((d, i) => `Decision ${i + 1}: ${d}`),
  ];
  return f;
}

/** Template wording from the same data, used when no saved AI answer exists or the model's figures do not check out. */
export function templateMemo(m: Memo): MemoNarrative {
  const top = m.risks[0];
  return {
    headline: top ? `${m.atRisk.lines} lines run out this week; ${top.name} at ${top.storeName} is the biggest risk` : 'No line runs out this week',
    summary: `${m.atRisk.lines} of ${m.atRisk.total} SKU × store lines run out within 7 days, putting ${inr(m.atRisk.revenueInr)} of revenue at risk. ${m.accuracy.better !== null ? `The forecast is ${pct(m.accuracy.better)} more accurate than a naive guess, ` : ''}and ${inr(m.capital.overstockInr)} of cash sits in stock beyond what demand needs.`,
    decisions: m.decisions,
  };
}

export async function memoNarrative(m: Memo): Promise<{ data: MemoNarrative; meta: AiMeta }> {
  return generateMemoNarrative('weekly', m.facts, templateMemo(m));
}

/** Plain text, for Copy and for the email's text part. Tables are laid out as lists so it pastes cleanly into chat or a doc. */
export function memoText(m: Memo, n: MemoNarrative): string {
  return [
    `ShelfSense weekly memo · ${m.weekLabel}`, '', n.headline, '', n.summary, '',
    'TOP 5 RISKS', ...m.risks.map((r, i) => `${i + 1}. ${r.name}, ${r.storeName}: runs out ${r.stockout}, ${inr(r.revenueAtRiskInr)} at risk. ${r.action}.`), '',
    'TOP 5 ACTIONS', ...m.actions.map((a, i) => `${i + 1}. ${a.sentence}`), '',
    'FORECAST ACCURACY', m.accuracy.wape !== null && m.accuracy.wapeNaive !== null ? `The model misses ${pct(m.accuracy.wape)} of units against ${pct(m.accuracy.wapeNaive)} for a naive guess (${pct(m.accuracy.better ?? 0)} better), measured on 28 days it never saw.` : 'Not available.', '',
    'CAPITAL TIED UP', `${inr(m.capital.overstockInr)} in overstock at cost.`, '',
    'DECISIONS NEEDED', ...n.decisions.map((d, i) => `${i + 1}. ${d}`), '', `${m.fxNote}.`,
  ].join('\n');
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function memoHtml(m: Memo, n: MemoNarrative): string {
  const li = (xs: string[]) => `<ol style="padding-left:20px;margin:6px 0">${xs.map((x) => `<li style="margin:4px 0">${esc(x)}</li>`).join('')}</ol>`;
  return `<div style="font-family:Arial,sans-serif;max-width:640px;color:#1f2733;line-height:1.5">
<p style="color:#6b7280;margin:0">ShelfSense weekly memo · ${esc(m.weekLabel)}</p>
<h2 style="margin:6px 0 10px">${esc(n.headline)}</h2><p>${esc(n.summary)}</p>
<h3>Top 5 risks</h3>${li(m.risks.map((r) => `${r.name}, ${r.storeName}: runs out ${r.stockout}, ${inr(r.revenueAtRiskInr)} at risk. ${r.action}.`))}
<h3>Top 5 actions</h3>${li(m.actions.map((a) => a.sentence))}
<h3>Forecast accuracy</h3><p>${m.accuracy.wape !== null && m.accuracy.wapeNaive !== null ? `The model misses ${pct(m.accuracy.wape)} of units against ${pct(m.accuracy.wapeNaive)} for a naive guess (${pct(m.accuracy.better ?? 0)} better), measured on 28 days it never saw.` : 'Not available.'}</p>
<h3>Capital tied up</h3><p>${inr(m.capital.overstockInr)} in overstock at cost.</p>
<h3>Decisions needed</h3>${li(n.decisions)}
<p style="color:#6b7280;font-size:12px">This went to you only. ${esc(m.fxNote)}.</p></div>`;
}

export const memoWaLink = (m: Memo, n: MemoNarrative): string => waLink(`ShelfSense ${m.weekLabel}: ${n.headline}. ${n.summary}`);

/** "Email me": built on the server from the saved tables, sent to the owner only. */
export async function sendMemo(): Promise<{ result: SendResult; meta: AiMeta }> {
  const m = await buildMemo();
  const { data, meta } = await memoNarrative(m);
  const result = await sendEmail({ subject: `ShelfSense weekly memo · ${m.weekLabel}`, html: memoHtml(m, data), text: memoText(m, data), source: 'memo' });
  return { result, meta };
}
