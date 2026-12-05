'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CButton, CCard, CCardBody, CCardHeader, CCol, CNav, CNavItem, CNavLink, CRow } from '@coreui/react';
import { actionSentence, fmtDay, type ActionRow } from '@/lib/actions';
import { inr, pct } from '@/lib/format';
import { coverStatus, STATUS_LABEL, type CoverStatus } from '@/lib/planning/projection';
import type { SkuDetail } from '@/lib/sku';
import { AiDraftCard, type AiMetaInfo } from '@/components/AiDraftCard';
import { DemandChart, StockChart } from '@/components/SkuCharts';
import { Explain } from '@/components/ExplainTooltip';
import { StatusPill, type Tone } from '@/components/StatusPill';
import { WhyPanel } from '@/components/WhyPanel';

const TONE: Record<CoverStatus, Tone> = { red: 'bad', amber: 'warn', green: 'good', over: 'info' };
const SERVICE = { A: 0.98, B: 0.95, C: 0.9 } as const;

interface Narr { loading?: boolean; error?: string; headline?: string; why?: string; next_step?: string; basedOn?: string[]; meta?: AiMetaInfo }

export function SkuClient({ d, usdToInr, initialStore }: { d: SkuDetail; usdToInr: number; initialStore?: string }) {
  const [storeId, setStoreId] = useState(d.stores.some((s) => s.storeId === initialStore) ? (initialStore as string) : d.stores[0].storeId);
  const [why, setWhy] = useState(false);
  const [narr, setNarr] = useState<Record<string, Narr>>({});
  const asked = useRef(new Set<string>());

  const s = d.stores.find((x) => x.storeId === storeId)!;
  const rec: ActionRow | undefined = s.recs[0];
  const money = (usd: number) => inr(usd * usdToInr);

  useEffect(() => {
    if (!rec || asked.current.has(rec.recId)) return;
    asked.current.add(rec.recId);
    setNarr((m) => ({ ...m, [rec.recId]: { loading: true } }));
    fetch('/api/rec/narrative', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recId: rec.recId }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not write this up'); return j; })
      .then((j) => setNarr((m) => ({ ...m, [rec.recId]: { ...j.narrative, basedOn: j.basedOn, meta: j.meta } })))
      .catch((e: Error) => setNarr((m) => ({ ...m, [rec.recId]: { error: e.message } })));
  }, [rec]);

  const n = rec ? narr[rec.recId] : undefined;
  const p = s.p;
  const status = coverStatus(p.coverDays, s.supply.leadTimeDays);
  const rows: [React.ReactNode, React.ReactNode][] = [
    [<Explain key="a" term="abc">Class</Explain>, `${p.classLabel} (${p.abc}${p.xyz})`],
    [<Explain key="s" term="service level">Service level</Explain>, `${pct(SERVICE[p.abc as 'A' | 'B' | 'C'] ?? 0.95)} (z = ${p.z.toFixed(2)})`],
    [<Explain key="l" term="lead time">Supplier lead time</Explain>, `${s.supplier.name}, ${s.supply.leadTimeDays} days`],
    ['Forecast demand', `${p.meanDaily.toFixed(1)} units a day (±${p.sigma.toFixed(1)} typical daily miss)`],
    [<Explain key="d" term="days of cover">Days of cover</Explain>, `${p.coverDays.toFixed(1)} days`],
    ['Stock', `${p.onHand} on hand${p.onOrder > 0 ? `, ${p.onOrder} arriving in ${p.eta} days` : ', nothing on order'}`],
    [<Explain key="ss" term="safety stock">Safety stock</Explain>, `${Math.round(p.safetyStock)} units`],
    [<Explain key="r" term="reorder point">Reorder point</Explain>, `${Math.round(p.rop)} units`],
    [<Explain key="o" term="order-up-to">Order-up-to level</Explain>, `${Math.round(p.orderUpTo)} units`],
    ['Chance of running out in 7 days', pct(p.risk7)],
    [<Explain key="rr" term="revenue at risk">Revenue at risk (7 days)</Explain>, money(p.revenueAtRiskUsd)],
    [<Explain key="pk" term="pack">Pack / <span title="Minimum order quantity">MOQ</span></Explain>, `${s.supply.pack} / ${s.supply.moq} units`],
    ['Unit cost → shelf price', `${inr(s.supply.costUsd * usdToInr, false)} → ${inr(s.supply.priceUsd * usdToInr, false)}`],
    ...(p.needsOrder ? [['Policy order', `${p.orderQty} units (${money(p.orderCostUsd)}), order ${p.orderByDay === 0 ? 'today' : `by ${fmtDay(s.live[Math.max(0, p.orderByDay - 1)]?.d ?? d.asOf)}`}`] as [string, string]] : []),
    ...(p.overstockUnits > 0 ? [[<Explain key="ov" term="overstock">Overstock</Explain>, `${Math.round(p.overstockUnits)} units, ${money(p.overstockUsd)} at cost`] as [React.ReactNode, string]] : []),
  ];

  return (
    <>
      <div className="mb-2"><Link href="/" className="small">← Control tower</Link></div>
      <h1 className="h3 mb-0">{d.name}</h1>
      <p className="text-body-secondary mb-3">{d.category} · {d.skuId}</p>

      <CNav variant="pills" className="mb-3 gap-2" role="tablist" aria-label="Dark store">
        {d.stores.map((x) => {
          const st = coverStatus(x.p.coverDays, x.supply.leadTimeDays);
          return (
            <CNavItem key={x.storeId}>
              <CNavLink as="button" active={x.storeId === storeId} onClick={() => setStoreId(x.storeId)} role="tab" aria-selected={x.storeId === storeId}>
                {x.storeName} <StatusPill tone={TONE[st]}>{x.p.coverDays.toFixed(1)}d</StatusPill>
              </CNavLink>
            </CNavItem>
          );
        })}
      </CNav>
      <p className="small text-body-secondary">{STATUS_LABEL[status]}. {s.storeName} sells {p.meanDaily.toFixed(1)} units a day of this SKU.</p>

      <CRow className="g-3 mb-3">
        <CCol lg={8}><DemandChart store={s} events={d.events} asOf={d.asOf} usdToInr={usdToInr} /></CCol>
        <CCol lg={4}>
          {rec ? (<div className="d-flex flex-column gap-2 h-100">
            <AiDraftCard
              title={`Recommendation: ${rec.type === 'ORDER' ? 'order' : rec.type === 'TRANSFER' ? 'transfer' : rec.type === 'PAUSE_PROMO' ? 'pause promo' : 'mark down'}`}
              subject={n?.headline}
              body={n?.why}
              nextStep={n?.next_step}
              subjectLabel=""
              basedOn={rec ? [`${p.onHand} on hand`, `${s.supply.leadTimeDays}-day lead time`, `forecast ${p.meanDaily.toFixed(1)}/day`, `${pct(p.risk7)} chance of running out in 7 days`] : undefined}
              meta={n?.meta}
              loading={n?.loading || (!n && !!rec)}
              error={n?.error}
              emptyHint="Writing this up…"
            />
            {n?.basedOn && <details className="small text-body-secondary px-2"><summary>Every fact the write-up was given</summary><ul className="mt-2 mb-0">{n.basedOn.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
          </div>) : (
            <CCard className="h-100"><CCardHeader><strong>No action needed</strong></CCardHeader><CCardBody>
              <p className="mb-2">{s.storeName} holds {p.onHand} units, which is {p.coverDays.toFixed(1)} days of cover against a {s.supply.leadTimeDays}-day lead time.</p>
              <p className="mb-0 text-body-secondary">Stock stays above the reorder point of {Math.round(p.rop)} units, so the policy does not order this week.</p>
            </CCardBody></CCard>
          )}
        </CCol>
      </CRow>

      <CRow className="g-3 mb-3">
        <CCol lg={8}><StockChart store={s} asOf={d.asOf} /></CCol>
        <CCol lg={4}>
          <CCard className="h-100">
            <CCardHeader className="d-flex align-items-center"><strong>The numbers behind it</strong>
              {rec && <CButton size="sm" color="primary" variant="outline" className="ms-auto" onClick={() => setWhy(true)}>Why this action?</CButton>}
            </CCardHeader>
            <CCardBody className="p-0">
              <table className="table table-sm mb-0 small"><tbody>
                {rows.map(([k, v], i) => <tr key={i}><th scope="row" className="fw-normal text-body-secondary ps-3">{k}</th><td className="pe-3">{v}</td></tr>)}
              </tbody></table>
            </CCardBody>
          </CCard>
        </CCol>
      </CRow>

      {s.recs.length > 1 && (
        <CCard className="mb-3"><CCardBody>
          <strong>Other suggestions for {s.storeName}</strong>
          <ul className="mb-0 mt-2">{s.recs.slice(1).map((a) => <li key={a.recId}>{actionSentence(a, usdToInr)}</li>)}</ul>
        </CCardBody></CCard>
      )}

      <WhyPanel open={why} onClose={() => setWhy(false)} title={`${d.name}, ${s.storeName}`} value={rec ? actionSentence(rec, usdToInr) : undefined} drivers={rec ? rec.drivers.map((x) => x.text) : []}
        basedOn={rec ? [`${p.onHand} on hand`, `${s.supply.leadTimeDays}-day lead time`, `forecast ${p.meanDaily.toFixed(1)}/day`] : undefined} />
    </>
  );
}
