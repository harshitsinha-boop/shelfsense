import './_env';
import { closeDb, migrate } from '../lib/db';
import { ensureDemoData } from '../lib/loader';
import { writeFixture, aiMode, generateJSON } from '../lib/ai';
import { groupBySupplier, policyPoLines, resolvePoLines, supplierFacts } from '../lib/po';
import { asOfDate } from '../lib/queries';
import { RECORD_TASKS, grounded, allowedNumbers } from '../lib/tasks';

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
await closeDb();
