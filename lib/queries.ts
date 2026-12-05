/** Read-side queries for the pages, jobs and API routes. Money stays in USD here; callers convert to ₹ with the day's FX rate. */
import { query } from './db';
import { isoDate, type ActionRow, type ActionType } from './actions';

export * from './actions';

/* -------------------------------- meta -------------------------------- */

export async function getMeta(): Promise<Record<string, string>> {
  const rows = await query<{ key: string; value: string }>('SELECT key, value FROM meta');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** The demo's "today": the last day of real M5 sales. */
export async function asOfDate(): Promise<string> {
  return isoDate((await getMeta()).as_of_date ?? '2016-05-22');
}

export interface StoreRow { storeId: string; name: string; m5StoreId: string; city: string }

export async function listStores(): Promise<StoreRow[]> {
  const rows = await query<any>('SELECT store_id, name, m5_store_id, weather_city FROM stores ORDER BY store_id');
  return rows.map((r) => ({ storeId: r.store_id, name: r.name, m5StoreId: r.m5_store_id, city: r.weather_city }));
}

/* ------------------------------ stock-outs ------------------------------ */

export interface StockoutLine {
  skuId: string;
  name: string;
  storeId: string;
  storeName: string;
  abc: string;
  onHand: number;
  coverDays: number;
  /** days from today until forecast zero (1..28) */
  stockoutDay: number;
  leadTimeDays: number;
  revenueAtRiskUsd: number;
  orderQty: number;
  action: 'ORDER' | 'TRANSFER' | null;
  actionQty: number | null;
  orderByDate: string | null;
  fromStoreId: string | null;
}

/** SKU × store lines the forecast says reach zero within `withinDays`, biggest revenue at risk first. */
export async function stockoutLines(withinDays = 7): Promise<StockoutLine[]> {
  const rows = await query<any>(
    `SELECT p.sku_id, s.name, p.store_id, st.name AS store_name, p.abc, i.on_hand, p.cover_days, p.stockout_day, i.lead_time_days,
            p.revenue_at_risk_7d_usd, p.order_qty, r.action_type, r.qty AS rec_qty, r.order_by_date, r.from_store_id
       FROM policy p
       JOIN skus s ON s.sku_id = p.sku_id
       JOIN stores st ON st.store_id = p.store_id
       JOIN inventory_position i ON i.sku_id = p.sku_id AND i.store_id = p.store_id
       LEFT JOIN (SELECT DISTINCT ON (sku_id, store_id) sku_id, store_id, action_type, qty, order_by_date, from_store_id
                    FROM recommendations WHERE action_type IN ('ORDER','TRANSFER') ORDER BY sku_id, store_id, rank) r
              ON r.sku_id = p.sku_id AND r.store_id = p.store_id
      WHERE p.stockout_day BETWEEN 1 AND $1
      ORDER BY p.revenue_at_risk_7d_usd DESC, p.sku_id, p.store_id`,
    [withinDays],
  );
  return rows.map((r) => ({
    skuId: r.sku_id, name: r.name, storeId: r.store_id, storeName: r.store_name, abc: r.abc,
    onHand: Number(r.on_hand), coverDays: Number(r.cover_days), stockoutDay: Number(r.stockout_day), leadTimeDays: Number(r.lead_time_days),
    revenueAtRiskUsd: Number(r.revenue_at_risk_7d_usd), orderQty: Number(r.order_qty),
    action: r.action_type ?? null, actionQty: r.rec_qty === null || r.rec_qty === undefined ? null : Number(r.rec_qty),
    orderByDate: r.order_by_date ? isoDate(r.order_by_date) : null, fromStoreId: r.from_store_id ?? null,
  }));
}

/* ----------------------------- recommendations ----------------------------- */

function toAction(r: any): ActionRow {
  return {
    recId: r.rec_id, skuId: r.sku_id, name: r.name, storeId: r.store_id, storeName: r.store_name, type: r.action_type, qty: Number(r.qty),
    impactUsd: Number(r.impact_usd), impactKind: r.impact_kind, confidence: r.confidence,
    drivers: (JSON.parse(r.drivers_json) as { key: string; text: string }[]).map(({ key, text }) => ({ key, text })),
    facts: JSON.parse(r.facts_json) as Record<string, number | string>,
    fromStoreId: r.from_store_id ?? null, fromStoreName: r.from_store_name ?? null,
    orderByDate: r.order_by_date ? isoDate(r.order_by_date) : null,
    expectedStockoutDate: r.expected_stockout_date ? isoDate(r.expected_stockout_date) : null,
    arrivalDate: r.arrival_date ? isoDate(r.arrival_date) : null,
    rank: Number(r.rank),
  };
}

const ACTION_SQL = `SELECT r.*, s.name, st.name AS store_name, fs.name AS from_store_name
  FROM recommendations r
  JOIN skus s ON s.sku_id = r.sku_id
  JOIN stores st ON st.store_id = r.store_id
  LEFT JOIN stores fs ON fs.store_id = r.from_store_id`;

/** Ranked recommendations (rank 1 = biggest rupees at stake). */
export async function topActions(n: number, types?: ActionType[]): Promise<ActionRow[]> {
  const rows = types?.length
    ? await query<any>(`${ACTION_SQL} WHERE r.action_type = ANY($2) ORDER BY r.rank LIMIT $1`, [n, types])
    : await query<any>(`${ACTION_SQL} ORDER BY r.rank LIMIT $1`, [n]);
  return rows.map(toAction);
}

/** All recommendations for one SKU across the three stores, best rank first. */
export async function topActionsForSku(skuId: string): Promise<ActionRow[]> {
  return (await query<any>(`${ACTION_SQL} WHERE r.sku_id = $1 ORDER BY r.rank`, [skuId])).map(toAction);
}

/* --------------------------------- KPIs --------------------------------- */

export interface Kpis {
  seriesTotal: number;
  atRiskLines: number;
  revenueAtRiskUsd: number;
  overstockUsd: number;
  wape: number | null;
  wapeNaive: number | null;
  betterThanNaive: number | null;
}

export async function getKpis(): Promise<Kpis> {
  const [r] = await query<any>(
    `SELECT count(*) AS n,
            count(*) FILTER (WHERE stockout_day BETWEEN 1 AND 7) AS at_risk,
            coalesce(sum(revenue_at_risk_7d_usd) FILTER (WHERE stockout_day BETWEEN 1 AND 7), 0) AS rev,
            coalesce(sum(overstock_usd), 0) AS over
       FROM policy`,
  );
  const m = await query<any>(`SELECT model, value FROM backtest_metrics WHERE suite = 'forecast' AND scope = 'overall' AND metric = 'wape' AND model IN ('lightgbm','seasonal_naive')`);
  const w = Object.fromEntries(m.map((x) => [x.model, Number(x.value)]));
  const wape = w.lightgbm ?? null, wapeNaive = w.seasonal_naive ?? null;
  return {
    seriesTotal: Number(r.n), atRiskLines: Number(r.at_risk), revenueAtRiskUsd: Number(r.rev), overstockUsd: Number(r.over),
    wape, wapeNaive, betterThanNaive: wape !== null && wapeNaive ? 1 - wape / wapeNaive : null,
  };
}

/* --------------------------------- evals --------------------------------- */

export interface EvalRow {
  suite: string;
  metric: string;
  label: string;
  value: number;
  unit: string;
  target: number | null;
  passed: boolean;
  headline: boolean;
  detail: string;
  run_at: string;
}

export async function listEvals(): Promise<EvalRow[]> {
  const rows = await query<any>('SELECT * FROM eval_results ORDER BY id');
  return rows.map((r) => ({ ...r, value: Number(r.value), target: r.target === null ? null : Number(r.target), run_at: String(r.run_at) }));
}
