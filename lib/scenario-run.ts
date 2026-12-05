/** Server side of /scenarios: runs the shared scenario maths on the saved tables and returns the facts the write-up may use. */
import { getRate } from './integrations/fx';
import { asOfDate, listStores } from './queries';
import { loadScenarioData, loadSeries, loadSuppliers } from './planning/load';
import { makeItems, solvePO } from './planning/optimiser';
import { cleanParams, evaluateScenario, PRESETS, presetParams, type ScenarioParams, type ScenarioSummary } from './planning/scenario';
import { scenarioFacts, templateScenario, type PlanBrief, type ScenarioNarrative } from './scenario-facts';

const same = (a: ScenarioParams, b: ScenarioParams) => (Object.keys(a) as (keyof ScenarioParams)[]).every((k) => a[k] === b[k]);

/** The preset id when the request is exactly a named preset (so its saved answer may be used), else null. */
export function presetKey(p: ScenarioParams): string | null {
  return PRESETS.find((x) => { const q = presetParams(x.id); return q && same(q, p); })?.id ?? null;
}

export interface ScenarioRun { params: ScenarioParams; summary: ScenarioSummary; plan: PlanBrief; facts: string[]; template: ScenarioNarrative; preset: string | null }

/** The saved tables do not change between data loads, so keep them for 30 s: a slider drag fires many narrations. */
let cache: { at: number; value: Promise<[Awaited<ReturnType<typeof loadSeries>>, Awaited<ReturnType<typeof loadSuppliers>>, Awaited<ReturnType<typeof loadScenarioData>>, Awaited<ReturnType<typeof listStores>>, string]> } | null = null;
function savedTables() {
  if (!cache || Date.now() - cache.at > 30_000) {
    const value = Promise.all([loadSeries(), loadSuppliers(), loadScenarioData(), listStores(), asOfDate()]);
    value.catch(() => { cache = null; });
    cache = { at: Date.now(), value };
  }
  return cache.value;
}
/** Test hook: forget the cached tables (e.g. after loading different data). */
export const resetScenarioCache = () => { cache = null; };

export async function runScenario(raw: Partial<ScenarioParams>): Promise<ScenarioRun> {
  const params = cleanParams(raw);
  const [[series, suppliers, data, stores, asOf], fx] = await Promise.all([savedTables(), getRate('USD', 'INR')]);
  const { scen, summary } = evaluateScenario(series, params, data);
  const items = makeItems(series, scen);
  const sol = solvePO(items, params.budgetInr / fx.rate, Object.fromEntries(suppliers.map((s) => [s.supplierId, s.truckCapacityUnits])));
  const plan: PlanBrief = { spendUsd: sol.spend, protectedUsd: sol.revenueProtected, orderedLines: Object.values(sol.qty).filter((q) => q > 0).length, floorBreaches: sol.floorBreaches };
  const names = new Map(stores.map((s) => [s.storeId, s.name]));
  const ctx = { asOf, usdToInr: fx.rate, storeName: (id: string) => names.get(id) ?? id };
  return { params, summary, plan, facts: scenarioFacts(params, summary, plan, ctx), template: templateScenario(params, summary, plan, ctx), preset: presetKey(params) };
}
