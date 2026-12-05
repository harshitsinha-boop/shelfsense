import { CTable, CTableBody, CTableDataCell, CTableHead, CTableHeaderCell, CTableRow } from '@coreui/react';
import type { EvalRow } from '@/lib/queries';
import { StatusPill } from './StatusPill';
import { Explain } from './ExplainTooltip';

export function EvalsTable({ rows }: { rows: EvalRow[] }) {
  return (
    <div className="table-responsive">
      <CTable align="middle">
        <CTableHead><CTableRow><CTableHeaderCell>Suite</CTableHeaderCell><CTableHeaderCell>Metric</CTableHeaderCell><CTableHeaderCell className="text-end">Result</CTableHeaderCell><CTableHeaderCell className="text-end">Target</CTableHeaderCell><CTableHeaderCell>Status</CTableHeaderCell><CTableHeaderCell>What it means</CTableHeaderCell></CTableRow></CTableHead>
        <CTableBody>
          {rows.map((r) => (
            <CTableRow key={r.metric}>
              <CTableDataCell>{r.suite}</CTableDataCell>
              <CTableDataCell><Explain term={r.metric} text={r.detail || undefined}>{r.label}</Explain></CTableDataCell>
              <CTableDataCell className="text-end fw-semibold">{r.value}{r.unit}</CTableDataCell>
              <CTableDataCell className="text-end text-body-secondary">{r.target === null ? '–' : `${r.target}${r.unit}`}</CTableDataCell>
              <CTableDataCell><StatusPill tone={r.target === null ? 'neutral' : r.passed ? 'good' : 'warn'}>{r.target === null ? 'info' : r.passed ? 'pass' : 'below target'}</StatusPill></CTableDataCell>
              <CTableDataCell className="small text-body-secondary">{r.detail}</CTableDataCell>
            </CTableRow>
          ))}
        </CTableBody>
      </CTable>
    </div>
  );
}
export default EvalsTable;
