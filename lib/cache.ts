import crypto from 'node:crypto';
import { query } from './db';

export function cacheKey(model: string, prompt: string, schemaKey = ''): string {
  return crypto.createHash('sha256').update(`${model}\u0000${prompt}\u0000${schemaKey}`).digest('hex');
}

export async function cacheGet(key: string): Promise<string | null> {
  const rows = await query<{ response: string }>('SELECT response FROM llm_cache WHERE key = $1', [key]);
  return rows[0]?.response ?? null;
}

export async function cacheSet(key: string, model: string, response: string): Promise<void> {
  await query(
    `INSERT INTO llm_cache(key, model, response) VALUES ($1,$2,$3)
     ON CONFLICT (key) DO UPDATE SET response = EXCLUDED.response, created_at = now()`,
    [key, model, response],
  );
}

export async function cacheSize(): Promise<number> {
  const rows = await query<{ n: string }>('SELECT count(*) AS n FROM llm_cache');
  return Number(rows[0]?.n ?? 0);
}

export async function logEvent(kind: string, payload: Record<string, unknown> = {}) {
  try {
    await query('INSERT INTO app_events(kind, payload) VALUES ($1,$2)', [kind, JSON.stringify(payload)]);
  } catch {
    /* logging must never break a request */
  }
}
