/** sendEmail(): Resend REST API. Only ever sends to RESEND_TO (the owner). Mock-first; never throws. */
import { emailLive, errText, timedFetch } from './env';
import { logOutbox } from './outbox';
import type { SendResult } from './types';

export interface Attachment {
  filename: string;
  /** string (utf-8) or bytes */
  content: string | Uint8Array;
  contentType?: string;
}

export interface EmailInput {
  subject: string;
  html?: string;
  text?: string;
  attachments?: Attachment[];
  source: string;
}

const b64 = (c: string | Uint8Array) => Buffer.from(c).toString('base64');

export async function sendEmail(e: EmailInput): Promise<SendResult> {
  const base = {
    channel: 'email' as const,
    targetLabel: 'my inbox',
    subject: e.subject,
    body: e.text ?? (e.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    payload: { html: e.html, attachments: (e.attachments ?? []).map((a) => ({ filename: a.filename, bytes: Buffer.byteLength(a.content), contentType: a.contentType })) },
    source: e.source,
  };
  if (!emailLive()) return await logOutbox({ ...base, status: 'mocked' });
  try {
    const r = await timedFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      body: JSON.stringify({
        from: process.env.RESEND_FROM?.trim() || 'onboarding@resend.dev',
        to: process.env.RESEND_TO!.split(',').map((s) => s.trim()).filter(Boolean),
        subject: e.subject,
        html: e.html,
        text: e.text,
        attachments: e.attachments?.map((a) => ({ filename: a.filename, content: b64(a.content), ...(a.contentType ? { content_type: a.contentType } : {}) })),
      }),
    });
    if (!r.ok) {
      const t = await r.text();
      const hint = r.status === 403 ? ' (until a domain is verified, Resend only delivers to your own account email)' : '';
      throw new Error(`Resend returned HTTP ${r.status}: ${t.slice(0, 160)}${hint}`);
    }
    return await logOutbox({ ...base, status: 'sent' });
  } catch (err) {
    return await logOutbox({ ...base, status: 'failed', error: errText(err) });
  }
}
