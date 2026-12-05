'use client';
import { useEffect, useState } from 'react';
import { CBadge, CButton, CCard, CCardBody, CCardHeader, CFormTextarea, CPlaceholder } from '@coreui/react';

export interface AiMetaInfo { mode: string; model: string; latencyMs: number; note?: string }

/** AI text, honestly labelled: ✨ AI draft badge, sources used, Regenerate + Edit + Copy. */
export function AiDraftCard({
  title = 'AI draft',
  subject,
  body,
  nextStep,
  basedOn,
  subjectLabel = 'Subject',
  meta,
  loading,
  error,
  onRegenerate,
  emptyHint = 'Pick an account to generate a draft.',
}: {
  title?: string;
  subject?: string;
  body?: string;
  nextStep?: string;
  basedOn?: string[];
  /** label before the bold first line; '' for none */
  subjectLabel?: string;
  meta?: AiMetaInfo;
  loading?: boolean;
  error?: string;
  onRegenerate?: () => void;
  emptyHint?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(body ?? '');
  const [copied, setCopied] = useState(false);
  useEffect(() => { setText(body ?? ''); setEditing(false); }, [body]);

  const isTemplate = meta?.model === 'template';
  const modeNote = meta
    ? isTemplate ? 'Built from the plan’s own facts, no AI involved'
    : meta.mode === 'mock' ? 'Saved demo response (AI_MODE=mock)' : meta.mode === 'cache' ? `Cached ${meta.model} answer` : `Live ${meta.model} · ${meta.latencyMs} ms`
    : '';

  return (
    <CCard className="h-100">
      <CCardHeader className="d-flex align-items-center gap-2 flex-wrap">
        <strong>{title}</strong>
        {!meta ? null : isTemplate ? <CBadge color="secondary" shape="rounded-pill">Template wording</CBadge> : <CBadge className="ai-badge" shape="rounded-pill">✨ AI draft</CBadge>}
        <div className="ms-auto d-flex gap-2">
          {onRegenerate && <CButton size="sm" color="secondary" variant="outline" onClick={onRegenerate} disabled={loading || !body}>↻ Regenerate</CButton>}
          <CButton size="sm" color="secondary" variant="outline" onClick={() => setEditing((e) => !e)} disabled={!body}>{editing ? 'Done' : '✎ Edit'}</CButton>
        </div>
      </CCardHeader>
      <CCardBody>
        {loading ? (
          <CPlaceholder animation="glow"><CPlaceholder xs={8} /><CPlaceholder xs={12} /><CPlaceholder xs={12} /><CPlaceholder xs={9} /></CPlaceholder>
        ) : error ? (
          <div className="text-danger" role="alert">{error}</div>
        ) : !body ? (
          <div className="text-body-secondary">{emptyHint}</div>
        ) : (
          <>
            {subject && <div className="fw-semibold mb-2">{subjectLabel ? `${subjectLabel}: ` : ''}{subject}</div>}
            {editing ? (
              <CFormTextarea rows={7} value={text} onChange={(e) => setText(e.target.value)} aria-label="Edit draft" />
            ) : (
              <p style={{ whiteSpace: 'pre-wrap' }}>{text}</p>
            )}
            {nextStep && <div className="alert alert-light py-2 small mb-2"><b>Suggested next step:</b> {nextStep}</div>}
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <CButton size="sm" color="primary" variant="ghost" onClick={async () => { await navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                {copied ? '✓ Copied' : 'Copy'}
              </CButton>
              {modeNote && <span className="small text-body-secondary">{modeNote}</span>}
              {meta?.note && <span className="small text-warning-emphasis">{meta.note}</span>}
            </div>
            {basedOn && basedOn.length > 0 && <div className="small text-body-secondary mt-2">Based on: {basedOn.join(' · ')}</div>}
          </>
        )}
      </CCardBody>
    </CCard>
  );
}
export default AiDraftCard;
