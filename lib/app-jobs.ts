/** This app's scheduled jobs. Replace the example with your own; keep the shape. */
import { query } from './db';
import { notify } from './integrations/notify';
import { sendEmail } from './integrations/email';
import { sendWhatsApp } from './integrations/whatsapp';
import { getRate, describeRate } from './integrations/fx';
import { money } from './format';
import { APP } from '@/app.config';
import type { JobDef } from './jobs';

const csv = (rows: Record<string, unknown>[]) =>
  rows.length ? [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n') : '';

export const APP_JOBS: JobDef[] = [
  {
    id: 'daily-digest',
    title: 'Daily risk digest',
    description: 'Finds the riskiest accounts and sends a summary to Slack, email (with a CSV) and WhatsApp.',
    scheduleHuman: 'Every day at 08:30 India time',
    cron: '0 3 * * *',
    async run() {
      const top = await query<any>('SELECT id, name, segment, mrr, risk_score, driver_1 FROM accounts ORDER BY risk_score DESC LIMIT 10');
      if (!top.length) return { summary: 'No accounts loaded, nothing to report.', outbox: [] };
      const [count] = await query<{ n: string; mrr: number }>('SELECT count(*) n, coalesce(sum(mrr),0) mrr FROM accounts WHERE risk_score >= 60');
      const fx = await getRate('INR', 'AED').catch(() => null);
      const atRisk = money(Number(count.mrr), APP.currency);
      const lead = top[0];
      const text = `${count.n} accounts are high-risk, putting ${atRisk} of monthly revenue at risk. Highest: ${lead.name} (${Number(lead.risk_score).toFixed(0)}/100: ${lead.driver_1}).`;
      const outbox = [
        await notify({ title: 'Daily risk digest', text, level: 'warning', fields: top.slice(0, 3).map((a: any) => ({ label: a.name, value: `${Number(a.risk_score).toFixed(0)}/100` })), link: { label: 'Open dashboard', url: process.env.APP_URL || 'http://localhost:3000' }, source: 'daily-digest' }),
        await sendEmail({
          subject: `Daily risk digest: ${count.n} high-risk accounts`,
          html: `<h2>Daily risk digest</h2><p>${text}</p><p>Top 10 attached as CSV.${fx ? ` <small>${describeRate('INR', 'AED', fx)}</small>` : ''}</p>`,
          text,
          attachments: [{ filename: 'top-risk-accounts.csv', content: csv(top), contentType: 'text/csv' }],
          source: 'daily-digest',
        }),
        await sendWhatsApp({ text: `Risk digest: ${text}`, source: 'daily-digest' }),
      ];
      return { summary: `${count.n} high-risk accounts; ${outbox.filter((o) => o.status === 'sent').length} sent, ${outbox.filter((o) => o.status === 'mocked').length} mocked, ${outbox.filter((o) => o.status === 'failed').length} failed.`, outbox };
    },
  },
];
