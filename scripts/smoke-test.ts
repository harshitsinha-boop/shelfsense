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
await check('/api/health', async () => { const j: any = await (await get('/api/health')).json(); if (!j.ok) throw new Error(JSON.stringify(j)); if (j.series !== 750) throw new Error(`expected 750 series, got ${j.series}: load data`); return `db=${j.db} skus=${j.skus} series=${j.series}`; });
await check('reorder desk page', async () => { const t = await (await get('/reorder')).text(); if (!/Reorder desk/.test(t)) throw new Error('reorder desk missing'); });
await check('scenario planner page', async () => { const t = await (await get('/scenarios')).text(); if (!/Scenario planner/.test(t)) throw new Error('scenario planner missing'); });
await check('scenario narration route answers and rejects junk', async () => {
  const bad = await fetch(`${base}/api/scenario/narrative`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nope: 1 }) });
  if (bad.status !== 400) throw new Error(`expected 400 for a body without params, got ${bad.status}`);
  const ok = await fetch(`${base}/api/scenario/narrative`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params: { heatC: 4, ltDelta: 2 } }) });
  const j: any = await ok.json();
  if (!ok.ok || !j.narrative?.headline || !Array.isArray(j.basedOn)) throw new Error(JSON.stringify(j).slice(0, 200));
  return j.meta?.model === 'template' ? 'template wording' : `AI (${j.meta?.mode})`;
});
await check('/automations page', async () => { const t = await (await get('/automations')).text(); if (!/stock-out alert/i.test(t)) throw new Error('stock-out job missing'); });
await check('PO email route rejects a bad PO', async () => {
  const r = await fetch(base + '/api/po/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ skuId: 'NOPE', storeId: 'DS1', qty: 6 }] }) });
  if (r.status !== 400 && r.status !== 401 && r.status !== 403) throw new Error(`expected 400/401/403, got HTTP ${r.status}`);
  return `HTTP ${r.status}`;
});
await check('AI status', async () => {
  const j: any = await (await get('/api/ai-status')).json();
  if (live && j.mode !== 'live') throw new Error(`expected AI_MODE=live, got ${j.mode}`);
  if (live && !j.hasKey) throw new Error('GEMINI_API_KEY is not set');
  return `mode=${j.mode} fast=${j.fastModel ?? 'unset'}`;
});
await check('cron route is locked without the secret', async () => {
  const r = await fetch(base + '/api/cron/daily-stockout-alert');
  if (r.status !== 401) throw new Error(`expected 401, got HTTP ${r.status}`);
});
await check('/evals page', async () => { const t = await (await get('/evals')).text(); if (!/Eval/.test(t)) throw new Error('evals missing'); });

console.log(failed ? `\n${failed} check(s) failed` : '\nAll smoke checks passed');
process.exit(failed ? 1 : 0);
