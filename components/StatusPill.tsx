import { CBadge } from '@coreui/react';

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'info';
const COLOR: Record<Tone, string> = { good: 'success', warn: 'warning', bad: 'danger', neutral: 'secondary', info: 'info' };

export function riskTone(score: number): Tone {
  return score >= 60 ? 'bad' : score >= 35 ? 'warn' : 'good';
}
export function riskLabel(score: number): string {
  return score >= 60 ? 'High' : score >= 35 ? 'Medium' : 'Low';
}

export function StatusPill({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <CBadge color={COLOR[tone]} shape="rounded-pill" className="px-2">
      {children}
    </CBadge>
  );
}
export default StatusPill;
