export type Channel = 'slack' | 'telegram' | 'email' | 'whatsapp';
export type SendStatus = 'mocked' | 'sent' | 'failed';

/** What every integration returns. Safe to send to the browser (no secrets, no raw addresses). */
export interface SendResult {
  id: number | null;
  channel: Channel;
  status: SendStatus;
  targetLabel: string;
  /** Toast text, e.g. "Sent to Slack #ops-alerts ✓" */
  message: string;
  error?: string;
}
