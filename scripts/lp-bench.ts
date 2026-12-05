import './_env';
import { closeDb, query } from '../lib/db';
import { loadSeries, loadSuppliers } from '../lib/planning/load';
import { computeAll } from '../lib/planning/policy';
import { makeItems, solvePO, greedyPlan, objectiveValue } from '../lib/planning/optimiser';

const series = await loadSeries(); const sup = await loadSuppliers();
const pol = computeAll(series.map((s) => ({ f: s.f, sigma: s.sigma, lt: s.lt, z: s.z, onHand: s.onHand, onOrder: s.onOrder, eta: s.eta, price: s.price, cost: s.cost, pack: s.pack, moq: s.moq })));
const items = makeItems(series, pol);
const caps = Object.fromEntries(sup.map((s) => [s.supplierId, s.truckCapacityUnits]));
const ref = await query<any>('SELECT * FROM po_summary ORDER BY budget_inr');
console.log('items', items.length, 'ref levels', ref.length);
for (const r of ref) {
  const sol = solvePO(items, Number(r.budget_usd), caps);
  const g = greedyPlan(items, Number(r.budget_usd), caps);
  const obj = objectiveValue(items, sol.qty); const gap = (obj / Number(r.objective_usd) - 1) * 100;
  console.log(`₹${r.budget_inr}: objective js ${obj.toFixed(0)} vs pulp ${Number(r.objective_usd).toFixed(0)} (${gap.toFixed(2)}%); revenue js ${sol.revenueProtected.toFixed(0)} pulp ${Number(r.revenue_protected_usd).toFixed(0)} spend ${sol.spend.toFixed(0)}/${Number(r.budget_usd).toFixed(0)} breaches ${sol.floorBreaches}/${r.floor_breaches} ${sol.ms.toFixed(0)}ms | greedy ${g.revenueProtected.toFixed(0)}`);
}
await closeDb();
