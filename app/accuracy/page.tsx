import { CCard, CCardBody, CCardHeader, CCol, CRow } from '@coreui/react';
import { Explain } from '@/components/ExplainTooltip';
import { KpiCard } from '@/components/KpiCard';
import { MODELS, MODEL_LABEL, ablation, getMetrics, keysOf, pick, type MetricRow } from '@/lib/accuracy';
import { pct } from '@/lib/format';
import { listStores } from '@/lib/queries';
import { AccuracyChart } from './AccuracyChart';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Accuracy' };

const usd = (x: number | null) => (x === null ? '–' : '$' + Math.round(x).toLocaleString('en-US'));
const f2 = (x: number | null) => (x === null ? '–' : x.toFixed(3));
const signed = (x: number | null) => (x === null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`);

function WapeTable({ rows, scope, labels, title }: { rows: MetricRow[]; scope: 'category' | 'store' | 'class'; labels?: Record<string, string>; title: string }) {
  const keys = keysOf(rows, scope);
  return (
    <CCard className="h-100"><CCardHeader><strong>{title}</strong> <span className="small text-body-secondary">WAPE, lower is better</span></CCardHeader>
      <CCardBody className="p-0"><div className="table-responsive"><table className="table table-sm align-middle mb-0">
        <thead><tr><th></th>{MODELS.map((m) => <th key={m} className="text-end small">{m === 'lightgbm' ? 'ShelfSense' : m === 'ma28' ? '28-day avg' : 'Naive'}</th>)}<th className="text-end small">Better than naive</th></tr></thead>
        <tbody>{keys.map((k) => {
          const v = Object.fromEntries(MODELS.map((m) => [m, pick(rows, { scope, key: k, model: m, metric: 'wape' })]));
          const better = v.lightgbm !== null && v.seasonal_naive ? 1 - (v.lightgbm as number) / (v.seasonal_naive as number) : null;
          const best = Math.min(...MODELS.map((m) => v[m] ?? Infinity));
          return (
            <tr key={k}><th scope="row" className="fw-normal">{labels?.[k] ?? (scope === 'class' ? `Class ${k}` : k)}</th>
              {MODELS.map((m) => <td key={m} className={`text-end ${v[m] === best ? 'fw-semibold text-success' : ''}`}>{f2(v[m])}</td>)}
              <td className="text-end">{better === null ? '–' : pct(better)}</td></tr>
          );
        })}</tbody>
      </table></div></CCardBody></CCard>
  );
}

export default async function AccuracyPage() {
  const [rows, stores] = await Promise.all([getMetrics(), listStores()]);
  const storeLabel = Object.fromEntries(stores.map((s) => [s.storeId, s.name]));
  const w = (m: string) => pick(rows, { scope: 'overall', key: 'all', model: m, metric: 'wape' });
  const better = w('lightgbm') !== null && w('seasonal_naive') ? 1 - (w('lightgbm') as number) / (w('seasonal_naive') as number) : null;
  const wk = (m: string) => pick(rows, { scope: 'overall', key: 'all', model: m, metric: 'wape7' });
  const weekBetter = wk('lightgbm') !== null && wk('seasonal_naive') ? 1 - (wk('lightgbm') as number) / (wk('seasonal_naive') as number) : null;
  const cov = pick(rows, { scope: 'overall', key: 'all', model: 'lightgbm', metric: 'coverage80' });
  const abl = ablation(rows);
  const inv = (m: string, metric: string) => pick(rows, { suite: 'inventory', scope: 'overall', key: 'all', model: m, metric });
  const cats = keysOf(rows, 'category');
  const chart = { labels: cats, series: MODELS.map((m) => ({ model: m, label: MODEL_LABEL[m], values: cats.map((c) => pick(rows, { scope: 'category', key: c, model: m, metric: 'wape' }) ?? 0) })) };
  const overallAbl = abl.find((a) => a.scope === 'overall');

  return (
    <>
      <h1 className="h3 mb-1">Accuracy</h1>
      <p className="text-body-secondary mb-3">How good the forecast is, measured on the 28 days before today that the model never saw (25 April to 22 May 2016). The model trains on everything earlier, then forecasts those 28 days blind, and we compare with what actually sold.</p>

      <CRow className="g-3 mb-3">
        <CCol sm={6} xl={3}><KpiCard label="Forecast error (WAPE)" term="wape" value={w('lightgbm')?.toFixed(2) ?? '–'} sub={`naive guess ${w('seasonal_naive')?.toFixed(2) ?? '–'}, 28-day average ${w('ma28')?.toFixed(2) ?? '–'}`} /></CCol>
        <CCol sm={6} xl={3}><KpiCard label="Better than naive" tone="success" value={better === null ? '–' : pct(better)} sub="lower error than “same day last week”" /></CCol>
        <CCol sm={6} xl={3}><KpiCard label="80% range holds" term="coverage" tone="info" value={cov === null ? '–' : pct(cov)} sub="of real days landed inside the range (target 80%)" /></CCol>
        <CCol sm={6} xl={3}><KpiCard label="Leans" term="bias" tone="warning" value={signed(pick(rows, { scope: 'overall', key: 'all', model: 'lightgbm', metric: 'bias' }))} sub="negative = slightly under-forecasts" /></CCol>
      </CRow>

      <CRow className="g-3 mb-3">
        <CCol lg={7}>
          <CCard className="h-100"><CCardHeader><strong>Error by category</strong> <span className="small text-body-secondary">WAPE, lower is better</span></CCardHeader>
            <CCardBody><AccuracyChart labels={chart.labels} series={chart.series} /></CCardBody></CCard>
        </CCol>
        <CCol lg={5}>
          <CCard className="h-100"><CCardHeader><strong>All models, all 750 series</strong></CCardHeader>
            <CCardBody className="p-0"><div className="table-responsive"><table className="table table-sm align-middle mb-0">
              <thead><tr><th>Model</th><th className="text-end"><Explain term="wape">WAPE</Explain></th><th className="text-end">Week total</th><th className="text-end"><Explain term="bias">Bias</Explain></th><th className="text-end"><Explain term="rmsse">RMSSE</Explain></th></tr></thead>
              <tbody>{(['lightgbm', 'lightgbm_no_weather', 'ma28', 'seasonal_naive'] as const).map((m) => (
                <tr key={m}><th scope="row" className="fw-normal small">{MODEL_LABEL[m]}</th>
                  <td className="text-end">{f2(w(m))}</td>
                  <td className="text-end">{f2(pick(rows, { scope: 'overall', key: 'all', model: m, metric: 'wape7' }))}</td>
                  <td className="text-end">{signed(pick(rows, { scope: 'overall', key: 'all', model: m, metric: 'bias' }))}</td>
                  <td className="text-end">{f2(pick(rows, { scope: 'overall', key: 'all', model: m, metric: 'rmsse' }))}</td></tr>
              ))}</tbody>
            </table></div>
            <p className="small text-body-secondary m-3 mb-2">“Week total” is the same error measured on 7-day totals per series, which is what a weekly reorder actually uses. Single days are noisy for every method; on weekly totals ShelfSense is {weekBetter === null ? '–' : pct(weekBetter)} better than the naive guess ({f2(wk('lightgbm'))} against {f2(wk('seasonal_naive'))}), a smaller gap than day by day because noise averages out for everyone.</p></CCardBody></CCard>
        </CCol>
      </CRow>

      <CRow className="g-3 mb-3">
        <CCol lg={6}><WapeTable rows={rows} scope="store" labels={storeLabel} title="By dark store" /></CCol>
        <CCol lg={6}><WapeTable rows={rows} scope="class" title="By ABC class" /></CCol>
      </CRow>

      <CRow className="g-3 mb-3">
        <CCol lg={6}>
          <CCard className="h-100"><CCardHeader><strong><Explain term="weather ablation">Does weather help?</Explain></strong></CCardHeader>
            <CCardBody>
              <p>{overallAbl ? (Math.abs(overallAbl.gain) < 0.005
                ? `Not measurably. With weather inputs the error is ${f2(overallAbl.withWeather)}, without them ${f2(overallAbl.without)}: a difference of ${Math.abs(overallAbl.gain).toFixed(4)}, far inside the noise.`
                : `With weather the error is ${f2(overallAbl.withWeather)}, without ${f2(overallAbl.without)}.`) : 'Not available.'}</p>
              <p className="small text-body-secondary">That is an honest result, not a bug: for everyday grocery and household lines in three mild-weather cities, recent sales and the calendar already carry the signal. The scenario planner still lets you test a heatwave, using the small per-degree effect learned for each category, but you should not expect it to move much.</p>
              <table className="table table-sm mb-0"><thead><tr><th></th><th className="text-end">With weather</th><th className="text-end">Without</th><th className="text-end">Gain</th></tr></thead>
                <tbody>{abl.map((a) => <tr key={`${a.scope}|${a.key}`}><th scope="row" className="fw-normal">{a.scope === 'overall' ? 'All series' : a.key}</th><td className="text-end">{f2(a.withWeather)}</td><td className="text-end">{f2(a.without)}</td><td className="text-end">{a.gain >= 0 ? '+' : '−'}{Math.abs(a.gain).toFixed(4)}</td></tr>)}</tbody></table>
            </CCardBody></CCard>
        </CCol>
        <CCol lg={6}>
          <CCard className="h-100"><CCardHeader><strong>Does the policy beat “reorder last week’s sales”?</strong> <span className="small text-body-secondary">same 28 days, simulated stock</span></CCardHeader>
            <CCardBody className="p-0"><table className="table table-sm align-middle mb-0">
              <thead><tr><th></th><th className="text-end">ShelfSense policy</th><th className="text-end">Order last week’s sales</th></tr></thead>
              <tbody>
                <tr><th scope="row" className="fw-normal"><Explain term="fill rate">Fill rate</Explain></th><td className="text-end fw-semibold">{pct(inv('shelfsense', 'fill_rate') ?? 0, 1)}</td><td className="text-end">{pct(inv('last_week', 'fill_rate') ?? 0, 1)}</td></tr>
                <tr><th scope="row" className="fw-normal">Days a shelf was empty</th><td className="text-end fw-semibold">{pct(inv('shelfsense', 'stockout_rate') ?? 0, 1)}</td><td className="text-end">{pct(inv('last_week', 'stockout_rate') ?? 0, 1)}</td></tr>
                <tr><th scope="row" className="fw-normal">Average stock held (at cost)</th><td className="text-end fw-semibold">{usd(inv('shelfsense', 'avg_inventory_usd'))}</td><td className="text-end">{usd(inv('last_week', 'avg_inventory_usd'))}</td></tr>
                <tr><th scope="row" className="fw-normal">Sales lost to empty shelves</th><td className="text-end fw-semibold">{usd(inv('shelfsense', 'lost_revenue_usd'))}</td><td className="text-end">{usd(inv('last_week', 'lost_revenue_usd'))}</td></tr>
              </tbody></table>
              <p className="small text-body-secondary m-3">A seeded simulation on real sales: about 15% fewer lost sales with about a quarter less stock on the shelf. Stock levels, lead times and pack sizes are simulated, so read it as “the policy is sound”, not as a promise of what a real warehouse would see. Amounts are in US dollars, the unit the sales data is in.</p>
            </CCardBody></CCard>
        </CCol>
      </CRow>
      <p className="small text-body-secondary">Metrics are written by the offline pipeline into the <code>backtest_metrics</code> table and re-checked by <code>npm run eval</code>; nothing on this page is computed in a request.</p>
    </>
  );
}
