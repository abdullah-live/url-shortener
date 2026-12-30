import { DAY_MS, dayOf } from '../clicks/partitions.js';

const DAYS = 30;

// The share of each value in percent. Each list adds up to 100.
const shares = {
  country: { DE: 45, US: 25, FR: 15, unknown: 15 },
  device: { mobile: 60, desktop: 30, tablet: 6, bot: 4 },
  referrer: { '': 50, 'google.com': 30, 'linkedin.com': 20 },
} as const;

export interface SampleCount {
  dimension: string;
  day: string;
  value: string;
  clicks: number;
}

/** Invented numbers for an example link: always the same shape, so every demo looks alike. */
export function sampleCounts(link: number, now: number): SampleCount[] {
  const counts: SampleCount[] = [];
  for (let ago = 1; ago < DAYS; ago++) {
    const day = dayOf(now - ago * DAY_MS);
    // A gentle wave between 40 and 100. Later examples are less popular.
    const total = Math.round((70 + 30 * Math.sin(ago + link)) / (link + 1));
    counts.push({ dimension: 'total', day, value: '', clicks: total });
    for (const [dimension, values] of Object.entries(shares)) {
      let rest = total;
      const entries = Object.entries(values);
      for (const [index, [value, share]] of entries.entries()) {
        // The last value takes what is left, so the parts always add up to the total.
        const last = index === entries.length - 1;
        const clicks = last ? rest : Math.min(rest, Math.round((total * share) / 100));
        rest -= clicks;
        if (clicks > 0) counts.push({ dimension, day, value, clicks });
      }
    }
  }
  return counts;
}
