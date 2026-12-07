import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/** The answers saved by `npm run ai:record` (fixtures/ai) must stay well-formed; their numbers are checked by the grounding eval. */
const dir = path.join(process.cwd(), 'fixtures', 'ai');
const need: Record<string, string[]> = {
  supplier_email: ['subject', 'intro', 'closing'],
  rec_narrative: ['headline', 'why', 'next_step'],
  scenario_narrative: ['headline', 'why', 'next_step'],
  memo: ['headline', 'summary', 'decisions'],
};

describe('recorded AI fixtures (fixtures/ai)', () => {
  for (const [task, fields] of Object.entries(need)) {
    it(`${task}: valid shape`, () => {
      const f = JSON.parse(fs.readFileSync(path.join(dir, `${task}.json`), 'utf8'));
      expect(f.task).toBe(task);
      for (const [key, v] of Object.entries<Record<string, unknown>>(f.responses ?? {})) {
        for (const k of fields) expect(v[k], `${task}/${key}.${k}`).toBeTruthy();
      }
    });
  }
});
