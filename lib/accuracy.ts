/** Backtest results for /accuracy, read from the backtest_metrics table (written by the offline pipeline, never computed in a request). */
import { query } from './db';

export type Scope = 'overall' | 'category' | 'store' | 'class';
export const MODELS = ['lightgbm', 'ma28', 'seasonal_naive'] as const;
export const MODEL_LABEL: Record<string, string> = {
  lightgbm: 'ShelfSense forecast (LightGBM)',
  lightgbm_no_weather: 'Same model without weather',
  ma28: 'Average of the last 28 days',
  seasonal_naive: 'Same day last week (naive)',
};

export interface MetricRow { suite: string; scope: string; key: string; model: string; metric: string; value: number }

export async function getMetrics(): Promise<MetricRow[]> {
  const rows = await query<any>('SELECT suite, scope, scope_key, model, metric, value FROM backtest_metrics');
  return rows.map((r) => ({ suite: r.suite, scope: r.scope, key: r.scope_key, model: r.model, metric: r.metric, value: Number(r.value) }));
}

export const pick = (rows: MetricRow[], f: { suite?: string; scope?: string; key?: string; model?: string; metric?: string }): number | null =>
  rows.find((r) => (f.suite ?? 'forecast') === r.suite && (f.scope === undefined || r.scope === f.scope) && (f.key === undefined || r.key === f.key) && (f.model === undefined || r.model === f.model) && (f.metric === undefined || r.metric === f.metric))?.value ?? null;

export const keysOf = (rows: MetricRow[], scope: string, suite = 'forecast'): string[] => [...new Set(rows.filter((r) => r.suite === suite && r.scope === scope).map((r) => r.key))].sort();

/** Weather ablation: WAPE with and without weather, by scope key, plus the difference (positive = weather helped). */
export function ablation(rows: MetricRow[]): { key: string; scope: string; withWeather: number; without: number; gain: number }[] {
  const out: { key: string; scope: string; withWeather: number; without: number; gain: number }[] = [];
  for (const scope of ['overall', 'category'] as const) {
    for (const key of keysOf(rows, scope)) {
      const a = pick(rows, { scope, key, model: 'lightgbm', metric: 'wape' });
      const b = pick(rows, { scope, key, model: 'lightgbm_no_weather', metric: 'wape' });
      if (a !== null && b !== null) out.push({ key, scope, withWeather: a, without: b, gain: b - a });
    }
  }
  return out;
}
