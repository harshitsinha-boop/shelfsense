import { getRate, describeRate } from '@/lib/integrations/fx';
import { asOfDate, getKpis, listEvals, topActions } from '@/lib/queries';
import { HomeClient } from './HomeClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [kpis, actions, evals, fx, asOf] = await Promise.all([
    getKpis().catch(() => null),
    topActions(12).catch(() => []),
    listEvals().catch(() => []),
    getRate('USD', 'INR'),
    asOfDate().catch(() => '2016-05-22'),
  ]);
  return <HomeClient kpis={kpis} actions={actions} headline={evals.filter((e) => e.headline)} usdToInr={fx.rate} fxNote={describeRate('USD', 'INR', fx)} asOf={asOf} />;
}
