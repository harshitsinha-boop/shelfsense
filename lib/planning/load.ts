/** Server-side loader: Postgres rows -> Series[] (the shape the shared planning code and the browser use). */
import { query } from '../db';
import type { ScenarioData } from './scenario';
import type { Series, Supplier } from './types';

export function productLine(name: string): string {
  return name.split(' – ')[0];
}

export async function loadSeries(): Promise<Series[]> {
  const rows = await query<any>(`
    SELECT s.sku_id, s.name, s.category, s.dept_id, p.store_id, p.abc, p.xyz, p.class_label, p.sigma_d, p.z,
           i.lead_time_days, i.pack_size, i.moq, i.unit_cost_usd, i.price_usd, i.supplier_id, i.on_hand, i.on_order, i.on_order_eta_days
    FROM policy p
    JOIN skus s ON s.sku_id = p.sku_id
    JOIN inventory_position i ON i.sku_id = p.sku_id AND i.store_id = p.store_id
    ORDER BY s.sku_id, p.store_id`);
  const fc = await query<any>(`SELECT sku_id, store_id, forecast, lo80, hi80 FROM forecasts WHERE kind = 'live' ORDER BY sku_id, store_id, date`);
  const f = new Map<string, { f: number[]; lo: number[]; hi: number[] }>();
  for (const r of fc) {
    const k = `${r.sku_id}|${r.store_id}`;
    let e = f.get(k);
    if (!e) f.set(k, (e = { f: [], lo: [], hi: [] }));
    e.f.push(Number(r.forecast)); e.lo.push(Number(r.lo80)); e.hi.push(Number(r.hi80));
  }
  return rows.map((r) => {
    const e = f.get(`${r.sku_id}|${r.store_id}`)!;
    return {
      skuId: r.sku_id, storeId: r.store_id, name: r.name, line: productLine(r.name), category: r.category, deptId: r.dept_id,
      abc: r.abc, xyz: r.xyz, classLabel: r.class_label, f: e.f, lo: e.lo, hi: e.hi, sigma: Number(r.sigma_d), z: Number(r.z),
      lt: Number(r.lead_time_days), pack: Number(r.pack_size), moq: Number(r.moq), cost: Number(r.unit_cost_usd), price: Number(r.price_usd),
      supplierId: r.supplier_id, onHand: Number(r.on_hand), onOrder: Number(r.on_order), eta: Number(r.on_order_eta_days),
    } as Series;
  });
}

export async function loadSuppliers(): Promise<Supplier[]> {
  const rows = await query<any>('SELECT * FROM suppliers ORDER BY supplier_id');
  return rows.map((r) => ({ supplierId: r.supplier_id, name: r.name, leadTimeDays: Number(r.lead_time_days), truckCapacityUnits: Number(r.truck_capacity_units) }));
}

/** Weather effect per department, the typical lift of each M5 event type, and the Indian festival list (names -> event type). */
export async function loadScenarioData(): Promise<ScenarioData & { festivals: string[] }> {
  const [w, u, f] = await Promise.all([
    query<any>('SELECT dept_id, pct_per_degc FROM weather_effect'),
    query<any>('SELECT dept_id, event_type, uplift_pct FROM event_uplift'),
    query<any>('SELECT name, m5_type, MIN(date) AS first FROM festivals GROUP BY name, m5_type ORDER BY MIN(date)'),
  ]);
  return {
    weather: Object.fromEntries(w.map((r) => [r.dept_id, Number(r.pct_per_degc)])),
    uplift: Object.fromEntries(u.map((r) => [`${r.dept_id}|${r.event_type}`, Number(r.uplift_pct)])),
    festivalType: Object.fromEntries(f.map((r) => [r.name, r.m5_type])),
    festivals: f.map((r) => r.name),
  };
}
