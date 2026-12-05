/// <reference lib="webworker" />
// Solves the purchase plan off the main thread so the slider never freezes. Same code the server tests check against PuLP.
import { greedyPlan, solvePO } from '@/lib/planning/optimiser';
import type { SolveReply, SolveRequest } from './types';

self.onmessage = (e: MessageEvent<SolveRequest>) => {
  const { id, items, budget, caps } = e.data;
  const sol = solvePO(items, budget, caps);
  const g = greedyPlan(items, budget, caps);
  const reply: SolveReply = {
    id, qty: sol.qty, revenueProtected: sol.revenueProtected, spend: sol.spend, floorBreaches: sol.floorBreaches, ms: sol.ms,
    greedy: { revenueProtected: g.revenueProtected, spend: g.spend, qty: g.qty },
  };
  (self as unknown as Worker).postMessage(reply);
};
