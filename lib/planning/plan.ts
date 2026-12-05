/**
 * Pure plan arithmetic (no solver): what a purchase plan protects, costs and scores, plus the greedy baseline.
 * Kept apart from optimiser.ts so the Reorder desk page can use it without loading the LP solver in the main bundle.
 */
import type { PoItem, PoSolution } from './types';

export const FLOOR = 1.0;
export const PENALTY_X = 3.0;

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


/** Snap a typed quantity to something a supplier will accept: whole packs, and either 0 or at least the MOQ. */
export function snapQty(q: number, pack: number, moq: number): number {
  if (!Number.isFinite(q) || q <= 0) return 0;
  const rounded = Math.round(q / pack) * pack;
  if (rounded <= 0) return 0;
  if (rounded < moq) return rounded >= moq / 2 ? moq : 0;
  return rounded;
}

/** One pack up (0 jumps to the MOQ) and one pack down (the MOQ steps down to 0). */
export const stepUp = (q: number, pack: number, moq: number): number => (q <= 0 ? moq : q + pack);
export const stepDown = (q: number, pack: number, moq: number): number => (q <= moq ? 0 : q - pack);

/** A-class lines left short of their expected-demand tier (the soft service-level floor). */
export function floorBreaches(items: PoItem[], qty: Record<string, number>): number {
  return items.filter((it) => it.abc === 'A' && it.u1 > 1e-9 && it.u1 - Math.min(qty[it.id] ?? 0, it.u1) > 0.5).length;
}
