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
    const count = sh('npx', ['tsx', '-e', `import './scripts/_env'; const {tableCount}=await import('./lib/db'); console.log('policy rows:', await tableCount('policy'), '(expect 750)')`]);
    console.log(count.ok ? '✅ Neon row-count check done (see above)' : '❌ Row-count check failed');
    summary.neon = count.ok ? 'ok' : 'FAILED';
  }
}

// 3 ── Optional integrations
step(3, 'Optional integrations (all skippable: mock mode works without them)');
const ENV_KEYS = ['DB_MODE', 'DATABASE_URL', 'AI_MODE', 'GEMINI_API_KEY', 'GEMINI_FAST_MODEL', 'GEMINI_SMART_MODEL', 'GEMINI_FALLBACK_MODEL', 'AI_DAILY_BUDGET', 'APP_URL', 'NEXT_PUBLIC_PORT_URL',
  'SLACK_WEBHOOK_URL', 'SLACK_CHANNEL_LABEL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'RESEND_API_KEY', 'RESEND_TO', 'RESEND_FROM',
  'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO', 'LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL', 'CRON_SECRET', 'DEMO_PASSCODE'];

async function optional(name: string, help: string, fields: { k: string; q: string; def?: string }[], test?: string) {
  if (!(await yes(`Set up ${name}?`, false))) return;
  console.log(help);
  for (const f of fields) { const v = await ask(f.q, f.def); if (v) setEnv(f.k, v); }
  if (test) {
    const r = sh('npx', ['tsx', 'scripts/test-send.ts', test]);
    summary[name] = r.ok ? 'ok' : 'FAILED';
    console.log(r.ok ? `✅ ${name} test sent (vercel gets the values in step 5)` : `❌ ${name} test failed: read the message above, fix .env.local and re-run`);
  }
}
await optional('Slack', 'Create an incoming webhook: https://api.slack.com/messaging/webhooks', [{ k: 'SLACK_WEBHOOK_URL', q: 'SLACK_WEBHOOK_URL' }, { k: 'SLACK_CHANNEL_LABEL', q: 'Channel name to show in the UI', def: '#ops-alerts' }], 'slack');
await optional('Telegram', 'Create a bot with @BotFather, send it a message, then get your chat id from https://api.telegram.org/bot<TOKEN>/getUpdates', [{ k: 'TELEGRAM_BOT_TOKEN', q: 'TELEGRAM_BOT_TOKEN' }, { k: 'TELEGRAM_CHAT_ID', q: 'TELEGRAM_CHAT_ID' }], 'telegram');
await optional('Resend email', 'Free key: https://resend.com/api-keys . Until you verify a domain, RESEND_TO must be your own Resend account email.', [{ k: 'RESEND_API_KEY', q: 'RESEND_API_KEY' }, { k: 'RESEND_TO', q: 'RESEND_TO (your own email)' }], 'email');
await optional('WhatsApp test number', 'Meta for Developers → your app → WhatsApp → API setup: https://developers.facebook.com/apps . Add and verify your phone as a recipient. The temporary token expires in ~24 h.', [{ k: 'WHATSAPP_TOKEN', q: 'WHATSAPP_TOKEN' }, { k: 'WHATSAPP_PHONE_NUMBER_ID', q: 'WHATSAPP_PHONE_NUMBER_ID' }, { k: 'WHATSAPP_TO', q: 'WHATSAPP_TO (your number, digits only with country code)' }], 'whatsapp');
await optional('Langfuse tracing', 'Free Hobby project: https://cloud.langfuse.com → Settings → API keys', [{ k: 'LANGFUSE_PUBLIC_KEY', q: 'LANGFUSE_PUBLIC_KEY' }, { k: 'LANGFUSE_SECRET_KEY', q: 'LANGFUSE_SECRET_KEY' }, { k: 'LANGFUSE_BASE_URL', q: 'LANGFUSE_BASE_URL', def: 'https://cloud.langfuse.com' }], 'langfuse');
if (await yes('Generate a CRON_SECRET (lets Vercel Cron run your scheduled jobs)?', false)) { setEnv('CRON_SECRET', (await import('node:crypto')).randomBytes(24).toString('hex')); console.log('✅ CRON_SECRET generated (not printed).'); }
if (await yes('Set a DEMO_PASSCODE (required to press "Run now" once live sending is on)?', false)) { const p = await ask('DEMO_PASSCODE'); if (p) setEnv('DEMO_PASSCODE', p); }

// 4 ── GitHub
step(4, 'GitHub repo');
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

// 5 ── Vercel
step(5, 'Vercel (Hobby)');
let liveUrl = '';
if (await yes('Deploy to Vercel now?')) {
  if (!has('vercel')) console.log('Install the CLI first: npm i -g vercel');
  else {
    sh('vercel', ['link', '--yes', '--project', repoName]);
    for (const k of ENV_KEYS) {
      const v = process.env[k];
      if (!v) continue;
      sh('vercel', ['env', 'rm', k, 'production', '--yes'], { quiet: true });
      sh('vercel', ['env', 'add', k, 'production'], { input: v + '\n' });
    }
    const d = sh('vercel', ['--prod', '--yes'], { quiet: true });
    liveUrl = d.out.split('\n').pop() ?? '';
    console.log(d.ok ? `✅ Deployed: ${liveUrl}` : '❌ Deploy failed – run `vercel --prod` to see the log');
    console.log('Hobby limits check: API routes set maxDuration ≤ 30s (limit 60s); AI calls are queued + cached; cron runs once a day (vercel.json); static assets < 100 MB.');
    summary.vercel = d.ok ? liveUrl : 'FAILED';
  }
}

// 6 ── Smoke test
step(6, 'Smoke test the production URL');
if (liveUrl && (await yes('Run the smoke test against production?'))) {
  const r = sh('npx', ['tsx', 'scripts/smoke-test.ts', liveUrl, ...(process.env.AI_MODE === 'live' ? ['--live'] : [])]);
  summary.smoke = r.ok ? 'passed' : 'FAILED';
}

// 7 ── Summary
step(7, 'Done');
console.log(`Live URL : ${liveUrl || '(not deployed)'}\nRepo URL : ${repoUrl || '(not created)'}\nChecks   : ${JSON.stringify(summary)}`);
console.log(`\nRecord in the demo video (≈2 min, see docs/DEMO.md):\n 1. Home hero + the numbers\n 2. ▶ 60-second tour\n 3. Click "Why?" on a score\n 4. Generate + edit an AI draft (note the ✨ badge and sources)\n 5. How-it-works diagram + Evals page`);
rl.close();
