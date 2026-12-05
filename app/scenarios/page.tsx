import { getRate, describeRate } from '@/lib/integrations/fx';
import { loadScenarioData, loadSeries, loadSuppliers } from '@/lib/planning/load';
import { asOfDate, listStores } from '@/lib/queries';
import { ScenarioClient } from './ScenarioClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Scenario planner' };

export default async function ScenariosPage() {
  const [series, suppliers, data, stores, fx, asOf] = await Promise.all([loadSeries(), loadSuppliers(), loadScenarioData(), listStores(), getRate('USD', 'INR'), asOfDate()]);
  const lines = new Map<string, { line: string; category: string; n: number }>();
  const dept = new Map<string, string>();
  for (const s of series) {
    dept.set(s.deptId, s.category);
    const e = lines.get(s.line) ?? { line: s.line, category: s.category, n: 0 };
    e.n++; lines.set(s.line, e);
  }
  // The browser needs the forecast and supply terms, not the 80% bands.
  const slim = series.map((s) => ({ ...s, lo: [], hi: [] }));
  return (
    <ScenarioClient
      series={slim}
      suppliers={suppliers}
      data={{ weather: data.weather, uplift: data.uplift, festivalType: data.festivalType }}
      festivals={data.festivals}
      lines={[...lines.values()].sort((a, b) => a.line.localeCompare(b.line))}
      deptLabels={Object.fromEntries(dept)}
      storeNames={Object.fromEntries(stores.map((s) => [s.storeId, s.name]))}
      usdToInr={fx.rate}
      fxNote={describeRate('USD', 'INR', fx)}
      asOf={asOf}
    />
  );
}
