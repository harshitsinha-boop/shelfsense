/**
 * One query() for both databases.
 *   DB_MODE=pglite -> embedded Postgres (local dev, zero setup)
 *   DB_MODE=neon   -> Neon serverless Postgres over HTTP (production)
 */
import fs from 'node:fs';
import path from 'node:path';

export type Row = Record<string, any>;
export type DbMode = 'pglite' | 'neon';

export function dbMode(): DbMode {
  return process.env.DB_MODE === 'neon' ? 'neon' : 'pglite';
}

const g = globalThis as unknown as {
  __pg?: Promise<any>;
  __ready?: Promise<void>;
};

async function pglite() {
  if (!g.__pg) {
    g.__pg = (async () => {
      const { PGlite } = await import('@electric-sql/pglite');
      const dir = process.env.PGLITE_DIR || path.join(process.cwd(), '.data', 'pglite');
      if (dir !== 'memory://') fs.mkdirSync(path.dirname(dir), { recursive: true });
      return new PGlite(dir);
    })();
  }
  return g.__pg;
}

async function neonSql() {
  if (!g.__pg) {
    g.__pg = (async () => {
      const url = process.env.DATABASE_URL;
      if (!url) throw new Error('DB_MODE=neon but DATABASE_URL is empty. See .env.example.');
      const { neon } = await import('@neondatabase/serverless');
      return neon(url);
    })();
  }
  return g.__pg;
}

/** Run a single parameterised statement and return rows. */
export async function query<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureReady();
  return rawQuery<T>(text, params);
}

async function rawQuery<T>(text: string, params: unknown[]): Promise<T[]> {
  if (dbMode() === 'neon') {
    const sql = await neonSql();
    return (await sql.query(text, params)) as T[];
  }
  const db = await pglite();
  const res = await db.query(text, params);
  return res.rows as T[];
}

/** Run a script with several statements (migrations). */
export async function exec(script: string): Promise<void> {
  if (dbMode() === 'neon') {
    const sql = await neonSql();
    for (const stmt of splitStatements(script)) await sql.query(stmt, []);
    return;
  }
  const db = await pglite();
  await db.exec(script);
}

export function splitStatements(script: string): string[] {
  return script
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) =>
      s
        .split('\n')
        .filter((l) => !l.trim().startsWith('--'))
        .join('\n')
        .trim(),
    )
    .filter(Boolean);
}

export function migrationsDir() {
  return path.join(process.cwd(), 'db', 'migrations');
}

/** Apply any migration file that hasn't run yet. Idempotent. */
export async function migrate(): Promise<string[]> {
  await exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const done = new Set((await rawQuery<{ name: string }>('SELECT name FROM schema_migrations', [])).map((r) => r.name));
  const applied: string[] = [];
  const files = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    await exec(fs.readFileSync(path.join(migrationsDir(), f), 'utf8'));
    await rawQuery('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    applied.push(f);
  }
  return applied;
}

/** pglite auto-migrates on first use so `npm run dev` never needs setup. Neon uses `npm run db:migrate`. */
function ensureReady(): Promise<void> {
  if (dbMode() === 'neon') return Promise.resolve();
  if (!g.__ready) g.__ready = migrate().then(() => undefined);
  return g.__ready;
}

export async function tableCount(table: string): Promise<number> {
  if (!/^[a-z_][a-z0-9_]*$/.test(table)) throw new Error('bad table name');
  const rows = await query<{ n: string | number }>(`SELECT count(*) AS n FROM ${table}`);
  return Number(rows[0]?.n ?? 0);
}

export async function closeDb() {
  if (dbMode() === 'pglite' && g.__pg) {
    const db = await g.__pg;
    await db.close();
  }
  g.__pg = undefined;
  g.__ready = undefined;
}
