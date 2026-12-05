/** This app's scheduled jobs. Every send goes through lib/integrations (mock-first, Outbox-logged, owner-only). */
import { notify } from './integrations/notify';
import { sendEmail } from './integrations/email';
import { sendWhatsApp } from './integrations/whatsapp';
import { describeRate, getRate } from './integrations/fx';
import { inr } from './format';
import { actionSentence, asOfDate, fmtDay, getKpis, stockoutLines, topActions, type StockoutLine } from './queries';
import type { JobDef } from './jobs';

const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Attachment for the alert email: every line forecast to reach zero within 7 days. */
export function stockoutCsv(lines: StockoutLine[], usdToInr: number): string {
  const head = ['dark_store', 'sku_id', 'product', 'abc_class', 'on_hand', 'days_of_cover', 'runs_out_in_days', 'supplier_lead_days', 'revenue_at_risk_inr', 'recommended_action'];
  const rows = lines.map((l) => [
    l.storeName, l.skuId, l.name, l.abc, l.onHand, l.coverDays.toFixed(1), l.stockoutDay, l.leadTimeDays, (l.revenueAtRiskUsd * usdToInr).toFixed(0),
    l.action === 'ORDER' ? `Order ${l.actionQty}` : l.action === 'TRANSFER' ? `Transfer ${l.actionQty} from ${l.fromStoreId}` : 'None suggested',
  ].map(cell).join(','));
  return [head.join(','), ...rows].join('\n');
}

/** Level shown on Slack: critical once one line in ten is about to run dry. */
export const alertLevel = (atRisk: number, total: number): 'warning' | 'critical' => (total > 0 && atRisk / total >= 0.1 ? 'critical' : 'warning');

export const APP_JOBS: JobDef[] = [
  {
    id: 'daily-stockout-alert',
    title: 'Daily stock-out alert',
    description: 'Finds SKU × store lines forecast to reach zero within 7 days, then sends the count, the revenue at risk and the top 3 actions to Slack or Telegram, email (with a CSV) and WhatsApp.',
    scheduleHuman: 'Every day at 07:30 India time',
    cron: '0 2 * * *',
    async run() {
      const [lines, kpis, asOf, fx] = await Promise.all([stockoutLines(7), getKpis(), asOfDate(), getRate('USD', 'INR')]);
      if (!lines.length) return { summary: `No SKU × store line is forecast to reach zero within 7 days (${kpis.seriesTotal} checked). Nothing sent.`, outbox: [] };

      const rate = fx.rate;
      const revenue = lines.reduce((s, l) => s + l.revenueAtRiskUsd, 0) * rate;
      const actions = await topActions(3, ['ORDER', 'TRANSFER']);
      const bullets = actions.map((a) => `• ${actionSentence(a, rate)}`);
      const earliest = lines.reduce((m, l) => Math.min(m, l.stockoutDay), 99);
      const headline = `${lines.length} of ${kpis.seriesTotal} SKU × store lines will hit zero within 7 days, putting ${inr(revenue)} of the week's revenue at risk.`;
      const demoNote = `Demo timeline: today is ${fmtDay(asOf)} 2016, the last day of real sales data.`;
      const link = { label: 'Open control tower', url: process.env.APP_URL || 'http://localhost:3000' };

      const outbox = [
        await notify({
          title: 'Stock-out alert',
          text: `${headline}\n${bullets.join('\n')}`,
          level: alertLevel(lines.length, kpis.seriesTotal),
          fields: [
            { label: 'Lines at risk', value: `${lines.length} of ${kpis.seriesTotal}` },
            { label: 'Revenue at risk (7d)', value: inr(revenue) },
            { label: 'First one runs out', value: `in ${earliest} day${earliest === 1 ? '' : 's'}` },
          ],
          link,
          source: 'daily-stockout-alert',
        }),
        await sendEmail({
          subject: `Stock-out alert: ${lines.length} lines at risk, ${inr(revenue)} exposed`,
          html: `<h2>Stock-out alert</h2><p>${esc(headline)}</p><p><b>Top actions</b></p><ul>${actions.map((a) => `<li>${esc(actionSentence(a, rate))}</li>`).join('')}</ul><p style="color:#666;font-size:12px">All ${lines.length} lines are in the attached CSV. ${esc(demoNote)} ${esc(describeRate('USD', 'INR', fx))}.</p>`,
          text: `${headline}\n${bullets.join('\n')}\n\nAll ${lines.length} lines are in the attached CSV. ${demoNote}`,
          attachments: [{ filename: 'stockout-lines.csv', content: stockoutCsv(lines, rate), contentType: 'text/csv' }],
          source: 'daily-stockout-alert',
        }),
        await sendWhatsApp({ text: `ShelfSense: ${lines.length} SKU × store lines hit zero within 7 days, ${inr(revenue)} at risk. First: ${actions[0] ? actionSentence(actions[0], rate) : 'see the control tower'}.`, source: 'daily-stockout-alert' }),
      ];
      const n = (s: string) => outbox.filter((o) => o.status === s).length;
      return { summary: `${lines.length} lines at risk (${inr(revenue)}); ${n('sent')} sent, ${n('mocked')} mocked, ${n('failed')} failed.`, outbox };
    },
  },
];
