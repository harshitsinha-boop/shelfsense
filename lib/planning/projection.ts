/** Day-by-day stock projection and cover status. Pure functions, shared by the SKU page, the scenario planner and the tests. */

export interface Arrival { day: number; qty: number }

/**
 * End-of-day stock for days 1..f.length. Stock can't go below zero (unmet demand is lost, not backordered),
 * and an arrival on day d is on the shelf for day d's sales, matching lib/planning/policy.ts and pipeline/policy.py.
 */
export function projectStock(onHand: number, f: number[], arrivals: Arrival[] = []): number[] {
  const inbound = new Map<number, number>();
  for (const a of arrivals) inbound.set(a.day, (inbound.get(a.day) ?? 0) + a.qty);
  const out: number[] = [];
  let stock = onHand;
  for (let d = 1; d <= f.length; d++) {
    stock = Math.max(0, stock + (inbound.get(d) ?? 0) - f[d - 1]);
    out.push(stock);
  }
  return out;
}

/** First day (1-based) the projection reaches zero, or 0 if it never does. */
export const firstZeroDay = (stock: number[]): number => stock.findIndex((s) => s <= 1e-9) + 1;

export type CoverStatus = 'red' | 'amber' | 'green' | 'over';

/**
 * Heat-map class for days of cover against the supplier lead time (R = 7 day review cycle):
 *  red   cover < lead time          runs out before a new order could arrive
 *  amber cover < lead time + 7      must be ordered in this week's cycle
 *  green enough cover               nothing to do yet
 *  over  cover > 45 days            cash sitting on the shelf
 */
export function coverStatus(coverDays: number, leadTimeDays: number): CoverStatus {
  if (coverDays < leadTimeDays) return 'red';
  if (coverDays < leadTimeDays + 7) return 'amber';
  if (coverDays > 45) return 'over';
  return 'green';
}

export const STATUS_LABEL: Record<CoverStatus, string> = {
  red: 'Runs out before a new order could arrive',
  amber: 'Needs ordering in this week’s cycle',
  green: 'Covered',
  over: 'Over 45 days of cover (overstock)',
};
