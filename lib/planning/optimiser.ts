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

/** The model's objective for a plan: revenue protected minus the A-class floor penalty (what PuLP maximises). */
export function objectiveValue(items: PoItem[], qty: Record<string, number>): number {
  let v = 0;
  for (const it of items) {
    const q = qty[it.id] ?? 0;
    v += protectedRevenue(it, q);
    if (it.abc === 'A' && it.u1 > 1e-9) v -= PENALTY_X * it.price * (it.u1 - Math.min(q, it.u1));
  }
  return v;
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

/**
 * Fast path used by the UI. Two stages:
 *  1) LP relaxation (units continuous, no MOQ switch): max sum slope1*a + slope2*b - penalty*slack, a<=U1, b<=U2, budget, truck caps, A-floor.
 *  2) Round to whole packs + MOQ, then spend what is left with the best value-per-dollar next step (+1 pack, or jump to the MOQ).
 * The exact MILP (solvePOExact) is kept for tests; tests/optimiser.test.ts keeps this path within 1% of the PuLP optimum.
 */
export function solvePO(items: PoItem[], budget: number, caps: Record<string, number>, opts: { timeoutMs?: number } = {}): PoSolution {
  const t0 = performance.now();
  const m: Omit<Model, 'ints' | 'binaries'> = { optimize: 'profit', opType: 'max', constraints: { budget: { max: budget } }, variables: {} };
  for (const [sup, cap] of Object.entries(caps)) m.constraints[`cap_${sup}`] = { max: cap };
  items.forEach((it, i) => {
    m.constraints[`c1_${i}`] = { max: it.u1 };
    m.constraints[`c2_${i}`] = { max: it.u2 };
    const base = { budget: it.cost, [`cap_${it.supplierId}`]: 1 };
    m.variables[`a${i}`] = { ...base, profit: it.slope1, [`c1_${i}`]: 1 };
    m.variables[`b${i}`] = { ...base, profit: it.slope2, [`c2_${i}`]: 1 };
    if (it.abc === 'A' && it.u1 > 1e-9) {
      m.constraints[`floor${i}`] = { min: FLOOR * it.u1 };
      m.variables[`a${i}`][`floor${i}`] = 1;
      m.variables[`s${i}`] = { profit: -PENALTY_X * it.price, [`floor${i}`]: 1 };
    }
  });
  const res = (solver as any).Solve(m, undefined, false, { timeout: opts.timeoutMs ?? 20000 }) as Record<string, any>;
  const infeasible = res.feasible === false;
  const lpQty = items.map((_, i) => ((res[`a${i}`] as number) || 0) + ((res[`b${i}`] as number) || 0));

  // stage 2: whole packs + MOQ
  const k = items.map((it, i) => {
    const kk = Math.min(it.kmax, Math.floor(lpQty[i] / it.pack + 1e-9));
    return kk >= it.moqPacks ? kk : 0;
  });
  const used: Record<string, number> = Object.fromEntries(Object.keys(caps).map((c) => [c, 0]));
  let spent = 0;
  items.forEach((it, i) => { spent += k[i] * it.pack * it.cost; used[it.supplierId] += k[i] * it.pack; });
  const obj = (it: PoItem, kk: number) => protectedRevenue(it, kk * it.pack) - (it.abc === 'A' ? PENALTY_X * it.price * Math.max(0, it.u1 - Math.min(kk * it.pack, it.u1)) : 0);
  /** best value-per-dollar next step (+1 pack, or the jump to MOQ) that still fits budget + trucks; returns the objective gain applied */
  const fillOnce = (skip: number): number => {
    let best = -1, bestRatio = 0, bestTo = 0, bestGain = 0;
    for (let i = 0; i < items.length; i++) {
      if (i === skip) continue;
      const it = items[i];
      const to = k[i] === 0 ? it.moqPacks : k[i] + 1;
      if (to > it.kmax) continue;
      const dQ = (to - k[i]) * it.pack, dC = dQ * it.cost;
      if (spent + dC > budget + 1e-9 || used[it.supplierId] + dQ > (caps[it.supplierId] ?? Infinity) + 1e-9) continue;
      const gain = obj(it, to) - obj(it, k[i]);
      if (gain > 1e-9 && gain / dC > bestRatio) { best = i; bestRatio = gain / dC; bestTo = to; bestGain = gain; }
    }
    if (best < 0) return 0;
    const it = items[best];
    spent += (bestTo - k[best]) * it.pack * it.cost;
    used[it.supplierId] += (bestTo - k[best]) * it.pack;
    k[best] = bestTo;
    return bestGain;
  };
  const fill = (skip: number) => { let g = 0, step = 0; while ((step = fillOnce(skip)) > 0) g += step; return g; };
  fill(-1);
  // local search: drop one pack somewhere, refill elsewhere, keep only if the objective improves
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    for (let i = 0; i < items.length; i++) {
      if (k[i] === 0) continue;
      const it = items[i];
      const downs = Array.from(new Set([k[i] - 1, k[i] - 2, k[i] - 4, k[i] - 8, 0].map((d) => (d >= it.moqPacks ? d : 0)))).filter((d) => d < k[i]);
      for (const down of downs) {
        const saved = { k: k.slice(), spent, used: { ...used } };
        const loss = obj(it, k[i]) - obj(it, down);
        spent -= (k[i] - down) * it.pack * it.cost;
        used[it.supplierId] -= (k[i] - down) * it.pack;
        k[i] = down;
        const gain = fill(i);
        if (gain > loss + 1e-9) { improved = true; break; }
        for (let j = 0; j < k.length; j++) k[j] = saved.k[j];
        spent = saved.spent;
        for (const c of Object.keys(used)) used[c] = saved.used[c];
      }
    }
    if (!improved) break;
  }
  const qty: Record<string, number> = {};
  let breaches = 0;
  items.forEach((it, i) => {
    if (k[i] > 0) qty[it.id] = k[i] * it.pack;
    if (it.abc === 'A' && it.u1 > 1e-9 && k[i] * it.pack < it.u1 - 0.5) breaches++;
  });
  return { status: infeasible ? 'infeasible' : 'optimal', qty, revenueProtected: totalProtected(items, qty), spend: spent, floorBreaches: breaches, supplierUnits: used, ms: performance.now() - t0 };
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

export function solvePOExact(items: PoItem[], budget: number, caps: Record<string, number>, opts: { timeoutMs?: number; tolerance?: number } = {}): PoSolution {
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
