import './_env';
import { closeDb, migrate } from '../lib/db';
import { ensureDemoData } from '../lib/loader';
import { writeFixture, aiMode, generateJSON } from '../lib/ai';
import { groupBySupplier, policyPoLines, resolvePoLines, supplierFacts } from '../lib/po';
import { getRate } from '../lib/integrations/fx';
import { asOfDate, topActions } from '../lib/queries';
import { PRESETS, presetParams } from '../lib/planning/scenario';
import { runScenario } from '../lib/scenario-run';
import { buildMemo } from '../lib/memo';
import { RECORD_TASKS, grounded, allowedNumbers, memoAllowed, recAllowed, recFacts, scenarioAllowed } from '../lib/tasks';

/** Regenerates fixtures/ai/*.json from LIVE Gemini so mock mode mirrors real output. */
if (aiMode() !== 'live') {
  console.error('Set AI_MODE=live (plus GEMINI_API_KEY and model ids) before recording.');
  process.exit(1);
}
await migrate();
await ensureDemoData();
console.log(`[ai:record] tasks=${Object.keys(RECORD_TASKS).join(',')}`);

// supplier_email: one response per supplier, from the unconstrained policy PO
const groups = groupBySupplier(await resolvePoLines(await policyPoLines()));
const asOf = await asOfDate();
let first = true;
for (const g of groups) {
  const facts = supplierFacts(g, asOf);
  const { data } = await generateJSON(RECORD_TASKS.supplier_email.build(facts), RECORD_TASKS.supplier_email.schema, { task: 'supplier_email', key: g.supplierId, tier: 'fast' });
  if (!grounded(`${data.subject} ${data.intro} ${data.closing}`, allowedNumbers(facts))) {
    console.log(`  skipped supplier_email/${g.supplierId}: the model used a figure that is not in the facts`);
    continue;
  }
  writeFixture('supplier_email', g.supplierId, data);
  if (first) { writeFixture('supplier_email', 'default', data); first = false; }
  console.log(`  recorded supplier_email/${g.supplierId}`);
}

// rec_narrative: the 30 biggest actions on the control tower (the ones a visitor is most likely to open)
const usdToInr = (await getRate('USD', 'INR')).rate;
for (const a of await topActions(30)) {
  const facts = recFacts(a, usdToInr);
  const { data } = await generateJSON(RECORD_TASKS.rec_narrative.build(facts), RECORD_TASKS.rec_narrative.schema, { task: 'rec_narrative', key: a.recId, tier: 'fast' });
  if (!grounded(`${data.headline} ${data.why} ${data.next_step}`, recAllowed(facts), 0.01)) { console.log(`  skipped rec_narrative/${a.recId}: the model used a figure that is not in the facts`); continue; }
  writeFixture('rec_narrative', a.recId, data);
  console.log(`  recorded rec_narrative/${a.recId}`);
}

// scenario_narrative: one answer per named preset (a tweaked scenario falls back to template wording in mock mode)
for (const pr of PRESETS) {
  const run = await runScenario(presetParams(pr.id)!);
  const { data } = await generateJSON(RECORD_TASKS.scenario_narrative.build(run.facts), RECORD_TASKS.scenario_narrative.schema, { task: 'scenario_narrative', key: pr.id, tier: 'fast' });
  if (!grounded(`${data.headline} ${data.why} ${data.next_step}`, scenarioAllowed(run.facts), 0.01)) { console.log(`  skipped scenario_narrative/${pr.id}: the model used a figure that is not in the facts`); continue; }
  writeFixture('scenario_narrative', pr.id, data);
  console.log(`  recorded scenario_narrative/${pr.id}`);
}

// memo: the weekly S&OP memo, SMART tier
{
  const memo = await buildMemo();
  const { data } = await generateJSON(RECORD_TASKS.memo.build(memo.facts), RECORD_TASKS.memo.schema, { task: 'memo', key: 'weekly', tier: 'smart' });
  if (!grounded(`${data.headline} ${data.summary} ${data.decisions.join(' ')}`, memoAllowed(memo.facts), 0.01)) console.log('  skipped memo/weekly: the model used a figure that is not in the facts');
  else { writeFixture('memo', 'weekly', data); console.log('  recorded memo/weekly'); }
}
await closeDb();
