import { describe, expect, it } from 'vitest';
import { splitStatements, tableCount } from '@/lib/db';
import { parseCsv } from '@/lib/loader';
import { cacheGet, cacheKey, cacheSet } from '@/lib/cache';

describe('db (pglite in memory, auto-migrated)', () => {
  it('has core tables', async () => {
    expect(await tableCount('llm_cache')).toBe(0);
    expect(await tableCount('eval_results')).toBe(0);
  });
  it('llm cache round-trips', async () => {
    const k = cacheKey('m', 'p');
    expect(await cacheGet(k)).toBeNull();
    await cacheSet(k, 'm', '{"a":1}');
    expect(await cacheGet(k)).toBe('{"a":1}');
    expect(cacheKey('m', 'p')).toBe(k);
    expect(cacheKey('m2', 'p')).not.toBe(k);
  });
  it('parses CSV quirks', () => {
    expect(parseCsv('a,b\n"x,1","he said ""hi"""\r\n')).toEqual([['a', 'b'], ['x,1', 'he said "hi"']]);
    expect(splitStatements('-- c\nCREATE TABLE a(x int);\nSELECT 1;')).toHaveLength(2);
  });
});
