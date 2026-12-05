'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CButton, CCard, CCardBody, CCol, CFormInput, CRow } from '@coreui/react';
import type { OutboxRow } from '@/lib/integrations/outbox';
import type { LastRun } from '@/lib/jobs';
import type { SendResult } from '@/lib/integrations/types';
import { StatusPill, type Tone } from '@/components/StatusPill';
import { EmptyState } from '@/components/EmptyState';
import { useSendToast } from '@/components/OutboxToast';

interface JobInfo { id: string; title: string; description: string; scheduleHuman: string; cron: string }

const ICON = { slack: '💬', telegram: '✈️', email: '✉️', whatsapp: '🟢' } as const;
const PILL: Record<OutboxRow['status'], { tone: Tone; label: string }> = { sent: { tone: 'good', label: '● sent' }, mocked: { tone: 'neutral', label: '○ mocked' }, failed: { tone: 'bad', label: '✕ failed' } };

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
};

export function AutomationsClient({ jobs, runs, outbox, liveSending }: { jobs: JobInfo[]; runs: Record<string, LastRun>; outbox: OutboxRow[]; liveSending: boolean }) {
  const router = useRouter();
  const toast = useSendToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [passcode, setPasscode] = useState('');

  const run = async (id: string) => {
    setBusy(id);
    try {
      const r = await fetch('/api/jobs/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job: id, passcode }) });
      const j = (await r.json()) as { error?: string; summary?: string; outbox?: SendResult[] };
      if (!r.ok) toast(j.error ?? j.summary ?? 'Run failed');
      else toast(j.outbox?.length ? j.outbox : j.summary ?? 'Done');
    } catch {
      toast('Could not reach the server. Try again.');
    } finally {
      setBusy(null);
      router.refresh();
    }
  };

  return (
    <>
      <h1 className="h3">Automations</h1>
      <p className="text-body-secondary">Agent jobs that run on a timer, and every message they send. Without keys, messages are <b>mocked</b>: written to the Outbox below as “would have sent…”. Add keys and the same code really sends.</p>

      <CRow className="g-3 mb-4">
        {jobs.map((j) => {
          const last = runs[j.id];
          return (
            <CCol md={6} key={j.id}>
              <CCard className="h-100"><CCardBody>
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <h2 className="h5 mb-1">{j.title}</h2>
                  {last && <StatusPill tone={last.status === 'ok' ? 'good' : last.status === 'failed' ? 'bad' : 'neutral'}>{last.status}</StatusPill>}
                </div>
                <p className="mb-2">{j.description}</p>
                <div className="small text-body-secondary mb-1">🕗 {j.scheduleHuman}</div>
                <div className="small text-body-secondary mb-3">{last ? `Last run ${ago(last.started_at)} (${last.trigger}): ${last.summary}` : 'Never run yet.'}</div>
                <div className="d-flex gap-2 align-items-center flex-wrap">
                  {liveSending && <CFormInput type="password" size="sm" placeholder="Passcode" aria-label="Demo passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} style={{ maxWidth: 160 }} />}
                  <CButton color="primary" size="sm" disabled={busy === j.id} onClick={() => run(j.id)}>{busy === j.id ? 'Running…' : '▶ Run now'}</CButton>
                </div>
                {liveSending && <div className="small text-body-secondary mt-2">Live sending is on: manual runs need the demo passcode.</div>}
              </CCardBody></CCard>
            </CCol>
          );
        })}
      </CRow>

      <CCard><CCardBody>
        <h2 className="h5">Outbox</h2>
        {outbox.length === 0 ? (
          <EmptyState title="Nothing sent yet" text="Press “Run now” on a job above to see what the agent would send." />
        ) : (
          <ul className="list-unstyled mb-0">
            {outbox.map((m) => (
              <li key={m.id} className="border-bottom py-2">
                <button type="button" className="btn btn-link text-reset text-decoration-none text-start w-100 p-0" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                  <div className="d-flex gap-2 align-items-start">
                    <span aria-hidden className="fs-5">{ICON[m.channel]}</span>
                    <div className="flex-grow-1 min-w-0">
                      <div className="d-flex justify-content-between gap-2 flex-wrap">
                        <span><b>{m.subject || '(no subject)'}</b> <span className="text-body-secondary small">to {m.target_label}</span></span>
                        <span className="d-flex gap-2 align-items-center"><StatusPill tone={PILL[m.status].tone}>{PILL[m.status].label}</StatusPill><span className="small text-body-secondary">{ago(m.created_at)}</span></span>
                      </div>
                      {open !== m.id && <div className="small text-body-secondary" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{m.body}</div>}
                    </div>
                  </div>
                </button>
                {open === m.id && (
                  <div className="ms-4 mt-2 small">
                    <p style={{ whiteSpace: 'pre-wrap' }}>{m.body}</p>
                    <div className="text-body-secondary">Channel: {m.channel} · Source: {m.source || '–'} · {new Date(m.created_at).toLocaleString()}</div>
                    {m.error && <div className="text-danger mt-1">Error: {m.error}</div>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CCardBody></CCard>
    </>
  );
}
