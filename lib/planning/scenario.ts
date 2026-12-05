/**
 * Scenario maths (pure, shared by the browser and the server). A scenario changes the 28-day forecast and the supply terms of the
 * saved plan, then re-runs the SAME policy (lib/planning/policy.ts) and compares it with the baseline. Nothing here calls a model.
 *
 *   demand in the event window = forecast x (1 + promo%) x (1 + typical festival lift) x (1 + weather effect per °C x °C)
 *   forecast error (sigma)     = sigma x sqrt(demand lift over the lead-time + review horizon)   (error grows with the level, Poisson-like)
 *   lead time                  = lead time + change, kept between 1 and 21 days
 *   service level              = one level for every line, or the ABC defaults (A 98%, B 95%, C 90%)
 */
import { computeSeries, HORIZON, R_DAYS, type PolicyOut, type SeriesInput } from './policy';
import { zOf } from './stats';
import type { Series } from './types';

export interface ScenarioParams {
  /** product line the promo applies to ('' = none), e.g. "Protein Bar" */
  line: string;
  /** promo uplift on that line, percent (0 = no promo) */
  promoPct: number;
  /** festival the window stands for ('' = none): its M5 event type picks the typical lift */
  festival: string;
  /** add the typical lift learned from US retail events of that type, per category */
  festivalLift: boolean;
  /** the event window starts this many days from today (1 = tomorrow) */
  startDay: number;
  /** and lasts this many days */
  windowDays: number;
  /** heatwave: degrees C above the forecast, for the same window */
  heatC: number;
  /** supplier lead-time change in days, every supplier */
  ltDelta: number;
  /** one service level for every line (0.8..0.999), or null for the ABC defaults */
  service: number | null;
  /** weekly purchase budget, INR */
  budgetInr: number;
}

export const NEUTRAL: ScenarioParams = { line: '', promoPct: 0, festival: '', festivalLift: false, startDay: 5, windowDays: 7, heatC: 0, ltDelta: 0, service: null, budgetInr: 1_000_000 };

/** What the saved tables say about weather and festivals. */
export interface ScenarioData {
  /** department -> % change in demand per +1 °C (learned offline, weather_effect table) */
  weather: Record<string, number>;
  /** `${dept}|${eventType}` -> typical % lift on an event day (event_uplift table) */
  uplift: Record<string, number>;
  /** festival name -> M5 event type */
  festivalType: Record<string, string>;
}

export const LIMITS = { startDay: [1, 21], windowDays: [1, 14], promoPct: [0, 100], heatC: [0, 10], ltDelta: [-2, 7], service: [0.8, 0.999] } as const;

const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));

/** Pull any input into range so a hand-made request can never produce nonsense. */
export function cleanParams(p: Partial<ScenarioParams>): ScenarioParams {
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    line: typeof p.line === 'string' ? p.line.slice(0, 60) : '',
    promoPct: clamp(n(p.promoPct, 0), LIMITS.promoPct),
    festival: typeof p.festival === 'string' ? p.festival.slice(0, 40) : '',
    festivalLift: p.festivalLift === true,
    startDay: Math.round(clamp(n(p.startDay, NEUTRAL.startDay), LIMITS.startDay)),
    windowDays: Math.round(clamp(n(p.windowDays, NEUTRAL.windowDays), LIMITS.windowDays)),
    heatC: clamp(n(p.heatC, 0), LIMITS.heatC),
    ltDelta: Math.round(clamp(n(p.ltDelta, 0), LIMITS.ltDelta)),
    service: p.service === null || p.service === undefined ? null : clamp(n(p.service, 0.95), LIMITS.service),
    budgetInr: Math.max(10_000, Math.min(1e9, n(p.budgetInr, NEUTRAL.budgetInr))),
  };
}

/** Does this scenario change anything at all? */
export function isNeutral(p: ScenarioParams): boolean {
  return !(p.promoPct > 0 && p.line) && !(p.festivalLift && p.festival) && p.heatC <= 0 && p.ltDelta === 0 && p.service === null;
}

/** Multiplier on daily demand inside the event window, for one series. */
export function demandMultiplier(s: Pick<Series, 'line' | 'deptId'>, p: ScenarioParams, d: ScenarioData): number {
  let m = 1;
  if (p.promoPct > 0 && p.line && s.line === p.line) m *= 1 + p.promoPct / 100;
  const type = p.festival ? d.festivalType[p.festival] : undefined;
  if (p.festivalLift && type) m *= 1 + (d.uplift[`${s.deptId}|${type}`] ?? 0) / 100;
  if (p.heatC > 0) m *= 1 + ((d.weather[s.deptId] ?? 0) * p.heatC) / 100;
  return Math.max(0, m);
}

/** The scenario forecast: demand is scaled on days startDay .. startDay+windowDays-1 (day 1 = tomorrow). */
export function scenarioForecast(s: Series, p: ScenarioParams, d: ScenarioData): number[] {
  const m = demandMultiplier(s, p, d);
  if (m === 1) return s.f;
  return s.f.map((v, i) => (i + 1 >= p.startDay && i + 1 < p.startDay + p.windowDays ? v * m : v));
}

export function scenarioInput(s: Series, p: ScenarioParams, d: ScenarioData): SeriesInput {
  const f = scenarioForecast(s, p, d);
  const lt = Math.max(1, Math.min(HORIZON - R_DAYS, Math.round(s.lt + p.ltDelta)));
  const H = lt + R_DAYS;
  let base = 0, scen = 0;
  for (let i = 0; i < H; i++) { base += s.f[i]; scen += f[i]; }
  const lift = base > 0 ? scen / base : 1;
  return {
    f, sigma: s.sigma * Math.sqrt(Math.max(1, lift)), lt, z: p.service === null ? s.z : zOf(p.service),
    onHand: s.onHand, onOrder: s.onOrder, eta: s.eta, price: s.price, cost: s.cost, pack: s.pack, moq: s.moq,
  };
}

export const baselineInput = (s: Series): SeriesInput => ({ f: s.f, sigma: s.sigma, lt: s.lt, z: s.z, onHand: s.onHand, onOrder: s.onOrder, eta: s.eta, price: s.price, cost: s.cost, pack: s.pack, moq: s.moq });

export interface Mover {
  index: number;
  skuId: string;
  storeId: string;
  name: string;
  /** first empty day (1..28), 0 = none within 28 days */
  baseStockoutDay: number;
  scenStockoutDay: number;
  baseQty: number;
  scenQty: number;
  /** latest day to place the order (0 = today), -1 = no order needed */
  orderByDay: number;
  riskDeltaUsd: number;
  orderDeltaUsd: number;
}

export interface ScenarioSummary {
  lines: number;
  /** lines that run out within 7 days (same definition as the control tower) */
  atRiskBase: number;
  atRiskScen: number;
  /** revenue at risk in 7 days over those lines, USD */
  riskBaseUsd: number;
  riskScenUsd: number;
  /** policy order: lines, units, cost USD */
  orderLinesBase: number;
  orderLinesScen: number;
  unitsBase: number;
  unitsScen: number;
  costBaseUsd: number;
  costScenUsd: number;
  /** lines that run out before an order placed today could arrive (late days > 0) */
  lateBase: number;
  lateScen: number;
  /** lines whose demand the scenario changes */
  affectedLines: number;
  /** lines newly running out within 7 days */
  newlyShort: number;
  movers: Mover[];
}

const within7 = (day: number) => day >= 1 && day <= 7;

/** Run baseline and scenario over every series and compare. `topN` movers are ranked by extra revenue at risk, then extra spend. */
export function evaluateScenario(series: Series[], p: ScenarioParams, d: ScenarioData, base?: PolicyOut[], topN = 12): { base: PolicyOut[]; scen: PolicyOut[]; summary: ScenarioSummary } {
  const b = base ?? series.map((s) => computeSeries(baselineInput(s)));
  const sc = series.map((s) => computeSeries(scenarioInput(s, p, d)));
  const sum: ScenarioSummary = {
    lines: series.length, atRiskBase: 0, atRiskScen: 0, riskBaseUsd: 0, riskScenUsd: 0, orderLinesBase: 0, orderLinesScen: 0, unitsBase: 0, unitsScen: 0,
    costBaseUsd: 0, costScenUsd: 0, lateBase: 0, lateScen: 0, affectedLines: 0, newlyShort: 0, movers: [],
  };
  const movers: Mover[] = [];
  series.forEach((s, i) => {
    const x = b[i], y = sc[i];
    if (within7(x.stockoutDay)) { sum.atRiskBase++; sum.riskBaseUsd += x.revenueAtRisk7d; }
    if (within7(y.stockoutDay)) { sum.atRiskScen++; sum.riskScenUsd += y.revenueAtRisk7d; }
    if (within7(y.stockoutDay) && !within7(x.stockoutDay)) sum.newlyShort++;
    if (x.lateDays > 0) sum.lateBase++;
    if (y.lateDays > 0) sum.lateScen++;
    if (x.needsOrder) { sum.orderLinesBase++; sum.unitsBase += x.orderQty; sum.costBaseUsd += x.orderCost; }
    if (y.needsOrder) { sum.orderLinesScen++; sum.unitsScen += y.orderQty; sum.costScenUsd += y.orderCost; }
    if (demandMultiplier(s, p, d) !== 1) sum.affectedLines++;
    const changed = x.stockoutDay !== y.stockoutDay || x.orderQty !== y.orderQty || Math.abs(x.revenueAtRisk7d - y.revenueAtRisk7d) > 1e-6;
    if (changed) movers.push({
      index: i, skuId: s.skuId, storeId: s.storeId, name: s.name, baseStockoutDay: x.stockoutDay, scenStockoutDay: y.stockoutDay,
      baseQty: x.orderQty, scenQty: y.orderQty, orderByDay: y.orderByDay, riskDeltaUsd: y.revenueAtRisk7d - x.revenueAtRisk7d, orderDeltaUsd: y.orderCost - x.orderCost,
    });
  });
  movers.sort((m, n) => n.riskDeltaUsd - m.riskDeltaUsd || n.orderDeltaUsd - m.orderDeltaUsd || m.index - n.index);
  sum.movers = movers.slice(0, topN);
  return { base: b, scen: sc, summary: sum };
}

/** Total units per day across the lines a scenario touches (or all lines when it touches none), baseline vs scenario. For the chart. */
export function demandCurves(series: Series[], p: ScenarioParams, d: ScenarioData): { base: number[]; scen: number[]; lines: number } {
  const base = new Array(HORIZON).fill(0), scen = new Array(HORIZON).fill(0);
  let lines = 0;
  for (const s of series) {
    if (demandMultiplier(s, p, d) === 1) continue;
    lines++;
    const f = scenarioForecast(s, p, d);
    for (let t = 0; t < HORIZON; t++) { base[t] += s.f[t]; scen[t] += f[t]; }
  }
  if (lines === 0) { for (const s of series) for (let t = 0; t < HORIZON; t++) { base[t] += s.f[t]; scen[t] += s.f[t]; } lines = series.length; }
  return { base, scen, lines };
}

/** Named scenarios for one-click demos. `line` is filled in by the page (the hero SKU's line). */
export const PRESETS: { id: string; label: string; blurb: string; params: Partial<ScenarioParams> }[] = [
  { id: 'diwali-promo', label: 'Diwali promo +30%', blurb: 'A 30% promo on Protein Bars for a week, plus the typical festival lift', params: { line: 'Protein Bar', promoPct: 30, festival: 'Diwali', festivalLift: true, startDay: 4, windowDays: 7 } },
  { id: 'heatwave', label: 'Heatwave +8 °C', blurb: 'Eight degrees above forecast for a week', params: { heatC: 8, startDay: 2, windowDays: 7 } },
  { id: 'late-trucks', label: 'Suppliers 3 days late', blurb: 'Every supplier takes three more days', params: { ltDelta: 3 } },
  { id: 'safer', label: 'Service level 99%', blurb: 'Hold more safety stock on every line', params: { service: 0.99 } },
  { id: 'cash-squeeze', label: 'Cash squeeze ₹5 L', blurb: 'Only ₹5 lakh to spend this week', params: { budgetInr: 500_000 } },
];

export function presetParams(id: string): ScenarioParams | null {
  const pr = PRESETS.find((x) => x.id === id);
  return pr ? cleanParams({ ...NEUTRAL, ...pr.params }) : null;
}
