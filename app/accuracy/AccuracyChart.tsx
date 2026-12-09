'use client';
import { CChart } from '@coreui/react-chartjs';
import { useChartTheme } from '@/components/SkuCharts';

export function AccuracyChart({ labels, series }: { labels: string[]; series: { model: string; label: string; values: number[] }[] }) {
  const t = useChartTheme();
  const color: Record<string, string> = { lightgbm: '#ff3d81', ma28: '#c8a2ff', seasonal_naive: '#ffd23f' };
  return (
    <div style={{ position: 'relative', height: 280 }}>
      <CChart type="bar" style={{ position: 'relative', height: '100%' }}
        data={{ labels, datasets: series.map((s) => ({ label: s.label, data: s.values, backgroundColor: color[s.model], borderColor: t.ink, borderWidth: 2, borderRadius: 6 })) }}
        options={{
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: t.text, boxWidth: 14 } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${Number(c.parsed.y).toFixed(3)}` } } },
          scales: { x: { ticks: { color: t.text }, grid: { display: false } }, y: { beginAtZero: true, title: { display: true, text: 'WAPE', color: t.text }, ticks: { color: t.text }, grid: { color: t.grid } } },
        }} />
    </div>
  );
}
