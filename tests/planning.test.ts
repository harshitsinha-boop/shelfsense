import { beforeAll, describe, expect, it } from 'vitest';
import { query } from '@/lib/db';
import { loadProcessed } from '@/lib/loader';
import { loadSeries, loadSuppliers } from '@/lib/planning/load';
import { computeAll, computeSeries, type PolicyOut } from '@/lib/planning/policy';
import { greedyPlan, makeItems, objectiveValue, solvePO } from '@/lib/planning/optimiser';
import { floorBreaches, snapQty, stepDown, stepUp } from '@/lib/planning/plan';
import { ndtr, normalLoss, zOf } from '@/lib/planning/stats';
import type { PoItem, Series } from '@/lib/planning/types';

describe('normal helpers', () => {
  it('match known values', () => {
    expect(ndtr(1.96)).toBeCloseTo(0.975, 5);
    expect(ndtr(0)).toBeCloseTo(0.5, 7);
    expect(zOf(0.98)).toBeCloseTo(2.0537, 4);
    expect(zOf(0.95)).toBeCloseTo(1.6449, 4);
    expect(zOf(0.9)).toBeCloseTo(1.2816, 4);
    expect(normalLoss(0)).toBeCloseTo(0.39894, 4);
  });
});

describe('policy: hand-checked case', () => {
  it('computes ROP, S, risk and the order for a simple series', () => {
    const f = Array(28).fill(10);
    const p = computeSeries({ f, sigma: 4, lt: 4, z: 1.6449, onHand: 30, onOrder: 0, eta: 0, price: 2, cost: 1, pack: 12, moq: 24 });
    expect(p.dlt).toBe(40);
    expect(p.safetyStock).toBeCloseTo(1.6449 * 4 * 2, 3); // z * sigma * sqrt(4)
    expect(p.rop).toBeCloseTo(40 + 13.159, 2);
    expect(p.orderUpTo).toBeCloseTo(110 + 1.6449 * 4 * Math.sqrt(11), 2);
    expect(p.coverDays).toBeCloseTo(3, 6);
    expect(p.stockoutDay).toBe(3); // 30 units at 10 a day are gone on day 3
    expect(p.needsOrder).toBe(true);
    expect(p.orderQty % 12).toBe(0);
    expect(p.orderQty).toBeGreaterThanOrEqual(24);
  });
});

let series: Series[] = [];
let pol: PolicyOut[] = [];
beforeAll(async () => {
  await loadProcessed({ only: ['skus', 'policy', 'forecasts', 'inventory_position', 'suppliers', 'po_summary'] });
  series = await loadSeries();
  pol = computeAll(series.map((s) => ({ f: s.f, sigma: s.sigma, lt: s.lt, z: s.z, onHand: s.onHand, onOrder: s.onOrder, eta: s.eta, price: s.price, cost: s.cost, pack: s.pack, moq: s.moq })));
}, 60000);

describe('parity with pipeline/policy.py (saved policy table)', () => {
  it('has 750 series with 28-day forecasts', () => {
    expect(series).toHaveLength(750);
    expect(series.every((s) => s.f.length === 28)).toBe(true);
  });
  it('matches numbers within rounding of the saved CSVs', async () => {
    const rows = await query<any>('SELECT * FROM policy ORDER BY sku_id, store_id');
    let flips = 0;
    rows.forEach((r, i) => {
      const t = pol[i];
      expect(series[i].skuId).toBe(r.sku_id);
      expect(t.safetyStock).toBeCloseTo(Number(r.safety_stock), 1);
      expect(t.rop).toBeCloseTo(Number(r.rop), 0);
      expect(Math.abs(t.orderUpTo - Number(r.order_up_to))).toBeLessThan(0.5 + 0.005 * Number(r.order_up_to));
      expect(Math.abs(t.stockoutRisk7d - Number(r.stockout_risk_7d))).toBeLessThan(0.01);
      expect(Math.abs(t.coverDays - Number(r.cover_days))).toBeLessThan(0.05 + 0.002 * Number(r.cover_days));
      expect(t.stockoutDay).toBe(Number(r.stockout_day));
      if (t.needsOrder !== r.needs_order) flips++;
      else if (t.needsOrder) expect(Math.abs(t.orderQty - Number(r.order_qty))).toBeLessThanOrEqual(series[i].pack);
    });
    expect(flips).toBeLessThanOrEqual(4); // borderline cases only (forecasts are rounded to 3 dp in the CSV)
  });
});

describe('browser LP vs PuLP reference (5 budget levels)', () => {
  it('is within 1% of the PuLP optimum on the model objective, and beats "biggest risk first"', async () => {
    const sup = await loadSuppliers();
    const caps = Object.fromEntries(sup.map((s) => [s.supplierId, s.truckCapacityUnits]));
    const items = makeItems(series, pol);
    expect(items.length).toBeGreaterThan(300);
    const ref = await query<any>('SELECT * FROM po_summary ORDER BY budget_inr');
    expect(ref).toHaveLength(5);
    for (const r of ref) {
      const budget = Number(r.budget_usd);
      const sol = solvePO(items, budget, caps);
      const obj = objectiveValue(items, sol.qty);
      const pulp = Number(r.objective_usd);
      // 1) the brief's test: browser objective within 1% of PuLP's (relative to |objective|)
      expect(Math.abs(obj - pulp) / Math.abs(pulp), `budget ${r.budget_inr}`).toBeLessThan(0.01);
      // 2) stricter: share of the attainable gain over "order nothing" that the browser plan captures
      const none = objectiveValue(items, {});
      expect((obj - none) / (pulp - none), `captured share at ${r.budget_inr}`).toBeGreaterThan(0.99);
      expect(sol.spend).toBeLessThanOrEqual(budget + 1e-6);
      for (const s of sup) expect(sol.supplierUnits[s.supplierId]).toBeLessThanOrEqual(s.truckCapacityUnits + 1e-6);
      // 3) beats the planner's rule of thumb at the same budget
      const g = greedyPlan(items, budget, caps);
      expect(sol.revenueProtected).toBeGreaterThanOrEqual(g.revenueProtected * 0.999);
    }
  });
  it('solves fast enough for a slider', async () => {
    const sup = await loadSuppliers();
    const caps = Object.fromEntries(sup.map((s) => [s.supplierId, s.truckCapacityUnits]));
    const items = makeItems(series, pol);
    const t0 = performance.now();
    solvePO(items, 8000, caps);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('Reorder desk quantity edits', () => {
  it('snapQty rounds to whole packs and respects the minimum order', () => {
    expect(snapQty(0, 12, 24)).toBe(0);
    expect(snapQty(-5, 12, 24)).toBe(0);
    expect(snapQty(Number.NaN, 12, 24)).toBe(0);
    expect(snapQty(100, 12, 24)).toBe(96);     // nearest pack
    expect(snapQty(102, 12, 24)).toBe(108);
    expect(snapQty(30, 12, 24)).toBe(36);
    expect(snapQty(14, 12, 24)).toBe(24);      // rounds to 12 = half the MOQ, so it lifts to the MOQ
    expect(snapQty(5, 12, 24)).toBe(0);        // rounds to 0 packs
    expect(snapQty(8, 12, 24)).toBe(24);       // rounds to 12, exactly half the MOQ
    expect(snapQty(3, 6, 24)).toBe(0);         // rounds to 0
    expect(snapQty(7, 6, 24)).toBe(0);         // rounds to 6, below half the MOQ: dropped
  });

  it('every snapped quantity is 0 or a pack multiple at or above the MOQ', () => {
    for (const [pack, moq] of [[6, 12], [12, 24], [24, 72], [1, 1]] as const) {
      for (let q = -3; q <= 400; q += 1) {
        const s = snapQty(q, pack, moq);
        if (s === 0) continue;
        expect(s % pack === 0 || s === moq).toBe(true);
        expect(s).toBeGreaterThanOrEqual(moq);
      }
    }
  });

  it('stepUp / stepDown move one pack, jumping between 0 and the MOQ', () => {
    expect(stepUp(0, 12, 24)).toBe(24);
    expect(stepUp(24, 12, 24)).toBe(36);
    expect(stepDown(36, 12, 24)).toBe(24);
    expect(stepDown(24, 12, 24)).toBe(0);
    expect(stepDown(0, 12, 24)).toBe(0);
    expect(stepUp(stepUp(0, 6, 12), 6, 12)).toBe(18);   // 0 -> MOQ 12 -> 18
  });

  it('floorBreaches counts A-class lines left short of their expected-demand tier', () => {
    const it = (id: string, abc: 'A' | 'B', u1: number): PoItem => ({ id, skuId: id, storeId: 'DS1', supplierId: 'S1', abc, pack: 6, moqPacks: 2, kmax: 10, cost: 1, price: 2, u1, u2: 10, slope1: 2, slope2: 1, revenueAtRisk: 10, orderQty: 24 });
    const items = [it('a', 'A', 20), it('b', 'A', 20), it('c', 'B', 20), it('d', 'A', 0)];
    expect(floorBreaches(items, {})).toBe(2);                       // a, b short; B and u1=0 never count
    expect(floorBreaches(items, { a: 20, b: 6 })).toBe(1);          // a covered
    expect(floorBreaches(items, { a: 20, b: 19.6 })).toBe(0);       // within half a unit counts as covered
  });
});
