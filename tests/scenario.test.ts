import { beforeAll, describe, expect, it } from 'vitest';
import { loadProcessed } from '@/lib/loader';
import { PLANNER_TABLES } from './_data';
import { loadScenarioData, loadSeries } from '@/lib/planning/load';
import { computeSeries } from '@/lib/planning/policy';
import {
  NEUTRAL, PRESETS, baselineInput, cleanParams, demandCurves, demandMultiplier, evaluateScenario, isNeutral, presetParams, scenarioForecast, scenarioInput,
  type ScenarioData, type ScenarioParams,
} from '@/lib/planning/scenario';
import type { Series } from '@/lib/planning/types';
import { zOf } from '@/lib/planning/stats';
import { dayLabel, describeScenario, scenarioFacts, templateScenario } from '@/lib/scenario-facts';
import { generateScenarioNarrative, grounded, numbersIn, scenarioAllowed } from '@/lib/tasks';
import { presetKey, runScenario } from '@/lib/scenario-run';
import { getKpis } from '@/lib/queries';

const data: ScenarioData = { weather: { FOODS_3: 0.6, FOODS_1: -0.2 }, uplift: { 'FOODS_3|Religious': 10, 'FOODS_1|Religious': -5 }, festivalType: { Diwali: 'Religious' } };
const mk = (over: Partial<Series> = {}): Series => ({
  skuId: 'X1', storeId: 'DS1', name: 'Protein Bar – Choco (Regular)', line: 'Protein Bar', category: 'c', deptId: 'FOODS_3', abc: 'A', xyz: 'X', classLabel: 'A',
  f: Array(28).fill(10), lo: Array(28).fill(8), hi: Array(28).fill(12), sigma: 4, z: 2.05, lt: 4, pack: 12, moq: 24, cost: 1, price: 2, supplierId: 'S1', onHand: 100, onOrder: 0, eta: 0, ...over,
});
const P = (o: Partial<ScenarioParams>): ScenarioParams => ({ ...NEUTRAL, ...o });

describe('scenario maths: demand', () => {
  it('a neutral scenario returns the forecast untouched and the same policy', () => {
    const s = mk();
    expect(isNeutral(NEUTRAL)).toBe(true);
    expect(scenarioForecast(s, NEUTRAL, data)).toBe(s.f);
    expect(computeSeries(scenarioInput(s, NEUTRAL, data))).toEqual(computeSeries(baselineInput(s)));
  });

  it('promo uplift applies to the chosen line only, and only inside the window', () => {
    const p = P({ line: 'Protein Bar', promoPct: 30, startDay: 3, windowDays: 4 });
    const f = scenarioForecast(mk(), p, data);
    expect(f.slice(0, 2)).toEqual([10, 10]);
    expect(f.slice(2, 6).map((x) => Math.round(x * 1e6) / 1e6)).toEqual([13, 13, 13, 13]); // days 3..6
    expect(f.slice(6)).toEqual(Array(22).fill(10));
    expect(scenarioForecast(mk({ line: 'Granola' }), p, data)).toEqual(Array(28).fill(10));
  });

  it('festival lift, promo and heat multiply; the festival lift needs the switch on', () => {
    const s = mk();
    const all = P({ line: 'Protein Bar', promoPct: 20, festival: 'Diwali', festivalLift: true, heatC: 5 });
    expect(demandMultiplier(s, all, data)).toBeCloseTo(1.2 * 1.1 * (1 + 0.6 * 5 / 100), 10);
    expect(demandMultiplier(s, { ...all, festivalLift: false }, data)).toBeCloseTo(1.2 * 1.03, 10);
    expect(demandMultiplier(mk({ deptId: 'FOODS_1', line: 'Makhana' }), all, data)).toBeCloseTo(0.95 * (1 - 0.2 * 5 / 100), 10); // another category: its own lift, its own weather effect
  });

  it('heat uses the learned per-degree effect and can lower demand', () => {
    expect(demandMultiplier(mk(), P({ heatC: 10 }), data)).toBeCloseTo(1.06, 10);
    expect(demandMultiplier(mk({ deptId: 'FOODS_1' }), P({ heatC: 10 }), data)).toBeCloseTo(0.98, 10);
    expect(demandMultiplier(mk({ deptId: 'HOUSEHOLD_2' }), P({ heatC: 10 }), data)).toBe(1); // no effect learned
  });

  it('scenarioForecast window is clipped by the 28-day horizon', () => {
    const f = scenarioForecast(mk(), P({ line: 'Protein Bar', promoPct: 100, startDay: 21, windowDays: 14 }), data);
    expect(f.length).toBe(28);
    expect(f[19]).toBe(10);
    expect(f[20]).toBe(20);
    expect(f[27]).toBe(20);
  });
});

describe('scenario maths: supply and policy', () => {
  it('a longer lead time raises the reorder point and the safety stock; a shorter one lowers it', () => {
    const s = mk();
    const base = computeSeries(baselineInput(s));
    const slow = computeSeries(scenarioInput(s, P({ ltDelta: 3 }), data));
    const fast = computeSeries(scenarioInput(s, P({ ltDelta: -2 }), data));
    expect(slow.rop).toBeGreaterThan(base.rop);
    expect(slow.safetyStock).toBeGreaterThan(base.safetyStock);
    expect(fast.rop).toBeLessThan(base.rop);
    expect(scenarioInput(s, P({ ltDelta: -9 }), data).lt).toBe(1);     // never below a day
    expect(scenarioInput(mk({ lt: 20 }), P({ ltDelta: 7 }), data).lt).toBe(21); // never beyond what the 28-day forecast supports
  });

  it('a service-level override sets z for every line, and a higher level means more safety stock', () => {
    const s = mk({ abc: 'C', z: zOf(0.9) });
    expect(scenarioInput(s, P({ service: 0.99 }), data).z).toBeCloseTo(zOf(0.99), 10);
    expect(scenarioInput(s, NEUTRAL, data).z).toBeCloseTo(zOf(0.9), 10);
    expect(computeSeries(scenarioInput(s, P({ service: 0.99 }), data)).safetyStock).toBeGreaterThan(computeSeries(baselineInput(s)).safetyStock);
  });

  it('more demand never makes a stock-out later or an order smaller', () => {
    const s = mk({ onHand: 60 });
    let prevDay = Infinity, prevQty = -1;
    for (const promoPct of [0, 20, 50, 100]) {
      const out = computeSeries(scenarioInput(s, P({ line: 'Protein Bar', promoPct, startDay: 1, windowDays: 14 }), data));
      const day = out.stockoutDay === 0 ? Infinity : out.stockoutDay;
      expect(day).toBeLessThanOrEqual(prevDay);
      expect(out.orderQty).toBeGreaterThanOrEqual(prevQty);
      prevDay = day; prevQty = out.orderQty;
    }
  });

  it('sigma grows with the square root of the demand lift over the lead-time + review horizon, never shrinks', () => {
    const s = mk(); // lt 4 + 7 review = 11 days
    const x = scenarioInput(s, P({ line: 'Protein Bar', promoPct: 100, startDay: 1, windowDays: 28 }), data);
    expect(x.sigma).toBeCloseTo(4 * Math.sqrt(2), 8);
    expect(scenarioInput(s, P({ heatC: 10, startDay: 5, windowDays: 7 }), data).sigma).toBeCloseTo(4 * Math.sqrt(1 + 0.06 * 7 / 11), 8); // +6% on days 5..11 of an 11-day horizon
    expect(scenarioInput(mk({ deptId: 'FOODS_1' }), P({ heatC: 10 }), data).sigma).toBe(4); // demand falls: error does not shrink
  });
});

describe('lines that cannot be rescued by ordering today', () => {
  it('a longer lead time pushes a line past its stock-out day; a shorter one rescues it', () => {
    const s = mk({ onHand: 25, lt: 2 });            // empty on day 3
    const a = evaluateScenario([s], NEUTRAL, data).summary;
    expect(a.lateBase).toBe(0);
    const slow = evaluateScenario([s], P({ ltDelta: 3 }), data).summary;
    expect(slow.lateBase).toBe(0);
    expect(slow.lateScen).toBe(1);                   // lead time 5 > day 3
    const fast = evaluateScenario([mk({ onHand: 25, lt: 5 })], P({ ltDelta: -3 }), data).summary;
    expect(fast.lateBase).toBe(1);
    expect(fast.lateScen).toBe(0);
  });
});

describe('cleanParams', () => {
  it('pulls every field into range and survives junk', () => {
    const c = cleanParams({ promoPct: 900, startDay: -4, windowDays: 99, heatC: 50, ltDelta: 40, service: 5, budgetInr: -1, line: 'x'.repeat(200), festival: 7 as unknown as string });
    expect(c).toMatchObject({ promoPct: 100, startDay: 1, windowDays: 14, heatC: 10, ltDelta: 7, service: 0.999, budgetInr: 10_000 });
    expect(c.line.length).toBe(60);
    expect(c.festival).toBe('');
    expect(cleanParams({ promoPct: Number.NaN, heatC: 'hot' as unknown as number })).toMatchObject({ promoPct: 0, heatC: 0 });
    expect(cleanParams({}).service).toBeNull();
    expect(cleanParams({ startDay: 3.6 }).startDay).toBe(4);
  });
});

describe('evaluateScenario on a tiny portfolio', () => {
  const series = [
    mk({ skuId: 'A', onHand: 45 }),                                       // runs out day 5 with no order
    mk({ skuId: 'B', onHand: 1000 }),                                     // plenty
    mk({ skuId: 'C', line: 'Granola', onHand: 45 }),                      // same stock, but not in the promo
  ];
  it('counts newly short lines, extra units and ranks movers by extra revenue at risk', () => {
    const r = evaluateScenario(series, P({ line: 'Protein Bar', promoPct: 100, startDay: 1, windowDays: 7 }), data);
    const s = r.summary;
    expect(s.lines).toBe(3);
    expect(s.affectedLines).toBe(2);
    expect(s.atRiskScen).toBeGreaterThanOrEqual(s.atRiskBase);
    expect(s.unitsScen).toBeGreaterThanOrEqual(s.unitsBase);
    expect(s.movers[0].skuId).toBe('A');
    expect(s.movers.every((m) => m.skuId !== 'C')).toBe(true);
    expect(s.movers[0].scenStockoutDay).toBeLessThan(s.movers[0].baseStockoutDay);
    expect(s.movers[0].riskDeltaUsd).toBeGreaterThan(0);
  });
  it('a neutral scenario has no movers', () => {
    const r = evaluateScenario(series, NEUTRAL, data);
    expect(r.summary.movers).toEqual([]);
    expect(r.summary.atRiskScen).toBe(r.summary.atRiskBase);
    expect(r.summary.costScenUsd).toBeCloseTo(r.summary.costBaseUsd, 9);
  });
  it('demandCurves sums the lines a scenario touches and equals baseline outside the window', () => {
    const c = demandCurves(series, P({ line: 'Protein Bar', promoPct: 50, startDay: 3, windowDays: 2 }), data);
    expect(c.lines).toBe(2);
    expect(c.base[0]).toBe(20);
    expect(c.scen[0]).toBe(20);
    expect(c.scen[2]).toBe(30);   // 2 lines x 10 x 1.5
    expect(c.scen[4]).toBe(20);
    expect(demandCurves(series, NEUTRAL, data).lines).toBe(3); // falls back to everything when nothing is touched
  });
});

describe('presets', () => {
  it('are valid, distinct and non-neutral', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const pr of PRESETS) {
      const q = presetParams(pr.id)!;
      expect(q).toEqual(cleanParams(q));
      expect(isNeutral(q) && q.budgetInr === NEUTRAL.budgetInr).toBe(false);
    }
    expect(presetParams('nope')).toBeNull();
  });
});

describe('scenario wording', () => {
  const ctx = { asOf: '2016-05-22', usdToInr: 84.5, storeName: (id: string) => ({ DS1: 'Dark Store 1', DS2: 'Dark Store 2' } as Record<string, string>)[id] ?? id };
  const series = [mk({ skuId: 'A', onHand: 45, storeId: 'DS2' })];
  const params = P({ line: 'Protein Bar', promoPct: 30, festival: 'Diwali', festivalLift: true, startDay: 4, windowDays: 7, budgetInr: 500_000 });
  const { summary } = evaluateScenario(series, params, data);
  const plan = { spendUsd: 1000, protectedUsd: 2500, orderedLines: 1, floorBreaches: 0 };

  it('dayLabel and describeScenario are plain English with dates', () => {
    expect(dayLabel(ctx, 4)).toBe('day 4 (Thu 26 May)'); // 22 May 2016 is a Sunday
    expect(dayLabel(ctx, 0)).toBe('not within 28 days');
    expect(describeScenario(params, ctx)).toBe('30% promo on Protein Bar, the typical Diwali lift for 7 days from day 4 (Thu 26 May)');
    expect(describeScenario(NEUTRAL, ctx)).toBe('no change to demand or supply');
    expect(describeScenario(P({ ltDelta: 3, service: 0.99 }), ctx)).toBe('supplier lead times +3 days, service level 99% on every line');
  });

  it('the template wording only uses numbers that are in the facts', () => {
    const facts = scenarioFacts(params, summary, plan, ctx);
    const t = templateScenario(params, summary, plan, ctx);
    expect(facts.length).toBeGreaterThanOrEqual(6);
    expect(grounded(`${t.headline} ${t.why} ${t.next_step}`, scenarioAllowed(facts), 0.01)).toBe(true);
    expect(t.headline).toContain('Protein Bar');
    expect(t.next_step).toMatch(/Order \d+ units/);
  });

  it('a neutral scenario gets an honest "nothing changes" write-up', () => {
    const { summary: s0 } = evaluateScenario(series, NEUTRAL, data);
    expect(templateScenario(NEUTRAL, s0, plan, ctx).headline).toBe('This scenario does not change the plan.');
  });

  it('a made-up figure is not grounded; a rounded one is', () => {
    const facts = scenarioFacts(params, summary, plan, ctx);
    expect(grounded('It would cost ₹9,999 more.', scenarioAllowed(facts), 0.01)).toBe(false);
    expect(numbersIn('₹4.2 L and 340 units').sort((a, b) => a - b)).toEqual([4.2, 340]);
  });
});

describe('scenario on the saved tables (mock AI)', () => {
  beforeAll(async () => { await loadProcessed({ only: [...PLANNER_TABLES, 'forecasts', 'weather_effect', 'event_uplift', 'festivals'] }); }, 60000);

  it('loads weather, uplift and festivals', async () => {
    const d = await loadScenarioData();
    expect(Object.keys(d.weather).length).toBe(4);   // the four departments that made the top-250
    expect(d.festivalType.Diwali).toBe('Religious');
    expect(d.festivals).toContain('Holi');
    expect(Object.keys(d.uplift).length).toBe(16);
  });

  it('the Diwali preset hits the Protein Bar lines and the numbers agree between summary and facts', async () => {
    const run = await runScenario(presetParams('diwali-promo')!);
    expect(run.preset).toBe('diwali-promo');
    expect(run.summary.affectedLines).toBeGreaterThan(0);
    expect(run.summary.movers.length).toBeGreaterThan(0);
    expect(run.summary.atRiskScen).toBeGreaterThanOrEqual(run.summary.atRiskBase);
    expect(run.facts.some((f) => f.includes('Protein Bar'))).toBe(true);
    const t = run.template;
    expect(grounded(`${t.headline} ${t.why} ${t.next_step}`, scenarioAllowed(run.facts), 0.01)).toBe(true);
  }, 30000);

  it('the baseline matches the control tower KPIs exactly (same stock-out rule, same revenue at risk)', async () => {
    const series = await loadSeries();
    const d = await loadScenarioData();
    const r = evaluateScenario(series, NEUTRAL, d);
    const k = await getKpis();
    expect(r.summary.lines).toBe(750);
    expect(r.summary.atRiskScen).toBe(r.summary.atRiskBase);
    expect(r.summary.atRiskBase).toBe(k.atRiskLines);
    expect(r.summary.riskBaseUsd).toBeCloseTo(k.revenueAtRiskUsd, 0);
  });

  it('presetKey recognises only exact presets, so a tweaked scenario never borrows a saved answer', () => {
    expect(presetKey(presetParams('heatwave')!)).toBe('heatwave');
    expect(presetKey({ ...presetParams('heatwave')!, heatC: 7 })).toBeNull();
  });

  it('mock mode: no saved answer means template wording, labelled as such; never throws', async () => {
    const run = await runScenario({ heatC: 3, ltDelta: 1 });
    const res = await generateScenarioNarrative(run.preset ?? 'custom', run.facts, run.template);
    expect(res.meta.model).toBe('template');
    expect(res.meta.note).toMatch(/Template wording/);
    expect(res.data).toEqual(run.template);
  }, 30000);

  it('an invented figure fails the grounding check', () => {
    const facts = ['Lines running out within 7 days: 3 today, 5 in this scenario'];
    expect(grounded('5 lines run out, not 6.', scenarioAllowed(facts), 0.01)).toBe(false);
  });
});
