/**
 * AI tasks. Each task = prompt builder + zod schema + fixture name.
 * `npm run ai:record` replays every task below in live mode and rewrites fixtures/ai/*.json.
 */
import { z } from 'zod';
import { generateJSON } from './ai';

export const draftSchema = z.object({
  subject: z.string().describe('Short email subject line'),
  body: z.string().describe('Friendly, specific message of 60-100 words'),
  next_step: z.string().describe('One concrete action for the account manager'),
});
export type Draft = z.infer<typeof draftSchema>;

export interface AccountFacts {
  id: string;
  name: string;
  segment: string;
  risk_score: number;
  months_active: number;
  missed_payments: number;
  support_tickets: number;
  last_login_days: number;
  driver_1: string;
  driver_2: string;
  driver_3: string;
}

export function basedOn(a: AccountFacts): string[] {
  return [
    `${a.months_active} months as a customer`,
    `${a.missed_payments} missed payment${a.missed_payments === 1 ? '' : 's'}`,
    `${a.support_tickets} support tickets`,
    `last login ${a.last_login_days} days ago`,
  ];
}

export function draftPrompt(a: AccountFacts): string {
  return `You are a customer-success assistant. Write a short, warm check-in email to the account "${a.name}" (${a.segment}).
Facts you may use (do not invent others): ${basedOn(a).join('; ')}.
Main risk drivers: ${a.driver_1}; ${a.driver_2}; ${a.driver_3}.
Never mention the risk score or that an algorithm flagged them.`;
}

export function generateDraft(a: AccountFacts, opts: { regenerate?: boolean } = {}) {
  const prompt = opts.regenerate ? `${draftPrompt(a)}\nUse a different angle than before. Variation seed: ${Date.now()}` : draftPrompt(a);
  return generateJSON(prompt, draftSchema, { task: 'example_draft', key: a.id });
}

/** Registry used by scripts/ai-record.ts */
export const RECORD_TASKS = {
  example_draft: { schema: draftSchema, build: draftPrompt },
};
