import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { loadProcessed } from '@/lib/loader';
import { PLANNER_TABLES } from './_data';
import { buildMemo, memoFacts, memoHtml, memoNarrative, memoText, memoWaLink, sendMemo, templateMemo } from '@/lib/memo';
import { POST as sendPOST } from '@/app/api/memo/send/route';
import { generateMemoNarrative, grounded, memoAllowed } from '@/lib/tasks';

const reset = () => { for (const k of ['RESEND_API_KEY', 'RESEND_TO', 'DEMO_PASSCODE']) delete process.env[k]; process.env.AI_MODE = 'mock'; process.env.FX_OFFLINE = '1'; };
beforeAll(async () => { reset(); await loadProcessed({ only: [...PLANNER_TABLES, 'po_curve'] }); }, 60000);
afterEach(() => { vi.unstubAllGlobals(); reset(); });

describe('weekly memo data', () => {
  it('has 5 risks (biggest first) and 5 actions, all from the saved tables', async () => {
    const m = await buildMemo();
    expect(m.risks).toHaveLength(5);
    expect(m.actions).toHaveLength(5);
    expect(m.actions.slice(0, 3).every((a) => !/^Mark down/.test(a.sentence))).toBe(true);   // three protect sales
    expect(m.actions.slice(3).every((a) => /^Mark down/.test(a.sentence))).toBe(true);     // two free cash
    const r = m.risks.map((x) => x.revenueAtRiskInr);
    expect([...r].sort((a, b) => b - a)).toEqual(r);
    expect(m.atRisk.total).toBe(750);
    expect(m.atRisk.lines).toBeGreaterThan(0);
    expect(m.accuracy.better).toBeGreaterThan(0);
    expect(m.capital.overstockInr).toBeGreaterThan(0);
    expect(m.decisions.length).toBeGreaterThanOrEqual(1);
    expect(m.weekLabel).toBe('Week of Mon 23 May');
  });

  it('the headline counts agree with the control tower KPIs and the stock-out list', async () => {
    const { getKpis, stockoutLines } = await import('@/lib/queries');
    const m = await buildMemo();
    const k = await getKpis();
    expect(m.atRisk.lines).toBe(k.atRiskLines);
    expect((await stockoutLines(7)).length).toBe(k.atRiskLines);
  });

  it('template wording uses only numbers that are in the facts', async () => {
    const m = await buildMemo();
    const t = templateMemo(m);
    expect(grounded(`${t.headline} ${t.summary} ${t.decisions.join(' ')}`, memoAllowed(m.facts), 0.01)).toBe(true);
    expect(memoFacts(m)).toEqual(m.facts);
  });

  it('text, HTML and WhatsApp link carry every section and escape markup', async () => {
    const m = await buildMemo();
    const n = templateMemo(m);
    const text = memoText(m, n);
    for (const h of ['TOP 5 RISKS', 'TOP 5 ACTIONS', 'FORECAST ACCURACY', 'CAPITAL TIED UP', 'DECISIONS NEEDED']) expect(text).toContain(h);
    const html = memoHtml(m, { ...n, headline: '<script>x</script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(memoWaLink(m, n)).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});

describe('memo narration (mock AI)', () => {
  it('no saved answer: template wording, labelled; never throws', async () => {
    const m = await buildMemo();
    const r = await memoNarrative(m);
    expect(r.meta.model).toBe('template');
    expect(r.meta.note).toMatch(/Template wording/);
    expect(r.data).toEqual(templateMemo(m));
  });
  it('a model answer with a figure that is not in the facts is rejected', () => {
    expect(grounded('₹99 L is at risk', memoAllowed(['Revenue at risk ₹6 L']), 0.01)).toBe(false);
    expect(grounded('₹6 L is at risk in 7 days', memoAllowed(['Revenue at risk ₹6 L']), 0.01)).toBe(true);
  });
  it('generateMemoNarrative falls back when the fixture key is missing', async () => {
    const m = await buildMemo();
    const r = await generateMemoNarrative('nope', m.facts, templateMemo(m));
    expect(r.meta.model).toBe('template');
  });
});

describe('Email me', () => {
  it('mock mode logs one mocked email to the owner only', async () => {
    const r = await sendMemo();
    expect(r.result.status).toBe('mocked');
    const [row] = await query<any>('SELECT * FROM outbox ORDER BY id DESC LIMIT 1');
    expect(row.source).toBe('memo');
    expect(row.target_label).toBe('my inbox');
    expect(row.subject).toBe('ShelfSense weekly memo · Week of Mon 23 May');
    expect(row.body).toContain('DECISIONS NEEDED');
  });
  const post = (b: unknown) => sendPOST(new Request('http://x/api/memo/send', { method: 'POST', body: JSON.stringify(b) }));
  it('POST is open in mock mode and gated by the passcode once real email is on', async () => {
    expect((await post({})).status).toBe(200);
    process.env.RESEND_API_KEY = 're_test'; process.env.RESEND_TO = 'owner@example.test';
    expect((await post({})).status).toBe(403);
    process.env.DEMO_PASSCODE = 'letmein';
    expect((await post({ passcode: 'nope' })).status).toBe(401);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"id":"1"}', { status: 200 })));
    expect((await post({ passcode: 'letmein' })).status).toBe(200);
  });
  it('502 when the provider fails and no key leaks', async () => {
    process.env.RESEND_API_KEY = 're_secret_key'; process.env.RESEND_TO = 'owner@example.test'; process.env.DEMO_PASSCODE = 'p';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 500 })));
    const r = await post({ passcode: 'p' });
    expect(r.status).toBe(502);
    expect(JSON.stringify(await r.json())).not.toContain('re_secret_key');
  });
});
