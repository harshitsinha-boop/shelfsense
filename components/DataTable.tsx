'use client';
import { useMemo, useState } from 'react';
import { CButton, CFormInput, CFormSelect, CPlaceholder, CTable, CTableBody, CTableDataCell, CTableHead, CTableHeaderCell, CTableRow } from '@coreui/react';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  render?: (row: T) => React.ReactNode;
  /** value used for sorting/searching; defaults to row[key] */
  value?: (row: T) => string | number;
  align?: 'start' | 'end' | 'center';
  sortable?: boolean;
}

/** Sort / filter / search / paginate. Keyboard accessible (sortable headers are buttons). */
export function DataTable<T extends Record<string, any>>({
  columns,
  rows,
  rowKey,
  pageSize = 10,
  filter,
  loading,
  emptyText = 'No rows match.',
  defaultSort,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  pageSize?: number;
  filter?: { label: string; value: (r: T) => string };
  loading?: boolean;
  emptyText?: string;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
}) {
  const [q, setQ] = useState('');
  const [f, setF] = useState('');
  const [sort, setSort] = useState(defaultSort ?? null as { key: string; dir: 'asc' | 'desc' } | null);
  const [page, setPage] = useState(0);

  const val = (c: Column<T>, r: T) => (c.value ? c.value(r) : (r[c.key] as string | number));
  const options = useMemo(() => (filter ? Array.from(new Set(rows.map(filter.value))).sort() : []), [rows, filter]);

  const view = useMemo(() => {
    let out = rows;
    if (f && filter) out = out.filter((r) => filter.value(r) === f);
    if (q.trim()) {
      const n = q.toLowerCase();
      out = out.filter((r) => columns.some((c) => String(val(c, r) ?? '').toLowerCase().includes(n)));
    }
    if (sort) {
      const c = columns.find((x) => x.key === sort.key);
      if (c) out = [...out].sort((a, b) => {
        const x = val(c, a), y = val(c, b);
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return sort.dir === 'asc' ? r : -r;
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, f, sort, columns, filter]);

  const pages = Math.max(1, Math.ceil(view.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const slice = view.slice(cur * pageSize, cur * pageSize + pageSize);

  return (
    <div>
      <div className="d-flex gap-2 flex-wrap mb-3">
        <CFormInput type="search" placeholder="Search…" aria-label="Search table" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} style={{ maxWidth: 260 }} />
        {filter && (
          <CFormSelect aria-label={`Filter by ${filter.label}`} value={f} onChange={(e) => { setF(e.target.value); setPage(0); }} style={{ maxWidth: 200 }}>
            <option value="">All {filter.label}</option>
            {options.map((o) => <option key={o}>{o}</option>)}
          </CFormSelect>
        )}
        <div className="ms-auto small text-body-secondary align-self-center">{view.length} rows</div>
      </div>
      <div className="table-responsive">
        <CTable hover align="middle" className="mb-2">
          <CTableHead>
            <CTableRow>
              {columns.map((c) => (
                <CTableHeaderCell key={c.key} className={c.align ? `text-${c.align}` : ''} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  {c.sortable === false ? c.header : (
                    <button type="button" className="btn btn-link p-0 text-reset text-decoration-none fw-semibold sortable"
                      onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'desc' }))}>
                      {c.header}{sort?.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                    </button>
                  )}
                </CTableHeaderCell>
              ))}
            </CTableRow>
          </CTableHead>
          <CTableBody>
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <CTableRow key={i}>{columns.map((c) => <CTableDataCell key={c.key}><CPlaceholder animation="glow"><CPlaceholder xs={9} /></CPlaceholder></CTableDataCell>)}</CTableRow>
                ))
              : slice.map((r) => (
                  <CTableRow key={rowKey(r)}>
                    {columns.map((c) => <CTableDataCell key={c.key} className={c.align ? `text-${c.align}` : ''}>{c.render ? c.render(r) : String(r[c.key] ?? '')}</CTableDataCell>)}
                  </CTableRow>
                ))}
            {!loading && slice.length === 0 && <CTableRow><CTableDataCell colSpan={columns.length} className="text-center text-body-secondary py-4">{emptyText}</CTableDataCell></CTableRow>}
          </CTableBody>
        </CTable>
      </div>
      <div className="d-flex justify-content-between align-items-center">
        <span className="small text-body-secondary">Page {cur + 1} of {pages}</span>
        <div className="d-flex gap-2">
          <CButton size="sm" color="secondary" variant="outline" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</CButton>
          <CButton size="sm" color="secondary" variant="outline" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</CButton>
        </div>
      </div>
    </div>
  );
}
export default DataTable;
