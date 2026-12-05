import './_env';

/** Usage: npm run smoke -- <base-url> [--live]   (default http://localhost:3000) */
const base = (process.argv.find((a) => a.startsWith('http')) ?? process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const live = process.argv.includes('--live');
let failed = 0;

async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const note = await fn();
    console.log(`✅ ${name}${note ? ' – ' + note : ''}`);
  } catch (e) {
    failed++;
    console.log(`❌ ${name} – ${(e as Error).message}`);
  }
}
async function get(p: string) {
  const r = await fetch(base + p);
  if (!r.ok) throw new Error(`${p} -> HTTP ${r.status}`);
  return r;
}

await check('home page', async () => { const t = await (await get('/')).text(); if (!/Take the 60-second tour/.test(t)) throw new Error('hero missing'); });
await check('how-it-works page', async () => { await get('/how-it-works'); });
await check('/api/health', async () => { const j: any = await (await get('/api/health')).json(); if (!j.ok) throw new Error(JSON.stringify(j)); return `db=${j.db} rows=${j.accounts}`; });
await check('data API', async () => { const j: any = await (await get('/api/example/entities')).json(); if (!j.rows?.length) throw new Error('no rows – load data'); return `${j.rows.length} rows`; });
await check('AI action', async () => {
  const { rows }: any = await (await get('/api/example/entities')).json();
  const r = await fetch(base + '/api/example/draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: rows[0].id }) });
  const j: any = await r.json();
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  if (live && j.meta.mode === 'mock') throw new Error('expected live/cache mode but got mock');
  return `mode=${j.meta.mode} model=${j.meta.model} ${j.meta.latencyMs}ms`;
});
await check('/evals page', async () => { const t = await (await get('/evals')).text(); if (!/Eval/.test(t)) throw new Error('evals missing'); });

console.log(failed ? `\n${failed} check(s) failed` : '\nAll smoke checks passed');
process.exit(failed ? 1 : 0);
