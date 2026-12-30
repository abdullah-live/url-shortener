import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { statsRangeSchema } from './stats.schemas.js';

describe('statsRangeSchema', () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2027-01-10T23:30:00Z') }));
  afterEach(() => void vi.useRealTimers());

  it('uses the last 30 days when no dates are given', () => {
    expect(statsRangeSchema.parse({})).toEqual({ from: '2026-12-12', to: '2027-01-10' });
  });

  it('accepts one day', () => {
    const day = { from: '2027-01-01', to: '2027-01-01' };
    expect(statsRangeSchema.parse(day)).toEqual(day);
  });

  it.each([
    [{ from: '2027-02-30' }],
    [{ from: 'yesterday' }],
    [{ from: '2027-01-02', to: '2027-01-01' }],
    [{ from: '2020-01-01', to: '2027-01-01' }],
  ])('refuses %j', (range) => {
    expect(statsRangeSchema.safeParse(range).success).toBe(false);
  });
});
