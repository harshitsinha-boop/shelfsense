import { query } from './db';
import { basedOn, type AccountFacts } from './tasks';

export interface Account extends AccountFacts {
  region: string;
  mrr: number;
  churned: number;
  based_on: string[];
}

export async function listAccounts(): Promise<Account[]> {
  const rows = await query<any>('SELECT * FROM accounts ORDER BY risk_score DESC');
  return rows.map((r) => ({
    ...r,
    mrr: Number(r.mrr),
    risk_score: Number(r.risk_score),
    months_active: Number(r.months_active),
    missed_payments: Number(r.missed_payments),
    support_tickets: Number(r.support_tickets),
    last_login_days: Number(r.last_login_days),
    churned: Number(r.churned),
    based_on: basedOn(r),
  }));
}

export async function getAccount(id: string): Promise<Account | null> {
  return (await listAccounts()).find((a) => a.id === id) ?? null;
}

export interface EvalRow {
  suite: string;
  metric: string;
  label: string;
  value: number;
  unit: string;
  target: number | null;
  passed: boolean;
  headline: boolean;
  detail: string;
  run_at: string;
}

export async function listEvals(): Promise<EvalRow[]> {
  const rows = await query<any>('SELECT * FROM eval_results ORDER BY id');
  return rows.map((r) => ({ ...r, value: Number(r.value), target: r.target === null ? null : Number(r.target), run_at: String(r.run_at) }));
}
