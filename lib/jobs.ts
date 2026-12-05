/** Scheduled agent runs. Each app registers its jobs in lib/app-jobs.ts. */
import { query } from './db';
import { errText } from './integrations/env';
import type { SendResult } from './integrations/types';
import { APP_JOBS } from './app-jobs';

export interface JobContext { trigger: 'cron' | 'manual' }
export interface JobResult { summary: string; outbox: SendResult[] }
export interface JobDef {
  id: string;
  title: string;
  /** one line, plain English */
  description: string;
  scheduleHuman: string;
  /** Vercel Hobby: at most once per day */
  cron: string;
  run: (ctx: JobContext) => Promise<JobResult>;
}

export const JOBS: JobDef[] = APP_JOBS;
export const getJob = (id: string) => JOBS.find((j) => j.id === id);

/** Run a job, record it in job_runs. Never throws. */
export async function runJob(id: string, trigger: JobContext['trigger']): Promise<{ ok: boolean; summary: string; outbox: SendResult[]; runId: number | null }> {
  const job = getJob(id);
  if (!job) return { ok: false, summary: `Unknown job "${id}"`, outbox: [], runId: null };
  let runId: number | null = null;
  try {
    const r = await query<{ id: number }>('INSERT INTO job_runs(job, trigger) VALUES ($1,$2) RETURNING id', [id, trigger]);
    runId = Number(r[0]?.id);
  } catch { /* keep going */ }
  try {
    const res = await job.run({ trigger });
    if (runId) await query(`UPDATE job_runs SET finished_at = now(), status = 'ok', summary = $2 WHERE id = $1`, [runId, res.summary]);
    return { ok: true, summary: res.summary, outbox: res.outbox, runId };
  } catch (e) {
    const msg = errText(e);
    if (runId) await query(`UPDATE job_runs SET finished_at = now(), status = 'failed', summary = $2 WHERE id = $1`, [runId, msg]).catch(() => undefined);
    return { ok: false, summary: msg, outbox: [], runId };
  }
}

export interface LastRun { job: string; trigger: string; started_at: string; status: string; summary: string }
export async function lastRuns(): Promise<Record<string, LastRun>> {
  const rows = await query<any>(`SELECT DISTINCT ON (job) job, trigger, started_at, status, summary FROM job_runs ORDER BY job, id DESC`);
  return Object.fromEntries(rows.map((r) => [r.job, { ...r, started_at: new Date(r.started_at).toISOString() }]));
}
