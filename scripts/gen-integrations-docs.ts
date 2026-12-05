import fs from 'node:fs';
import { integrationRows } from '../lib/integrations/registry';

/** Rewrites the table between <!-- INTEGRATIONS:START --> and <!-- INTEGRATIONS:END --> in README.md and docs/INTEGRATIONS.md. */
const rows = integrationRows();
const table = [
  '| Tool | What it does in this app | Env vars | Free tier | Docs |',
  '|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.name} | ${r.does} | ${r.env.length ? r.env.map((e) => `\`${e}\``).join(', ') : 'none'} | ${r.freeTier} | [docs](${r.docs}) |`),
].join('\n');
for (const f of ['README.md', 'docs/INTEGRATIONS.md']) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /<!-- INTEGRATIONS:START -->[\s\S]*?<!-- INTEGRATIONS:END -->/;
  if (!re.test(s)) { console.warn(`${f}: markers missing, skipped`); continue; }
  fs.writeFileSync(f, s.replace(re, `<!-- INTEGRATIONS:START -->\n${table}\n<!-- INTEGRATIONS:END -->`));
  console.log(`updated ${f}`);
}
