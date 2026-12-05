import { query } from '../db';
import type { Channel, SendResult, SendStatus } from './types';

const NAME: Record<Channel, string> = { slack: 'Slack', telegram: 'Telegram', email: 'email', whatsapp: 'WhatsApp' };
const HINT: Record<Channel, string> = { slack: 'SLACK_WEBHOOK_URL', telegram: 'TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID', email: 'RESEND_API_KEY + RESEND_TO', whatsapp: 'WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_TO' };

export function toastMessage(channel: Channel, status: SendStatus, label: string): string {
  if (status === 'sent') return `Sent to ${NAME[channel]} ${label} ✓`;
  if (status === 'mocked') return `Mock mode: would send to ${NAME[channel]} (add ${HINT[channel]})`;
  return `Couldn't send to ${NAME[channel]} ${label}. Logged as failed in the Outbox.`;
}

export interface OutboxInput {
  channel: Channel;
  targetLabel: string;
  subject?: string;
  body: string;
  payload?: Record<string, unknown>;
  status: SendStatus;
  error?: string;
  source: string;
}

/** Record in the Outbox. Never throws: a logging failure must not break the user's action. */
export async function logOutbox(i: OutboxInput): Promise<SendResult> {
  let id: number | null = null;
  try {
    const rows = await query<{ id: number }>(
      `INSERT INTO outbox(channel, target_label, subject, body, payload, status, error, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [i.channel, i.targetLabel, i.subject ?? '', i.body, JSON.stringify(i.payload ?? {}), i.status, i.error ?? null, i.source],
    );
    id = Number(rows[0]?.id ?? 0) || null;
  } catch (e) {
    console.error('[outbox] could not log:', (e as Error).message);
  }
  return { id, channel: i.channel, status: i.status, targetLabel: i.targetLabel, message: toastMessage(i.channel, i.status, i.targetLabel), error: i.error };
}

export interface OutboxRow {
  id: number;
  channel: Channel;
  target_label: string;
  subject: string;
  body: string;
  status: SendStatus;
  error: string | null;
  source: string;
  created_at: string;
}

export async function listOutbox(limit = 50): Promise<OutboxRow[]> {
  const rows = await query<any>('SELECT id, channel, target_label, subject, body, status, error, source, created_at FROM outbox ORDER BY id DESC LIMIT $1', [limit]);
  return rows.map((r) => ({ ...r, id: Number(r.id), created_at: new Date(r.created_at).toISOString() }));
}
