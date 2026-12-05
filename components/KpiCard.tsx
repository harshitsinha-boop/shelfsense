import { CCard, CCardBody } from '@coreui/react';
import { Explain } from './ExplainTooltip';

export function KpiCard({
  label,
  value,
  sub,
  term,
  tone = 'primary',
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  /** glossary term → adds an ⓘ tooltip to the label */
  term?: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'info';
}) {
  return (
    <CCard className={`h-100 border-top border-top-3 border-top-${tone}`}>
      <CCardBody>
        <div className="text-body-secondary small text-uppercase fw-semibold">{term ? <Explain term={term}>{label}</Explain> : label}</div>
        <div className="fs-2 fw-semibold">{value}</div>
        {sub && <div className="text-body-secondary small">{sub}</div>}
      </CCardBody>
    </CCard>
  );
}
export default KpiCard;
