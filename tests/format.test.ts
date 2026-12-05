import { describe, expect, it } from 'vitest';
import { aed, compact, inr, pct } from '@/lib/format';
import { explain } from '@/lib/explain';

describe('format', () => {
  it('formats Indian money compactly', () => {
    expect(inr(450000)).toBe('₹4.5 L');
    expect(inr(12000000)).toBe('₹1.2 Cr');
    expect(inr(1234567, false)).toBe('₹12,34,567');
  });
  it('formats AED', () => {
    expect(aed(300000)).toBe('AED 300K');
    expect(aed(2500000)).toBe('AED 2.5M');
  });
  it('compact + pct', () => {
    expect(compact(1200)).toBe('1.2K');
    expect(pct(0.256, 1)).toBe('25.6%');
  });
});

describe('explain', () => {
  it('is case-insensitive and returns undefined for unknown', () => {
    expect(explain('Days Of Cover')).toMatch(/stock on the shelf/);
    expect(explain('nope')).toBeUndefined();
  });
});
