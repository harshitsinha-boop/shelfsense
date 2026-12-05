import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { loadPlannerData } from './_data';
import { MAX_LINES, PoError, groupBySupplier, policyPoLines, poCsv, resolvePoLines, sendPo, supplierFacts } from '@/lib/po';
import { POST as sendPOST } from '@/app/api/po/send/route';
import { runJob } from '@/lib/jobs';
import { alertLevel, stockoutCsv } from '@/lib/app-jobs';
import { actionSentence, addDays, fmtDay, stockoutLines, topActions, getKpis, asOfDate } from '@/lib/queries';
import { allowedNumbers, fallbackSupplierEmail, generateSupplierEmail, grounded, numbersIn } from '@/lib/tasks';

const ENV = ['SLACK_WEBHOOK_URL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'RESEND_API_KEY', 'RESEND_TO', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TO', 'DEMO_PASSCODE', 'LANGFUSE_PUBLIC_KEY'];
const clear = () => { for (const k of ENV) delete process.env[k]; process.env.AI_MODE = 'mock'; process.env.FX_OFFLINE = '1'; };
afterEach(() => { vi.unstubAllGlobals(); clear(); });
beforeAll(async () => { clear(); await loadPlannerData(); });

const lastOutbox = async () => (await query<any>('SELECT * FROM outbox ORDER BY id DESC LIMIT 1'))[0];
const anyLine = async () => (await resolvePoLines((await policyPoLines()).slice(0, 1)))[0];

describe('resolvePoLines: the server re-checks everything the browser sends', () => {
  it('rejects empty, malformed and oversized requests', async () => {
    await expect(resolvePoLines([])).rejects.toThrow(PoError);
    await expect(resolvePoLines('nope')).rejects.toThrow(/no lines/);
    await expect(resolvePoLines([{ skuId: 'FOODS_3_090', storeId: 'DS2', qty: 1.5 }])).rejects.toThrow(/whole-number/);
    await expect(resolvePoLines([{ skuId: 'FOODS_3_090', storeId: 'DS2', qty: -6 }])).rejects.toThrow(/whole-number/);
    await expect(resolvePoLines(new Array(MAX_LINES + 1).fill({ skuId: 'a', storeId: 'b', qty: 1 }))).rejects.toThrow(/Too many/);
  });
  it('rejects an unknown SKU or store', async () => {
    await expect(resolvePoLines([{ skuId: 'NOPE_1', storeId: 'DS1', qty: 6 }])).rejects.toThrow(/Unknown SKU/);
  });
  it('rejects quantities that are not whole packs, or under the MOQ', async () => {
    const l = await anyLine();
    await expect(resolvePoLines([{ skuId: l.skuId, storeId: l.storeId, qty: l.pack + 1 }])).rejects.toThrow(/multiple of the pack size/);
    if (l.moq > l.pack) await expect(resolvePoLines([{ skuId: l.skuId, storeId: l.storeId, qty: l.pack }])).rejects.toThrow(/below the supplier minimum/);
  });
  it('drops zero lines, merges duplicates and prices from the database', async () => {
    const l = await anyLine();
    const lines = await resolvePoLines([{ skuId: l.skuId, storeId: l.storeId, qty: l.moq }, { skuId: l.skuId, storeId: l.storeId, qty: l.pack }, { skuId: l.skuId, storeId: 'DS3', qty: 0 }]);
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(l.moq + l.pack);
    expect(lines[0].lineCostUsd).toBeCloseTo(lines[0].qty * l.unitCostUsd, 6);
    await expect(resolvePoLines([{ skuId: l.skuId, storeId: l.storeId, qty: 0 }])).rejects.toThrow(/nothing to order/);
  });
  it('accepts the full policy PO and groups it by supplier', async () => {
    const lines = await resolvePoLines(await policyPoLines());
    const groups = groupBySupplier(lines);
    expect(lines.length).toBeGreaterThan(100);
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(groups.reduce((s, g) => s + g.units, 0)).toBe(lines.reduce((s, l) => s + l.qty, 0));
    expect(groups.every((g) => g.lines.every((l) => l.supplierId === g.supplierId))).toBe(true);
  });
});

describe('PO CSV', () => {
  it('has a header, one row per line, ₹ costs and escaped quotes', async () => {
    const lines = (await resolvePoLines(await policyPoLines())).slice(0, 5);
    lines[0] = { ...lines[0], name: 'Say "cheese", please' };
    const rows = poCsv(lines, 90).split('\n');
    expect(rows).toHaveLength(6);
    expect(rows[0]).toBe('supplier,sku_id,product,dark_store,pack_size,packs,units,unit_cost_inr,line_cost_inr');
    expect(rows[1]).toContain('"Say ""cheese"", please"');
    const cols = rows[2].split('","');
    expect(Number(cols[7])).toBeCloseTo(lines[1].unitCostUsd * 90, 2);
  });
});

describe('cover-note grounding', () => {
  const facts = { supplierId: 'SUP3', supplierName: 'NutriBar Labs', leadTimeDays: 3, lines: 9, units: 640, deliverBy: 'Wed 25 May', storeNames: ['Dark Store 2'] };
  it('extracts numbers and accepts only the given facts', () => {
    expect(numbersIn('Deliver 1,200 units for ₹4.5 L on 3 days')).toEqual([1200, 4.5, 3]);
    expect(allowedNumbers(facts)).toEqual(expect.arrayContaining([9, 640, 3, 25, 2]));
    expect(grounded('9 lines, 640 units by Wed 25 May for Dark Store 2', allowedNumbers(facts))).toBe(true);
    expect(grounded('We will pay ₹5,000', allowedNumbers(facts))).toBe(false);
    expect(grounded('No figures here', allowedNumbers(facts))).toBe(true);
  });
  it('the template fallback is itself grounded', () => {
    const fb = fallbackSupplierEmail(facts);
    expect(grounded(`${fb.subject} ${fb.intro} ${fb.closing}`, allowedNumbers(facts))).toBe(true);
  });
  it('every recorded fixture is grounded (they contain no figures at all)', async () => {
    for (const id of ['default', 'SUP1', 'SUP2', 'SUP3', 'SUP4', 'SUP5']) {
      const { data, meta } = await generateSupplierEmail({ ...facts, supplierId: id });
      expect(meta.mode).toBe('mock');
      expect(numbersIn(`${data.subject} ${data.intro} ${data.closing}`)).toEqual([]);
    }
  });
});

describe('Approve & email me (mock mode)', () => {
  it('logs one mocked email in the Outbox with the CSV by name only, and returns totals', async () => {
    const lines = await policyPoLines();
    const r = await sendPo(lines.slice(0, 20), 500000);
    expect(r.result.status).toBe('mocked');
    expect(r.result.message).toMatch(/Mock mode: would send to email/);
    expect(r.totals.lines).toBeLessThanOrEqual(20);
    const row = await lastOutbox();
    expect(row.channel).toBe('email');
    expect(row.source).toBe('reorder-desk');
    expect(row.subject).toMatch(/^ShelfSense PO for approval: \d+ lines, ₹/);
    expect(row.target_label).toBe('my inbox');
    expect(row.payload).toContain('shelfsense-po-2016-05-22.csv');
    expect(row.payload).not.toContain('unit_cost_inr');
    expect(row.body).toMatch(/No supplier has been contacted/);
  });
  it('when real email is on, the body goes to Resend with the CSV attached, to RESEND_TO only', async () => {
    process.env.RESEND_API_KEY = 're_test'; process.env.RESEND_TO = 'owner@example.test';
    const f = vi.fn(async () => new Response('{"id":"1"}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await sendPo((await policyPoLines()).slice(0, 6));
    expect(r.result.status).toBe('sent');
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(body.to).toEqual(['owner@example.test']);
    expect(Buffer.from(body.attachments[0].content, 'base64').toString()).toMatch(/^supplier,sku_id,product/);
    expect(body.html).toContain('Saved demo note (live mode drafts this with AI)');   // mock AI: never presented as live model output
  });
});

describe('POST /api/po/send', () => {
  const post = (b: unknown) => sendPOST(new Request('http://x/api/po/send', { method: 'POST', body: JSON.stringify(b) }));
  it('400 for a bad PO, 200 for a good one', async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ lines: [{ skuId: 'NOPE', storeId: 'DS1', qty: 6 }] })).status).toBe(400);
    const ok = await post({ lines: (await policyPoLines()).slice(0, 4), budgetInr: 300000 });
    expect(ok.status).toBe(200);
    const j: any = await ok.json();
    expect(j.result.status).toBe('mocked');
    expect(j.totals.suppliers).toBeGreaterThanOrEqual(1);
  });
  it('needs the passcode once real email is on', async () => {
    process.env.RESEND_API_KEY = 're_test'; process.env.RESEND_TO = 'owner@example.test';
    const lines = (await policyPoLines()).slice(0, 3);
    expect((await post({ lines })).status).toBe(403);
    process.env.DEMO_PASSCODE = 'letmein';
    expect((await post({ lines })).status).toBe(401);
    expect((await post({ lines, passcode: 'wrong' })).status).toBe(401);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"id":"1"}', { status: 200 })));
    expect((await post({ lines, passcode: 'letmein' })).status).toBe(200);
  });
  it('502 when the email provider fails (and nothing leaks)', async () => {
    process.env.RESEND_API_KEY = 're_secret_key'; process.env.RESEND_TO = 'owner@example.test'; process.env.DEMO_PASSCODE = 'p';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 500 })));
    const r = await post({ lines: (await policyPoLines()).slice(0, 2), passcode: 'p' });
    expect(r.status).toBe(502);
    expect(JSON.stringify(await r.json())).not.toContain('re_secret_key');
  });
});

describe('daily stock-out alert', () => {
  it('reads the same lines the KPI counts', async () => {
    const lines = await stockoutLines(7);
    const kpis = await getKpis();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBe(kpis.atRiskLines);
    expect(lines.every((l) => l.stockoutDay >= 1 && l.stockoutDay <= 7)).toBe(true);
    expect(lines.reduce((s, l) => s + l.revenueAtRiskUsd, 0)).toBeCloseTo(kpis.revenueAtRiskUsd, 4);
    for (let i = 1; i < lines.length; i++) expect(lines[i - 1].revenueAtRiskUsd).toBeGreaterThanOrEqual(lines[i].revenueAtRiskUsd);
  });
  it('sends Slack + email (CSV) + WhatsApp with the count, revenue and top 3 actions', async () => {
    const lines = await stockoutLines(7);
    const r = await runJob('daily-stockout-alert', 'manual');
    expect(r.ok).toBe(true);
    expect(r.outbox.map((o) => o.channel).sort()).toEqual(['email', 'slack', 'whatsapp']);
    expect(r.outbox.every((o) => o.status === 'mocked')).toBe(true);
    expect(r.summary).toContain(`${lines.length} lines at risk`);
    const rows = await query<any>("SELECT * FROM outbox WHERE source = 'daily-stockout-alert' ORDER BY id");
    const slack = rows.find((x) => x.channel === 'slack');
    expect(slack.body).toContain(`${lines.length} of 750 SKU × store lines`);
    expect(slack.body.match(/^• /gm)).toHaveLength(3);
    expect(rows.find((x) => x.channel === 'email').payload).toContain('stockout-lines.csv');
    expect(JSON.parse(slack.payload).level).toBe(alertLevel(lines.length, 750));
  });
  it('level turns critical at one line in ten; CSV has one row per line', async () => {
    expect(alertLevel(74, 750)).toBe('warning');
    expect(alertLevel(75, 750)).toBe('critical');
    expect(alertLevel(0, 0)).toBe('warning');
    const lines = await stockoutLines(7);
    const csv = stockoutCsv(lines, 90).split('\n');
    expect(csv).toHaveLength(lines.length + 1);
    expect(csv[0]).toContain('revenue_at_risk_inr');
  });
});

describe('action sentences and dates', () => {
  it('phrases each action type from structured facts, in ₹', async () => {
    const asOf = await asOfDate();
    expect(asOf).toBe('2016-05-22');
    expect(addDays(asOf, 3)).toBe('2016-05-25');
    expect(fmtDay(asOf)).toMatch(/Sun.*22 May/);
    const acts = await topActions(2000);
    const by = (t: string) => acts.find((a) => a.type === t)!;
    expect(actionSentence(by('ORDER'), 90)).toMatch(/^Order [\d,]+ × .+ for Dark Store \d by .+ \(revenue protected ₹/);
    expect(actionSentence(by('TRANSFER'), 90)).toMatch(/^Move [\d,]+ × .+ from Dark Store \d to Dark Store \d/);
    expect(actionSentence(by('MARKDOWN'), 90)).toMatch(/^Mark down [\d,]+ surplus × /);
    expect(actionSentence(by('PAUSE_PROMO'), 90)).toMatch(/^Pause the promo on /);
    expect(acts[0].rank).toBe(1);
    expect(acts[0].drivers.length).toBe(3);
  });
  it('supplier facts carry only lines, units, lead time, date and stores', async () => {
    const g = groupBySupplier(await resolvePoLines(await policyPoLines()))[0];
    const f = supplierFacts(g, '2016-05-22');
    expect(Object.keys(f).sort()).toEqual(['deliverBy', 'leadTimeDays', 'lines', 'storeNames', 'supplierId', 'supplierName', 'units']);
    expect(f.deliverBy).toBe(fmtDay(addDays('2016-05-22', g.leadTimeDays)));
  });
});
