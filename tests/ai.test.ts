import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { generateJSON, generateText, enqueue, is429, withBackoff, modelFor } from '@/lib/ai';

describe('ai (mock mode)', () => {
  it('explains a missing fixture', async () => {
    await expect(generateText('x', { task: 'does_not_exist' })).rejects.toThrow(/No fixture/);
  });
  it('requires explicit model ids in live mode (never hardcoded)', () => {
    delete process.env.GEMINI_FAST_MODEL;
    expect(() => modelFor('fast')).toThrow(/ai:models/);
  });
});

describe('queue + backoff', () => {
  it('serialises tasks in order', async () => {
    const order: number[] = [];
    await Promise.all([1, 2, 3].map((n) => enqueue(async () => { order.push(n); })));
    expect(order).toEqual([1, 2, 3]);
  });
  it('detects 429s and retries then succeeds', async () => {
    expect(is429({ status: 429 })).toBe(true);
    expect(is429(new Error('boom'))).toBe(false);
    let n = 0;
    const out = await withBackoff(async () => { if (++n < 2) throw { status: 429 }; return 'ok'; }, 3, 1);
    expect(out).toBe('ok');
  });
  it('does not retry non-429 errors', async () => {
    let n = 0;
    await expect(withBackoff(async () => { n++; throw new Error('bad'); }, 3, 1)).rejects.toThrow('bad');
    expect(n).toBe(1);
  });
});
