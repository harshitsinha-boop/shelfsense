import { CCard, CCardBody, CTable, CTableBody, CTableDataCell, CTableHead, CTableHeaderCell, CTableRow } from '@coreui/react';
import { integrationRows } from '@/lib/integrations/registry';
import { StatusPill } from './StatusPill';

export function IntegrationsCard() {
  const rows = integrationRows();
  return (
    <CCard className="mb-4"><CCardBody>
      <h2 className="h5">Integrations</h2>
      <p className="small text-body-secondary">● live = keys are set and messages really send · ○ mock = no keys, so actions are logged to the Outbox as “would have sent…”.</p>
      <div className="table-responsive">
        <CTable align="middle" small>
          <CTableHead><CTableRow><CTableHeaderCell>Tool</CTableHeaderCell><CTableHeaderCell>What it does here</CTableHeaderCell><CTableHeaderCell>Status</CTableHeaderCell><CTableHeaderCell>Free-tier limit</CTableHeaderCell><CTableHeaderCell>Docs</CTableHeaderCell></CTableRow></CTableHead>
          <CTableBody>
            {rows.map((r) => (
              <CTableRow key={r.key}>
                <CTableDataCell className="fw-semibold">{r.name}</CTableDataCell>
                <CTableDataCell>{r.does}</CTableDataCell>
                <CTableDataCell><StatusPill tone={r.status === 'live' ? 'good' : r.status === 'built-in' ? 'info' : 'neutral'}>{r.status === 'live' ? '● live' : r.status === 'built-in' ? 'built-in' : '○ mock'}</StatusPill></CTableDataCell>
                <CTableDataCell className="small">{r.freeTier}</CTableDataCell>
                <CTableDataCell><a href={r.docs} target="_blank" rel="noreferrer">docs ↗</a></CTableDataCell>
              </CTableRow>
            ))}
          </CTableBody>
        </CTable>
      </div>
    </CCardBody></CCard>
  );
}
