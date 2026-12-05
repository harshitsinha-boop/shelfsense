/**
 * Inventory policy per SKU x dark store. A line-by-line port of pipeline/policy.py `compute()`;
 * tests/parity.test.ts checks both give the same numbers on the saved tables.
 *
 *   DLT  = sum f[1..LT]                      SS  = z * sigma * sqrt(LT)            ROP = DLT + SS
 *   S    = sum f[1..LT+R] + z*sigma*sqrt(LT+R)   (order-up-to; R = 7 day review period)
 *   IP   = on_hand + on_order                cover = on_hand / mean(f[1..14])
 *   risk7 = P(7-day demand > on_hand + arrivals in 7 days),  demand ~ Normal(sum f[1..7], sigma*sqrt(7))
 *   need = IP <= ROP + sum f[1..R]  and  S - IP >= half a pack;   qty = max(MOQ, ceil((S-IP)/pack)*pack)
 */
import { ndtr, normalLoss } from './stats';

export const HORIZON = 28;
export const R_DAYS = 7;

export interface SeriesInput {
  /** daily forecast, units, length 28 (index 0 = tomorrow) */
  f: number[];
  sigma: number;
  /** supplier lead time, days */
  lt: number;
  /** service-level z for this item */
  z: number;
  onHand: number;
  onOrder: number;
  /** days until the open order arrives (0 = none) */
  eta: number;
  /** selling price and unit cost, same currency */
  price: number;
  cost: number;
  pack: number;
  moq: number;
}

export interface PolicyOut {
  dlt: number;
  safetyStock: number;
  rop: number;
  orderUpTo: number;
  invPosition: number;
  coverDays: number;
  stockoutRisk7d: number;
  shortUnits7d: number;
  revenueAtRisk7d: number;
  /** first day (1..28) stock hits zero with no new order; 0 = not within 28 days */
  stockoutDay: number;
  needsOrder: boolean;
  orderQtyRaw: number;
  orderQty: number;
  orderCost: number;
  /** latest sensible order day (0 = today); -1 if no order needed */
  orderByDay: number;
  /** days the shelf would be empty even if ordered today */
  lateDays: number;
  overstockUnits: number;
  overstockValue: number;
}

export function cumsum(f: number[]): number[] {
  const out: number[] = new Array(f.length);
  let s = 0;
  for (let i = 0; i < f.length; i++) out[i] = s += f[i];
  return out;
}

export function computeSeries(x: SeriesInput): PolicyOut {
  const cum = cumsum(x.f);
  const lt = Math.max(1, Math.min(HORIZON - R_DAYS, Math.round(x.lt)));
  const dlt = cum[lt - 1];
  const ss = x.z * x.sigma * Math.sqrt(lt);
  const rop = dlt + ss;
  const H = lt + R_DAYS;
  const sUp = cum[H - 1] + x.z * x.sigma * Math.sqrt(H);
  const ip = x.onHand + x.onOrder;
  const muR = cum[R_DAYS - 1];
  let mean14 = 0;
  for (let i = 0; i < 14; i++) mean14 += x.f[i] / 14;
  const cover = x.onHand / Math.max(mean14, 0.01);
  const mu7 = cum[6];
  const sd7 = Math.max(x.sigma * Math.sqrt(7), 1e-6);
  const arr7 = x.onOrder > 0 && x.eta <= 7 ? x.onOrder : 0;
  const zz = (x.onHand + arr7 - mu7) / sd7;
  const risk7 = 1 - ndtr(zz);
  const short7 = sd7 * normalLoss(zz);
  let stockoutDay = 0;
  for (let t = 1; t <= HORIZON; t++) {
    const arrived = x.onOrder > 0 && x.eta <= t ? x.onOrder : 0;
    if (x.onHand + arrived - cum[t - 1] <= 0) {
      stockoutDay = t;
      break;
    }
  }
  const qRaw = Math.max(0, sUp - ip);
  const need = ip <= rop + muR && qRaw >= 0.5 * x.pack;
  const qty = need ? Math.max(x.moq, Math.ceil(qRaw / x.pack) * x.pack) : 0;
  let tRop = HORIZON;
  for (let t = 0; t <= HORIZON; t++) {
    const used = t === 0 ? 0 : cum[t - 1];
    if (ip - used <= rop) {
      tRop = t;
      break;
    }
  }
  const latest = stockoutDay > 0 ? Math.max(0, stockoutDay - lt - 1) : HORIZON;
  const orderByDay = need ? Math.min(tRop, latest) : -1;
  const lateDays = need && stockoutDay > 0 ? Math.max(0, lt - stockoutDay + 1) : 0;
  const over = Math.max(0, ip - cum[HORIZON - 1] - ss);
  return {
    dlt, safetyStock: ss, rop, orderUpTo: sUp, invPosition: ip, coverDays: cover, stockoutRisk7d: risk7, shortUnits7d: short7,
    revenueAtRisk7d: short7 * x.price, stockoutDay, needsOrder: need, orderQtyRaw: qRaw, orderQty: qty, orderCost: qty * x.cost,
    orderByDay, lateDays, overstockUnits: over, overstockValue: over * x.cost,
  };
}

export function computeAll(xs: SeriesInput[]): PolicyOut[] {
  return xs.map(computeSeries);
}
