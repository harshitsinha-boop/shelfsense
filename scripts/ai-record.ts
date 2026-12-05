import './_env';
import { closeDb, query } from '../lib/db';
import { migrate } from '../lib/db';
import { ensureDemoData } from '../lib/loader';
import { writeFixture, aiMode, generateJSON } from '../lib/ai';
import { RECORD_TASKS, draftPrompt, draftSchema, type AccountFacts } from '../lib/tasks';

/** Regenerates fixtures/ai/*.json from LIVE Gemini so mock mode mirrors real output. */
if (aiMode() !== 'live') {
  console.error('Set AI_MODE=live (plus GEMINI_API_KEY and model ids) before recording.');
  process.exit(1);
}
await migrate();
await ensureDemoData();
const N = Number(process.env.RECORD_N ?? 8);
const accounts = await query<AccountFacts>('SELECT * FROM accounts ORDER BY risk_score DESC LIMIT $1', [N]);
console.log(`[ai:record] tasks=${Object.keys(RECORD_TASKS).join(',')} accounts=${accounts.length}`);
let first = true;
for (const a of accounts) {
  const { data } = await generateJSON(draftPrompt(a), draftSchema, { task: 'example_draft', key: a.id });
  writeFixture('example_draft', a.id, data);
  if (first) { writeFixture('example_draft', 'default', data); first = false; }
  console.log(`  recorded example_draft/${a.id}`);
}
await closeDb();
