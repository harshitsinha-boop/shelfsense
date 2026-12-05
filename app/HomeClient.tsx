'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CButton, CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { actionSentence, fmtDay, type ActionRow } from '@/lib/actions';
import { inr, pct } from '@/lib/format';
import type { EvalRow, Kpis } from '@/lib/queries';
import { DataNoteBanner } from '@/components/DataNoteBanner';
import { startTour } from '@/components/GuidedTour';
import { KpiCard } from '@/components/KpiCard';
import { DataTable, type Column } from '@/components/DataTable';
import { StatusPill, type Tone } from '@/components/StatusPill';
import { WhyPanel } from '@/components/WhyPanel';
import { EmptyState } from '@/components/EmptyState';

const TYPE: Record<ActionRow['type'], { label: string; tone: Tone }> = {
  ORDER: { label: 'Order', tone: 'info' },
  TRANSFER: { label: 'Transfer', tone: 'info' },
  PAUSE_PROMO: { label: 'Pause promo', tone: 'warn' },
  MARKDOWN: { label: 'Mark down', tone: 'neutral' },
};
const CONF: Record<ActionRow['confidence'], Tone> = { high: 'good', medium: 'warn', low: 'bad' };

export function HomeClient({ kpis, actions, headline, usdToInr, fxNote, asOf }: { kpis: Kpis | null; actions: ActionRow[]; headline: EvalRow[]; usdToInr: number; fxNote: string; asOf: string }) {
  const router = useRouter();
  const [why, setWhy] = useState<ActionRow | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const loadDemo = async () => {
    setLoadingDemo(true);
    await fetch('/api/demo/load', { method: 'POST' });
    setLoadingDemo(false);
    router.refresh();
  };

  const columns: Column<ActionRow>[] = [
    { key: 'rank', header: '#', align: 'end' },
    { key: 'type', header: 'Action', render: (a) => <StatusPill tone={TYPE[a.type].tone}>{TYPE[a.type].label}</StatusPill>, value: (a) => TYPE[a.type].label },
    { key: 'name', header: 'Product' },
    { key: 'storeName', header: 'Dark store' },
    { key: 'qty', header: 'Units', align: 'end' },
    { key: 'impactUsd', header: 'Rupees at stake', align: 'end', render: (a) => <>{inr(a.impactUsd * usdToInr)} <span className="small text-body-secondary">{a.impactKind}</span></>, value: (a) => a.impactUsd },
    { key: 'confidence', header: 'Confidence', align: 'center', render: (a) => <StatusPill tone={CONF[a.confidence]}>{a.confidence}</StatusPill> },
    { key: 'why', header: '', sortable: false, value: () => '', render: (a) => <CButton size="sm" color="primary" variant="outline" onClick={() => setWhy(a)} aria-label={`Why: ${actionSentence(a, usdToInr)}`}>Why?</CButton> },
  ];

  return (
    <>
      <DataNoteBanner />
      <CCard className="hero-card mb-4" data-tour="hero">
        <CCardBody className="p-4">
          <h1 className="h3 mb-1">{APP.name}</h1>
          <p className="mb-3 opacity-75">{APP.tagline}</p>
          <CRow className="g-3 mb-3">
            <CCol md={6} className="hero-step"><small>The problem</small><div>{APP.problem}</div></CCol>
            <CCol md={6} className="hero-step"><small>What this agent does</small><div>{APP.agent}</div></CCol>
          </CRow>
          <div className="hero-step mb-2"><small>The result, in numbers</small></div>
          <CRow className="g-3 mb-4">
            {headline.length ? headline.slice(0, 3).map((h) => (
              <CCol sm={4} key={h.metric}><div className="hero-metric"><b>{h.value}{h.unit}</b><span className="small">{h.label}</span></div></CCol>
            )) : <CCol><div className="hero-metric small">No eval results yet – run <code>npm run eval</code>.</div></CCol>}
          </CRow>
          <div className="d-flex gap-2 flex-wrap">
            <CButton color="light" onClick={startTour}>▶ Take the 60-second tour</CButton>
          </div>
        </CCardBody>
      </CCard>

      {!kpis || kpis.seriesTotal === 0 ? (
        <CCard><CCardBody><EmptyState title="No data loaded yet" text="Load the demo data to see stock-out risk, actions and the purchase plan." actionLabel="Load demo data" onAction={loadDemo} busy={loadingDemo} /></CCardBody></CCard>
      ) : (
        <>
          <p className="small text-body-secondary mb-2">Today is <b>{fmtDay(asOf)} 2016</b>, the last day of real sales in the data. {fxNote}.</p>
          <CRow className="g-3 mb-4" data-tour="kpis">
            <CCol sm={6} lg={3}><KpiCard label="Lines about to stock out" term="stock-out" value={kpis.atRiskLines} sub={`of ${kpis.seriesTotal} SKU × store lines, within 7 days`} tone="danger" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Revenue at risk" term="revenue at risk" value={inr(kpis.revenueAtRiskUsd * usdToInr)} sub="expected sales lost in 7 days without orders" tone="warning" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Cash stuck in overstock" term="overstock" value={inr(kpis.overstockUsd * usdToInr)} sub="at cost, beyond 4 weeks of demand + safety stock" tone="info" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Forecast vs naive" term="forecast vs naive" value={kpis.betterThanNaive === null ? '–' : pct(kpis.betterThanNaive)} sub={kpis.wape === null || kpis.wapeNaive === null ? undefined : `better: error ${kpis.wape.toFixed(2)} vs ${kpis.wapeNaive.toFixed(2)} (WAPE, 28 held-out days)`} tone="success" /></CCol>
          </CRow>

          <CCard className="mb-4" data-tour="actions">
            <CCardBody>
              <h2 className="h5 mb-1">Today’s actions, ranked by rupees at stake</h2>
              <p className="small text-body-secondary">Top 12 of the planner’s recommendations. The full control tower, with the days-of-cover map for every SKU in every store, is coming next.</p>
              <DataTable columns={columns} rows={actions} rowKey={(a) => a.recId} filter={{ label: 'actions', value: (a) => TYPE[a.type].label }} defaultSort={{ key: 'rank', dir: 'asc' }} />
            </CCardBody>
          </CCard>
        </>
      )}

      <WhyPanel open={!!why} onClose={() => setWhy(null)} title={why ? `${why.name}, ${why.storeName}` : ''} value={why ? actionSentence(why, usdToInr) : undefined} drivers={why ? why.drivers.map((d) => d.text) : []} />
    </>
  );
}
