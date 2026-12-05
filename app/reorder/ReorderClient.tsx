'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CAlert, CButton, CCard, CCardBody, CCardHeader, CCol, CFormInput, CFormRange, CFormSwitch, CProgress, CRow } from '@coreui/react';
import { CChart } from '@coreui/react-chartjs';
import { inr, pct } from '@/lib/format';
import { floorBreaches, snapQty, spend as spendOf, stepDown, stepUp, totalProtected } from '@/lib/planning/plan';
import { poCsv, type PoLine } from '@/lib/po-csv';
import { KpiCard } from '@/components/KpiCard';
import { Explain } from '@/components/ExplainTooltip';
import { useSendToast } from '@/components/OutboxToast';
import { useChartTheme } from '@/components/SkuCharts';
import type { SendResult } from '@/lib/integrations/types';
import type { CurvePoint, ReorderLine, SolveReply, SupplierInfo } from './types';

const LAKH = 1e5;

function QtyStepper({ value, pack, moq, label, onCommit }: { value: number; pack: number; moq: number; label: string; onCommit: (q: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => { const q = snapQty(Number(text), pack, moq); setText(String(q)); onCommit(q); };
  return (
    <div className="input-group input-group-sm" style={{ width: 150 }}>
      <button type="button" className="btn btn-outline-secondary" aria-label={`One pack fewer: ${label}`} onClick={() => onCommit(stepDown(value, pack, moq))}>−</button>
      <input className="form-control text-center px-1" inputMode="numeric" value={text} aria-label={`Units to order: ${label}`}
        onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ''))} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      <button type="button" className="btn btn-outline-secondary" aria-label={`One pack more: ${label}`} onClick={() => onCommit(stepUp(value, pack, moq))}>+</button>
    </div>
  );
}

export function ReorderClient({ lines, suppliers, curve, usdToInr, fxNote, asOf, liveEmail }: { lines: ReorderLine[]; suppliers: SupplierInfo[]; curve: CurvePoint[]; usdToInr: number; fxNote: string; asOf: string; liveEmail: boolean }) {
  const toast = useSendToast();
  const t = useChartTheme();
  const caps = useMemo(() => Object.fromEntries(suppliers.map((s) => [s.supplierId, s.truckCapacityUnits])), [suppliers]);
  const needUsd = useMemo(() => lines.reduce((s, l) => s + l.orderQty * l.cost, 0), [lines]);
  const fullProtectedUsd = useMemo(() => totalProtected(lines, Object.fromEntries(lines.map((l) => [l.id, l.orderQty]))), [lines]);
  const maxBudget = Math.ceil((needUsd * usdToInr) / LAKH / 0.5) * 0.5 * LAKH;

  const [budgetInr, setBudgetInr] = useState(Math.min(10 * LAKH, maxBudget));
  const [sol, setSol] = useState<SolveReply | null>(null);
  const [edits, setEdits] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [sending, setSending] = useState(false);
  const [passcode, setPasscode] = useState('');
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL('./po.worker.ts', import.meta.url));
    w.onmessage = (e: MessageEvent<SolveReply>) => {
      if (e.data.id !== seq.current) return;
      setSol(e.data); setEdits({}); setBusy(false);
    };
    worker.current = w;
    setReady(true);
    return () => { w.terminate(); worker.current = null; };
  }, []);

  useEffect(() => {
    if (!ready || !worker.current) return;
    const h = setTimeout(() => {
      const id = ++seq.current;
      setBusy(true);
      worker.current?.postMessage({ id, items: lines, budget: budgetInr / usdToInr, caps });
    }, 120);
    return () => clearTimeout(h);
  }, [ready, budgetInr, lines, usdToInr, caps]);

  const qty = useMemo(() => Object.fromEntries(lines.map((l) => [l.id, edits[l.id] ?? sol?.qty[l.id] ?? 0])), [lines, sol, edits]);
  const spendUsd = spendOf(lines, qty);
  const protectedUsd = totalProtected(lines, qty);
  const ordered = lines.filter((l) => qty[l.id] > 0);
  const breaches = floorBreaches(lines, qty);
  const edited = Object.keys(edits).length > 0;
  const truck = useMemo(() => Object.fromEntries(suppliers.map((s) => [s.supplierId, ordered.filter((l) => l.supplierId === s.supplierId).reduce((n, l) => n + qty[l.id], 0)])), [suppliers, ordered, qty]);
  const overBudget = spendUsd * usdToInr > budgetInr + 1;
  const overTrucks = suppliers.filter((s) => truck[s.supplierId] > s.truckCapacityUnits);
  const vsGreedy = sol && sol.greedy.revenueProtected > 0 ? protectedUsd / sol.greedy.revenueProtected - 1 : null;

  const groups = suppliers.map((s) => ({
    s,
    rows: lines.filter((l) => l.supplierId === s.supplierId && (showSkipped || qty[l.id] > 0)).sort((a, b) => (qty[b.id] > 0 ? 1 : 0) - (qty[a.id] > 0 ? 1 : 0) || b.revenueAtRisk - a.revenueAtRisk),
  })).filter((g) => g.rows.length);

  const poLines = (): PoLine[] => ordered.map((l) => ({
    skuId: l.skuId, name: l.name, storeId: l.storeId, storeName: l.storeName, supplierId: l.supplierId,
    supplierName: suppliers.find((s) => s.supplierId === l.supplierId)?.name ?? l.supplierId, leadTimeDays: l.leadTime, pack: l.pack, moq: l.moq,
    unitCostUsd: l.cost, qty: qty[l.id], lineCostUsd: qty[l.id] * l.cost,
  })).sort((a, b) => a.supplierId.localeCompare(b.supplierId) || a.name.localeCompare(b.name));

  const download = () => {
    const blob = new Blob([poCsv(poLines(), usdToInr)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `shelfsense-po-${asOf}.csv`; a.click();
    URL.revokeObjectURL(a.href);
  };

  const approve = useCallback(async () => {
    setSending(true);
    try {
      const r = await fetch('/api/po/send', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lines: ordered.map((l) => ({ skuId: l.skuId, storeId: l.storeId, qty: qty[l.id] })), budgetInr, passcode }) });
      const j = (await r.json()) as { error?: string; result?: SendResult };
      toast(j.result ?? j.error ?? 'Could not send');
    } catch {
      toast('Could not reach the server. Try again.');
    } finally {
      setSending(false);
    }
  }, [ordered, qty, budgetInr, passcode, toast]);

  const chart = useMemo(() => {
    const x = (usd: number) => (usd * usdToInr) / LAKH, y = (usd: number) => (usd * usdToInr) / LAKH;
    return {
      datasets: [
        { label: 'Optimiser (exact PuLP solution)', data: curve.map((c) => ({ x: x(c.budgetUsd), y: y(c.protectedUsd) })), borderColor: t.forecast, backgroundColor: t.forecast, borderWidth: 2.4, pointRadius: 0, tension: 0.15 },
        { label: 'Greedy: biggest risk first', data: curve.map((c) => ({ x: x(c.budgetUsd), y: y(c.greedyUsd) })), borderColor: t.btLine, borderDash: [6, 4], borderWidth: 2, pointRadius: 0, tension: 0.15 },
        { label: 'Your plan', data: [{ x: budgetInr / LAKH, y: y(protectedUsd) }], borderColor: t.price, backgroundColor: t.price, pointRadius: 7, pointHoverRadius: 8, showLine: false },
      ],
    };
  }, [curve, usdToInr, budgetInr, protectedUsd, t]);

  const chartOptions = {
    maintainAspectRatio: false,
    parsing: false as const,
    scales: {
      x: { type: 'linear' as const, ticks: { color: t.text }, grid: { color: t.grid }, title: { display: true, text: 'Budget (₹ lakh)', color: t.text } },
      y: { beginAtZero: true, ticks: { color: t.text }, grid: { color: t.grid }, title: { display: true, text: 'Revenue protected (₹ lakh)', color: t.text } },
    },
    plugins: { legend: { position: 'bottom' as const, labels: { color: t.text, boxWidth: 14 } } },
  };

  const presets = [5, 10, 15, 20].map((l) => l * LAKH).filter((b) => b < maxBudget);

  return (
    <>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
        <h1 className="h3 mb-0 me-auto">Reorder desk</h1>
        <CButton color="primary" disabled={sending || busy || !ordered.length} onClick={approve}>{sending ? 'Sending…' : '✉ Approve & email me'}</CButton>
        <CButton color="secondary" variant="outline" disabled={busy || !ordered.length} onClick={download}>⬇ Download CSV</CButton>
        {edited && <CButton color="secondary" variant="ghost" onClick={() => setEdits({})}>↺ Reset to optimiser plan</CButton>}
      </div>
      <p className="text-body-secondary">Set the cash you can spend this week. The optimiser chooses which orders to place so the most revenue is protected, inside the supplier truck limits and pack sizes. Edit any quantity and the totals follow.</p>
      {liveEmail && <div className="mb-2" style={{ maxWidth: 260 }}><CFormInput type="password" size="sm" placeholder="Demo passcode (live email is on)" aria-label="Demo passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} /></div>}

      <CCard className="mb-3" data-tour="budget"><CCardBody>
        <div className="d-flex flex-wrap align-items-baseline gap-3 mb-1">
          <label htmlFor="budget" className="fw-semibold">Budget for this week’s purchase order</label>
          <span className="fs-4 fw-semibold">{inr(budgetInr)}</span>
          <span className="small text-body-secondary">The full policy order would cost {inr(needUsd * usdToInr)} ({lines.length} lines).</span>
        </div>
        <CFormRange id="budget" min={LAKH} max={maxBudget} step={10000} value={budgetInr} onChange={(e) => setBudgetInr(Number(e.target.value))} aria-label="Weekly purchase budget in rupees" />
        <div className="d-flex flex-wrap gap-2 mt-1">
          {presets.map((b) => <CButton key={b} size="sm" color="secondary" variant={b === budgetInr ? undefined : 'outline'} onClick={() => setBudgetInr(b)}>{inr(b)}</CButton>)}
          <CButton size="sm" color="secondary" variant={budgetInr === maxBudget ? undefined : 'outline'} onClick={() => setBudgetInr(maxBudget)}>Everything the policy asks for</CButton>
        </div>
      </CCardBody></CCard>

      <CRow className="g-3 mb-3">
        <CCol sm={6} lg={3}><KpiCard label="Planned spend" value={inr(spendUsd * usdToInr)} sub={`${pct(budgetInr ? (spendUsd * usdToInr) / budgetInr : 0)} of the budget`} tone={overBudget ? 'danger' : 'primary'} /></CCol>
        <CCol sm={6} lg={3}><KpiCard label="Revenue protected" term="revenue at risk" value={inr(protectedUsd * usdToInr)} sub={`${pct(fullProtectedUsd ? protectedUsd / fullProtectedUsd : 0)} of the most this order could protect`} tone="success" /></CCol>
        <CCol sm={6} lg={3}><KpiCard label="Lines to order" value={`${ordered.length} / ${lines.length}`} sub={breaches ? `${breaches} top-selling lines left short` : 'every top-selling line is covered'} tone={breaches ? 'warning' : 'info'} /></CCol>
        <CCol sm={6} lg={3}><KpiCard label="Versus greedy" value={vsGreedy === null ? '–' : `${vsGreedy >= 0 ? '+' : ''}${(vsGreedy * 100).toFixed(0)}%`} sub={sol ? `more protected than “biggest risk first” · solved in ${sol.ms.toFixed(0)} ms in your browser${edited ? ' (before your edits)' : ''}` : 'solving…'} tone="info" /></CCol>
      </CRow>

      {(overBudget || overTrucks.length > 0) && (
        <CAlert color="warning" className="small">
          {overBudget && <div>Your edits take the plan <b>{inr(spendUsd * usdToInr - budgetInr)}</b> over budget.</div>}
          {overTrucks.map((s) => <div key={s.supplierId}>{s.name}: {truck[s.supplierId]} units is over the {s.truckCapacityUnits}-unit truck limit.</div>)}
        </CAlert>
      )}

      <CRow className="g-3 mb-3">
        <CCol lg={7}>
          <CCard className="h-100"><CCardHeader><strong>What each extra rupee of budget buys</strong><div className="small text-body-secondary">Revenue protected at every budget, for the best plan and for the simple rule.</div></CCardHeader>
            <CCardBody><div style={{ height: 280 }} role="img" aria-label="Revenue protected against budget"><CChart type="line" data={chart} options={chartOptions} style={{ position: 'relative', height: '100%' }} /></div>
              <div className="small text-body-secondary mt-2">Past about ₹{Math.round(needUsd * usdToInr / LAKH)} lakh the curve goes flat: everything worth ordering is already ordered.</div></CCardBody></CCard>
        </CCol>
        <CCol lg={5}>
          <CCard className="h-100"><CCardHeader><strong>Supplier trucks</strong><div className="small text-body-secondary">Units in this plan against each supplier’s weekly truck limit (simulated).</div></CCardHeader>
            <CCardBody>
              {suppliers.map((s) => {
                const used = truck[s.supplierId] ?? 0, p = Math.min(100, (used / s.truckCapacityUnits) * 100);
                return (
                  <div key={s.supplierId} className="mb-3">
                    <div className="d-flex justify-content-between small"><span>{s.name} · {s.leadTimeDays}-day lead time</span><span>{used.toLocaleString('en-IN')} / {s.truckCapacityUnits.toLocaleString('en-IN')} units</span></div>
                    <CProgress value={p} color={used > s.truckCapacityUnits ? 'danger' : p > 85 ? 'warning' : 'primary'} aria-label={`${s.name} truck usage`} />
                  </div>
                );
              })}
            </CCardBody></CCard>
        </CCol>
      </CRow>

      <div className="d-flex align-items-center gap-3 mb-2">
        <h2 className="h5 mb-0 me-auto">The plan, by supplier</h2>
        <CFormSwitch label={`Show lines the plan skips (${lines.length - ordered.length})`} checked={showSkipped} onChange={(e) => setShowSkipped(e.target.checked)} />
      </div>
      {!sol && <p className="text-body-secondary">Solving…</p>}
      {groups.map(({ s, rows }) => {
        const mine = ordered.filter((l) => l.supplierId === s.supplierId);
        return (
          <CCard className="mb-3" key={s.supplierId}>
            <CCardHeader className="d-flex flex-wrap gap-3 align-items-baseline">
              <strong>{s.name}</strong>
              <span className="small text-body-secondary">{s.leadTimeDays}-day lead time · {mine.length} lines · {(truck[s.supplierId] ?? 0).toLocaleString('en-IN')} units · {inr(mine.reduce((n, l) => n + qty[l.id] * l.cost, 0) * usdToInr)}</span>
            </CCardHeader>
            <CCardBody className="p-0">
              <div className="table-responsive">
                <table className="table table-sm align-middle mb-0 small">
                  <thead><tr><th>Product</th><th>Store</th><th title="Top sellers (A) get the highest service level"><Explain term="abc">Class</Explain></th><th className="text-end">Policy qty</th><th>Order</th><th className="text-end">Cost</th><th className="text-end">Revenue protected</th></tr></thead>
                  <tbody>
                    {rows.map((l) => {
                      const q = qty[l.id];
                      return (
                        <tr key={l.id} className={q === 0 ? 'text-body-secondary' : undefined}>
                          <td><Link href={`/sku/${l.skuId}?store=${l.storeId}`}>{l.name}</Link></td>
                          <td>{l.storeName}</td>
                          <td>{l.abc}</td>
                          <td className="text-end">{l.orderQty}</td>
                          <td>
                            <QtyStepper value={q} pack={l.pack} moq={l.moq} label={`${l.name}, ${l.storeName}`} onCommit={(v) => setEdits((e) => ({ ...e, [l.id]: v }))} />
                            <div className="text-body-secondary" style={{ fontSize: '.7rem' }}>packs of {l.pack}, minimum {l.moq}{edits[l.id] !== undefined && <b className="text-warning"> · edited</b>}</div>
                          </td>
                          <td className="text-end">{inr(q * l.cost * usdToInr, false)}</td>
                          <td className="text-end">{inr(totalProtected([l], { [l.id]: q }) * usdToInr, false)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CCardBody>
          </CCard>
        );
      })}

      <details className="small text-body-secondary mb-4">
        <summary>How the plan is chosen, and what it assumes</summary>
        <ul className="mt-2">
          <li>Every unit is worth the revenue it protects: units that cover expected demand are worth more than the safety stock on top, and units beyond the order-up-to level are worth nothing. That is a concave curve, so the solver buys the best-value packs first.</li>
          <li>Constraints: your budget, whole packs, a minimum order per line (or nothing), and each supplier’s truck limit. Top-selling lines are kept above their expected-demand tier unless the budget makes that impossible, in which case it is flagged as “left short”.</li>
          <li>Your browser solves a linear-programming relaxation and then rounds to packs and fills the remaining budget. It lands within 1% of the exact optimum computed offline with PuLP + HiGHS, which is what the solid line shows.</li>
          <li>Stock levels, lead times, minimum orders and truck limits are simulated. Money is converted at {fxNote.toLowerCase()}.</li>
        </ul>
      </details>
    </>
  );
}
