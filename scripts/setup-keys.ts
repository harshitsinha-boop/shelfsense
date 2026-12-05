import './_env';
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';

/**
 * Interactive "keys come last" checklist. Run: npm run setup:keys
 * Safe to re-run: every step can be skipped and values are only written to .env.local (gitignored) or Vercel.
 */
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q: string, def = '') => ((await rl.question(`${q}${def ? ` [${def}]` : ''}: `)).trim() || def);
const yes = async (q: string, def = true) => /^y/i.test(await ask(`${q} (y/n)`, def ? 'y' : 'n'));
const step = (n: number, t: string) => console.log(`\n━━ Step ${n}: ${t} ━━`);
const sh = (cmd: string, args: string[], opts: { input?: string; env?: NodeJS.ProcessEnv; quiet?: boolean } = {}) => {
  const r = spawnSync(cmd, args, { stdio: opts.quiet ? ['pipe', 'pipe', 'pipe'] : opts.input ? ['pipe', 'inherit', 'inherit'] : 'inherit', input: opts.input, env: { ...process.env, ...opts.env }, encoding: 'utf8' });
  return { ok: r.status === 0, out: String(r.stdout ?? '').trim() };
};
const has = (c: string) => sh('which', [c], { quiet: true }).ok;

function setEnv(k: string, v: string) {
  let env = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '';
  const re = new RegExp(`^${k}=.*$`, 'm');
  env = re.test(env) ? env.replace(re, `${k}=${v}`) : env + (env && !env.endsWith('\n') ? '\n' : '') + `${k}=${v}\n`;
  fs.writeFileSync('.env.local', env);
  process.env[k] = v;
}

const summary: Record<string, string> = {};
const repoName = await ask('GitHub repo / Vercel project name', JSON.parse(fs.readFileSync('package.json', 'utf8')).name);

// 1 ── Gemini
step(1, 'Gemini API key (free)');
if (await yes('Set up Gemini now?')) {
  console.log('Get a free key: https://aistudio.google.com/apikey');
  const key = await ask('Paste GEMINI_API_KEY (stored only in .env.local)');
  if (key) {
    setEnv('GEMINI_API_KEY', key);
    sh('npx', ['tsx', 'scripts/ai-models.ts', '--write']);
    process.loadEnvFile('.env.local');
    setEnv('AI_MODE', 'live');
    const smoke = sh('npx', ['tsx', '-e', `import './scripts/_env'; const {generateText}=await import('./lib/ai'); const r=await generateText('Reply with the single word: ready',{task:'smoke'}); console.log('Gemini replied:', r.data.trim(), r.meta.model, r.meta.latencyMs+'ms')`]);
    console.log(smoke.ok ? '✅ Gemini smoke test passed' : '❌ Gemini smoke test failed – check key / model ids in .env.local');
    summary.gemini = smoke.ok ? 'ok' : 'FAILED';
    if (smoke.ok && (await yes('Re-record fixtures from live Gemini now (npm run ai:record)?', false))) sh('npm', ['run', 'ai:record']);
  }
}

// 2 ── Neon
step(2, 'Neon Postgres (free)');
if (await yes('Set up Neon now?')) {
  let url = '';
  if (has('neonctl') && (await yes('Create a Neon project with neonctl?', false))) {
    sh('neonctl', ['projects', 'create', '--name', repoName]);
    url = await ask('Paste the connection string neonctl printed (pooled)');
  } else {
    console.log('Create a project at https://console.neon.tech → copy the pooled connection string.');
    url = await ask('Paste DATABASE_URL');
  }
  if (url) {
    setEnv('DATABASE_URL', url);
    setEnv('DB_MODE', 'neon');
    sh('npm', ['run', 'db:migrate']);
    sh('npm', ['run', 'db:load']);
    const count = sh('npx', ['tsx', '-e', `import './scripts/_env'; const {tableCount}=await import('./lib/db'); console.log('accounts rows:', await tableCount('accounts'))`]);
    console.log(count.ok ? '✅ Neon row-count check done (see above)' : '❌ Row-count check failed');
    summary.neon = count.ok ? 'ok' : 'FAILED';
  }
}

// 3 ── GitHub
step(3, 'GitHub repo');
let repoUrl = '';
if (await yes('Create the public GitHub repo and push?')) {
  if (!sh('gh', ['auth', 'status'], { quiet: true }).ok) { console.log('Run `gh auth login` in another terminal, then continue.'); await ask('Press Enter when done'); }
  if (!fs.existsSync('.git')) sh('git', ['init', '-b', 'main']);
  sh('git', ['add', '-A']);
  sh('git', ['commit', '-m', 'Initial commit']);
  const r = sh('gh', ['repo', 'create', repoName, '--public', '--source', '.', '--push']);
  repoUrl = sh('gh', ['repo', 'view', '--json', 'url', '-q', '.url'], { quiet: true }).out;
  summary.github = r.ok ? repoUrl : 'FAILED';
}

// 4 ── Vercel
step(4, 'Vercel (Hobby)');
let liveUrl = '';
if (await yes('Deploy to Vercel now?')) {
  if (!has('vercel')) console.log('Install the CLI first: npm i -g vercel');
  else {
    sh('vercel', ['link', '--yes', '--project', repoName]);
    for (const k of ['DB_MODE', 'DATABASE_URL', 'AI_MODE', 'GEMINI_API_KEY', 'GEMINI_FAST_MODEL', 'GEMINI_SMART_MODEL', 'APP_URL']) {
      const v = process.env[k];
      if (!v) continue;
      sh('vercel', ['env', 'rm', k, 'production', '--yes'], { quiet: true });
      sh('vercel', ['env', 'add', k, 'production'], { input: v + '\n' });
    }
    const d = sh('vercel', ['--prod', '--yes'], { quiet: true });
    liveUrl = d.out.split('\n').pop() ?? '';
    console.log(d.ok ? `✅ Deployed: ${liveUrl}` : '❌ Deploy failed – run `vercel --prod` to see the log');
    console.log('Hobby limits check: API routes set maxDuration ≤ 30s (limit 60s); AI calls are queued + cached; no cron jobs; static assets < 100 MB.');
    summary.vercel = d.ok ? liveUrl : 'FAILED';
  }
}

// 5 ── Smoke test
step(5, 'Smoke test the production URL');
if (liveUrl && (await yes('Run the smoke test against production?'))) {
  const r = sh('npx', ['tsx', 'scripts/smoke-test.ts', liveUrl, ...(process.env.AI_MODE === 'live' ? ['--live'] : [])]);
  summary.smoke = r.ok ? 'passed' : 'FAILED';
}

// 6 ── Summary
step(6, 'Done');
console.log(`Live URL : ${liveUrl || '(not deployed)'}\nRepo URL : ${repoUrl || '(not created)'}\nChecks   : ${JSON.stringify(summary)}`);
console.log(`\nRecord in the demo video (≈2 min, see docs/DEMO.md):\n 1. Home hero + the numbers\n 2. ▶ 60-second tour\n 3. Click "Why?" on a score\n 4. Generate + edit an AI draft (note the ✨ badge and sources)\n 5. How-it-works diagram + Evals page`);
rl.close();
