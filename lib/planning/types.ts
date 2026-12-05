import type { PolicyOut } from './policy';

/** One SKU x dark store series with everything the planner needs. Money in USD (convert at the edge). */
export interface Series {
  skuId: string;
  storeId: string;
  name: string;
  line: string;          // product line, e.g. "Protein Bar"
  category: string;
  deptId: string;
  abc: 'A' | 'B' | 'C';
  xyz: 'X' | 'Y' | 'Z';
  classLabel: string;
  f: number[];           // live forecast, 28 days
  lo: number[];
  hi: number[];
  sigma: number;
  z: number;
  lt: number;
  pack: number;
  moq: number;
  cost: number;
  price: number;
  supplierId: string;
  onHand: number;
  onOrder: number;
  eta: number;
}

export interface Supplier { supplierId: string; name: string; leadTimeDays: number; truckCapacityUnits: number }

export interface PoItem {
  id: string;
  skuId: string;
  storeId: string;
  supplierId: string;
  abc: 'A' | 'B' | 'C';
  pack: number;
  moqPacks: number;
  kmax: number;
  cost: number;
  price: number;
  u1: number;
  u2: number;
  slope1: number;
  slope2: number;
  revenueAtRisk: number;
  orderQty: number;
}

export interface PoSolution {
  status: string;
  qty: Record<string, number>;      // item id -> units
  revenueProtected: number;
  spend: number;
  floorBreaches: number;
  supplierUnits: Record<string, number>;
  ms: number;
}

export type { PolicyOut };
export const itemId = (skuId: string, storeId: string) => `${skuId}|${storeId}`;
