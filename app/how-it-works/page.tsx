import { CCard, CCardBody, CCol, CRow } from '@coreui/react';
import { APP } from '@/app.config';
import { listEvals } from '@/lib/queries';
import { MermaidDiagram } from '@/components/MermaidDiagram';
import { EvalsTable } from '@/components/EvalsTable';
import { aiBudget, aiCallsToday, aiMode } from '@/lib/ai';
import { IntegrationsCard } from '@/components/IntegrationsCard';
import { dbMode } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'How it works' };

const DIAGRAM = `flowchart LR
  M5[(M5 sales, prices, calendar<br/>+ Open-Meteo weather)] --> P[Offline Python pipeline<br/>LightGBM · policy · PuLP · simulation]
  P -->|clean CSVs| DB[(Postgres<br/>PGlite local · Neon prod)]
  DB --> UI[Next.js UI<br/>CoreUI components]
  UI --> W[Browser worker<br/>LP re-plan as you drag the budget]
  UI --> API[API routes<br/>serverless]
  API --> DB
  API --> AI{{AI layer<br/>saved answers · Gemini}}
  API --> INT[Email · Slack · WhatsApp<br/>owner only, logged in the Outbox]
  CRON[Daily cron<br/>stock-out alert] --> API
  E[Evals] --> DB`;

export default async function HowItWorks() {
  const evals = await listEvals().catch(() => []);
  const used = await aiCallsToday();
  return (
    <>
      <h1 className="h3">How it works</h1>
      <p className="text-body-secondary">The 2-minute engineering tour. Running now with database <b>{dbMode()}</b> and AI mode <b>{aiMode()}</b>.</p>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">Architecture & data flow</h2>
        <MermaidDiagram chart={DIAGRAM} />
        <p className="small text-body-secondary mb-0">The forecast, the reorder policy and the exact PuLP purchase plan are computed offline in Python and stored as tables. The website reads them, re-plans the purchase order in your browser with the same maths (a linear program, tested to stay within 1% of the exact answer), and only calls the AI to phrase facts the planner already computed.</p>
      </CCardBody></CCard>

      <CRow className="g-3 mb-4">
        <CCol lg={6}><CCard className="h-100"><CCardBody>
          <h2 className="h5">What the agent does, step by step</h2>
          <ol className="mb-0">{APP.agentSteps.map((s) => <li key={s} className="mb-1">{s}</li>)}</ol>
        </CCardBody></CCard></CCol>
        <CCol lg={6}><CCard className="h-100"><CCardBody>
          <h2 className="h5">Models used</h2>
          <ul className="mb-0">{APP.models.map((m) => <li key={m.role} className="mb-1"><b>{m.role}</b> – {m.why} <code className="small">{m.env}</code></li>)}</ul>
        </CCardBody></CCard></CCol>
      </CRow>

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">AI usage today</h2>
        <p className="mb-1"><b>AI calls today: {used} / {aiBudget()}</b> <span className="text-body-secondary small">(live Gemini calls; past the budget the app serves a saved answer so the free tier is never exhausted)</span></p>
        <p className="small text-body-secondary mb-0">Fast model: <code>{process.env.GEMINI_FAST_MODEL || 'not set'}</code> · Smart model: <code>{process.env.GEMINI_SMART_MODEL || 'not set'}</code> · Fallback on rate limit: <code>{process.env.GEMINI_FALLBACK_MODEL || 'none'}</code></p>
      </CCardBody></CCard>

      <IntegrationsCard />

      <CCard className="mb-4"><CCardBody>
        <h2 className="h5">Eval results</h2>
        {evals.length ? <EvalsTable rows={evals} /> : <p className="text-body-secondary mb-0">No evals yet – run <code>npm run eval</code>.</p>}
      </CCardBody></CCard>

      <CCard className="border-danger-subtle mb-4"><CCardBody>
        <h2 className="h5">What this does not prove</h2>
        <ul className="mb-0">{APP.limits.map((l) => <li key={l} className="mb-1">{l}</li>)}</ul>
      </CCardBody></CCard>

      <CCard className="border-warning mb-4"><CCardBody>
        <h2 className="h5">💡 With a paid tier I would…</h2>
        <ul className="mb-0">{APP.paidTier.map((p) => <li key={p}>{p}</li>)}</ul>
      </CCardBody></CCard>
    </>
  );
}
