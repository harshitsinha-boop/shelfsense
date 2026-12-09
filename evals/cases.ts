/**
 * ShelfSense eval cases. Each returns EvalMetric[] for evals/run.ts, which stores them in eval_results (shown on /evals and in the home hero).
 * Where a number can be recomputed from the tables it is recomputed here, not just read back from what the pipeline wrote.
 */
import fs from 'node:fs';
import path from 'node:path';
import { query } from '../lib/db';
import { fixturesDir } from '../lib/ai';
import { computeSeries } from '../lib/planning/policy';
import { loadScenarioData, loadSeries, loadSuppliers } from '../lib/planning/load';
import { greedyPlan, makeItems, objectiveValue, solvePO, totalProtected } from '../lib/planning/optimiser';
import { NEUTRAL, PRESETS, baselineInput, evaluateScenario, presetParams, scenarioInput } from '../lib/planning/scenario';
import { groupBySupplier, policyPoLines, resolvePoLines, supplierFacts } from '../lib/po';
import { asOfDate, topActions } from '../lib/queries';
import { getRate } from '../lib/integrations/fx';
import { buildMemo, templateMemo } from '../lib/memo';
import { runScenario } from '../lib/scenario-run';
import {
  allowedNumbers, fallbackSupplierEmail, grounded, memoAllowed, recAllowed, recFacts, scenarioAllowed, templateNarrative,
} from '../lib/tasks';
import type { EvalMetric } from './run';

const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/* ------------------------------ forecast ------------------------------ */

export async function forecastCase(): Promise<EvalMetric[]> {
  const [a] = await query<any>(
    `SELECT sum(abs(forecast - actual)) AS e_model, sum(abs(forecast_naive - actual)) AS e_naive, sum(abs(forecast_ma28 - actual)) AS e_ma,
            sum(abs(forecast_no_weather - actual)) AS e_now, sum(actual) AS y, sum(forecast - actual) AS bias_num, count(*) AS n,
            sum(CASE WHEN actual BETWEEN lo80 AND hi80 THEN 1 ELSE 0 END) AS inside
       FROM forecasts WHERE kind = 'backtest'`,
  );
  const y = Number(a.y);
  const wape = { model: Number(a.e_model) / y, naive: Number(a.e_naive) / y, ma28: Number(a.e_ma) / y, noWeather: Number(a.e_now) / y };
  const [s] = await query<any>(
    `SELECT count(*) AS n, count(*) FILTER (WHERE e_model < e_naive) AS better FROM
       (SELECT sku_id, store_id, sum(abs(forecast - actual)) AS e_model, sum(abs(forecast_naive - actual)) AS e_naive FROM forecasts WHERE kind = 'backtest' GROUP BY sku_id, store_id) t`,
  );
  const stored = await query<any>(`SELECT model, metric, value FROM backtest_metrics WHERE suite = 'forecast' AND scope = 'overall'`);
  const sv = (model: string, metric: string) => Number(stored.find((x) => x.model === model && x.metric === metric)?.value ?? NaN);
  const gap = Math.max(Math.abs(wape.model - sv('lightgbm', 'wape')), Math.abs(wape.naive - sv('seasonal_naive', 'wape')), Math.abs(wape.ma28 - sv('ma28', 'wape')));
  const better = 1 - wape.model / wape.naive;
  const weatherGain = wape.noWeather - wape.model;
  return [
    { suite: 'forecast', metric: 'forecast_vs_naive', label: 'Forecast error vs naive', value: r1(better * 100), unit: '%', target: 10, headline: true, detail: `Better than “same day last week”: WAPE ${r3(wape.model)} against ${r3(wape.naive)} on the 28 days (25 Apr to 22 May 2016) the model never saw, recomputed from the stored forecasts. Target is 10% better; the 28-day average scores ${r3(wape.ma28)}.` },
    { suite: 'forecast', metric: 'wape_model', label: 'WAPE, ShelfSense forecast', value: r3(wape.model), unit: '', target: r3(wape.naive), lowerIsBetter: true, detail: 'Total units missed divided by total units sold across 750 series × 28 days. The target is the naive guess: beat it.' },
    { suite: 'forecast', metric: 'series_better_than_naive', label: 'Series where it beats naive', value: r1((100 * Number(s.better)) / Number(s.n)), unit: '%', target: 60, detail: `${s.better} of ${s.n} SKU × store series had a smaller 28-day error than the naive guess.` },
    { suite: 'forecast', metric: 'bias_model', label: 'Forecast bias', value: r1((100 * Number(a.bias_num)) / y), unit: '%', detail: 'Negative means it under-forecasts on average, a small risk of running out. Safety stock is sized from the error spread, not from this.' },
    { suite: 'forecast', metric: 'rmsse_model', label: 'RMSSE (M5 metric)', value: r3(sv('lightgbm', 'rmsse')), unit: '', target: 1, lowerIsBetter: true, detail: 'Per-series error scaled by how much the series moves day to day; below 1 beats a “same as yesterday” guess. From the pipeline (needs the training history).' },
    { suite: 'forecast', metric: 'coverage_80', label: '80% range actually holds', value: r1((100 * Number(a.inside)) / Number(a.n)), unit: '%', target: 75, detail: 'Share of held-out days that landed inside the 80% forecast band. The band is what turns forecast error into safety stock; 75 to 85 is calibrated.' },
    { suite: 'forecast', metric: 'weather_gain', label: 'Weather ablation: error saved by weather', value: r3(weatherGain), unit: '', detail: `The same model without weather inputs scores ${r3(wape.noWeather)} against ${r3(wape.model)} with them. A gain this small is noise: weather does not measurably help on these lines. Reported, not hidden.` },
    { suite: 'forecast', metric: 'stored_vs_recomputed', label: 'Stored vs recomputed WAPE gap', value: r3(gap), unit: '', target: 0.002, lowerIsBetter: true, detail: 'The backtest_metrics table the Accuracy page reads must equal what this eval recomputes from the raw forecast rows.' },
  ];
}

/* -------------------------- inventory simulation -------------------------- */

export async function inventoryCase(): Promise<EvalMetric[]> {
  const rows = await query<any>(`SELECT model, metric, value FROM backtest_metrics WHERE suite = 'inventory' AND scope = 'overall'`);
  const v = (m: string, metric: string) => Number(rows.find((x) => x.model === m && x.metric === metric)?.value ?? NaN);
  const lostCut = 1 - v('shelfsense', 'lost_revenue_usd') / v('last_week', 'lost_revenue_usd');
  const invCut = 1 - v('shelfsense', 'avg_inventory_usd') / v('last_week', 'avg_inventory_usd');
  return [
    { suite: 'inventory', metric: 'lost_sales_avoided', label: 'Lost sales avoided vs “order last week’s sales”', value: r1(lostCut * 100), unit: '%', target: 5, headline: true, detail: 'Seeded 28-day stock simulation on real sales, weekly reorders, same supplier terms for both policies. Stock and lead times are simulated, so this shows the policy is sound, not what a real warehouse would see.' },
    { suite: 'inventory', metric: 'fill_rate', label: 'Fill rate, ShelfSense policy', value: r1(v('shelfsense', 'fill_rate') * 100), unit: '%', target: r1(v('last_week', 'fill_rate') * 100), detail: `Share of demand served from stock. The simple rule scores ${r1(v('last_week', 'fill_rate') * 100)}%.` },
    { suite: 'inventory', metric: 'stockout_days', label: 'Days a shelf was empty', value: r1(v('shelfsense', 'stockout_rate') * 100), unit: '%', target: r1(v('last_week', 'stockout_rate') * 100), lowerIsBetter: true, detail: `Share of SKU × store × days at zero stock. The simple rule: ${r1(v('last_week', 'stockout_rate') * 100)}%.` },
    { suite: 'inventory', metric: 'stock_held_cut', label: 'Less stock held than the simple rule', value: r1(invCut * 100), unit: '%', target: 5, detail: 'Average stock on the shelf at cost, so the same service costs less cash.' },
  ];
}

/* -------------------------------- optimiser -------------------------------- */

export async function optimiserCase(): Promise<EvalMetric[]> {
  const [series, suppliers, curve] = await Promise.all([
    loadSeries(), loadSuppliers(), query<any>('SELECT budget_usd, objective_usd FROM po_summary ORDER BY budget_inr'),
  ]);
  const items = makeItems(series, series.map((s) => computeSeries(baselineInput(s))));
  const caps = Object.fromEntries(suppliers.map((s) => [s.supplierId, s.truckCapacityUnits]));
  let worstGap = 0, ms = 0;
  const liftVsGreedy: number[] = [];
  for (const c of curve) {
    const sol = solvePO(items, Number(c.budget_usd), caps);
    const ours = objectiveValue(items, sol.qty);
    const exact = Number(c.objective_usd);
    worstGap = Math.max(worstGap, Math.abs(ours - exact) / Math.max(Math.abs(exact), 1));
    ms = Math.max(ms, sol.ms);
    const g = greedyPlan(items, Number(c.budget_usd), caps);
    liftVsGreedy.push(totalProtected(items, sol.qty) / Math.max(totalProtected(items, g.qty), 1) - 1);
  }
  const meanLift = liftVsGreedy.reduce((a, b) => a + b, 0) / liftVsGreedy.length;
  return [
    { suite: 'optimiser', metric: 'lp_vs_pulp_gap', label: 'Browser plan vs exact PuLP optimum (worst of 5 budgets)', value: r3(worstGap * 100), unit: '%', target: 1, lowerIsBetter: true, detail: `The in-browser LP (relaxation plus rounding) is scored on the same objective as the exact PuLP/HiGHS solution at ${curve.length} budget levels; the worst gap is shown. Target: within 1%.` },
    { suite: 'optimiser', metric: 'plan_vs_greedy', label: 'Revenue protected vs “biggest risk first”', value: r1(meanLift * 100), unit: '%', target: 5, headline: true, detail: `Average over the ${curve.length} budgets: what the optimiser protects compared with funding the highest-risk lines first at the same budget (min ${r1(Math.min(...liftVsGreedy) * 100)}%, max ${r1(Math.max(...liftVsGreedy) * 100)}%). The gap closes as the budget reaches the full order.` },
    { suite: 'optimiser', metric: 'solve_time', label: 'Slowest solve in the browser path', value: Math.round(ms), unit: ' ms', detail: 'Measured here in Node on the full 411-line order; the Reorder desk runs the same code in a web worker so the slider never freezes. Depends on the machine, so no target.' },
  ];
}

/* ------------------------------ AI grounding ------------------------------ */

interface Fx { task: string; responses: Record<string, any> }
const readFx = (task: string): Fx => {
  const f = path.join(fixturesDir(), `${task}.json`);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as Fx) : { task, responses: {} };
};
const textOf = (o: any): string => Object.values(o).flat().map(String).join(' ');

/**
 * Every number in every AI-written text must be one of the facts the planner gave it. Checks (1) the saved model answers in fixtures/ai
 * (what a visitor sees in demo mode) against freshly rebuilt facts, and (2) the template wording used when there is no saved answer.
 */
export async function groundingCase(): Promise<EvalMetric[]> {
  const asOf = await asOfDate();
  const fx = (await getRate('USD', 'INR')).rate;
  const bad: string[] = [];
  let saved = 0, tmpl = 0, ok = 0;
  const check = (label: string, text: string, allowed: number[], tol: number, isSaved: boolean) => {
    if (isSaved) saved++; else tmpl++;
    if (grounded(text, allowed, tol)) ok++; else bad.push(label);
  };

  // recommendation write-ups: top 30 template wordings, plus every saved answer
  const acts = await topActions(2000);
  for (const a of acts.slice(0, 30)) { const t = templateNarrative(a, fx); check(`template rec ${a.recId}`, textOf(t), recAllowed(recFacts(a, fx)), 0.01, false); }
  const recFx = readFx('rec_narrative').responses;
  for (const [k, v] of Object.entries(recFx)) { const a = acts.find((x) => x.recId === k); if (a) check(`saved rec ${k}`, textOf(v), recAllowed(recFacts(a, fx)), 0.01, true); else bad.push(`saved rec ${k}: unknown recommendation`); }

  // supplier cover notes
  const groups = groupBySupplier(await resolvePoLines(await policyPoLines()));
  const supFx = readFx('supplier_email').responses;
  for (const g of groups) {
    const f = supplierFacts(g, asOf);
    check(`template supplier ${g.supplierId}`, textOf(fallbackSupplierEmail(f)), allowedNumbers(f), 0, false);
    if (supFx[g.supplierId]) check(`saved supplier ${g.supplierId}`, textOf(supFx[g.supplierId]), allowedNumbers(f), 0, true);
  }

  // scenarios: each named preset
  const scFx = readFx('scenario_narrative').responses;
  for (const p of PRESETS) {
    const run = await runScenario(presetParams(p.id)!);
    check(`template scenario ${p.id}`, textOf(run.template), scenarioAllowed(run.facts), 0.01, false);
    if (scFx[p.id]) check(`saved scenario ${p.id}`, textOf(scFx[p.id]), scenarioAllowed(run.facts), 0.01, true);
  }

  // weekly memo
  const memo = await buildMemo();
  check('template memo', textOf(templateMemo(memo)), memoAllowed(memo.facts), 0.01, false);
  const mFx = readFx('memo').responses.weekly;
  if (mFx) check('saved memo', textOf(mFx), memoAllowed(memo.facts), 0.01, true);

  const total = saved + tmpl;
  return [
    { suite: 'agent', metric: 'ai_text_grounded', label: 'AI-written numbers that match the tables', value: r1((100 * ok) / total), unit: '%', target: 100, detail: `${ok} of ${total} texts have every number inside ±1% of the planner’s facts (${saved} saved demo answers, ${tmpl} template wordings).${bad.length ? ` Failed: ${bad.slice(0, 5).join(', ')}.` : ''} The model only phrases facts; at request time any text that fails this check is replaced by template wording.` },
    { suite: 'agent', metric: 'saved_ai_answers', label: 'Saved demo answers checked', value: saved, unit: '', detail: saved === 0 ? 'None yet: demo mode shows labelled template wording. Run npm run ai:record with a Gemini key to save real model answers; this eval then checks them too.' : 'Answers saved in fixtures/ai, recorded from Gemini with npm run ai:record and checked here against the planner’s numbers. ₹ figures use the exchange rate of the day, so a saved answer is shown only while the rate stays within 1% of the one it was recorded at; otherwise the template wording is used.' },
  ];
}

/* ---------------------------- scenario invariants ---------------------------- */

/** Properties that must hold for every one of the 750 series, whatever the data: a violation means the scenario maths is wrong. */
export async function scenarioCase(): Promise<EvalMetric[]> {
  const [series, data] = await Promise.all([loadSeries(), loadScenarioData()]);
  const base = series.map((s) => computeSeries(baselineInput(s)));
  let bad = 0, checks = 0;
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  series.forEach((s, i) => {
    const n = computeSeries(scenarioInput(s, NEUTRAL, data));                                  // 1. neutral = baseline
    checks++; if (!(same(n.rop, base[i].rop) && n.stockoutDay === base[i].stockoutDay && n.orderQty === base[i].orderQty)) bad++;
    const slow = computeSeries(scenarioInput(s, { ...NEUTRAL, ltDelta: 3 }, data));             // 2. longer lead time never lowers the reorder point
    checks++; if (slow.rop + 1e-9 < base[i].rop) bad++;
    const safe = computeSeries(scenarioInput(s, { ...NEUTRAL, service: 0.99 }, data));          // 3. higher service never lowers safety stock vs a lower one
    const lower = computeSeries(scenarioInput(s, { ...NEUTRAL, service: 0.9 }, data));
    checks++; if (safe.safetyStock + 1e-9 < lower.safetyStock) bad++;
    const hot = computeSeries(scenarioInput(s, { ...NEUTRAL, line: s.line, promoPct: 50, startDay: 1, windowDays: 14 }, data)); // 4. more demand never moves a stock-out later
    checks++; if (base[i].stockoutDay > 0 && (hot.stockoutDay === 0 || hot.stockoutDay > base[i].stockoutDay)) bad++;
  });
  const r = evaluateScenario(series, { ...NEUTRAL, ltDelta: 3 }, data, base);                  // 5. a lead-time change cannot change who runs out in 7 days
  checks++; if (r.summary.atRiskScen !== r.summary.atRiskBase) bad++;
  return [{ suite: 'scenarios', metric: 'scenario_invariants', label: 'Scenario maths: invariant violations', value: bad, unit: '', target: 0, lowerIsBetter: true, detail: `${checks} checks across all ${series.length} series: neutral equals baseline, longer lead time never lowers the reorder point, higher service never lowers safety stock, more demand never moves a stock-out later, lead time alone does not change who runs out within 7 days.` }];
}
