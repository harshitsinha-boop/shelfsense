'use client';
import { useState } from 'react';
import Link from 'next/link';
import { CBadge, CButton, CCard, CCardBody, CCardHeader, CCol, CFormInput, CRow } from '@coreui/react';
import { inr, pct } from '@/lib/format';
import type { Memo } from '@/lib/memo';
import type { MemoNarrative } from '@/lib/tasks';
import type { AiMeta } from '@/lib/ai';
import { useSendToast } from '@/components/OutboxToast';

export function MemoClient({ memo, narrative, meta, text, wa, liveEmail }: { memo: Memo; narrative: MemoNarrative; meta: AiMeta; text: string; wa: string; liveEmail: boolean }) {
  const toast = useSendToast();
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [passcode, setPasscode] = useState('');
  const isTemplate = meta.model === 'template';

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { toast('Could not copy. Select the text and copy it by hand.'); }
  };
  const send = async () => {
    setSending(true);
    try {
      const r = await fetch('/api/memo/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode }) });
      const j = await r.json();
      toast(j.result ?? j.error ?? 'Could not send');
    } catch { toast('Could not reach the server. Try again.'); } finally { setSending(false); }
  };

  return (
    <>
      <div className="d-flex flex-wrap align-items-start gap-2 mb-3">
        <div>
          <h1 className="h3 mb-0">Weekly memo</h1>
          <div className="text-body-secondary">{memo.weekLabel}, for the founder. Two minutes to read.</div>
        </div>
        <div className="ms-auto d-flex flex-wrap gap-2 align-items-center">
          {liveEmail && <CFormInput type="password" size="sm" style={{ width: 200 }} placeholder="Demo passcode" aria-label="Demo passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} />}
          <CButton color="secondary" variant="outline" onClick={copy}>{copied ? '✓ Copied' : '⧉ Copy memo'}</CButton>
          <CButton color="primary" onClick={send} disabled={sending}>{sending ? 'Sending…' : '✉ Email me'}</CButton>
          <CButton as="a" href={wa} target="_blank" rel="noopener noreferrer" color="secondary" variant="outline">Share on WhatsApp</CButton>
        </div>
      </div>

      <CCard className="mb-3">
        <CCardBody>
          <div className="d-flex align-items-center gap-2 mb-2">
            {isTemplate ? <CBadge color="secondary" shape="rounded-pill">Template wording</CBadge> : <CBadge className="ai-badge" shape="rounded-pill">✨ AI draft</CBadge>}
            <span className="small text-body-secondary">{isTemplate ? (meta.note ?? 'Built from the numbers below, no AI involved') : meta.mode === 'mock' ? 'Saved demo response' : `${meta.model} · ${meta.latencyMs} ms`}</span>
          </div>
          <h2 className="h4">{narrative.headline}</h2>
          <p className="mb-0">{narrative.summary}</p>
        </CCardBody>
      </CCard>

      <CRow className="g-3 mb-3">
        <CCol lg={7}>
          <CCard className="h-100"><CCardHeader><strong>Top 5 risks</strong> <span className="small text-body-secondary">lines that run out within 7 days, biggest revenue at risk first</span></CCardHeader>
            <CCardBody className="p-0"><div className="table-responsive"><table className="table table-sm align-middle mb-0">
              <thead><tr><th>Product</th><th>Store</th><th>Runs out</th><th className="text-end">At risk</th><th>Do</th></tr></thead>
              <tbody>{memo.risks.map((r) => (
                <tr key={`${r.name}|${r.storeName}`}><td>{r.name}</td><td>{r.storeName}</td><td>{r.stockout}</td><td className="text-end">{inr(r.revenueAtRiskInr)}</td><td className="small">{r.action}</td></tr>
              ))}</tbody>
            </table></div></CCardBody></CCard>
        </CCol>
        <CCol lg={5}>
          <CCard className="h-100"><CCardHeader><strong>Top 5 actions</strong> <span className="small text-body-secondary">three to protect sales, two to free cash, by rupees at stake</span></CCardHeader>
            <CCardBody><ol className="mb-0 ps-3">{memo.actions.map((a, i) => <li key={i} className="mb-2">{a.sentence}</li>)}</ol></CCardBody></CCard>
        </CCol>
      </CRow>

      <CRow className="g-3 mb-3">
        <CCol md={4}><CCard className="h-100"><CCardBody>
          <div className="text-body-secondary small text-uppercase fw-semibold">Forecast accuracy</div>
          <div className="fs-2 fw-semibold">{memo.accuracy.better !== null ? `${pct(memo.accuracy.better)} better` : 'n/a'}</div>
          <div className="small text-body-secondary">{memo.accuracy.wape !== null && memo.accuracy.wapeNaive !== null ? `than a naive guess: the model misses ${pct(memo.accuracy.wape)} of units, the guess ${pct(memo.accuracy.wapeNaive)}, on 28 days it never saw.` : ''} <Link href="/accuracy">See the detail</Link></div>
        </CCardBody></CCard></CCol>
        <CCol md={4}><CCard className="h-100"><CCardBody>
          <div className="text-body-secondary small text-uppercase fw-semibold">Capital tied up</div>
          <div className="fs-2 fw-semibold">{inr(memo.capital.overstockInr)}</div>
          <div className="small text-body-secondary">in stock beyond what 28 days of demand needs, at cost{memo.capital.markdownLines ? `, across ${memo.capital.markdownLines} lines with a markdown suggested` : ''}.</div>
        </CCardBody></CCard></CCol>
        <CCol md={4}><CCard className="h-100"><CCardBody>
          <div className="text-body-secondary small text-uppercase fw-semibold">Running out this week</div>
          <div className="fs-2 fw-semibold">{memo.atRisk.lines} <span className="fs-6 text-body-secondary">of {memo.atRisk.total} lines</span></div>
          <div className="small text-body-secondary">{inr(memo.atRisk.revenueInr)} of revenue at risk in 7 days. <Link href="/">Open the control tower</Link></div>
        </CCardBody></CCard></CCol>
      </CRow>

      <CCard className="mb-2">
        <CCardHeader><strong>Decisions needed from you</strong></CCardHeader>
        <CCardBody><ol className="mb-0 ps-3">{narrative.decisions.map((d, i) => <li key={i} className="mb-2">{d}</li>)}</ol>
          <div className="mt-2"><Link href="/reorder">Set the budget in the Reorder desk →</Link></div></CCardBody>
      </CCard>
      <p className="small text-body-secondary">{memo.fxNote}. Every figure comes from the saved tables; the model only writes the opening and the decision sentences, and each number it writes is checked against them.</p>
    </>
  );
}
