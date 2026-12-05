import { listAccounts, listEvals } from '@/lib/queries';
import { HomeClient } from './HomeClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [accounts, evals] = await Promise.all([listAccounts().catch(() => []), listEvals().catch(() => [])]);
  return <HomeClient accounts={accounts} headline={evals.filter((e) => e.headline)} />;
}
