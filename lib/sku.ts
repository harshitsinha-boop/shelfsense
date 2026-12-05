/** Server-side data for the control-tower heat map and the SKU detail page. Money in USD; the page converts to ₹. */
import { query } from './db';
import { addDays, isoDate, type ActionRow } from './actions';
import { asOfDate, topActionsForSku } from './queries';

export const HISTORY_DAYS = 84;

export interface HeatCell {
  skuId: string;
  name: string;
  category: string;
  storeId: string;
  abc: 'A' | 'B' | 'C';
  coverDays: number;
  leadTimeDays: number;
  stockoutDay: number;
  revenueAtRiskUsd: number;
  overstockUsd: number;
  needsOrder: boolean;
}

/** One row per SKU × store: what the control-tower map colours. */
export async function getHeatmap(): Promise<HeatCell[]> {
  const rows = await query<any>(
    `SELECT p.sku_id, s.name, s.category, p.store_id, p.abc, p.cover_days, i.lead_time_days, p.stockout_day, p.revenue_at_risk_7d_usd, p.overstock_usd, p.needs_order
       FROM policy p JOIN skus s ON s.sku_id = p.sku_id JOIN inventory_position i ON i.sku_id = p.sku_id AND i.store_id = p.store_id
      ORDER BY p.sku_id, p.store_id`,
  );
  return rows.map((r) => ({
    skuId: r.sku_id, name: r.name, category: r.category, storeId: r.store_id, abc: r.abc, coverDays: Number(r.cover_days), leadTimeDays: Number(r.lead_time_days),
    stockoutDay: Number(r.stockout_day), revenueAtRiskUsd: Number(r.revenue_at_risk_7d_usd), overstockUsd: Number(r.overstock_usd), needsOrder: !!r.needs_order,
  }));
}

export interface SkuStore {
  storeId: string;
  storeName: string;
  supplier: { id: string; name: string };
  supply: { leadTimeDays: number; pack: number; moq: number; costUsd: number; priceUsd: number };
  p: {
    abc: string; xyz: string; classLabel: string; z: number; sigma: number; meanDaily: number; dlt: number; safetyStock: number; rop: number; orderUpTo: number;
    ip: number; onHand: number; onOrder: number; eta: number; coverDays: number; risk7: number; shortUnits7: number; revenueAtRiskUsd: number; stockoutDay: number;
    needsOrder: boolean; orderQty: number; orderCostUsd: number; orderByDay: number; lateDays: number; overstockUnits: number; overstockUsd: number;
  };
  /** last 84 days of real sales and shelf price */
  hist: { d: string; u: number; price: number }[];
  /** forecast made at the backtest origin for the last 28 real days (the model never saw these) */
  bt: { d: string; f: number; lo: number; hi: number; a: number | null }[];
  /** live forecast for the next 28 days */
  live: { d: string; f: number; lo: number; hi: number }[];
  /** daily max temperature at the store's proxy city: real up to today, realised weather used as a forecast stand-in after */
  tmax: { d: string; t: number }[];
  recs: ActionRow[];
}

export interface SkuDetail {
  skuId: string;
  name: string;
  category: string;
  deptId: string;
  asOf: string;
  stores: SkuStore[];
  events: { d: string; name: string; type: string }[];
}

export async function getSkuDetail(skuId: string): Promise<SkuDetail | null> {
  const [sku] = await query<any>('SELECT * FROM skus WHERE sku_id = $1', [skuId]);
  if (!sku) return null;
  const asOf = await asOfDate();
  const from = addDays(asOf, -HISTORY_DAYS), to = addDays(asOf, 28);

  const [pol, hist, fc, wx, cal, recs] = await Promise.all([
    query<any>(
      `SELECT p.*, st.name AS store_name, i.on_hand, i.on_order, i.on_order_eta_days, i.lead_time_days, i.pack_size, i.moq, i.unit_cost_usd, i.price_usd, i.supplier_id, sup.name AS supplier_name
         FROM policy p JOIN stores st ON st.store_id = p.store_id
         JOIN inventory_position i ON i.sku_id = p.sku_id AND i.store_id = p.store_id
         JOIN suppliers sup ON sup.supplier_id = i.supplier_id
        WHERE p.sku_id = $1 ORDER BY p.store_id`, [skuId]),
    query<any>('SELECT store_id, date, units, price_usd FROM daily_sales WHERE sku_id = $1 AND date > $2 ORDER BY store_id, date', [skuId, from]),
    query<any>('SELECT store_id, date, kind, forecast, lo80, hi80, actual FROM forecasts WHERE sku_id = $1 ORDER BY store_id, kind, date', [skuId]),
    query<any>('SELECT st.store_id, w.date, w.tmax_c FROM weather w JOIN stores st ON st.state_id = w.state_id WHERE w.date > $1 AND w.date <= $2 ORDER BY st.store_id, w.date', [from, to]),
    query<any>('SELECT date, event_name_1, event_type_1, event_name_2, event_type_2 FROM calendar_days WHERE date > $1 AND date <= $2 AND event_name_1 IS NOT NULL ORDER BY date', [from, to]),
    topActionsForSku(skuId),
  ]);

  const stores: SkuStore[] = pol.map((r) => {
    const s = r.store_id as string;
    return {
      storeId: s, storeName: r.store_name, supplier: { id: r.supplier_id, name: r.supplier_name },
      supply: { leadTimeDays: Number(r.lead_time_days), pack: Number(r.pack_size), moq: Number(r.moq), costUsd: Number(r.unit_cost_usd), priceUsd: Number(r.price_usd) },
      p: {
        abc: r.abc, xyz: r.xyz, classLabel: r.class_label, z: Number(r.z), sigma: Number(r.sigma_d), meanDaily: Number(r.mean_daily_fc), dlt: Number(r.dlt), safetyStock: Number(r.safety_stock),
        rop: Number(r.rop), orderUpTo: Number(r.order_up_to), ip: Number(r.inv_position), onHand: Number(r.on_hand), onOrder: Number(r.on_order), eta: Number(r.on_order_eta_days),
        coverDays: Number(r.cover_days), risk7: Number(r.stockout_risk_7d), shortUnits7: Number(r.short_units_7d), revenueAtRiskUsd: Number(r.revenue_at_risk_7d_usd),
        stockoutDay: Number(r.stockout_day), needsOrder: !!r.needs_order, orderQty: Number(r.order_qty), orderCostUsd: Number(r.order_cost_usd), orderByDay: Number(r.order_by_day),
        lateDays: Number(r.late_days), overstockUnits: Number(r.overstock_units), overstockUsd: Number(r.overstock_usd),
      },
      hist: hist.filter((h) => h.store_id === s).map((h) => ({ d: isoDate(h.date), u: Number(h.units), price: Number(h.price_usd) })),
      bt: fc.filter((x) => x.store_id === s && x.kind === 'backtest').map((x) => ({ d: isoDate(x.date), f: Number(x.forecast), lo: Number(x.lo80), hi: Number(x.hi80), a: x.actual === null ? null : Number(x.actual) })),
      live: fc.filter((x) => x.store_id === s && x.kind === 'live').map((x) => ({ d: isoDate(x.date), f: Number(x.forecast), lo: Number(x.lo80), hi: Number(x.hi80) })),
      tmax: wx.filter((w) => w.store_id === s && w.tmax_c !== null).map((w) => ({ d: isoDate(w.date), t: Number(w.tmax_c) })),
      recs: recs.filter((a) => a.storeId === s),
    };
  });

  const events = cal.flatMap((c) => [
    { d: isoDate(c.date), name: c.event_name_1 as string, type: c.event_type_1 as string },
    ...(c.event_name_2 ? [{ d: isoDate(c.date), name: c.event_name_2 as string, type: c.event_type_2 as string }] : []),
  ]);
  return { skuId, name: sku.name, category: sku.category, deptId: sku.dept_id, asOf, stores, events };
}
