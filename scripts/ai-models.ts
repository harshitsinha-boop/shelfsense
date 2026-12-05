import './_env';
import fs from 'node:fs';

/** Lists Gemini models available to your key, suggests Flash + Pro ids. `--write` saves them to .env.local. */
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error('GEMINI_API_KEY is empty. Get a free key: https://aistudio.google.com/apikey');
  process.exit(1);
}
const { GoogleGenAI } = await import('@google/genai');
const ai = new GoogleGenAI({ apiKey: key });
const names: string[] = [];
const pager = await ai.models.list({ config: { pageSize: 100 } });
for await (const m of pager) {
  const actions: string[] = (m as any).supportedActions ?? [];
  if (m.name && (!actions.length || actions.includes('generateContent'))) names.push(m.name.replace(/^models\//, ''));
}
names.sort();
console.log(`Models that support generateContent (${names.length}):`);
for (const n of names) console.log('  ' + n);

const textual = names.filter((n) => /^gemini/.test(n) && !/(embed|image|tts|live|audio|vision|robotics|computer|thinking-exp|-exp-)/.test(n));
const ver = (n: string) => Number((n.match(/gemini-(\d+(?:\.\d+)?)/) ?? [])[1] ?? 0);
const best = (re: RegExp) =>
  textual.filter((n) => re.test(n)).sort((a, b) => ver(b) - ver(a) || (/preview|exp/.test(a) ? 1 : 0) - (/preview|exp/.test(b) ? 1 : 0) || a.length - b.length)[0];
const fast = best(/flash-lite/) ?? best(/flash/);
const smart = best(/flash(?!-lite)/) ?? best(/pro/);
const pro = best(/pro/);
console.log(`\nSuggested  GEMINI_FAST_MODEL=${fast ?? '(none found)'}\n           GEMINI_SMART_MODEL=${smart ?? '(none found)'}\n           GEMINI_FALLBACK_MODEL=${best(/flash(?!-lite)/) ?? '(none)'}  (optional: used when the FAST model hits a 429)\n           Flash-Lite is suggested as FAST (highest free-tier limits), Flash as SMART${pro ? `; Pro-class available: ${pro}` : ''}.`);

if (process.argv.includes('--write') && fast && smart) {
  let env = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '';
  for (const [k, v] of [['GEMINI_FAST_MODEL', fast], ['GEMINI_SMART_MODEL', smart]]) {
    env = new RegExp(`^${k}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${k}=.*$`, 'm'), `${k}=${v}`) : env + `${env.endsWith('\n') || !env ? '' : '\n'}${k}=${v}\n`;
  }
  fs.writeFileSync('.env.local', env);
  console.log('Wrote both ids to .env.local');
}
