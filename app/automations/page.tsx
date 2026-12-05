import { JOBS, lastRuns } from '@/lib/jobs';
import { listOutbox } from '@/lib/integrations/outbox';
import { anyMessagingLive } from '@/lib/integrations/env';
import { AutomationsClient } from './AutomationsClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Automations' };

export default async function AutomationsPage() {
  const [runs, outbox] = await Promise.all([lastRuns().catch(() => ({})), listOutbox(50).catch(() => [])]);
  const jobs = JOBS.map((j) => ({ id: j.id, title: j.title, description: j.description, scheduleHuman: j.scheduleHuman, cron: j.cron }));
  return <AutomationsClient jobs={jobs} runs={runs} outbox={outbox} liveSending={anyMessagingLive()} />;
}
