/**
 * AI tasks. Each task = prompt builder + zod schema + fixture name. The AI only PHRASES facts the planner already computed;
 * it never chooses quantities, prices or dates. `npm run ai:record` replays every task in live mode and rewrites fixtures/ai/*.json.
 */
import { z } from 'zod';
import { generateJSON, type AiResult } from './ai';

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

/** True when every number in the text is one of the allowed facts. */
export const grounded = (text: string, allowed: number[]): boolean => numbersIn(text).every((n) => allowed.includes(n));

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

/** Registry used by scripts/ai-record.ts: which tasks exist and how to build their prompts. */
export const RECORD_TASKS = {
  supplier_email: { schema: supplierEmailSchema, build: supplierEmailPrompt },
};
