/**
 * Gemini wrapper.
 *   AI_MODE=mock -> replay fixtures/ai/<task>.json (no key, offline)
 *   AI_MODE=live -> real Gemini calls, queued + retried on 429, cached in llm_cache
 * Model ids are NEVER hardcoded: set GEMINI_FAST_MODEL / GEMINI_SMART_MODEL from `npm run ai:models`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { cacheGet, cacheKey, cacheSet, logEvent } from './cache';
import { query } from './db';
import { traceAi } from './integrations/trace';

export type AiMode = 'mock' | 'live';
export type Tier = 'fast' | 'smart';

export interface AiOptions {
  /** Fixture name in fixtures/ai/. Required so every AI feature works offline. */
  task: string;
  /** Picks one response inside the fixture ("default" if missing). */
  key?: string;
  tier?: Tier;
  /** Enable Google Search grounding (live only; disables strict JSON mode). */
  grounding?: boolean;
  system?: string;
  temperature?: number;
}

export interface AiMeta {
  mode: AiMode | 'cache';
  model: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Shown in the UI, e.g. when the daily budget forced a saved answer. */
  note?: string;
}

export interface AiResult<T> {
  data: T;
  meta: AiMeta;
}

export function aiMode(): AiMode {
  return process.env.AI_MODE === 'live' ? 'live' : 'mock';
}

export function modelFor(tier: Tier = 'fast'): string {
  const id = tier === 'smart' ? process.env.GEMINI_SMART_MODEL : process.env.GEMINI_FAST_MODEL;
  if (!id) {
    throw new Error(
      `AI_MODE=live needs GEMINI_${tier === 'smart' ? 'SMART' : 'FAST'}_MODEL. Run "npm run ai:models" and set it in .env.local.`,
    );
  }
  return id;
}

/* ---------------------------- fixtures (mock) ---------------------------- */

export function fixturesDir() {
  // AI_FIXTURES_DIR lets the unit tests use their own fixed answers, independent of what `npm run ai:record` saved
  return process.env.AI_FIXTURES_DIR || path.join(process.cwd(), 'fixtures', 'ai');
}

interface FixtureFile {
  task: string;
  responses: Record<string, unknown>;
}

export function readFixture(task: string): FixtureFile {
  const file = path.join(fixturesDir(), `${task}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`No fixture for AI task "${task}". Create fixtures/ai/${task}.json or run "npm run ai:record".`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')) as FixtureFile;
}

export function writeFixture(task: string, key: string, response: unknown) {
  const file = path.join(fixturesDir(), `${task}.json`);
  const cur: FixtureFile = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { task, responses: {} };
  cur.responses[key] = response;
  fs.mkdirSync(fixturesDir(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cur, null, 2) + '\n');
}

function mockResponse(opts: AiOptions): unknown {
  const fx = readFixture(opts.task);
  const hit = (opts.key && fx.responses[opts.key]) ?? fx.responses.default;
  if (hit === undefined) throw new Error(`Fixture "${opts.task}" has no "default" response.`);
  return hit;
}

/* ------------------------- queue + backoff (live) ------------------------ */

let chain: Promise<unknown> = Promise.resolve();
let lastCall = 0;
const MIN_GAP_MS = Number(process.env.AI_MIN_GAP_MS ?? 700);

/** Serialises calls and spaces them out so free-tier rate limits are respected. */
export function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      lastCall = Date.now();
    }
  });
  chain = run.catch(() => undefined);
  return run;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function is429(e: unknown): boolean {
  const s = String((e as any)?.status ?? (e as any)?.code ?? '') + String((e as any)?.message ?? e);
  return /429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(s);
}

export async function withBackoff<T>(fn: () => Promise<T>, tries = 4, baseMs = 1500): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      attempt++;
      if (!is429(e) || attempt >= tries) throw e;
      await sleep(baseMs * 2 ** (attempt - 1) + Math.random() * 300);
    }
  }
}

/* ------------------------- daily budget (free tier) ---------------------- */

export function aiBudget(): number {
  const n = Number(process.env.AI_DAILY_BUDGET ?? 150);
  return Number.isFinite(n) && n >= 0 ? n : 150;
}

/** Live Gemini calls made today (UTC), counted from app_events. */
export async function aiCallsToday(): Promise<number> {
  try {
    const rows = await query<{ n: string }>(`SELECT count(*) AS n FROM app_events WHERE kind = 'ai_call' AND created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`);
    return Number(rows[0]?.n ?? 0);
  } catch {
    return 0;
  }
}

export const BUDGET_NOTE = 'Daily AI budget reached – showing a saved answer.';

async function overBudget(): Promise<boolean> {
  return (await aiCallsToday()) >= aiBudget();
}

/* -------------------------------- live call ------------------------------ */

let client: any;
async function gemini() {
  if (!client) {
    if (!process.env.GEMINI_API_KEY) throw new Error('AI_MODE=live needs GEMINI_API_KEY. Get a free key at https://aistudio.google.com/apikey');
    const { GoogleGenAI } = await import('@google/genai');
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return client;
}

async function callGemini(model: string, prompt: string, opts: AiOptions, jsonSchema?: object) {
  const ai = await gemini();
  const config: Record<string, unknown> = {
    temperature: opts.temperature ?? 0.4,
    ...(opts.system ? { systemInstruction: opts.system } : {}),
  };
  if (opts.grounding) config.tools = [{ googleSearch: {} }];
  else if (jsonSchema) {
    config.responseMimeType = 'application/json';
    config.responseJsonSchema = jsonSchema;
  }
  const t0 = Date.now();
  const gen = (m: string) => ai.models.generateContent({ model: m, contents: prompt, config });
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL?.trim();
  let usedModel = model;
  let res: any;
  try {
    // With a fallback configured, fail fast on 429 and switch models instead of waiting.
    res = await enqueue(() => withBackoff(() => gen(model), fallbackModel && fallbackModel !== model ? 1 : 4));
  } catch (e) {
    if (fallbackModel && fallbackModel !== model && is429(e)) {
      usedModel = fallbackModel;
      res = await enqueue(() => withBackoff(() => gen(fallbackModel)));
    } else throw e;
  }
  const latencyMs = Date.now() - t0;
  const meta: AiMeta = {
    mode: 'live',
    model: usedModel,
    latencyMs,
    inputTokens: res.usageMetadata?.promptTokenCount,
    outputTokens: res.usageMetadata?.candidatesTokenCount,
  };
  console.log(`[ai] ${usedModel} ${latencyMs}ms in=${meta.inputTokens ?? '?'} out=${meta.outputTokens ?? '?'} task=${opts.task}`);
  await logEvent('ai_call', { task: opts.task, model: usedModel, latencyMs, in: meta.inputTokens, out: meta.outputTokens });
  return { text: (res.text ?? '') as string, meta };
}

function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(t);
  } catch {
    const m = t.match(/[\[{][\s\S]*[\]}]/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Model did not return JSON');
  }
}

/* --------------------------------- public API ---------------------------- */

/** Structured output: JSON mode + zod validation, one retry with the validation error fed back. */
async function generateJSONInner<S extends z.ZodType>(
  prompt: string,
  schema: S,
  opts: AiOptions,
): Promise<AiResult<z.infer<S>>> {
  const t0 = Date.now();
  if (aiMode() === 'mock') {
    const data = schema.parse(mockResponse(opts));
    return { data, meta: { mode: 'mock', model: 'fixture', latencyMs: Date.now() - t0 } };
  }
  const model = modelFor(opts.tier ?? 'fast');
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  delete jsonSchema.$schema;
  const key = cacheKey(model, prompt, JSON.stringify(jsonSchema));
  const hit = await cacheGet(key);
  if (hit) {
    await logEvent('ai_cache_hit', { task: opts.task });
    return { data: schema.parse(JSON.parse(hit)), meta: { mode: 'cache', model, latencyMs: Date.now() - t0 } };
  }
  if (await overBudget()) {
    const data = schema.parse(mockResponse(opts));
    return { data, meta: { mode: 'mock', model: 'fixture', latencyMs: Date.now() - t0, note: BUDGET_NOTE } };
  }
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastErr}\nReturn valid JSON only.`;
    const { text, meta } = await callGemini(model, p, opts, jsonSchema);
    try {
      const data = schema.parse(extractJson(text));
      await cacheSet(key, model, JSON.stringify(data));
      return { data, meta };
    } catch (e) {
      lastErr = e instanceof Error ? e.message.slice(0, 400) : String(e);
    }
  }
  throw new Error(`AI returned invalid JSON twice for task "${opts.task}": ${lastErr}`);
}

async function generateTextInner(prompt: string, opts: AiOptions): Promise<AiResult<string>> {
  const t0 = Date.now();
  if (aiMode() === 'mock') {
    const r = mockResponse(opts) as string | { text: string };
    return { data: typeof r === 'string' ? r : r.text, meta: { mode: 'mock', model: 'fixture', latencyMs: Date.now() - t0 } };
  }
  const model = modelFor(opts.tier ?? 'fast');
  const key = cacheKey(model, prompt, opts.grounding ? 'grounded' : 'text');
  const hit = await cacheGet(key);
  if (hit) return { data: hit, meta: { mode: 'cache', model, latencyMs: Date.now() - t0 } };
  if (await overBudget()) {
    const r = mockResponse(opts) as string | { text: string };
    return { data: typeof r === 'string' ? r : r.text, meta: { mode: 'mock', model: 'fixture', latencyMs: Date.now() - t0, note: BUDGET_NOTE } };
  }
  const { text, meta } = await callGemini(model, prompt, opts);
  await cacheSet(key, model, text);
  return { data: text, meta };
}

/* ------------------- public API (traced when Langfuse is on) ------------------ */

export async function generateJSON<S extends z.ZodType>(prompt: string, schema: S, opts: AiOptions): Promise<AiResult<z.infer<S>>> {
  const r = await generateJSONInner(prompt, schema, opts);
  void traceAi({ task: opts.task, model: r.meta.model, mode: r.meta.mode, latencyMs: r.meta.latencyMs, inputTokens: r.meta.inputTokens, outputTokens: r.meta.outputTokens, cacheHit: r.meta.mode === 'cache', input: prompt, output: JSON.stringify(r.data) });
  return r;
}

export async function generateText(prompt: string, opts: AiOptions): Promise<AiResult<string>> {
  const r = await generateTextInner(prompt, opts);
  void traceAi({ task: opts.task, model: r.meta.model, mode: r.meta.mode, latencyMs: r.meta.latencyMs, inputTokens: r.meta.inputTokens, outputTokens: r.meta.outputTokens, cacheHit: r.meta.mode === 'cache', input: prompt, output: r.data });
  return r;
}
