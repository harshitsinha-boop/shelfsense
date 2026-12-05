/** Optional Langfuse tracing (OpenTelemetry). A complete no-op without the 3 env vars. Never throws. */
import { langfuseLive } from './env';

type Tracer = { startObservation: (...a: any[]) => any; flush: () => Promise<void> };
let tracer: Promise<Tracer | null> | null = null;

function init(): Promise<Tracer | null> {
  if (!langfuseLive()) return Promise.resolve(null);
  if (!tracer) {
    tracer = (async () => {
      try {
        const { NodeSDK } = await import('@opentelemetry/sdk-node');
        const { LangfuseSpanProcessor } = await import('@langfuse/otel');
        const processor = new LangfuseSpanProcessor({ exportMode: 'immediate' });
        new NodeSDK({ spanProcessors: [processor] }).start();
        const { startObservation } = await import('@langfuse/tracing');
        return { startObservation, flush: () => processor.forceFlush() };
      } catch (e) {
        console.error('[trace] Langfuse init failed:', (e as Error).message);
        return null;
      }
    })();
  }
  return tracer;
}

export interface AiTrace {
  task: string;
  model: string;
  mode: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheHit: boolean;
  input: string;
  output: string;
}

const flushSoon = (t: Tracer) => Promise.race([t.flush(), new Promise((r) => setTimeout(r, 1500))]);

/** One Langfuse generation per AI call. */
export async function traceAi(a: AiTrace): Promise<void> {
  try {
    const t = await init();
    if (!t) return;
    const g = t.startObservation(a.task, { model: a.model, input: a.input.slice(0, 4000), metadata: { mode: a.mode, latencyMs: a.latencyMs, cacheHit: a.cacheHit } }, { asType: 'generation' });
    g.update({ output: a.output.slice(0, 4000), usageDetails: { input: a.inputTokens ?? 0, output: a.outputTokens ?? 0 } }).end();
    await flushSoon(t);
  } catch (e) {
    console.error('[trace] failed:', (e as Error).message);
  }
}

/** App-level step (e.g. a guard decision). */
export async function span(name: string, data: Record<string, unknown> = {}): Promise<void> {
  try {
    const t = await init();
    if (!t) return;
    t.startObservation(name, { metadata: data }).end();
    await flushSoon(t);
  } catch {
    /* tracing never breaks the app */
  }
}
