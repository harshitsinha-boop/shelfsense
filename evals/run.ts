/**
 * Eval runner (importable). CLI wrapper: evals/harness.ts. `npm run eval` -> writes evals/REPORT.md + eval_results table (shown on /evals).
 * Add a case = push a function returning EvalMetric[] into CASES.
 */
import fs from 'node:fs';
import path from 'node:path';
import { migrate, query } from '../lib/db';
import { ensureDemoData } from '../lib/loader';
import { aiMode } from '../lib/ai';
import { forecastCase, groundingCase, inventoryCase, optimiserCase, scenarioCase } from './cases';

export interface EvalMetric {
  suite: string;
  metric: string;
  label: string;
  value: number;
  unit?: string;
  target?: number;
  /** pass when value >= target (default) or <= target when lowerIsBetter */
  lowerIsBetter?: boolean;
  headline?: boolean;
  detail?: string;
}

type Case = () => Promise<EvalMetric[]>;

const CASES: Case[] = [forecastCase, inventoryCase, optimiserCase, groundingCase, scenarioCase];

export async function runEvals(opts: { quiet?: boolean } = {}): Promise<EvalMetric[]> {
  await migrate();
  await ensureDemoData();
  const all: EvalMetric[] = [];
  for (const c of CASES) all.push(...(await c()));
  await query("DELETE FROM eval_results WHERE suite NOT LIKE '%red-team'");
  for (const m of all) {
    const passed = m.target === undefined ? true : m.lowerIsBetter ? m.value <= m.target : m.value >= m.target;
    await query(
      `INSERT INTO eval_results(suite, metric, label, value, unit, target, passed, headline, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [m.suite, m.metric, m.label, m.value, m.unit ?? '', m.target ?? null, passed, !!m.headline, m.detail ?? ''],
    );
  }
  const lines = [
    '# Eval report',
    '',
    `_Generated ${new Date().toISOString()} · AI mode: **${aiMode()}**_`,
    '',
    '| Suite | Metric | Value | Target | Pass |',
    '|---|---|---|---|---|',
    ...all.map((m) => {
      const pass = m.target === undefined ? '–' : (m.lowerIsBetter ? m.value <= m.target : m.value >= m.target) ? '✅' : '❌';
      return `| ${m.suite} | ${m.label} | ${m.value}${m.unit ?? ''} | ${m.target === undefined ? '–' : (m.lowerIsBetter ? '≤ ' : '≥ ') + m.target + (m.unit ?? '')} | ${pass} |`;
    }),
    '',
    '## Notes',
    ...all.filter((m) => m.detail).map((m) => `- **${m.label}** – ${m.detail}`),
    '',
  ];
  try {
    fs.writeFileSync(path.join(process.cwd(), 'evals', 'REPORT.md'), lines.join('\n'));
  } catch {
    /* read-only filesystem on serverless: the table in the DB is the source of truth */
  }
  if (!opts.quiet) console.log(lines.join('\n'));
  return all;
}

