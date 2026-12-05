'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CBadge, CButton, CCard, CCardBody, CCardHeader, CCol, CFormRange, CFormSelect, CFormSwitch, CRow } from '@coreui/react';
import { CChart } from '@coreui/react-chartjs';
import { addDays, fmtDay } from '@/lib/actions';
import { inr, pct } from '@/lib/format';
import { computeSeries } from '@/lib/planning/policy';
import { makeItems } from '@/lib/planning/plan';
import {
  LIMITS, NEUTRAL, PRESETS, baselineInput, demandCurves, evaluateScenario, isNeutral, presetParams, type ScenarioData, type ScenarioParams,
} from '@/lib/planning/scenario';
import type { Series, Supplier } from '@/lib/planning/types';
import { describeScenario } from '@/lib/scenario-facts';
import { AiDraftCard, type AiMetaInfo } from '@/components/AiDraftCard';
import { Explain } from '@/components/ExplainTooltip';
import { KpiCard } from '@/components/KpiCard';
import { useChartTheme } from '@/components/SkuCharts';
import type { SolveReply } from '../reorder/types';

const LAKH = 1e5;
interface Narr { headline?: string; why?: string; next_step?: string }
interface LineInfo { line: string; category: string; n: number }

const same = (a: ScenarioParams, b: ScenarioParams) => (Object.keys(a) as (keyof ScenarioParams)[]).every((k) => a[k] === b[k]);

function Field({ label, value, children, hint }: { label: React.ReactNode; value?: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="mb-3">
      <div className="d-flex justify-content-between align-items-baseline"><label className="form-label mb-1 fw-semibold small">{label}</label>{value !== undefined && <span className="small text-body-secondary">{value}</span>}</div>
      {children}
      {hint && <div className="form-text mt-0">{hint}</div>}
    </div>
  );
}

export function ScenarioClient({ series, suppliers, data, festivals, lines, deptLabels, storeNames, usdToInr, fxNote, asOf }: {
  series: Series[]; suppliers: Supplier[]; data: ScenarioData; festivals: string[]; lines: LineInfo[]; deptLabels: Record<string, string>;
  storeNames: Record<string, string>; usdToInr: number; fxNote: string; asOf: string;
}) {
  const t = useChartTheme();
  const [params, setParams] = useState<ScenarioParams>(() => presetParams('diwali-promo')!);
  const set = (patch: Partial<ScenarioParams>) => setParams((p) => ({ ...p, ...patch }));
  const caps = useMemo(() => Object.fromEntries(suppliers.map((s) => [s.supplierId, s.truckCapacityUnits])), [suppliers]);
  const maxBudget = 30 * LAKH;

  const base = useMemo(() => series.map((s) => computeSeries(baselineInput(s))), [series]);
  const { scen, summary } = useMemo(() => evaluateScenario(series, params, data, base), [series, params, data, base]);
  const curves = useMemo(() => demandCurves(series, params, data), [series, params, data]);
  const items = useMemo(() => makeItems(series, scen), [series, scen]);
  const neutral = isNeutral(params);
  const activePreset = PRESETS.find((p) => { const q = presetParams(p.id); return q && same(q, params); })?.id ?? null;

  // plan at the budget, solved off the main thread
  const [plan, setPlan] = useState<SolveReply | null>(null);
  const [ready, setReady] = useState(false);
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const w = new Worker(new URL('../reorder/po.worker.ts', import.meta.url));
    w.onmessage = (e: MessageEvent<SolveReply>) => { if (e.data.id === seq.current) setPlan(e.data); };
    worker.current = w; setReady(true);
    return () => { w.terminate(); worker.current = null; };
  }, []);
  useEffect(() => {
    if (!ready || !worker.current) return;
    const h = setTimeout(() => worker.current?.postMessage({ id: ++seq.current, items, budget: params.budgetInr / usdToInr, caps }), 150);
    return () => clearTimeout(h);
  }, [ready, items, params.budgetInr, usdToInr, caps]);
  const orderedLines = plan ? Object.values(plan.qty).filter((q) => q > 0).length : 0;

  // narration: the server re-runs the scenario itself and phrases the facts
  const [narr, setNarr] = useState<{ n?: Narr; meta?: AiMetaInfo; facts?: string[]; loading: boolean; error?: string }>({ loading: true });
  useEffect(() => {
    const ctl = new AbortController();
    setNarr((x) => ({ ...x, loading: true, error: undefined }));
    const h = setTimeout(() => {
      fetch('/api/scenario/narrative', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params }), signal: ctl.signal })
        .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not write this up'); return j; })
        .then((j) => setNarr({ n: j.narrative, meta: j.meta, facts: j.basedOn, loading: false }))
        .catch((e: Error) => { if (e.name !== 'AbortError') setNarr({ loading: false, error: e.message }); });
    }, 700);
    return () => { clearTimeout(h); ctl.abort(); };
  }, [params]);

  const fx = usdToInr;
  const days = Array.from({ length: 28 }, (_, i) => fmtDay(addDays(asOf, i + 1)).replace(/^\w+ /, ''));
  const chartData = {
    labels: days,
    datasets: [
      { label: 'Baseline forecast', data: curves.base.map((v) => Math.round(v)), borderColor: t.actual, backgroundColor: 'transparent', borderDash: [6, 4], pointRadius: 0, borderWidth: 2, tension: 0.2 },
      { label: 'This scenario', data: curves.scen.map((v) => Math.round(v)), borderColor: t.forecast, backgroundColor: 'transparent', pointRadius: 0, borderWidth: 3, tension: 0.2 },
    ],
  };
  const typeOfFestival = params.festival ? data.festivalType[params.festival] : undefined;
  const promoDept = lines.find((l) => l.line === params.line);
  const liftHint = typeOfFestival && promoDept
    ? `${typeOfFestival} events moved ${promoDept.category.toLowerCase()} by ${(() => { const d = Object.entries(deptLabels).find(([, c]) => c === promoDept.category)?.[0]; const v = d ? data.uplift[`${d}|${typeOfFestival}`] : undefined; return v === undefined ? 'n/a' : `${v >= 0 ? '+' : ''}${v}%`; })()} on a typical event day in the US data.`
    : 'Pick a festival to see the typical lift learned from similar events.';
  const worse = summary.atRiskScen > summary.atRiskBase;

  return (
    <>
      <h1 className="h3 mb-1">Scenario planner</h1>
      <p className="text-body-secondary mb-3">Change what you expect to happen and see which SKUs run out, what the order grows to, and what your budget protects. Everything recomputes in your browser with the same code as the control tower.</p>

      <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Named scenarios">
        {PRESETS.map((p) => (
          <CButton key={p.id} size="sm" color={activePreset === p.id ? 'primary' : 'secondary'} variant={activePreset === p.id ? undefined : 'outline'} title={p.blurb} onClick={() => setParams(presetParams(p.id)!)}>{p.label}</CButton>
        ))}
        <CButton size="sm" color="secondary" variant="ghost" onClick={() => setParams({ ...NEUTRAL })}>↺ Clear</CButton>
      </div>

      <CRow className="g-3">
        <CCol lg={4} xl={3}>
          <CCard className="h-100">
            <CCardHeader><strong>What changes</strong></CCardHeader>
            <CCardBody>
              <Field label="Promo on a product line" value={params.promoPct > 0 && params.line ? `+${params.promoPct}%` : 'off'}>
                <CFormSelect size="sm" aria-label="Product line" value={params.line} onChange={(e) => set({ line: e.target.value, promoPct: e.target.value && params.promoPct === 0 ? 30 : params.promoPct })}>
                  <option value="">No promo</option>
                  {lines.map((l) => <option key={l.line} value={l.line}>{l.line} ({l.n} lines)</option>)}
                </CFormSelect>
                <CFormRange className="mt-2" min={LIMITS.promoPct[0]} max={LIMITS.promoPct[1]} step={5} value={params.promoPct} disabled={!params.line} aria-label="Promo uplift percent" onChange={(e) => set({ promoPct: Number(e.target.value) })} />
              </Field>

              <Field label="Festival" hint={liftHint}>
                <CFormSelect size="sm" aria-label="Festival" value={params.festival} onChange={(e) => set({ festival: e.target.value, festivalLift: e.target.value ? params.festivalLift || true : false })}>
                  <option value="">None</option>
                  {festivals.map((f) => <option key={f} value={f}>{f}</option>)}
                </CFormSelect>
                <CFormSwitch className="mt-2" id="festlift" label="Add the typical festival lift" checked={params.festivalLift && !!params.festival} disabled={!params.festival} onChange={(e) => set({ festivalLift: e.target.checked })} />
                <div className="form-text mt-1">A projection: lift learned from US retail events of the same type, not from Indian sales.</div>
              </Field>

              <Field label="When" value={`${fmtDay(addDays(asOf, params.startDay))}, ${params.windowDays} ${params.windowDays === 1 ? 'day' : 'days'}`} hint="Promo, festival and heatwave share this window. The festival date is shifted onto the demo calendar.">
                <CFormRange min={LIMITS.startDay[0]} max={LIMITS.startDay[1]} step={1} value={params.startDay} aria-label="Window starts in days" onChange={(e) => set({ startDay: Number(e.target.value) })} />
                <div className="d-flex align-items-center gap-2 small"><span className="text-body-secondary">Lasts</span>
                  <CFormRange min={LIMITS.windowDays[0]} max={LIMITS.windowDays[1]} step={1} value={params.windowDays} aria-label="Window length in days" onChange={(e) => set({ windowDays: Number(e.target.value) })} /></div>
              </Field>

              <Field label="Heatwave" value={params.heatC > 0 ? `+${params.heatC} °C` : 'off'} hint={`Learned per +1 °C: ${Object.entries(deptLabels).map(([d, c]) => `${c.toLowerCase()} ${(data.weather[d] ?? 0) >= 0 ? '+' : ''}${(data.weather[d] ?? 0).toFixed(2)}%`).join(', ')}. Small: the weather signal is weak.`}>
                <CFormRange min={LIMITS.heatC[0]} max={LIMITS.heatC[1]} step={1} value={params.heatC} aria-label="Heatwave degrees above forecast" onChange={(e) => set({ heatC: Number(e.target.value) })} />
              </Field>

              <hr />
              <Field label={<Explain term="lead time">Supplier lead time</Explain>} value={params.ltDelta === 0 ? 'as planned' : `${params.ltDelta > 0 ? '+' : ''}${params.ltDelta} days`}>
                <CFormRange min={LIMITS.ltDelta[0]} max={LIMITS.ltDelta[1]} step={1} value={params.ltDelta} aria-label="Lead time change in days" onChange={(e) => set({ ltDelta: Number(e.target.value) })} />
              </Field>
              <Field label={<Explain term="service level">Service level</Explain>}>
                <CFormSelect size="sm" aria-label="Service level" value={params.service === null ? 'default' : String(params.service)} onChange={(e) => set({ service: e.target.value === 'default' ? null : Number(e.target.value) })}>
                  <option value="default">By class: A 98%, B 95%, C 90%</option>
                  <option value="0.9">90% on every line</option>
                  <option value="0.95">95% on every line</option>
                  <option value="0.98">98% on every line</option>
                  <option value="0.99">99% on every line</option>
                </CFormSelect>
              </Field>
              <Field label="Weekly budget" value={inr(params.budgetInr)}>
                <CFormRange min={LAKH} max={maxBudget} step={50_000} value={Math.min(params.budgetInr, maxBudget)} aria-label="Weekly budget in rupees" onChange={(e) => set({ budgetInr: Number(e.target.value) })} />
              </Field>
            </CCardBody>
          </CCard>
        </CCol>

        <CCol lg={8} xl={9}>
          <CRow className="g-3 mb-3">
            <CCol sm={6} xl={3}><KpiCard label="Lines running out in 7 days" tone={worse ? 'danger' : 'primary'} value={summary.atRiskScen} sub={`was ${summary.atRiskBase} · ${summary.newlyShort} newly short · of ${summary.lines}`} /></CCol>
            <CCol sm={6} xl={3}><KpiCard label="Revenue at risk" term="revenue at risk" tone={summary.riskScenUsd > summary.riskBaseUsd ? 'danger' : 'primary'} value={inr(summary.riskScenUsd * fx)} sub={`was ${inr(summary.riskBaseUsd * fx)}`} /></CCol>
            <CCol sm={6} xl={3}><KpiCard label="Policy order" tone="warning" value={inr(summary.costScenUsd * fx)} sub={`${summary.unitsScen.toLocaleString('en-IN')} units on ${summary.orderLinesScen} lines · was ${inr(summary.costBaseUsd * fx)}`} /></CCol>
            <CCol sm={6} xl={3}><KpiCard label={`Protected at ${inr(params.budgetInr)}`} tone="success" value={plan ? inr(plan.revenueProtected * fx) : '…'} sub={plan ? `spends ${inr(plan.spend * fx)} on ${orderedLines} lines · ${plan.floorBreaches} top sellers left short` : 'planning…'} /></CCol>
          </CRow>

          <CRow className="g-3 mb-3">
            <CCol xl={7}>
              <CCard className="h-100">
                <CCardHeader className="d-flex align-items-center gap-2"><strong>Demand across {curves.lines === series.length ? 'every line' : `the ${curves.lines} lines it touches`}</strong>
                  <span className="ms-auto small text-body-secondary">units a day</span></CCardHeader>
                <CCardBody><div style={{ position: 'relative', height: 250 }}>
                  <CChart type="line" data={chartData} style={{ position: 'relative', height: '100%' }} options={{
                    maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
                    plugins: { legend: { position: 'bottom', labels: { color: t.text, boxWidth: 18 } }, tooltip: { mode: 'index', intersect: false } },
                    scales: { x: { ticks: { color: t.text, maxTicksLimit: 8 }, grid: { color: t.grid } }, y: { beginAtZero: true, ticks: { color: t.text }, grid: { color: t.grid } } },
                  }} />
                </div>
                {neutral && <div className="small text-body-secondary mt-2">Nothing is changed yet: both lines are the same forecast.</div>}
                </CCardBody>
              </CCard>
            </CCol>
            <CCol xl={5}>
              <AiDraftCard
                title="What this means"
                subject={narr.n?.headline}
                body={narr.n ? narr.n.why : undefined}
                nextStep={narr.n?.next_step}
                subjectLabel=""
                basedOn={narr.facts}
                meta={narr.meta}
                loading={narr.loading}
                error={narr.error}
                emptyHint="Writing this up…"
              />
            </CCol>
          </CRow>

          <p className={`small mb-2 ${summary.lateScen > summary.lateBase ? 'text-danger' : 'text-body-secondary'}`}>
            {summary.lateScen} {summary.lateScen === 1 ? 'line runs' : 'lines run'} out before an order placed today could arrive (was {summary.lateBase}). For those, ordering is too late and only a transfer between stores can help.
          </p>
          <CCard>
            <CCardHeader className="d-flex align-items-center gap-2 flex-wrap"><strong>Biggest movers</strong>
              <CBadge color="secondary" shape="rounded-pill">{describeScenario(params, { asOf })}</CBadge></CCardHeader>
            <CCardBody className="p-0">
              {summary.movers.length === 0 ? (
                <p className="m-3 text-body-secondary">No line changes in this scenario. Pick a named scenario above or move a slider.</p>
              ) : (
                <div className="table-responsive"><table className="table table-sm align-middle mb-0">
                  <thead><tr><th>Product</th><th>Store</th><th>Runs out</th><th className="text-end">Policy order</th><th>Order by</th><th className="text-end">Revenue at risk</th></tr></thead>
                  <tbody>
                    {summary.movers.map((m) => {
                      const dd = (d: number) => (d > 0 ? fmtDay(addDays(asOf, d)) : 'not in 28 days');
                      return (
                        <tr key={`${m.skuId}|${m.storeId}`}>
                          <td><Link href={`/sku/${m.skuId}?store=${m.storeId}`}>{m.name}</Link></td>
                          <td>{storeNames[m.storeId] ?? m.storeId}</td>
                          <td>{m.baseStockoutDay === m.scenStockoutDay ? <span className="text-body-secondary">{dd(m.scenStockoutDay)} <span className="small">(same)</span></span> : <><span className="text-body-secondary">{dd(m.baseStockoutDay)}</span> → <strong className={m.scenStockoutDay > 0 && (m.baseStockoutDay === 0 || m.scenStockoutDay < m.baseStockoutDay) ? 'text-danger' : ''}>{dd(m.scenStockoutDay)}</strong></>}</td>
                          <td className="text-end">{m.baseQty === m.scenQty ? <span className="text-body-secondary">{m.scenQty}</span> : <><span className="text-body-secondary">{m.baseQty}</span> → <strong>{m.scenQty}</strong></>}</td>
                          <td>{m.orderByDay < 0 ? '—' : m.orderByDay === 0 ? 'today' : fmtDay(addDays(asOf, m.orderByDay))}</td>
                          <td className="text-end">{m.riskDeltaUsd >= 0 ? '+' : '−'}{inr(Math.abs(m.riskDeltaUsd) * fx)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
              )}
            </CCardBody>
          </CCard>
          <p className="small text-body-secondary mt-2 mb-0">{fxNote}. Share of lines affected: {pct(summary.affectedLines / summary.lines)}. A scenario never changes the saved plan; it only recomputes a copy.</p>
        </CCol>
      </CRow>
    </>
  );
}
