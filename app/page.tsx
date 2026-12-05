import { getRate, describeRate } from '@/lib/integrations/fx';
import { asOfDate, getKpis, listEvals, listStores, topActions } from '@/lib/queries';
import { getHeatmap } from '@/lib/sku';
import { HomeClient } from './HomeClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [kpis, protect, markdown, cells, stores, evals, fx, asOf] = await Promise.all([
    getKpis().catch(() => null),
    topActions(40, ['ORDER', 'TRANSFER', 'PAUSE_PROMO']).catch(() => []),
    topActions(20, ['MARKDOWN']).catch(() => []),
    getHeatmap().catch(() => []),
    listStores().catch(() => []),
    listEvals().catch(() => []),
    getRate('USD', 'INR'),
    asOfDate().catch(() => '2016-05-22'),
  ]);
  return (
    <HomeClient kpis={kpis} protect={protect} markdown={markdown} cells={cells} stores={stores.map((s) => ({ storeId: s.storeId, name: s.name }))}
      headline={evals.filter((e) => e.headline)} usdToInr={fx.rate} fxNote={describeRate('USD', 'INR', fx)} asOf={asOf} />
  );
}
