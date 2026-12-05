'use client';
import { CCard, CCardBody, CCardHeader } from '@coreui/react';
import { CChart } from '@coreui/react-chartjs';

export function ChartCard({
  title,
  subtitle,
  type = 'bar',
  data,
  options,
  height = 260,
}: {
  title: React.ReactNode;
  subtitle?: string;
  type?: 'bar' | 'line' | 'doughnut' | 'pie' | 'radar';
  data: any;
  options?: any;
  height?: number;
}) {
  const axis = type === 'doughnut' || type === 'pie' || type === 'radar' ? {} : { scales: { y: { beginAtZero: true } } };
  return (
    <CCard className="h-100">
      <CCardHeader>
        <strong>{title}</strong>
        {subtitle && <div className="small text-body-secondary">{subtitle}</div>}
      </CCardHeader>
      <CCardBody>
        <div style={{ height }}>
          <CChart style={{ position: 'relative', height: '100%' }} type={type} data={data} options={{ maintainAspectRatio: false, plugins: { legend: { display: type !== 'bar' && type !== 'line' } }, ...axis, ...options }} />
        </div>
      </CCardBody>
    </CCard>
  );
}
export default ChartCard;
