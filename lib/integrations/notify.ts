/** notify(): Slack incoming webhook (Block Kit) or Telegram bot. Mock-first; never throws. */
import { errText, slackLive, telegramLive, timedFetch } from './env';
import { logOutbox } from './outbox';
import type { SendResult } from './types';

export interface NotifyInput {
  title: string;
  text: string;
  level?: 'info' | 'success' | 'warning' | 'critical';
  link?: { label: string; url: string };
  fields?: { label: string; value: string }[];
  source: string;
}

const EMOJI = { info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🚨' } as const;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function slackBlocks(n: NotifyInput) {
  const level = n.level ?? 'info';
  const blocks: any[] = [
    { type: 'header', text: { type: 'plain_text', text: `${EMOJI[level]} ${n.title}`.slice(0, 150), emoji: true } },
    { type: 'section', text: { type: 'mrkdwn', text: n.text.slice(0, 2900) } },
  ];
  if (n.fields?.length) blocks.push({ type: 'section', fields: n.fields.slice(0, 10).map((f) => ({ type: 'mrkdwn', text: `*${f.label}*\n${f.value}` })) });
  if (n.link) blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: n.link.label }, url: n.link.url }] });
  return blocks;
}

export async function notify(n: NotifyInput): Promise<SendResult> {
  const body = n.fields?.length ? `${n.text}\n${n.fields.map((f) => `${f.label}: ${f.value}`).join(' · ')}` : n.text;
  const base = { subject: n.title, body, payload: { level: n.level ?? 'info', link: n.link?.url }, source: n.source };
  const label = process.env.SLACK_CHANNEL_LABEL?.trim() || '#ops-alerts';

  if (slackLive()) {
    try {
      const r = await timedFetch(process.env.SLACK_WEBHOOK_URL!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `${n.title}: ${n.text}`, blocks: slackBlocks(n) }) });
      if (!r.ok) throw new Error(`Slack returned HTTP ${r.status}: ${(await r.text()).slice(0, 120)}`);
      return await logOutbox({ ...base, channel: 'slack', targetLabel: label, status: 'sent' });
    } catch (e) {
      return await logOutbox({ ...base, channel: 'slack', targetLabel: label, status: 'failed', error: errText(e) });
    }
  }
  if (telegramLive()) {
    try {
      const text = `<b>${EMOJI[n.level ?? 'info']} ${esc(n.title)}</b>\n${esc(n.text)}${n.link ? `\n<a href="${esc(n.link.url)}">${esc(n.link.label)}</a>` : ''}`;
      const r = await timedFetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
      if (!r.ok) throw new Error(`Telegram returned HTTP ${r.status}: ${(await r.text()).slice(0, 120)}`);
      return await logOutbox({ ...base, channel: 'telegram', targetLabel: 'my Telegram chat', status: 'sent' });
    } catch (e) {
      return await logOutbox({ ...base, channel: 'telegram', targetLabel: 'my Telegram chat', status: 'failed', error: errText(e) });
    }
  }
  return await logOutbox({ ...base, channel: 'slack', targetLabel: label, status: 'mocked' });
}
