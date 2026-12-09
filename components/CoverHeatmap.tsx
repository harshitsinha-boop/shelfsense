'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CButton, CFormInput, CFormSelect } from '@coreui/react';
import { coverStatus, STATUS_LABEL, type CoverStatus } from '@/lib/planning/projection';
import type { HeatCell } from '@/lib/sku';

export interface HeatStore { storeId: string; name: string }

const fmtCover = (d: number) => (d >= 99.5 ? '99+' : d < 10 ? d.toFixed(1) : String(Math.round(d)));

interface Row { skuId: string; name: string; category: string; severity: number; cells: Record<string, HeatCell> }

/** Days of cover for every SKU in every dark store, coloured against the supplier lead time. Click a cell to open that SKU. */
export function CoverHeatmap({ cells, stores, pageSize = 40 }: { cells: HeatCell[]; stores: HeatStore[]; pageSize?: number }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState<'' | CoverStatus>('');
  const [all, setAll] = useState(false);

  const rows = useMemo(() => {
    const by = new Map<string, Row>();
    for (const c of cells) {
      const r = by.get(c.skuId) ?? { skuId: c.skuId, name: c.name, category: c.category, severity: Infinity, cells: {} };
      r.cells[c.storeId] = c;
      r.severity = Math.min(r.severity, c.coverDays - c.leadTimeDays);
      by.set(c.skuId, r);
    }
    return [...by.values()].sort((a, b) => a.severity - b.severity || a.name.localeCompare(b.name));
  }, [cells]);

  const cats = useMemo(() => Array.from(new Set(rows.map((r) => r.category))).sort(), [rows]);
  const view = useMemo(() => rows.filter((r) =>
    (!cat || r.category === cat) &&
    (!q.trim() || `${r.name} ${r.skuId}`.toLowerCase().includes(q.toLowerCase())) &&
    (!status || Object.values(r.cells).some((c) => coverStatus(c.coverDays, c.leadTimeDays) === status))), [rows, q, cat, status]);
  const shown = all ? view : view.slice(0, pageSize);

  const counts = useMemo(() => {
    const n: Record<CoverStatus, number> = { red: 0, amber: 0, green: 0, over: 0 };
    for (const c of cells) n[coverStatus(c.coverDays, c.leadTimeDays)]++;
    return n;
  }, [cells]);

  return (
    <div data-tour="heatmap">
      <div className="d-flex flex-wrap gap-2 align-items-end mb-2">
        <div style={{ minWidth: 200 }}><CFormInput size="sm" placeholder="Search product…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" /></div>
        <CFormSelect size="sm" style={{ width: 'auto' }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter by category">
          <option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}
        </CFormSelect>
        <CFormSelect size="sm" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value as '' | CoverStatus)} aria-label="Filter by status">
          <option value="">Any status</option>
          {(Object.keys(STATUS_LABEL) as CoverStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </CFormSelect>
        <span className="small text-body-secondary ms-auto">{view.length} of {rows.length} products</span>
      </div>

      <div className="heat-legend d-flex flex-wrap gap-2 small mb-3" aria-label="Legend">
        {(Object.keys(STATUS_LABEL) as CoverStatus[]).map((s) => (
          <span key={s}><span className={`heat-swatch heat-${s}`} aria-hidden />{STATUS_LABEL[s]} <b>{counts[s]}</b></span>
        ))}
      </div>

      <div className="heat-grid" role="table" aria-label="Days of cover by product and dark store">
        <div className="heat-row heat-head" role="row">
          <div role="columnheader">Product</div>
          {stores.map((s) => <div role="columnheader" key={s.storeId} className="text-center">{s.name}</div>)}
        </div>
        {shown.map((r) => (
          <div className="heat-row" role="row" key={r.skuId}>
            <div role="rowheader" className="text-truncate" title={`${r.name} (${r.skuId})`}>
              <Link href={`/sku/${r.skuId}`} className="text-reset text-decoration-none">{r.name}</Link>
            </div>
            {stores.map((s) => {
              const c = r.cells[s.storeId];
              if (!c) return <div key={s.storeId} role="cell" />;
              const st = coverStatus(c.coverDays, c.leadTimeDays);
              return (
                <Link key={s.storeId} role="cell" href={`/sku/${r.skuId}?store=${s.storeId}`} className={`heat-cell heat-${st}`}
                  title={`${r.name}, ${s.name}: ${c.coverDays.toFixed(1)} days of cover, lead time ${c.leadTimeDays} days. ${STATUS_LABEL[st]}.`}
                  aria-label={`${r.name}, ${s.name}: ${c.coverDays.toFixed(1)} days of cover. ${STATUS_LABEL[st]}.`}>
                  {fmtCover(c.coverDays)}d{c.abc === 'A' ? <sup>A</sup> : null}
                </Link>
              );
            })}
          </div>
        ))}
        {!shown.length && <div className="text-body-secondary p-3">No products match.</div>}
      </div>
      {view.length > pageSize && (
        <div className="mt-2"><CButton size="sm" color="secondary" variant="outline" onClick={() => setAll((a) => !a)}>{all ? `Show the ${pageSize} most urgent` : `Show all ${view.length}`}</CButton></div>
      )}
      <p className="small text-body-secondary mt-2 mb-0">Cells show days of cover (stock on hand ÷ forecast daily sales); a small <sup>A</sup> marks a top-selling SKU. Sorted by how far each product’s tightest store is below its supplier lead time.</p>
    </div>
  );
}
export default CoverHeatmap;
