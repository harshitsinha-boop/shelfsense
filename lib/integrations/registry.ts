/** Every integration in one list: drives the /how-it-works card, the README table and docs. */
import { APP } from '@/app.config';
import { emailLive, has, langfuseLive, slackLive, telegramLive, whatsappLive } from './env';

export type IntegrationStatus = 'live' | 'mock' | 'built-in';

export interface Integration {
  key: keyof typeof APP.integrations;
  name: string;
  /** what it does in THIS app */
  does: string;
  env: string[];
  docs: string;
  freeTier: string;
  status: () => IntegrationStatus;
}

export const INTEGRATIONS: Integration[] = [
  { key: 'slack', name: 'Slack alerts', does: APP.integrations.slack, env: ['SLACK_WEBHOOK_URL'], docs: 'https://api.slack.com/messaging/webhooks', freeTier: 'Incoming webhooks are free', status: () => (slackLive() ? 'live' : 'mock') },
  { key: 'telegram', name: 'Telegram alerts', does: APP.integrations.telegram, env: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'], docs: 'https://core.telegram.org/bots/api#sendmessage', freeTier: 'Bots are free', status: () => (telegramLive() ? 'live' : 'mock') },
  { key: 'email', name: 'Email (Resend)', does: APP.integrations.email, env: ['RESEND_API_KEY', 'RESEND_TO', 'RESEND_FROM (optional)'], docs: 'https://resend.com/docs/api-reference/emails/send-email', freeTier: '100/day, 3,000/month. Until a domain is verified, the test sender only delivers to your own Resend account email', status: () => (emailLive() ? 'live' : 'mock') },
  { key: 'whatsapp', name: 'WhatsApp (Cloud API)', does: APP.integrations.whatsapp, env: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO'], docs: 'https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages', freeTier: 'Meta’s free test number can message up to 5 verified recipients', status: () => (whatsappLive() ? 'live' : 'mock') },
  { key: 'langfuse', name: 'Langfuse tracing', does: APP.integrations.langfuse, env: ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL'], docs: 'https://langfuse.com/docs/observability/sdk/instrumentation', freeTier: 'Hobby plan: free, 50k units/month', status: () => (langfuseLive() ? 'live' : 'mock') },
  { key: 'fx', name: 'FX rates (Frankfurter)', does: APP.integrations.fx, env: [], docs: 'https://frankfurter.dev', freeTier: 'Free, no key', status: () => 'built-in' },
  { key: 'ics', name: 'Calendar invites (.ics)', does: APP.integrations.ics, env: [], docs: 'https://datatracker.ietf.org/doc/html/rfc5545', freeTier: 'No API', status: () => 'built-in' },
  { key: 'walink', name: 'WhatsApp share links', does: APP.integrations.walink, env: [], docs: 'https://faq.whatsapp.com/5913398998672934', freeTier: 'No API (wa.me link)', status: () => 'built-in' },
];

export function integrationRows() {
  return INTEGRATIONS.map(({ status, ...i }) => ({ ...i, status: status() }));
}
export type IntegrationRow = ReturnType<typeof integrationRows>[number];
export { has };
