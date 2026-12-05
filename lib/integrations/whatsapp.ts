/** WhatsApp Cloud API (Meta). Only ever messages WHATSAPP_TO. Mock-first; never throws. */
import { errText, timedFetch, whatsappLive } from './env';
import { logOutbox } from './outbox';
import type { SendResult } from './types';

/** Graph API versions expire after ~2 years, so this is configurable. */
const apiVersion = () => process.env.WHATSAPP_API_VERSION?.trim() || 'v23.0';

export function friendlyWhatsAppError(code: number | undefined, fallback: string): string {
  if (code === 131030) return "Recipient is not on the test number's allow-list. Add and verify your phone in Meta's WhatsApp API setup page.";
  if (code === 131047 || code === 131026) return "Outside the 24-hour window. Reply to the test number from your phone first, then retry.";
  if (code === 190) return 'WhatsApp access token expired or invalid. Generate a new one in Meta for Developers.';
  return fallback;
}

class WaError extends Error {
  constructor(message: string, public code?: number) { super(message); }
}

async function post(payload: Record<string, unknown>) {
  const r = await timedFetch(`https://graph.facebook.com/${apiVersion()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: process.env.WHATSAPP_TO, ...payload }),
  });
  if (!r.ok) {
    let code: number | undefined;
    let msg = `HTTP ${r.status}`;
    try { const j: any = await r.json(); code = j?.error?.code; msg = j?.error?.message ?? msg; } catch { /* non-JSON body */ }
    throw new WaError(friendlyWhatsAppError(code, `WhatsApp error ${code ?? ''}: ${msg}`), code);
  }
}

const base = (body: string, source: string, subject = 'WhatsApp message') => ({ channel: 'whatsapp' as const, targetLabel: 'my WhatsApp', subject, body, source });

export async function sendWhatsApp({ text, source }: { text: string; source: string }): Promise<SendResult> {
  const b = base(text, source);
  if (!whatsappLive()) return await logOutbox({ ...b, status: 'mocked' });
  try {
    try {
      await post({ type: 'text', text: { body: text.slice(0, 4000), preview_url: false } });
    } catch (e) {
      // Free-form text needs an open 24h window; the approved template always works.
      if (e instanceof WaError && (e.code === 131047 || e.code === 131026)) {
        await post({ type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } });
        return await logOutbox({ ...b, status: 'sent', body: `${text}\n\n(Sent the hello_world template instead: free-form text needs you to message the test number first.)` });
      }
      throw e;
    }
    return await logOutbox({ ...b, status: 'sent' });
  } catch (e) {
    return await logOutbox({ ...b, status: 'failed', error: errText(e) });
  }
}

export async function sendTemplate(name = 'hello_world', source = 'template', language = 'en_US'): Promise<SendResult> {
  const b = base(`[template: ${name}]`, source, `WhatsApp template ${name}`);
  if (!whatsappLive()) return await logOutbox({ ...b, status: 'mocked' });
  try {
    await post({ type: 'template', template: { name, language: { code: language } } });
    return await logOutbox({ ...b, status: 'sent' });
  } catch (e) {
    return await logOutbox({ ...b, status: 'failed', error: errText(e) });
  }
}
