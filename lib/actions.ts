/** Pure helpers shared by server and client code (no database imports, so safe to bundle in the browser). */
import { inr } from './format';

/* ------------------------------- dates ------------------------------- */

export const isoDate = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Tue 24 May" */
export const fmtDay = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export type ActionType = 'ORDER' | 'TRANSFER' | 'PAUSE_PROMO' | 'MARKDOWN';

export interface ActionRow {
  recId: string;
  skuId: string;
  name: string;
  storeId: string;
  storeName: string;
  type: ActionType;
  qty: number;
  impactUsd: number;
  impactKind: string;
  confidence: 'low' | 'medium' | 'high';
  drivers: { key: string; text: string }[];
  /** the structured facts the planner used (cover days, lead time, forecast units, ...); the AI may only phrase these */
  facts: Record<string, number | string>;
  fromStoreId: string | null;
  fromStoreName: string | null;
  orderByDate: string | null;
  expectedStockoutDate: string | null;
  arrivalDate: string | null;
  rank: number;
}

/** One plain-English line per action, in ₹ (usdToInr = the day's FX rate). Built from structured facts only. */
const num = (n: number): string => n.toLocaleString('en-IN');

export function actionSentence(a: ActionRow, usdToInr: number): string {
  const worth = `${a.impactKind} ${inr(a.impactUsd * usdToInr)}`;
  switch (a.type) {
    case 'ORDER':
      return `Order ${num(a.qty)} × ${a.name} for ${a.storeName}${a.orderByDate ? ` by ${fmtDay(a.orderByDate)}` : ''} (${worth})`;
    case 'TRANSFER':
      return `Move ${num(a.qty)} × ${a.name} from ${a.fromStoreName ?? 'another store'} to ${a.storeName} (${worth})`;
    case 'PAUSE_PROMO':
      return `Pause the promo on ${a.name} at ${a.storeName}: it would sell out early (${worth})`;
    case 'MARKDOWN':
      return `Mark down ${num(a.qty)} surplus × ${a.name} at ${a.storeName} (${worth})`;
  }
}

