'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CButton, CCard, CCardBody, CCol, CNav, CNavItem, CNavLink, CRow } from '@coreui/react';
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
import { CoverHeatmap, type HeatStore } from '@/components/CoverHeatmap';
import { Icon } from '@/components/Icons';
import type { HeatCell } from '@/lib/sku';

const TYPE: Record<ActionRow['type'], { label: string; tone: Tone }> = {
  ORDER: { label: 'Order', tone: 'info' },
  TRANSFER: { label: 'Transfer', tone: 'info' },
  PAUSE_PROMO: { label: 'Pause promo', tone: 'warn' },
  MARKDOWN: { label: 'Mark down', tone: 'neutral' },
};
const CONF: Record<ActionRow['confidence'], Tone> = { high: 'good', medium: 'warn', low: 'bad' };

export function HomeClient({ kpis, protect, markdown, cells, stores, headline, usdToInr, fxNote, asOf }: { kpis: Kpis | null; protect: ActionRow[]; markdown: ActionRow[]; cells: HeatCell[]; stores: HeatStore[]; headline: EvalRow[]; usdToInr: number; fxNote: string; asOf: string }) {
  const router = useRouter();
  const [why, setWhy] = useState<ActionRow | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [tab, setTab] = useState<'protect' | 'cash'>('protect');

  const loadDemo = async () => {
    setLoadingDemo(true);
    await fetch('/api/demo/load', { method: 'POST' });
    setLoadingDemo(false);
    router.refresh();
  };

  const columns: Column<ActionRow>[] = [
    { key: 'type', header: 'Action', render: (a) => <StatusPill tone={TYPE[a.type].tone}>{TYPE[a.type].label}</StatusPill>, value: (a) => TYPE[a.type].label },
    { key: 'name', header: 'Product', render: (a) => <Link href={`/sku/${a.skuId}?store=${a.storeId}`}>{a.name}</Link> },
    { key: 'storeName', header: 'Dark store' },
    { key: 'qty', header: 'Units', align: 'end' },
    { key: 'impactUsd', header: 'Rupees at stake', align: 'end', render: (a) => <>{inr(a.impactUsd * usdToInr)} <span className="small text-body-secondary">{a.impactKind}</span></>, value: (a) => a.impactUsd },
    { key: 'confidence', header: 'Confidence', align: 'center', render: (a) => <StatusPill tone={CONF[a.confidence]}>{a.confidence}</StatusPill> },
    { key: 'why', header: '', sortable: false, value: () => '', render: (a) => <CButton size="sm" color="primary" variant="outline" onClick={() => setWhy(a)} aria-label={`Why: ${actionSentence(a, usdToInr)}`}>Why?</CButton> },
  ];

  return (
    <>
      <DataNoteBanner />
      <CCard className="nb-hero" data-tour="hero">
        <CCardBody>
          <div className="nb-hero-badge" aria-hidden>Dark<br />store<br />brain</div>
          <span className="nb-kicker">D2C demand planning · {APP.facts.stores} dark stores</span>
          <h1>Never <span className="hl">run out</span>,<br />never over-stock.</h1>
          <p className="tagline">{APP.agent}</p>
          <CRow className="g-3 mb-3">
            <CCol md={6}><div className="nb-sticker"><span className="nb-kicker">The problem</span><p>{APP.problem}</p></div></CCol>
            <CCol md={6}><div className="nb-sticker"><span className="nb-kicker">The weekly loop</span><p>Forecast every SKU × store, find the day each one hits zero, then spend this week’s cash where it protects the most revenue. A human approves the PO.</p></div></CCol>
          </CRow>
          <div className="mb-2"><span className="nb-kicker">The result, in numbers</span></div>
          <CRow className="g-3 mb-4">
            {headline.length ? headline.slice(0, 3).map((h, i) => (
              <CCol sm={4} key={h.metric}><div className="nb-metric" style={{ background: ['var(--nb-mint)', 'var(--nb-lilac)', 'var(--nb-pink)'][i % 3] }}><b>{h.value}{h.unit}</b><span>{h.label}</span></div></CCol>
            )) : <CCol><div className="nb-sticker small">No eval results yet – run <code>npm run eval</code>.</div></CCol>}
          </CRow>
          <div className="d-flex gap-2 flex-wrap">
            <CButton color="light" size="lg" onClick={startTour}><Icon name="play" size={14} />Take the 60-second tour</CButton>
            <Link href="/reorder" className="btn btn-lg btn-light" style={{ background: '#fff', color: '#111', boxShadow: '4px 4px 0 #111' }}>Plan this week’s PO <Icon name="arrowUpRight" size={16} /></Link>
          </div>
        </CCardBody>
      </CCard>

      <div className="nb-tape" aria-hidden>
        <div className="nb-tape-track">
          {[0, 1].map((k) => (
            <span key={k}>
              <i>★</i>Never run out <i>★</i><b className="y">Never over-stock</b> <i>★</i><b className="m">Forecast every SKU × store</b> <i>★</i><b className="c">Spot the stock-out day</b> <i>★</i><b className="l">Spend cash where it counts</b> <i>★</i>A human approves the PO <i>★</i><b className="y">Dark store 1 · 2 · 3</b> <i>★</i><b className="m">Honest backtest, real LightGBM</b> </span>
          ))}
        </div>
      </div>

      {!kpis || kpis.seriesTotal === 0 ? (
        <CCard><CCardBody><EmptyState title="No data loaded yet" text="Load the demo data to see stock-out risk, actions and the purchase plan." actionLabel="Load demo data" onAction={loadDemo} busy={loadingDemo} /></CCardBody></CCard>
      ) : (
        <>
          <p className="small text-body-secondary mb-2">Today is <b>{fmtDay(asOf)} 2016</b>, the last day of real sales in the data. {fxNote}.</p>
          <CRow className="g-3 mb-4" data-tour="kpis">
            <CCol sm={6} lg={3}><KpiCard label="Lines about to stock out" term="stock-out" value={kpis.atRiskLines} sub={`of ${kpis.seriesTotal} SKU × store lines, within 7 days`} tone="danger" icon="alert" chip={{ text: `${((kpis.atRiskLines / Math.max(1, kpis.seriesTotal)) * 100).toFixed(0)}% of lines`, tone: 'coral' }} /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Revenue at risk" term="revenue at risk" value={inr(kpis.revenueAtRiskUsd * usdToInr)} sub="expected sales lost in 7 days without orders" tone="warning" icon="rupee" chip={{ text: 'next 7 days', tone: 'yellow' }} /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Cash stuck in overstock" term="overstock" value={inr(kpis.overstockUsd * usdToInr)} sub="at cost, beyond 4 weeks of demand + safety stock" tone="info" icon="layers" chip={{ text: 'cash tied up', tone: 'lilac' }} /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Forecast vs naive" term="forecast vs naive" value={kpis.betterThanNaive === null ? '–' : pct(kpis.betterThanNaive)} sub={kpis.wape === null || kpis.wapeNaive === null ? undefined : `better: error ${kpis.wape.toFixed(2)} vs ${kpis.wapeNaive.toFixed(2)} (WAPE, 28 held-out days)`} tone="success" icon="trend" chip={kpis.betterThanNaive === null ? undefined : { text: `▲ ${pct(kpis.betterThanNaive)} better`, tone: 'mint' }} /></CCol>
          </CRow>

          <CCard className="mb-4">
            <CCardBody>
              <h2 className="h5 mb-1">Days of cover, every SKU in every dark store</h2>
              <p className="small text-body-secondary">Red cells run out before a new order could arrive. Click any cell for the forecast, the stock projection and the reasons.</p>
              <CoverHeatmap cells={cells} stores={stores} />
            </CCardBody>
          </CCard>

          <CCard className="mb-4" data-tour="actions">
            <CCardBody>
              <h2 className="h5 mb-1">Today’s actions, ranked by rupees at stake</h2>
              <p className="small text-body-secondary">Protecting sales and freeing cash are measured differently, so they are ranked separately.</p>
              <CNav variant="tabs" className="mb-3" role="tablist">
                <CNavItem><CNavLink as="button" active={tab === 'protect'} onClick={() => setTab('protect')}>Protect sales <span className="badge bg-secondary ms-1">{protect.length}+</span></CNavLink></CNavItem>
                <CNavItem><CNavLink as="button" active={tab === 'cash'} onClick={() => setTab('cash')}>Free up cash <span className="badge bg-secondary ms-1">{markdown.length}</span></CNavLink></CNavItem>
              </CNav>
              <DataTable key={tab} columns={columns} rows={tab === 'protect' ? protect : markdown} rowKey={(a) => a.recId} filter={tab === 'protect' ? { label: 'actions', value: (a) => TYPE[a.type].label } : undefined} defaultSort={{ key: 'impactUsd', dir: 'desc' }} />
              {tab === 'protect' && <p className="small text-body-secondary mt-2 mb-0">Showing the top {protect.length}. The Reorder desk plans every order line inside your budget.</p>}
            </CCardBody>
          </CCard>
        </>
      )}

      <WhyPanel open={!!why} onClose={() => setWhy(null)} title={why ? `${why.name}, ${why.storeName}` : ''} value={why ? actionSentence(why, usdToInr) : undefined} drivers={why ? why.drivers.map((d) => d.text) : []} />
    </>
  );
}
