import { getRate, describeRate } from '@/lib/integrations/fx';
import { emailLive } from '@/lib/integrations/env';
import { query } from '@/lib/db';
import { loadSeries, loadSuppliers } from '@/lib/planning/load';
import { computeAll } from '@/lib/planning/policy';
import { makeItems } from '@/lib/planning/optimiser';
import { itemId } from '@/lib/planning/types';
import { asOfDate, listStores } from '@/lib/queries';
import { ReorderClient } from './ReorderClient';
import type { CurvePoint, ReorderLine } from './types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reorder desk' };

export default async function ReorderPage() {
  const [series, suppliers, stores, curveRows, fx, asOf] = await Promise.all([
    loadSeries(), loadSuppliers(), listStores(),
    query<any>('SELECT budget_usd, revenue_protected_usd, greedy_revenue_usd FROM po_curve ORDER BY budget_usd'),
    getRate('USD', 'INR'), asOfDate(),
  ]);
  const pol = computeAll(series.map((s) => ({ f: s.f, sigma: s.sigma, lt: s.lt, z: s.z, onHand: s.onHand, onOrder: s.onOrder, eta: s.eta, price: s.price, cost: s.cost, pack: s.pack, moq: s.moq })));
  const items = makeItems(series, pol);
  const byId = new Map(series.map((s) => [itemId(s.skuId, s.storeId), s]));
  const storeName = new Map(stores.map((s) => [s.storeId, s.name]));
  const lines: ReorderLine[] = items.map((it) => {
    const s = byId.get(it.id)!;
    return { ...it, name: s.name, storeName: storeName.get(s.storeId) ?? s.storeId, leadTime: s.lt, moq: s.moq };
  });
  const curve: CurvePoint[] = curveRows.map((r) => ({ budgetUsd: Number(r.budget_usd), protectedUsd: Number(r.revenue_protected_usd), greedyUsd: Number(r.greedy_revenue_usd) }));
  return <ReorderClient lines={lines} suppliers={suppliers} curve={curve} usdToInr={fx.rate} fxNote={describeRate('USD', 'INR', fx)} asOf={asOf} liveEmail={emailLive()} />;
}
