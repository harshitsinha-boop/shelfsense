import { CCard, CCardBody } from '@coreui/react';
import { Explain } from './ExplainTooltip';
import { Icon, type IconName } from './Icons';

type Tone = 'primary' | 'success' | 'warning' | 'danger' | 'info';
/** Each tone has one accent: it colours the icon tile, so a row of cards reads at a glance. */
const TILE: Record<Tone, string> = { primary: 'pink', success: 'mint', warning: 'yellow', danger: 'coral', info: 'lilac' };
const DEFAULT_ICON: Record<Tone, IconName> = { primary: 'box', success: 'trend', warning: 'rupee', danger: 'alert', info: 'layers' };

export function KpiCard({
  label,
  value,
  sub,
  term,
  tone = 'primary',
  icon,
  chip,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  /** glossary term → adds an ⓘ tooltip to the label */
  term?: string;
  tone?: Tone;
  icon?: IconName;
  /** small pill under the number, e.g. { text: '▲ 20% better', tone: 'mint' } */
  chip?: { text: string; tone: 'mint' | 'coral' | 'yellow' | 'lilac' | 'pink' };
}) {
  return (
    <CCard className="kpi nb-lift">
      <CCardBody>
        <div className="kpi-top">
          <span className={`kpi-tile ${TILE[tone]}`}><Icon name={icon ?? DEFAULT_ICON[tone]} size={22} /></span>
          <div className="kpi-label">{term ? <Explain term={term}>{label}</Explain> : label}</div>
        </div>
        <div className="kpi-value">{value}</div>
        {chip && <span className={`kpi-chip ${chip.tone}`}>{chip.text}</span>}
        {sub && <div className="kpi-sub">{sub}</div>}
      </CCardBody>
    </CCard>
  );
}
export default KpiCard;
