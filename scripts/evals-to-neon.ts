import './_env';
import { neon } from '@neondatabase/serverless';
import { closeDb, query } from '../lib/db';

/**
 * Copies the local eval results (PGlite) into the production Neon `eval_results` table.
 * Why: the eval reads ~550k daily sales rows, which is too big for Neon's HTTP driver, so evals run locally on the
 * same data and the results are pushed. Run `npm run eval` first (with `npm run dev` stopped), then:
 *   DATABASE_URL=<neon pooled url> npm run eval:push
 */
if (process.env.DB_MODE === 'neon') { console.error('Run this with the local database (leave DB_MODE unset); it pushes TO Neon via DATABASE_URL.'); process.exit(1); }
const url = process.env.DATABASE_URL;
if (!url) { console.error('Set DATABASE_URL to the Neon connection string.'); process.exit(1); }

const rows = await query<Record<string, unknown>>("SELECT suite, metric, label, value, unit, target, passed, headline, detail FROM eval_results WHERE suite NOT LIKE '%red-team' ORDER BY id");
await closeDb();
if (!rows.length) { console.error('No local eval results: run npm run eval first.'); process.exit(1); }

const sql = neon(url);
await sql.query("DELETE FROM eval_results WHERE suite NOT LIKE '%red-team'", []);
for (const r of rows) {
  await sql.query(
    'INSERT INTO eval_results(suite, metric, label, value, unit, target, passed, headline, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [r.suite, r.metric, r.label, r.value, r.unit, r.target, r.passed, r.headline, r.detail],
  );
}
const [n] = (await sql.query('SELECT count(*) AS n FROM eval_results', [])) as { n: string }[];
console.log(`[eval:push] pushed ${rows.length} rows; Neon eval_results now has ${n.n}`);
