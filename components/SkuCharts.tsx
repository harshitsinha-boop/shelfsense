'use client';
import { useEffect, useMemo, useState } from 'react';
import { CCard, CCardBody, CCardHeader, CFormSwitch } from '@coreui/react';
import { CChart } from '@coreui/react-chartjs';
import { Chart as ChartJS } from 'chart.js';
import { fmtDay } from '@/lib/actions';
import { firstZeroDay, projectStock } from '@/lib/planning/projection';
import type { SkuDetail, SkuStore } from '@/lib/sku';

/** Canvas text can't read CSS variables, so set the house fonts once. */
ChartJS.defaults.font.family = '"Space Mono", ui-monospace, monospace';
ChartJS.defaults.font.size = 11;

/** Light/dark colours for canvas charts (CSS variables don't reach a canvas). Follows the app's theme toggle. */
export function useChartTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.getAttribute('data-coreui-theme') === 'dark');
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-coreui-theme'] });
    return () => mo.disconnect();
  }, []);
  return dark
    ? { text: '#d8d2c4', grid: 'rgba(253,249,240,.12)', actual: '#fdf9f0', marker: 'rgba(253,249,240,.55)', forecast: '#ff6aa0', bandLive: 'rgba(255,106,160,.22)', bandBt: 'rgba(200,162,255,.22)', btLine: '#c8a2ff', temp: '#7cc8ff', price: '#3ddc97', ink: '#fdf9f0' }
    : { text: '#3b3731', grid: 'rgba(17,17,17,.09)', actual: '#111111', marker: 'rgba(17,17,17,.5)', forecast: '#ff3d81', bandLive: 'rgba(255,61,129,.18)', bandBt: 'rgba(200,162,255,.35)', btLine: '#8a55f0', temp: '#1f9bff', price: '#14a86b', ink: '#111111' };
}

interface Mark { index: number; label: string; color: string; row?: number; solid?: boolean }

/** Draws vertical marker lines with short labels (today, events, stock-out, order-by) straight onto the canvas. */
const markerPlugin = {
  id: 'markers',
  afterDatasetsDraw(chart: any, _args: unknown, opts: { marks?: Mark[]; text?: string }) {
    const marks = opts?.marks ?? [];
    if (!marks.length) return;
    const { ctx, chartArea, scales } = chart;
    const x = scales.x;
    ctx.save();
    ctx.font = '700 11px "Space Mono", ui-monospace, monospace';
    ctx.textBaseline = 'top';
    const rowEnd: number[] = [];                 // right edge (px) of the last label drawn on each row, so labels never overlap
    for (const m of marks) {
      const px = x.getPixelForValue(m.index);
      if (!Number.isFinite(px) || px < chartArea.left || px > chartArea.right) continue;
      ctx.strokeStyle = m.color; ctx.fillStyle = m.color; ctx.lineWidth = m.solid ? 1.5 : 1;
      ctx.setLineDash(m.solid ? [] : [3, 3]);
      ctx.beginPath(); ctx.moveTo(px, chartArea.top); ctx.lineTo(px, chartArea.bottom); ctx.stroke();
      ctx.setLineDash([]);
      const w = ctx.measureText(m.label).width;
      const flip = px + 4 + w > chartArea.right;
      const [x0, x1] = flip ? [px - 4 - w, px - 4] : [px + 4, px + 4 + w];
      let row = m.row ?? 0;
      while (row < (m.row ?? 0) + 6 && (rowEnd[row] ?? -1) > x0) row++;
      if ((rowEnd[row] ?? -1) > x0) continue;     // no free row: keep the line, skip the label
      rowEnd[row] = x1 + 4;
      ctx.textAlign = flip ? 'right' : 'left';
      ctx.fillText(m.label, flip ? px - 4 : px + 4, chartArea.top + 2 + row * 13);
    }
    ctx.restore();
  },
};

const short = (s: string, n = 16) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Actual vs forecast with 80% bands, event markers, temperature and price. */
export function DemandChart({ store, events, asOf, usdToInr }: { store: SkuStore; events: SkuDetail['events']; asOf: string; usdToInr: number }) {
  const t = useChartTheme();
  const [showTemp, setShowTemp] = useState(false);
  const [showPrice, setShowPrice] = useState(false);

  const { data, marks } = useMemo(() => {
    const labels = [...store.hist.map((h) => h.d), ...store.live.map((l) => l.d)];
    const at = new Map(labels.map((d, i) => [d, i]));
    const col = <T,>(rows: T[], key: (r: T) => string, val: (r: T) => number | null) => {
      const a: (number | null)[] = new Array(labels.length).fill(null);
      for (const r of rows) { const i = at.get(key(r)); if (i !== undefined) a[i] = val(r); }
      return a;
    };
    const base = { pointRadius: 0, borderWidth: 0 };
    const datasets: any[] = [
      { ...base, label: '80% range (earlier forecast)', data: col(store.bt, (r) => r.d, (r) => r.hi), fill: '+1', backgroundColor: t.bandBt, order: 9 },
      { ...base, label: '_bt_lo', data: col(store.bt, (r) => r.d, (r) => r.lo), fill: false, order: 9 },
      { ...base, label: '80% range (next 4 weeks)', data: col(store.live, (r) => r.d, (r) => r.hi), fill: '+1', backgroundColor: t.bandLive, order: 9 },
      { ...base, label: '_live_lo', data: col(store.live, (r) => r.d, (r) => r.lo), fill: false, order: 9 },
      { label: 'Forecast made 4 weeks earlier', data: col(store.bt, (r) => r.d, (r) => r.f), borderColor: t.btLine, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, tension: 0.15, order: 3 },
      { label: 'Forecast, next 4 weeks', data: col(store.live, (r) => r.d, (r) => r.f), borderColor: t.forecast, borderWidth: 2.5, pointRadius: 0, tension: 0.15, order: 2 },
      { label: 'Actual units sold', data: col(store.hist, (r) => r.d, (r) => r.u), borderColor: t.actual, backgroundColor: t.actual, borderWidth: 1.6, pointRadius: 1.5, tension: 0, order: 1 },
    ];
    if (showTemp) datasets.push({ label: 'Max temperature °C (right axis)', data: col(store.tmax, (r) => r.d, (r) => r.t), borderColor: t.temp, borderWidth: 1.2, pointRadius: 0, yAxisID: 'y2', order: 8 });
    if (showPrice) datasets.push({ label: 'Shelf price ₹ (hidden axis)', data: col(store.hist, (r) => r.d, (r) => r.price * usdToInr), borderColor: t.price, borderWidth: 1.4, pointRadius: 0, stepped: true, yAxisID: 'y3', order: 7 });

    const marks: Mark[] = [{ index: at.get(asOf) ?? store.hist.length - 1, label: 'Today', color: t.marker, solid: true }];
    events.forEach((e) => { const i = at.get(e.d); if (i !== undefined && i !== marks[0].index) marks.push({ index: i, label: short(e.name), color: t.marker, row: 1 }); });
    return { data: { labels: labels.map((d) => fmtDay(d).replace(/^\w+ /, '')), datasets }, marks };
  }, [store, events, asOf, usdToInr, showTemp, showPrice, t]);

  const options = {
    maintainAspectRatio: false,
    interaction: { mode: 'index' as const, intersect: false },
    scales: {
      x: { ticks: { color: t.text, maxTicksLimit: 12, maxRotation: 0 }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { color: t.text }, grid: { color: t.grid }, title: { display: true, text: 'Units per day', color: t.text } },
      y2: { display: showTemp, position: 'right' as const, ticks: { color: t.text }, grid: { drawOnChartArea: false }, title: { display: true, text: '°C', color: t.text } },
      y3: { display: false },
    },
    plugins: {
      legend: { position: 'bottom' as const, labels: { color: t.text, boxWidth: 14, filter: (i: { text: string }) => !i.text.startsWith('_') } },
      tooltip: { filter: (i: { dataset: { label?: string } }) => !(i.dataset.label ?? '').startsWith('_') },
      markers: { marks },
    },
  };

  return (
    <CCard className="h-100">
      <CCardHeader>
        <strong>Demand: what sold, and what the model expects</strong>
        <div className="small text-body-secondary">The orange dashed line is a forecast made before the last 4 real weeks, which the model never saw.</div>
        <div className="d-flex gap-4 mt-2">
          <CFormSwitch label="Temperature" checked={showTemp} onChange={(e) => setShowTemp(e.target.checked)} />
          <CFormSwitch label="Price" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
        </div>
      </CCardHeader>
      <CCardBody>
        <div style={{ height: 320 }} role="img" aria-label={`Daily units sold for ${store.storeName} with forecast and 80% range`}>
          <CChart type="line" data={data} options={options} plugins={[markerPlugin]} style={{ position: 'relative', height: '100%' }} />
        </div>
        <div className="small text-body-secondary mt-2">
          Dotted lines mark the calendar events in this window. Temperature after today is the realised weather, used as a stand-in for a forecast, so any gain from it is overstated.
        </div>
      </CCardBody>
    </CCard>
  );
}

/** Projected stock vs reorder point, with and without the recommended order. */
export function StockChart({ store, asOf }: { store: SkuStore; asOf: string }) {
  const t = useChartTheme();
  const { data, marks, zeroNo, zeroWith } = useMemo(() => {
    const f = store.live.map((l) => l.f);
    const dates = store.live.map((l) => l.d);
    const p = store.p;
    const existing = p.onOrder > 0 && p.eta >= 1 ? [{ day: Math.round(p.eta), qty: p.onOrder }] : [];
    const noOrder = projectStock(p.onHand, f, existing);
    const orderDay = p.orderByDay >= 0 ? p.orderByDay + store.supply.leadTimeDays : -1;
    const withOrder = p.needsOrder && orderDay >= 1 ? projectStock(p.onHand, f, [...existing, { day: orderDay, qty: p.orderQty }]) : null;
    const labels = dates.map((d) => fmtDay(d).replace(/^\w+ /, ''));
    const flat = (v: number) => new Array(f.length).fill(Math.round(v * 10) / 10);
    const datasets: any[] = [
      { label: 'Stock if nothing new is ordered', data: noOrder.map((v) => Math.round(v)), borderColor: t.forecast, backgroundColor: t.bandLive, fill: 'origin', borderWidth: 2.4, pointRadius: 0, tension: 0.1, order: 2 },
    ];
    if (withOrder) datasets.push({ label: 'Stock if the recommended order is placed', data: withOrder.map((v) => Math.round(v)), borderColor: t.price, borderDash: [6, 4], borderWidth: 2.2, pointRadius: 0, tension: 0.1, order: 1 });
    datasets.push(
      { label: 'Reorder point', data: flat(p.rop), borderColor: '#e0a800', borderDash: [2, 3], borderWidth: 1.6, pointRadius: 0, order: 3 },
      { label: 'Safety stock', data: flat(p.safetyStock), borderColor: '#ff6b5e', borderDash: [1, 3], borderWidth: 1.4, pointRadius: 0, order: 4 },
    );
    const marks: Mark[] = [];
    const zero = firstZeroDay(noOrder);
    if (zero > 0) marks.push({ index: zero - 1, label: `Runs out ${fmtDay(dates[zero - 1])}`, color: '#ff6b5e', solid: true });
    if (p.needsOrder && p.orderByDay >= 0 && p.orderByDay < f.length) marks.push({ index: Math.max(0, p.orderByDay - 1), label: p.orderByDay === 0 ? 'Order today' : `Order by ${fmtDay(dates[p.orderByDay - 1])}`, color: t.forecast, row: 1 });
    if (withOrder && orderDay <= f.length) marks.push({ index: orderDay - 1, label: 'Order arrives', color: t.price, row: 2 });
    if (existing.length && existing[0].day <= f.length) marks.push({ index: existing[0].day - 1, label: 'Open PO arrives', color: t.marker, row: 3 });
    return { data: { labels, datasets }, marks, zeroNo: zero, zeroWith: withOrder ? firstZeroDay(withOrder) : null };
  }, [store, t]);

  const options = {
    maintainAspectRatio: false,
    interaction: { mode: 'index' as const, intersect: false },
    scales: {
      x: { ticks: { color: t.text, maxTicksLimit: 10, maxRotation: 0 }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { color: t.text }, grid: { color: t.grid }, title: { display: true, text: 'Units on the shelf (end of day)', color: t.text } },
    },
    plugins: { legend: { position: 'bottom' as const, labels: { color: t.text, boxWidth: 14 } }, markers: { marks } },
  };

  return (
    <CCard className="h-100">
      <CCardHeader>
        <strong>Stock projection, next 4 weeks</strong>
        <div className="small text-body-secondary">
          {zeroNo > 0 ? `Without a new order this runs out on ${fmtDay(store.live[zeroNo - 1].d)}.` : 'No stock-out in the next 4 weeks.'}
          {zeroWith !== null && (zeroWith > 0 ? ` With the recommended order it lasts until ${fmtDay(store.live[zeroWith - 1].d)}; the next weekly order, placed at the next review, covers what follows.` : ' With the recommended order it stays above zero for all 4 weeks.')}
        </div>
      </CCardHeader>
      <CCardBody>
        <div style={{ height: 300 }} role="img" aria-label={`Projected stock for ${store.storeName}`}>
          <CChart type="line" data={data} options={options} plugins={[markerPlugin]} style={{ position: 'relative', height: '100%' }} />
        </div>
        <div className="small text-body-secondary mt-2">Daily projection from the forecast: stock − forecast sales + deliveries, never below zero. “Today” is {fmtDay(asOf)}.</div>
      </CCardBody>
    </CCard>
  );
}
