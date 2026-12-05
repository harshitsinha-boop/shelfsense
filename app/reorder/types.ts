import type { PoItem } from '@/lib/planning/types';

/** An optimiser item plus the labels the Reorder desk shows. Money in USD (the page converts at the day's rate). */
export interface ReorderLine extends PoItem {
  name: string;
  storeName: string;
  leadTime: number;
  moq: number;
}

export interface SupplierInfo { supplierId: string; name: string; leadTimeDays: number; truckCapacityUnits: number }
export interface CurvePoint { budgetUsd: number; protectedUsd: number; greedyUsd: number }

export interface SolveRequest { id: number; items: PoItem[]; budget: number; caps: Record<string, number> }
export interface SolveReply {
  id: number;
  qty: Record<string, number>;
  revenueProtected: number;
  spend: number;
  floorBreaches: number;
  ms: number;
  greedy: { revenueProtected: number; spend: number; qty: Record<string, number> };
}
