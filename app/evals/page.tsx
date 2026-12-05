import { CCard, CCardBody } from '@coreui/react';
import { listEvals } from '@/lib/queries';
import { EvalsTable } from '@/components/EvalsTable';
import { EvalsEmpty } from './EvalsEmpty';
import { aiMode } from '@/lib/ai';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Evals' };

export default async function EvalsPage() {
  const rows = await listEvals().catch(() => []);
  return (
    <>
      <h1 className="h3">Evals – how well does it actually work?</h1>
      <p className="small"><span className="badge bg-secondary">template demo</span> These results are for the example churn demo that ships with the starter.</p>
      <p className="text-body-secondary">Every number on the home page comes from this table. Evals are repeatable tests: re-run them any time with <code>npm run eval</code>.
        Last run: {rows[0] ? new Date(rows[0].run_at).toUTCString() : 'never'} · AI mode: <b>{aiMode()}</b></p>
      <CCard><CCardBody>{rows.length ? <EvalsTable rows={rows} /> : <EvalsEmpty />}</CCardBody></CCard>
      <p className="small text-body-secondary mt-3">Honest caveat: scores are measured on the same simulated data they were trained on, so treat them as a demonstration of the method, not a production benchmark.</p>
    </>
  );
}
