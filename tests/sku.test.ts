import { beforeAll, describe, expect, it } from 'vitest';
import { query } from '@/lib/db';
import { loadProcessed } from '@/lib/loader';
import { PLANNER_TABLES } from './_data';
import { coverStatus, firstZeroDay, projectStock } from '@/lib/planning/projection';
import { loadSeries } from '@/lib/planning/load';
import { getHeatmap } from '@/lib/sku';
import { generateRecNarrative, grounded, recAllowed, recFacts, templateNarrative } from '@/lib/tasks';
import { topActions } from '@/lib/queries';

beforeAll(async () => { await loadProcessed({ only: [...PLANNER_TABLES, 'forecasts'] }); }, 60000);

describe('projectStock', () => {
  it('subtracts forecast sales day by day and never goes below zero', () => {
    expect(projectStock(10, [4, 4, 4, 4])).toEqual([6, 2, 0, 0]);
  });
  it('an arrival is on the shelf for that day’s sales', () => {
    expect(projectStock(5, [4, 4, 4], [{ day: 2, qty: 10 }])).toEqual([1, 7, 3]);
  });
  it('lost sales are not backordered: stock after a stock-out restarts from the delivery', () => {
    expect(projectStock(2, [5, 5, 5, 5], [{ day: 3, qty: 12 }])).toEqual([0, 0, 7, 2]);
  });
  it('firstZeroDay is 1-based and 0 when stock holds', () => {
    expect(firstZeroDay([6, 2, 0, 0])).toBe(3);
    expect(firstZeroDay([6, 2, 1])).toBe(0);
  });
});

describe('coverStatus boundaries (lead time 4, review cycle 7)', () => {
  it.each([[3.9, 'red'], [4, 'amber'], [10.9, 'amber'], [11, 'green'], [45, 'green'], [45.1, 'over']])('%s days -> %s', (cover, want) => {
    expect(coverStatus(cover as number, 4)).toBe(want);
  });
});

describe('the SKU page projection agrees with the pipeline policy', () => {
  it('first zero day matches policy.stockout_day for all 750 series', async () => {
    const series = await loadSeries();
    const pol = await query<any>('SELECT sku_id, store_id, stockout_day FROM policy');
    const want = new Map(pol.map((r) => [`${r.sku_id}|${r.store_id}`, Number(r.stockout_day)]));
    expect(series).toHaveLength(750);
    const bad: string[] = [];
    for (const s of series) {
      const arrivals = s.onOrder > 0 && s.eta >= 1 ? [{ day: Math.round(s.eta), qty: s.onOrder }] : [];
      const got = firstZeroDay(projectStock(s.onHand, s.f, arrivals));
      if (got !== want.get(`${s.skuId}|${s.storeId}`)) bad.push(`${s.skuId}|${s.storeId}: page ${got} vs policy ${want.get(`${s.skuId}|${s.storeId}`)}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
});

describe('control-tower heat map data', () => {
  it('has one cell per SKU × store, joined to real stock and lead times', async () => {
    const cells = await getHeatmap();
    expect(cells).toHaveLength(750);
    expect(new Set(cells.map((c) => c.skuId)).size).toBe(250);
    expect(cells.every((c) => Number.isFinite(c.coverDays) && c.leadTimeDays >= 2)).toBe(true);
    const counts = { red: 0, amber: 0, green: 0, over: 0 };
    for (const c of cells) counts[coverStatus(c.coverDays, c.leadTimeDays)]++;
    expect(counts.red + counts.amber + counts.green + counts.over).toBe(750);
    expect(counts.red).toBeGreaterThan(0);
    expect(counts.over).toBeGreaterThan(0);
  });
});

describe('recommendation write-up', () => {
  it('mock mode with no saved answer returns labelled template wording built from the same facts', async () => {
    const [rec] = await topActions(1, ['ORDER']);
    const { data, meta } = await generateRecNarrative(rec, 90);
    expect(meta.model).toBe('template');
    expect(meta.note).toMatch(/Template wording/);
    expect(data).toEqual(templateNarrative(rec, 90));
    expect(data.headline).toMatch(/^Order \d+ × /);
  });
  it('the template and the fact lines are themselves grounded', async () => {
    for (const rec of await topActions(30)) {
      const facts = recFacts(rec, 90);
      expect(facts.lines.length).toBeGreaterThan(3);
      const t = templateNarrative(rec, 90);
      expect(grounded(`${t.headline} ${t.why}`, recAllowed(facts), 0.01)).toBe(true);
    }
  });
  it('catches an invented figure, but allows roundings within 1%', async () => {
    const [rec] = await topActions(1, ['ORDER']);
    const allowed = recAllowed(recFacts(rec, 90));
    expect(grounded(`Order ${rec.qty} units`, allowed, 0.01)).toBe(true);
    expect(grounded('This will protect ₹9,999,999', allowed, 0.01)).toBe(false);
  });
});
