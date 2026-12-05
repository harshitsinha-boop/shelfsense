/**
 * Purchase-order assembly for the Reorder desk's "Approve & email me".
 * The browser sends only (sku, store, qty). Names, pack sizes, MOQs, costs and suppliers are re-read from the database here,
 * so a tampered request cannot change a price, and the email only ever goes to the owner's inbox (see lib/integrations/email.ts).
 */
import { query } from './db';
import { inr } from './format';
import { describeRate, getRate } from './integrations/fx';
import { sendEmail } from './integrations/email';
import type { SendResult } from './integrations/types';
import { addDays, asOfDate, fmtDay } from './queries';
import { generateSupplierEmail, type SupplierEmail, type SupplierPoFacts } from './tasks';
import type { AiMeta } from './ai';

export interface PoLineIn { skuId: string; storeId: string; qty: number }

export interface PoLine {
  skuId: string;
  name: string;
  storeId: string;
  storeName: string;
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  pack: number;
  moq: number;
  unitCostUsd: number;
  qty: number;
  lineCostUsd: number;
}

export interface SupplierGroup {
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  lines: PoLine[];
  units: number;
  valueUsd: number;
}

/** A problem with the request itself (bad quantity, unknown SKU). The route returns it as HTTP 400. */
export class PoError extends Error {}

export const MAX_LINES = 800;
export const MAX_QTY = 100_000;

interface Master { name: string; storeName: string; supplierId: string; supplierName: string; leadTimeDays: number; pack: number; moq: number; unitCostUsd: number }

async function loadMaster(): Promise<Map<string, Master>> {
  const rows = await query<any>(
    `SELECT i.sku_id, i.store_id, s.name, st.name AS store_name, i.supplier_id, sup.name AS supplier_name, i.lead_time_days, i.pack_size, i.moq, i.unit_cost_usd
       FROM inventory_position i
       JOIN skus s ON s.sku_id = i.sku_id
       JOIN stores st ON st.store_id = i.store_id
       JOIN suppliers sup ON sup.supplier_id = i.supplier_id`,
  );
  return new Map(rows.map((r) => [`${r.sku_id}|${r.store_id}`, {
    name: r.name, storeName: r.store_name, supplierId: r.supplier_id, supplierName: r.supplier_name, leadTimeDays: Number(r.lead_time_days),
    pack: Number(r.pack_size), moq: Number(r.moq), unitCostUsd: Number(r.unit_cost_usd),
  }]));
}

/** Validates the request against the database and prices every line. Zero-quantity lines are dropped. */
export async function resolvePoLines(input: unknown): Promise<PoLine[]> {
  if (!Array.isArray(input) || input.length === 0) throw new PoError('The purchase order has no lines.');
  if (input.length > MAX_LINES) throw new PoError(`Too many lines (maximum ${MAX_LINES}).`);
  const master = await loadMaster();
  const merged = new Map<string, number>();
  for (const raw of input as Partial<PoLineIn>[]) {
    const { skuId, storeId, qty } = raw ?? {};
    if (typeof skuId !== 'string' || typeof storeId !== 'string' || typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0 || qty > MAX_QTY) {
      throw new PoError('Each line needs a SKU, a store and a whole-number quantity.');
    }
    if (!master.has(`${skuId}|${storeId}`)) throw new PoError(`Unknown SKU or store: ${skuId.slice(0, 40)} / ${storeId.slice(0, 20)}.`);
    merged.set(`${skuId}|${storeId}`, (merged.get(`${skuId}|${storeId}`) ?? 0) + qty);
  }
  const lines: PoLine[] = [];
  const problems: string[] = [];
  for (const [key, qty] of merged) {
    if (qty === 0) continue;
    const m = master.get(key)!;
    const [skuId, storeId] = key.split('|');
    if (qty % m.pack !== 0) problems.push(`${m.name} (${m.storeName}): ${qty} is not a multiple of the pack size ${m.pack}`);
    else if (qty < m.moq) problems.push(`${m.name} (${m.storeName}): ${qty} is below the supplier minimum of ${m.moq}`);
    lines.push({ skuId, storeId, name: m.name, storeName: m.storeName, supplierId: m.supplierId, supplierName: m.supplierName, leadTimeDays: m.leadTimeDays, pack: m.pack, moq: m.moq, unitCostUsd: m.unitCostUsd, qty, lineCostUsd: qty * m.unitCostUsd });
  }
  if (problems.length) throw new PoError(`${problems.slice(0, 4).join('; ')}${problems.length > 4 ? `; and ${problems.length - 4} more` : ''}.`);
  if (!lines.length) throw new PoError('Every line has quantity 0, so there is nothing to order.');
  return lines.sort((a, b) => a.supplierId.localeCompare(b.supplierId) || a.name.localeCompare(b.name) || a.storeId.localeCompare(b.storeId));
}

export function groupBySupplier(lines: PoLine[]): SupplierGroup[] {
  const g = new Map<string, SupplierGroup>();
  for (const l of lines) {
    const e = g.get(l.supplierId) ?? { supplierId: l.supplierId, supplierName: l.supplierName, leadTimeDays: l.leadTimeDays, lines: [], units: 0, valueUsd: 0 };
    e.lines.push(l); e.units += l.qty; e.valueUsd += l.lineCostUsd;
    g.set(l.supplierId, e);
  }
  return [...g.values()].sort((a, b) => a.supplierId.localeCompare(b.supplierId));
}

/* ---------------------------------- CSV ---------------------------------- */

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

/** The attachment: one row per SKU × store, costs in ₹ at `usdToInr`. */
export function poCsv(lines: PoLine[], usdToInr: number): string {
  const head = ['supplier', 'sku_id', 'product', 'dark_store', 'pack_size', 'packs', 'units', 'unit_cost_inr', 'line_cost_inr'];
  const body = lines.map((l) => [l.supplierName, l.skuId, l.name, l.storeName, l.pack, l.qty / l.pack, l.qty, (l.unitCostUsd * usdToInr).toFixed(2), (l.lineCostUsd * usdToInr).toFixed(2)].map(cell).join(','));
  return [head.join(','), ...body].join('\n');
}

/* ---------------------------------- email ---------------------------------- */

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface PoEmail {
  subject: string;
  html: string;
  text: string;
  csv: string;
  filename: string;
  totals: { lines: number; units: number; valueInr: number; suppliers: number };
  notes: { supplierId: string; meta: AiMeta }[];
}

/** The only facts the AI may use for a supplier's cover note. */
export function supplierFacts(g: SupplierGroup, asOf: string): SupplierPoFacts {
  return {
    supplierId: g.supplierId, supplierName: g.supplierName, leadTimeDays: g.leadTimeDays, lines: g.lines.length, units: g.units,
    deliverBy: fmtDay(addDays(asOf, g.leadTimeDays)), storeNames: [...new Set(g.lines.map((l) => l.storeName))],
  };
}

/** The unconstrained policy PO (every line the policy says to order, full quantity). Used to record realistic AI fixtures. */
export async function policyPoLines(): Promise<PoLineIn[]> {
  const rows = await query<any>('SELECT sku_id, store_id, order_qty FROM policy WHERE needs_order AND order_qty > 0');
  return rows.map((r) => ({ skuId: r.sku_id, storeId: r.store_id, qty: Number(r.order_qty) }));
}

export async function buildPoEmail(lines: PoLine[], o: { usdToInr: number; fxNote: string; asOf: string; budgetInr?: number }): Promise<PoEmail> {
  const groups = groupBySupplier(lines);
  const covers: { g: SupplierGroup; email: SupplierEmail; meta: AiMeta }[] = [];
  for (const g of groups) {
    const { data, meta } = await generateSupplierEmail(supplierFacts(g, o.asOf));
    covers.push({ g, email: data, meta });
  }
  const valueInr = groups.reduce((s, g) => s + g.valueUsd, 0) * o.usdToInr;
  const units = groups.reduce((s, g) => s + g.units, 0);
  const totals = { lines: lines.length, units, valueInr, suppliers: groups.length };

  const sections = covers.map(({ g, email }) => {
    const deliverBy = fmtDay(addDays(o.asOf, g.leadTimeDays));
    const rows = g.lines.map((l) => `<tr><td>${esc(l.name)}</td><td>${esc(l.storeName)}</td><td align="right">${l.qty}</td><td align="right">${esc(inr(l.unitCostUsd * o.usdToInr, false))}</td><td align="right">${esc(inr(l.lineCostUsd * o.usdToInr, false))}</td></tr>`).join('');
    return `<h3 style="margin:24px 0 4px">${esc(g.supplierName)} <small style="font-weight:normal;color:#666">(${g.supplierId})</small></h3>
<p style="margin:0 0 8px"><i>✨ AI-drafted note, edit before sending:</i><br/>${esc(email.intro)} ${esc(email.closing)}</p>
<table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#ddd;font-size:13px">
<tr style="background:#f3f4f6"><th align="left">Product</th><th align="left">Dark store</th><th>Units</th><th>Unit cost</th><th>Line cost</th></tr>${rows}
<tr><td colspan="2"><b>Total, deliver by ${esc(deliverBy)}</b></td><td align="right"><b>${g.units}</b></td><td></td><td align="right"><b>${esc(inr(g.valueUsd * o.usdToInr, false))}</b></td></tr></table>`;
  }).join('\n');

  const html = `<div style="font-family:system-ui,sans-serif;max-width:720px">
<h2 style="margin-bottom:4px">Purchase order for approval</h2>
<p style="margin-top:0">${plural(totals.lines, 'line')} · ${plural(totals.units, 'unit')} · <b>${esc(inr(valueInr))}</b> across ${plural(totals.suppliers, 'supplier')}${o.budgetInr ? ` (budget ${esc(inr(o.budgetInr))})` : ''}.</p>
<p style="background:#fff8e1;padding:8px;border-left:3px solid #f9a825">This went to you only. No supplier has been contacted. Stock levels, lead times and supplier terms in this demo are simulated.</p>
${sections}
<p style="color:#666;font-size:12px;margin-top:24px">${esc(o.fxNote)}. CSV attached.</p></div>`;

  const text = [
    `Purchase order for approval: ${plural(totals.lines, 'line')}, ${plural(totals.units, 'unit')}, ${inr(valueInr)} across ${plural(totals.suppliers, 'supplier')}.`,
    'This went to you only. No supplier has been contacted.',
    ...covers.map(({ g, email }) => `\n${g.supplierName} (${g.supplierId}): ${plural(g.lines.length, 'line')}, ${plural(g.units, 'unit')}, ${inr(g.valueUsd * o.usdToInr)}\n${email.intro} ${email.closing}`),
    `\n${o.fxNote}. CSV attached.`,
  ].join('\n');

  return {
    subject: `ShelfSense PO for approval: ${plural(totals.lines, 'line')}, ${inr(valueInr)}`,
    html, text, csv: poCsv(lines, o.usdToInr), filename: `shelfsense-po-${o.asOf}.csv`, totals,
    notes: covers.map((c) => ({ supplierId: c.g.supplierId, meta: c.meta })),
  };
}

export interface SendPoResult {
  result: SendResult;
  totals: PoEmail['totals'];
  /** Set when the AI wording was swapped for the template, or when a saved answer was served. */
  notes: string[];
}

/** Validate, price, draft and email the PO to the owner. Throws PoError for a bad request; delivery problems come back in `result`. */
export async function sendPo(input: unknown, budgetInr?: number): Promise<SendPoResult> {
  const lines = await resolvePoLines(input);
  const fx = await getRate('USD', 'INR');
  const asOf = await asOfDate();
  const email = await buildPoEmail(lines, { usdToInr: fx.rate, fxNote: describeRate('USD', 'INR', fx), asOf, budgetInr: Number.isFinite(budgetInr) && budgetInr! > 0 ? budgetInr : undefined });
  const result = await sendEmail({
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: [{ filename: email.filename, content: email.csv, contentType: 'text/csv' }],
    source: 'reorder-desk',
  });
  return { result, totals: email.totals, notes: email.notes.map((n) => n.meta.note).filter((n): n is string => !!n) };
}

