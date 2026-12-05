import { beforeAll, describe, expect, it } from 'vitest';
import { query } from '@/lib/db';
import { loadProcessed } from '@/lib/loader';
import { loadSeries, loadSuppliers } from '@/lib/planning/load';
import { computeAll, computeSeries, type PolicyOut } from '@/lib/planning/policy';
import { greedyPlan, makeItems, objectiveValue, solvePO } from '@/lib/planning/optimiser';
import { ndtr, normalLoss, zOf } from '@/lib/planning/stats';
import type { Series } from '@/lib/planning/types';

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
