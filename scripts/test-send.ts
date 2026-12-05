import './_env';
import { closeDb } from '../lib/db';
import { notify } from '../lib/integrations/notify';
import { sendEmail } from '../lib/integrations/email';
import { sendWhatsApp } from '../lib/integrations/whatsapp';
import { span } from '../lib/integrations/trace';

/** Sends ONE test message to the owner only. Usage: npm run send:test -- slack|telegram|email|whatsapp|langfuse */
const ch = process.argv[2];
const source = 'setup:keys';
let res;
if (ch === 'slack' || ch === 'telegram') res = await notify({ title: 'Test message', text: 'Your integration works. This was sent by npm run send:test.', level: 'success', source });
else if (ch === 'email') res = await sendEmail({ subject: 'Test message', text: 'Your Resend integration works.', html: '<p>Your Resend integration works.</p>', source });
else if (ch === 'whatsapp') res = await sendWhatsApp({ text: 'Your WhatsApp integration works.', source });
else if (ch === 'langfuse') {
  await span('setup-keys-test', { ok: true });
  console.log('Sent one test span. Check your Langfuse project for "setup-keys-test".');
  await closeDb();
  process.exit(0);
} else {
  console.error('Usage: npm run send:test -- slack|telegram|email|whatsapp|langfuse');
  process.exit(2);
}
console.log(res.message + (res.error ? `\n${res.error}` : ''));
await closeDb();
process.exit(res.status === 'failed' ? 1 : 0);
