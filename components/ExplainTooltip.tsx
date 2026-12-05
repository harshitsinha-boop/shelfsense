'use client';
import { CTooltip } from '@coreui/react';
import { explain } from '@/lib/explain';

/** <Explain term="risk score">Risk score</Explain> -> label + ⓘ with a one-sentence plain-English tooltip. */
export function Explain({ term, children, text }: { term: string; children?: React.ReactNode; text?: string }) {
  const tip = text ?? explain(term) ?? `No definition yet for "${term}" – add it to lib/explain.ts`;
  return (
    <span>
      {children ?? term}
      <CTooltip content={tip} placement="top">
        <button type="button" className="explain-i" aria-label={`What is ${term}? ${tip}`}>
          ⓘ
        </button>
      </CTooltip>
    </span>
  );
}
export default Explain;
