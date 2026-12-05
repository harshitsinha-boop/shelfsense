import fs from 'node:fs';
import path from 'node:path';
import { query, migrate, tableCount } from './db';

export function processedDir() {
  return path.join(process.cwd(), 'data', 'processed');
}

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Bulk-load every data/processed/<table>.csv into table <table> (replacing its rows). */
export async function loadProcessed(opts: { only?: string[] } = {}): Promise<Record<string, number>> {
  const dir = processedDir();
  const out: Record<string, number> = {};
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.csv')).sort()) {
    const table = f.replace(/\.csv$/, '');
    if (!/^[a-z_][a-z0-9_]*$/.test(table)) continue;
    if (opts.only && !opts.only.includes(table)) continue;
    const [header, ...rows] = parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!header) continue;
    await query(`TRUNCATE ${table}`);
    const cols = header.map((h) => h.trim());
    const BATCH = Math.max(1, Math.floor(30000 / cols.length));
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const params: unknown[] = [];
      const tuples = chunk.map((r) => {
        const ph = cols.map((_, j) => { params.push(r[j] === '' || r[j] === undefined ? null : r[j]); return `$${params.length}`; });
        return `(${ph.join(',')})`;
      });
      await query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${tuples.join(',')}`, params);
    }
    out[table] = await tableCount(table);
  }
  return out;
}

/** Used by dev bootstrap and the "Load demo data" button. */
export async function ensureDemoData(): Promise<{ migrated: string[]; loaded: Record<string, number> }> {
  const migrated = await migrate();
  let loaded: Record<string, number> = {};
  if ((await tableCount('skus')) === 0) loaded = await loadProcessed();
  return { migrated, loaded };
}
