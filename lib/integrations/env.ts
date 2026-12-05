/** Env helpers. Values are never logged; scrub() removes them from error text. */
export const has = (...keys: string[]) => keys.every((k) => !!process.env[k]?.trim());

export const slackLive = () => has('SLACK_WEBHOOK_URL');
export const telegramLive = () => has('TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID');
export const emailLive = () => has('RESEND_API_KEY', 'RESEND_TO');
export const whatsappLive = () => has('WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO');
export const langfuseLive = () => has('LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL');

const SECRET_VARS = ['SLACK_WEBHOOK_URL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'RESEND_API_KEY', 'RESEND_TO', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_PUBLIC_KEY', 'GEMINI_API_KEY', 'DATABASE_URL', 'CRON_SECRET', 'DEMO_PASSCODE'];

/** Replace any secret value found in a string with ***. */
export function scrub(text: string): string {
  let out = text;
  for (const k of SECRET_VARS) {
    const v = process.env[k]?.trim();
    if (v && v.length > 3) out = out.split(v).join('***');
  }
  return out;
}

export const errText = (e: unknown) => scrub(e instanceof Error ? e.message : String(e)).slice(0, 500);

export function anyMessagingLive(): boolean {
  return slackLive() || telegramLive() || emailLive() || whatsappLive();
}

/** fetch with a timeout so a slow provider never hangs a user action. */
export async function timedFetch(url: string, init: RequestInit = {}, ms = 8000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}
