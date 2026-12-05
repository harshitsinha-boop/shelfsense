/**
 * Cash-constrained purchase plan. Same model as pipeline/optimiser.py (PuLP/HiGHS reference); see that file's header for the maths.
 * Runs in the browser with javascript-lp-solver; tests/optimiser.test.ts keeps it within 1% of the PuLP optimum at 5 budgets.
 */
import solver from 'javascript-lp-solver';
import { cumsum, R_DAYS, type PolicyOut } from './policy';
import { normalLoss } from './stats';
import type { PoItem, PoSolution, Series } from './types';
import { itemId } from './types';

export const FLOOR = 1.0;
export const PENALTY_X = 3.0;

/** Build optimiser items for every series the policy says to reorder. */
export function makeItems(series: Series[], pol: PolicyOut[]): PoItem[] {
  const items: PoItem[] = [];
  series.forEach((s, i) => {
    const p = pol[i];
    if (!p.needsOrder) return;
    const cum = cumsum(s.f);
    const H = Math.min(28, Math.max(1, Math.round(s.lt)) + R_DAYS);
    const mu = cum[H - 1];
    const sd = Math.max(s.sigma * Math.sqrt(H), 1e-6);
    const S = p.orderUpTo;
    const x0 = Math.min(p.invPosition, S);
    const x1 = Math.min(Math.max(mu, x0), S);
    const g = (x: number) => mu - sd * normalLoss((x - mu) / sd);
    const u1 = x1 - x0;
    const u2 = S - x1;
    items.push({
      id: itemId(s.skuId, s.storeId), skuId: s.skuId, storeId: s.storeId, supplierId: s.supplierId, abc: s.abc,
      pack: s.pack, moqPacks: Math.round(s.moq / s.pack), kmax: Math.floor(p.orderQty / s.pack), cost: s.cost, price: s.price,
      u1, u2,
      slope1: u1 > 1e-9 ? (s.price * (g(x1) - g(x0))) / u1 : 0,
      slope2: u2 > 1e-9 ? (s.price * (g(S) - g(x1))) / u2 : 0,
      revenueAtRisk: p.revenueAtRisk7d, orderQty: p.orderQty,
    });
  });
  return items;
}

/** Revenue protected by ordering q units of one item (tier model, no penalty). */
export function protectedRevenue(it: PoItem, q: number): number {
  const a = Math.min(q, it.u1);
  const b = Math.min(Math.max(q - it.u1, 0), it.u2);
  return it.slope1 * a + it.slope2 * b;
}

export function totalProtected(items: PoItem[], qty: Record<string, number>): number {
  return items.reduce((s, it) => s + protectedRevenue(it, qty[it.id] ?? 0), 0);
}

export function spend(items: PoItem[], qty: Record<string, number>): number {
  return items.reduce((s, it) => s + (qty[it.id] ?? 0) * it.cost, 0);
}

/** Baseline: biggest 7-day revenue at risk first, full policy quantity while budget and trucks allow. */
export function greedyPlan(items: PoItem[], budget: number, caps: Record<string, number>): PoSolution {
  const t0 = performance.now();
  const order = [...items].sort((a, b) => b.revenueAtRisk - a.revenueAtRisk);
  const used: Record<string, number> = Object.fromEntries(Object.keys(caps).map((k) => [k, 0]));
  const qty: Record<string, number> = {};
  let left = budget;
  for (const it of order) {
    const c = it.orderQty * it.cost;
    if (c <= left && used[it.supplierId] + it.orderQty <= (caps[it.supplierId] ?? Infinity)) {
      qty[it.id] = it.orderQty;
      left -= c;
      used[it.supplierId] += it.orderQty;
    }
  }
  return { status: 'greedy', qty, revenueProtected: totalProtected(items, qty), spend: spend(items, qty), floorBreaches: 0, supplierUnits: used, ms: performance.now() - t0 };
}

type Model = {
  optimize: string; opType: 'max';
  constraints: Record<string, { max?: number; min?: number }>;
  variables: Record<string, Record<string, number>>;
  ints: Record<string, 1>; binaries: Record<string, 1>;
};

export function buildModel(items: PoItem[], budget: number, caps: Record<string, number>): Model {
  const m: Model = { optimize: 'profit', opType: 'max', constraints: { budget: { max: budget } }, variables: {}, ints: {}, binaries: {} };
  for (const [sup, cap] of Object.entries(caps)) m.constraints[`cap_${sup}`] = { max: cap };
  items.forEach((it, i) => {
    m.constraints[`link${i}`] = { max: 0 };
    m.constraints[`hi${i}`] = { max: 0 };
    m.constraints[`lo${i}`] = { max: 0 };
    m.constraints[`c1_${i}`] = { max: it.u1 };
    m.constraints[`c2_${i}`] = { max: it.u2 };
    m.variables[`k${i}`] = { budget: it.cost * it.pack, [`cap_${it.supplierId}`]: it.pack, [`link${i}`]: -it.pack, [`hi${i}`]: 1, [`lo${i}`]: -1 };
    m.variables[`y${i}`] = { [`hi${i}`]: -it.kmax, [`lo${i}`]: it.moqPacks };
    m.variables[`a${i}`] = { profit: it.slope1, [`link${i}`]: 1, [`c1_${i}`]: 1 };
    m.variables[`b${i}`] = { profit: it.slope2, [`link${i}`]: 1, [`c2_${i}`]: 1 };
    m.ints[`k${i}`] = 1;
    m.binaries[`y${i}`] = 1;
    if (it.abc === 'A' && it.u1 > 1e-9) {
      m.constraints[`floor${i}`] = { min: FLOOR * it.u1 };
      m.variables[`a${i}`][`floor${i}`] = 1;
      m.variables[`s${i}`] = { profit: -PENALTY_X * it.price, [`floor${i}`]: 1 };
    }
  });
  return m;
}

export function solvePO(items: PoItem[], budget: number, caps: Record<string, number>, opts: { timeoutMs?: number; tolerance?: number } = {}): PoSolution {
  const t0 = performance.now();
  const model = buildModel(items, budget, caps);
  const res = (solver as any).Solve(model, opts.tolerance ?? 0.002, false, opts.timeoutMs ?? 20000) as Record<string, any>;
  const qty: Record<string, number> = {};
  let breaches = 0;
  items.forEach((it, i) => {
    const k = Math.round((res[`k${i}`] as number) || 0);
    if (k > 0) qty[it.id] = k * it.pack;
    if (((res[`s${i}`] as number) || 0) > 0.5) breaches++;
  });
  const supplierUnits: Record<string, number> = Object.fromEntries(Object.keys(caps).map((k) => [k, 0]));
  for (const it of items) supplierUnits[it.supplierId] += qty[it.id] ?? 0;
  return {
    status: res.feasible === false ? 'infeasible' : 'optimal', qty, revenueProtected: totalProtected(items, qty), spend: spend(items, qty),
    floorBreaches: breaches, supplierUnits, ms: performance.now() - t0,
  };
}
