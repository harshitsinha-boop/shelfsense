/**
 * AI tasks. Each task = prompt builder + zod schema + fixture name. The AI only PHRASES facts the planner already computed;
 * it never chooses quantities, prices or dates. `npm run ai:record` replays every task in live mode and rewrites fixtures/ai/*.json.
 */
import { z } from 'zod';
import { aiMode, generateJSON, readFixture, type AiResult } from './ai';
import { actionSentence, fmtDay, type ActionRow } from './actions';
import { inr } from './format';
import type { ScenarioNarrative } from './scenario-facts';

/* ------------------------- supplier email (PO cover note) ------------------------- */

export const supplierEmailSchema = z.object({
  subject: z.string().describe('Short subject line for the purchase order email, no quantities or amounts'),
  intro: z.string().describe('Two or three polite sentences: a purchase order is attached and we would like a delivery confirmation. Use only the facts given. No tables.'),
  closing: z.string().describe('One sentence asking them to flag any line they cannot fully supply'),
});
export type SupplierEmail = z.infer<typeof supplierEmailSchema>;

/** Facts the model may use. Everything else in the email (the table, totals, CSV) is rendered from data, not by the model. */
export interface SupplierPoFacts {
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  lines: number;
  units: number;
  /** e.g. "Sat 28 May" */
  deliverBy: string;
  storeNames: string[];
}

export function supplierEmailPrompt(f: SupplierPoFacts): string {
  return `You are the purchasing assistant of a small D2C brand. Write the cover note for a purchase order sent to the supplier "${f.supplierName}".
Facts you may use (do not invent others, and do not mention any amount of money): ${f.lines} product lines, ${f.units} units in total, for ${f.storeNames.join(', ')}; their usual lead time is ${f.leadTimeDays} days, so we need delivery by ${f.deliverBy}.
The purchase order table is attached separately, so do not list products. Tone: warm, brief, professional. Sign off is added automatically.`;
}

/** Every number the cover note may contain. Anything else means the model invented a figure. */
export const allowedNumbers = (f: SupplierPoFacts): number[] => [f.lines, f.units, f.leadTimeDays, ...(f.deliverBy.match(/\d+/g) ?? []).map(Number), ...f.storeNames.flatMap((s) => (s.match(/\d+/g) ?? []).map(Number))];

export function numbersIn(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((t) => Number(t.replace(/,/g, '')));
}

/** True when every number in the text is one of the allowed facts (within `tol`, a fraction: 0.01 = ±1%). */
export const grounded = (text: string, allowed: number[], tol = 0): boolean =>
  numbersIn(text).every((n) => allowed.some((a) => (tol === 0 ? n === a : Math.abs(n - a) <= Math.max(1e-9, tol * Math.abs(a)))));

export function fallbackSupplierEmail(f: SupplierPoFacts): SupplierEmail {
  return {
    subject: `Purchase order for ${f.supplierName}`,
    intro: `Please find our purchase order attached: ${f.lines} lines, ${f.units} units, for ${f.storeNames.join(', ')}. We need delivery by ${f.deliverBy}, in line with your usual ${f.leadTimeDays}-day lead time.`,
    closing: 'Please confirm the delivery date and tell us if any line cannot be fully supplied.',
  };
}

/** Phrases the cover note. If the model slips in a figure that is not one of the facts, the template wording is used instead. */
export async function generateSupplierEmail(f: SupplierPoFacts): Promise<AiResult<SupplierEmail>> {
  const res = await generateJSON(supplierEmailPrompt(f), supplierEmailSchema, { task: 'supplier_email', key: f.supplierId, tier: 'fast' });
  const text = `${res.data.subject} ${res.data.intro} ${res.data.closing}`;
  if (grounded(text, allowedNumbers(f))) return res;
  return { data: fallbackSupplierEmail(f), meta: { ...res.meta, note: 'The AI wording contained a figure that is not in the plan, so the standard wording was used.' } };
}

/* --------------------- recommendation write-up (SKU detail) --------------------- */

export const recNarrativeSchema = z.object({
  headline: z.string().describe('One sentence that states the action, using the quantities and dates given'),
  why: z.string().describe('Two or three plain-English sentences on why, using only the facts given'),
  next_step: z.string().describe('One concrete next step for the planner'),
});
export type RecNarrative = z.infer<typeof recNarrativeSchema>;

export interface RecFacts { recId: string; type: ActionRow['type']; lines: string[] }

/** Turns a planner recommendation into the labelled fact lines the model may use. Money is pre-converted to ₹. */
export function recFacts(a: ActionRow, usdToInr: number): RecFacts {
  const f = a.facts as Record<string, number | string>;
  const n = (k: string) => (typeof f[k] === 'number' ? (f[k] as number) : null);
  const lines: (string | null)[] = [
    `Recommended action: ${actionSentence(a, usdToInr)}`,
    `Product: ${a.name}; store: ${a.storeName}; class: ${f.class ?? 'n/a'}`,
    n('on_hand') !== null ? `On hand ${n('on_hand')} units${n('on_order') ? `, ${n('on_order')} already on order` : ', nothing on order'}; ${n('cover_days')} days of cover` : null,
    n('lead_time_days') !== null ? `Supplier lead time ${n('lead_time_days')} days${a.expectedStockoutDate ? `; expected stock-out ${fmtDay(a.expectedStockoutDate)}` : '; no stock-out expected within 28 days'}` : null,
    n('forecast_7d_units') !== null ? `Forecast demand: ${n('forecast_7d_units')} units in 7 days, ${n('forecast_28d_units')} in 28 days` : null,
    n('stockout_risk_7d') !== null ? `Chance of running out within 7 days: ${Math.round((n('stockout_risk_7d') as number) * 100)}%` : null,
    n('revenue_at_risk_7d_usd') ? `Revenue at risk in 7 days: ${inr((n('revenue_at_risk_7d_usd') as number) * usdToInr)}` : null,
    n('reorder_point') !== null ? `Reorder point ${Math.round(n('reorder_point') as number)} units; order-up-to ${Math.round(n('order_up_to') as number)} units; safety stock ${Math.round(n('safety_stock') as number)} units` : null,
    n('pack') !== null ? `Pack size ${n('pack')}; supplier minimum ${n('moq')} units` : null,
    ...a.drivers.map((d) => `Driver: ${d.text}`),
  ];
  return { recId: a.recId, type: a.type, lines: lines.filter((l): l is string => !!l) };
}

export function recNarrativePrompt(f: RecFacts): string {
  return `You are a supply-planning assistant for a small D2C brand with dark stores. Explain one recommendation to the planner in plain English.
Use ONLY the facts below. Copy every number exactly as written; never round, add or invent a figure, product, date or supplier. Do not promise outcomes.
Facts:
${f.lines.map((l) => `- ${l}`).join('\n')}`;
}

/** Every number the write-up may contain: the numbers in the fact lines, plus their whole-number and one-decimal roundings. */
export function recAllowed(f: RecFacts): number[] {
  const base = numbersIn(f.lines.join(' '));
  return [...base, ...base.map((x) => Math.round(x)), ...base.map((x) => Math.round(x * 10) / 10)];
}

/** Plain template wording, built from the same facts. Labelled as such in the UI; never presented as AI. */
export function templateNarrative(a: ActionRow, usdToInr: number): RecNarrative {
  const why = a.drivers.slice(0, 2).map((d) => `${d.text}.`).join(' ');
  const step = {
    ORDER: 'Review the quantity in the Reorder desk and approve it with the rest of this week’s purchase order.',
    TRANSFER: 'Ask the store with surplus to send these units today; a transfer is faster than a supplier order.',
    PAUSE_PROMO: 'Hold the promo until the next delivery lands, or confirm the promo stock with the store manager.',
    MARKDOWN: 'Pick a markdown depth with the category owner and schedule it for this week.',
  }[a.type];
  return { headline: actionSentence(a, usdToInr), why, next_step: step };
}

const NO_AI_NOTE = 'Template wording: no saved AI answer for this recommendation yet.';

/** Phrases a recommendation. Falls back to template wording when there is no saved answer, the model is unavailable, or it used a figure that is not in the facts (±1%). Never throws. */
export async function generateRecNarrative(a: ActionRow, usdToInr: number): Promise<AiResult<RecNarrative>> {
  const facts = recFacts(a, usdToInr);
  const tpl = (note: string): AiResult<RecNarrative> => ({ data: templateNarrative(a, usdToInr), meta: { mode: 'mock', model: 'template', latencyMs: 0, note } });
  try {
    if (aiMode() === 'mock' && readFixture('rec_narrative').responses[a.recId] === undefined) return tpl(NO_AI_NOTE);
    const res = await generateJSON(recNarrativePrompt(facts), recNarrativeSchema, { task: 'rec_narrative', key: a.recId, tier: 'fast' });
    if (grounded(`${res.data.headline} ${res.data.why} ${res.data.next_step}`, recAllowed(facts), 0.01)) return res;
    return tpl('The AI wording contained a figure that is not in the plan, so template wording is shown.');
  } catch {
    return tpl(NO_AI_NOTE);
  }
}

/* ------------------------- scenario narration (/scenarios) ------------------------- */

export const scenarioNarrativeSchema = z.object({
  headline: z.string().describe('One sentence on the most important consequence, using the figures and dates given'),
  why: z.string().describe('Two or three plain-English sentences on what changes and why, using only the facts given'),
  next_step: z.string().describe('One concrete next step for the planner, with a quantity and a date if the facts give them'),
});

export function scenarioPrompt(facts: string[]): string {
  return `You are a supply-planning assistant for a small D2C brand with dark stores. A planner has changed some assumptions and the planner software has recomputed the plan. Narrate the result in plain English.
Use ONLY the facts below. Copy every number and date exactly as written; never round, add or invent a figure, product, store or date. Do not promise outcomes.
Facts:
${facts.map((l) => `- ${l}`).join('\n')}`;
}

/** Numbers a scenario write-up may contain: those in the fact lines, their roundings, and the 7- and 28-day horizons. */
export function scenarioAllowed(facts: string[]): number[] {
  const base = [...numbersIn(facts.join(' ')), 7, 28];
  return [...base, ...base.map((x) => Math.round(x)), ...base.map((x) => Math.round(x * 10) / 10)];
}

/**
 * Narrates a scenario. In mock mode only the named presets have a saved answer (`key` = preset id); anything else, a model failure,
 * or a figure that is not in the facts (±1%) gives the template wording, which the UI labels as such. Never throws.
 */
export async function generateScenarioNarrative(key: string, facts: string[], template: ScenarioNarrative): Promise<AiResult<ScenarioNarrative>> {
  const tpl = (note: string): AiResult<ScenarioNarrative> => ({ data: template, meta: { mode: 'mock', model: 'template', latencyMs: 0, note } });
  try {
    if (aiMode() === 'mock' && readFixture('scenario_narrative').responses[key] === undefined) return tpl('Template wording: no saved AI answer for this scenario yet.');
    const res = await generateJSON(scenarioPrompt(facts), scenarioNarrativeSchema, { task: 'scenario_narrative', key, tier: 'fast' });
    if (grounded(`${res.data.headline} ${res.data.why} ${res.data.next_step}`, scenarioAllowed(facts), 0.01)) return res;
    return tpl('The AI wording contained a figure that is not in the plan, so template wording is shown.');
  } catch {
    return tpl('Template wording: the AI model was unavailable.');
  }
}

/* --------------------------- weekly S&OP memo (/memo) --------------------------- */

export const memoSchema = z.object({
  headline: z.string().describe('One sentence: the single most important thing this week, with its figure'),
  summary: z.string().describe('Three or four plain-English sentences for the founder covering the stock-out risk, forecast accuracy and cash tied up, using only the facts given'),
  decisions: z.array(z.string()).min(1).max(5).describe('One sentence per decision needed from the founder, in the order of the Decision facts, using only the facts given'),
});
export type MemoNarrative = z.infer<typeof memoSchema>;

export function memoPrompt(facts: string[]): string {
  return `You are the planning analyst of a small D2C brand with dark stores. Write the opening of the weekly supply memo for the founder, who reads in two minutes and decides.
Use ONLY the facts below. Copy every number, product, store and date exactly as written; never round, add or invent a figure. Do not promise outcomes. Plain English, no jargon, no bullet symbols.
Facts:
${facts.map((l) => `- ${l}`).join('\n')}`;
}

export const memoAllowed = (facts: string[]): number[] => {
  const base = [...numbersIn(facts.join(' ')), 7, 28];
  return [...base, ...base.map((x) => Math.round(x)), ...base.map((x) => Math.round(x * 10) / 10)];
};

/** SMART-tier narration of the memo. Falls back to the template (labelled) when there is no saved answer, the model fails, or a figure is not in the facts (±1%). Never throws. */
export async function generateMemoNarrative(key: string, facts: string[], template: MemoNarrative): Promise<AiResult<MemoNarrative>> {
  const tpl = (note: string): AiResult<MemoNarrative> => ({ data: template, meta: { mode: 'mock', model: 'template', latencyMs: 0, note } });
  try {
    if (aiMode() === 'mock' && readFixture('memo').responses[key] === undefined) return tpl('Template wording: no saved AI answer for this memo yet.');
    const res = await generateJSON(memoPrompt(facts), memoSchema, { task: 'memo', key, tier: 'smart' });
    if (grounded(`${res.data.headline} ${res.data.summary} ${res.data.decisions.join(' ')}`, memoAllowed(facts), 0.01)) return res;
    return tpl('The AI wording contained a figure that is not in the plan, so template wording is shown.');
  } catch {
    return tpl('Template wording: the AI model was unavailable.');
  }
}

/** Registry used by scripts/ai-record.ts: which tasks exist and how to build their prompts. */
export const RECORD_TASKS = {
  supplier_email: { schema: supplierEmailSchema, build: supplierEmailPrompt },
  rec_narrative: { schema: recNarrativeSchema, build: recNarrativePrompt },
  scenario_narrative: { schema: scenarioNarrativeSchema, build: scenarioPrompt },
  memo: { schema: memoSchema, build: memoPrompt },
};
