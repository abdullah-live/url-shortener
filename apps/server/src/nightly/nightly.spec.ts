import { describe, expect, it } from 'vitest';
import { untilNextReset } from './nightly.service.js';
import { sampleCounts } from './sample-stats.js';

const HOUR_MS = 60 * 60 * 1000;

describe('untilNextReset', () => {
  it.each([
    ['2027-01-10T01:00:00Z', 2],
    ['2027-01-10T03:00:00Z', 24],
    ['2027-01-10T23:00:00Z', 4],
  ])('at %s waits %i hours', (now, hours) => {
    expect(untilNextReset(Date.parse(now))).toBe(hours * HOUR_MS);
  });
});

describe('sample statistics', () => {
  it('add up to the total in every group, on every day', () => {
    const counts = sampleCounts(1, Date.parse('2027-01-31T12:00:00Z'));
    const sums = new Map<string, number>();
    for (const { dimension, day, clicks } of counts) {
      sums.set(`${day} ${dimension}`, (sums.get(`${day} ${dimension}`) ?? 0) + clicks);
    }
    const days = [...new Set(counts.map((count) => count.day))].sort();
    expect([days[0], days.at(-1), days.length]).toEqual(['2027-01-02', '2027-01-30', 29]);
    for (const day of days) {
      const total = sums.get(`${day} total`);
      expect(total).toBeGreaterThan(0);
      for (const group of ['country', 'device', 'referrer']) {
        expect(sums.get(`${day} ${group}`)).toBe(total);
      }
    }
  });
});
