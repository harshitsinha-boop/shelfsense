'use client';
import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CButton, CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { money } from '@/lib/format';
import type { Account, EvalRow } from '@/lib/queries';
import { DataNoteBanner } from '@/components/DataNoteBanner';
import { startTour } from '@/components/GuidedTour';
import { KpiCard } from '@/components/KpiCard';
import { Explain } from '@/components/ExplainTooltip';
import { DataTable, type Column } from '@/components/DataTable';
import { StatusPill, riskLabel, riskTone } from '@/components/StatusPill';
import { WhyPanel } from '@/components/WhyPanel';
import { ChartCard } from '@/components/ChartCard';
import { AiDraftCard, type AiMetaInfo } from '@/components/AiDraftCard';
import { EmptyState } from '@/components/EmptyState';

interface DraftState { subject?: string; body?: string; next_step?: string; basedOn?: string[]; meta?: AiMetaInfo; loading?: boolean; error?: string }

export function HomeClient({ accounts, headline }: { accounts: Account[]; headline: EvalRow[] }) {
  const router = useRouter();
  const [why, setWhy] = useState<Account | null>(null);
  const [sel, setSel] = useState<Account | null>(null);
  const [draft, setDraft] = useState<DraftState>({});
  const [loadingDemo, setLoadingDemo] = useState(false);

  const loadDemo = async () => {
    setLoadingDemo(true);
    await fetch('/api/demo/load', { method: 'POST' });
    setLoadingDemo(false);
    router.refresh();
  };

  const makeDraft = useCallback(async (a: Account, regenerate = false) => {
    setSel(a);
    setDraft({ loading: true });
    try {
      const r = await fetch('/api/example/draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: a.id, regenerate }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Draft failed');
      setDraft({ ...j.draft, basedOn: j.basedOn, meta: j.meta });
    } catch (e) {
      setDraft({ error: (e as Error).message });
    }
  }, []);

  const stats = useMemo(() => {
    const high = accounts.filter((a) => a.risk_score >= 60);
    const segs = Array.from(new Set(accounts.map((a) => a.segment)));
    return {
      high: high.length,
      atRisk: high.reduce((s, a) => s + a.mrr, 0),
      avg: accounts.length ? accounts.reduce((s, a) => s + a.risk_score, 0) / accounts.length : 0,
      segs,
      segAvg: segs.map((s) => { const g = accounts.filter((a) => a.segment === s); return +(g.reduce((x, a) => x + a.risk_score, 0) / g.length).toFixed(1); }),
    };
  }, [accounts]);

  const columns: Column<Account>[] = [
    { key: 'name', header: 'Account' },
    { key: 'segment', header: 'Segment' },
    { key: 'region', header: 'Region' },
    { key: 'mrr', header: <Explain term="mrr">MRR</Explain>, align: 'end', render: (a) => money(a.mrr, APP.currency) },
    { key: 'risk_score', header: <Explain term="risk score">Risk</Explain>, align: 'center', render: (a) => <StatusPill tone={riskTone(a.risk_score)}>{a.risk_score.toFixed(0)} · {riskLabel(a.risk_score)}</StatusPill> },
    { key: 'why', header: '', sortable: false, render: (a) => (
      <span className="d-flex gap-1">
        <CButton size="sm" color="primary" variant="outline" onClick={() => setWhy(a)} aria-label={`Why is ${a.name} scored ${a.risk_score.toFixed(0)}?`}>Why?</CButton>
        <CButton size="sm" color="secondary" variant="ghost" onClick={() => { makeDraft(a); document.getElementById('try')?.scrollIntoView({ behavior: 'smooth' }); }}>✨ Draft</CButton>
      </span>
    ), value: () => '' },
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
            <CButton color="light" variant="outline" onClick={() => document.getElementById('try')?.scrollIntoView({ behavior: 'smooth' })}>Try it yourself</CButton>
          </div>
        </CCardBody>
      </CCard>

      {accounts.length === 0 ? (
        <CCard><CCardBody><EmptyState title="No data loaded yet" text="Load the demo accounts to see the dashboard, scores and AI drafts." actionLabel="Load demo data" onAction={loadDemo} busy={loadingDemo} /></CCardBody></CCard>
      ) : (
        <>
          <CRow className="g-3 mb-4" data-tour="kpis">
            <CCol sm={6} lg={3}><KpiCard label="Accounts" value={accounts.length} sub="in this portfolio" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="High-risk accounts" term="risk score" value={stats.high} sub="risk score 60 or more" tone="danger" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="MRR at risk" term="mrr" value={money(stats.atRisk, APP.currency)} sub="paid by high-risk accounts" tone="warning" /></CCol>
            <CCol sm={6} lg={3}><KpiCard label="Average risk" term="churn" value={stats.avg.toFixed(0)} sub="0 = safe, 100 = leaving" tone="info" /></CCol>
          </CRow>

          <CCard className="mb-4" data-tour="table">
            <CCardBody>
              <h2 className="h5 mb-3">Accounts ranked by risk</h2>
              <DataTable columns={columns} rows={accounts} rowKey={(a) => a.id} filter={{ label: 'segments', value: (a) => a.segment }} defaultSort={{ key: 'risk_score', dir: 'desc' }} />
            </CCardBody>
          </CCard>

          <CRow className="g-3 mb-4" id="try">
            <CCol lg={5} data-tour="chart">
              <ChartCard title="Average risk by segment" subtitle="Higher bar = more accounts likely to leave" data={{ labels: stats.segs, datasets: [{ label: 'Avg risk', data: stats.segAvg, backgroundColor: '#321fdb' }] }} />
            </CCol>
            <CCol lg={7} data-tour="draft">
              <AiDraftCard title={sel ? `Check-in for ${sel.name}` : 'AI-drafted check-in'} subject={draft.subject} body={draft.body} nextStep={draft.next_step} basedOn={draft.basedOn} meta={draft.meta} loading={draft.loading} error={draft.error}
                onRegenerate={sel ? () => makeDraft(sel, true) : undefined} emptyHint="Click “✨ Draft” on any account in the table." />
            </CCol>
          </CRow>
        </>
      )}

      <WhyPanel open={!!why} onClose={() => setWhy(null)} title={why?.name ?? ''} value={why ? `Risk ${why.risk_score.toFixed(0)} / 100` : undefined} drivers={why ? [why.driver_1, why.driver_2, why.driver_3] : []} basedOn={why?.based_on} />
    </>
  );
}
