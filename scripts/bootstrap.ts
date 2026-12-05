// Runs before `npm run dev`: migrate + load demo data + run evals once, all local, zero keys.
import './_env';
import { closeDb, dbMode, tableCount } from '../lib/db';
import { ensureDemoData } from '../lib/loader';
import { runEvals } from '../evals/run';

if (dbMode() === 'pglite') {
  const { loaded } = await ensureDemoData();
  if (Object.keys(loaded).length) console.log('[bootstrap] loaded demo data', loaded);
  if ((await tableCount('eval_results')) === 0) {
    await runEvals({ quiet: true });
    console.log('[bootstrap] ran evals (mock mode)');
  }
  await closeDb();
} else {
  console.log('[bootstrap] DB_MODE=neon: skipping (use npm run db:migrate / db:load)');
}
