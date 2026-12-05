/**
 * Facts and template wording for a scenario (pure; used by the page, the narrative route and the tests).
 * The AI only phrases these lines. It never computes a number, and every number it writes is checked against them (lib/tasks.ts).
 */
import { addDays, fmtDay } from './actions';
import { inr, pct } from './format';
import type { ScenarioParams, ScenarioSummary } from './planning/scenario';

export interface PlanBrief { spendUsd: number; protectedUsd: number; orderedLines: number; floorBreaches: number }
export interface ScenarioCtx { asOf: string; usdToInr: number; storeName: (storeId: string) => string }

const num = (x: number): string => x.toLocaleString('en-IN');

export const dayLabel = (ctx: Pick<ScenarioCtx, 'asOf'>, day: number): string => (day <= 0 ? 'not within 28 days' : `day ${day} (${fmtDay(addDays(ctx.asOf, day))})`);

/** The levers in plain words, e.g. "30% promo on Protein Bar and the typical Diwali lift, 7 days from day 4". */
export function describeScenario(p: ScenarioParams, ctx: Pick<ScenarioCtx, 'asOf'>): string {
  const parts: string[] = [];
  if (p.promoPct > 0 && p.line) parts.push(`${p.promoPct}% promo on ${p.line}`);
  if (p.festivalLift && p.festival) parts.push(`the typical ${p.festival} lift`);
  if (p.heatC > 0) parts.push(`a heatwave of +${p.heatC} °C`);
  const window = parts.length ? ` for ${p.windowDays} days from day ${p.startDay} (${fmtDay(addDays(ctx.asOf, p.startDay))})` : '';
  const supply: string[] = [];
  if (p.ltDelta !== 0) supply.push(`supplier lead times ${p.ltDelta > 0 ? '+' : ''}${p.ltDelta} days`);
  if (p.service !== null) supply.push(`service level ${pct(p.service)} on every line`);
  const all = [parts.join(', ') + window, supply.join(', ')].filter((x) => x.trim());
  return all.length ? all.join('; ') : 'no change to demand or supply';
}

/** Every fact the scenario write-up may use. Money is already in rupees; days carry their dates. */
export function scenarioFacts(p: ScenarioParams, sum: ScenarioSummary, plan: PlanBrief, ctx: ScenarioCtx): string[] {
  const fx = ctx.usdToInr;
  const lines = [
    `Scenario: ${describeScenario(p, ctx)}`,
    `Lines running out within 7 days: ${sum.atRiskBase} today, ${sum.atRiskScen} in this scenario, out of ${sum.lines} SKU × store lines (${sum.newlyShort} newly short)`,
    `Lines that run out before an order placed today could arrive: ${sum.lateBase} today, ${sum.lateScen} in this scenario`,
    `Revenue at risk in 7 days: ${inr(sum.riskBaseUsd * fx)} today, ${inr(sum.riskScenUsd * fx)} in this scenario`,
    `Policy order: ${num(sum.unitsBase)} units across ${sum.orderLinesBase} lines costing ${inr(sum.costBaseUsd * fx)} today; ${num(sum.unitsScen)} units across ${sum.orderLinesScen} lines costing ${inr(sum.costScenUsd * fx)} in this scenario`,
    `Weekly budget ${inr(p.budgetInr)}: the optimised plan spends ${inr(plan.spendUsd * fx)} on ${plan.orderedLines} lines and protects ${inr(plan.protectedUsd * fx)} of revenue, leaving ${plan.floorBreaches} top-seller (A class) lines short`,
  ];
  sum.movers.slice(0, 3).forEach((m, i) => {
    const by = m.orderByDay < 0 ? 'no order needed' : m.orderByDay === 0 ? 'order today' : `order by ${fmtDay(addDays(ctx.asOf, m.orderByDay))}`;
    lines.push(`Biggest mover ${i + 1}: ${m.name} at ${ctx.storeName(m.storeId)} runs out on ${dayLabel(ctx, m.scenStockoutDay)}; baseline ${dayLabel(ctx, m.baseStockoutDay)}. Policy order ${m.scenQty} units, baseline ${m.baseQty}. ${by}`);
  });
  return lines;
}

export interface ScenarioNarrative { headline: string; why: string; next_step: string }

/** Plain wording from the same numbers. Labelled "Template wording" in the UI, never presented as AI. */
export function templateScenario(p: ScenarioParams, sum: ScenarioSummary, plan: PlanBrief, ctx: ScenarioCtx): ScenarioNarrative {
  const fx = ctx.usdToInr;
  const top = sum.movers[0];
  if (!top) return { headline: 'This scenario does not change the plan.', why: `No line runs out sooner or needs a bigger order than the baseline. ${sum.atRiskBase} of ${sum.lines} lines already run out within 7 days.`, next_step: 'Move a lever, or pick one of the named scenarios above.' };
  const sooner = top.scenStockoutDay > 0 && (top.baseStockoutDay === 0 || top.scenStockoutDay < top.baseStockoutDay);
  const headline = sooner
    ? `${top.name} at ${ctx.storeName(top.storeId)} would run out on ${dayLabel(ctx, top.scenStockoutDay)}, ${top.baseStockoutDay > 0 ? `instead of ${dayLabel(ctx, top.baseStockoutDay)}` : 'which the baseline does not expect'}.`
    : `${top.name} at ${ctx.storeName(top.storeId)} needs a bigger order in this scenario: ${top.scenQty} units, up from ${top.baseQty}.`;
  const why = `${sum.atRiskScen} lines would run out within 7 days, against ${sum.atRiskBase} today, putting ${inr(sum.riskScenUsd * fx)} of revenue at risk (${inr(sum.riskBaseUsd * fx)} today). The policy order grows from ${num(sum.unitsBase)} to ${num(sum.unitsScen)} units, ${inr(sum.costBaseUsd * fx)} to ${inr(sum.costScenUsd * fx)}.`;
  const by = top.orderByDay < 0 ? '' : top.orderByDay === 0 ? ' today' : ` by ${fmtDay(addDays(ctx.asOf, top.orderByDay))}`;
  const budget = ` At your ${inr(p.budgetInr)} budget the plan protects ${inr(plan.protectedUsd * fx)} and leaves ${plan.floorBreaches} top-seller lines short.`;
  return { headline, why: why + budget, next_step: `Order ${top.scenQty} units of ${top.name} for ${ctx.storeName(top.storeId)}${by}, then review the rest in the Reorder desk.` };
}
