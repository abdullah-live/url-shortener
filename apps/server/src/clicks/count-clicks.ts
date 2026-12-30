import type { Click } from './click.js';
import { dayOf } from './partitions.js';

export interface Count {
  link: number;
  dimension: 'total' | 'country' | 'device' | 'referrer';
  day: string;
  value: string;
  clicks: number;
}

/** Plain byte order for our short texts, the same on every computer. */
export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Turns clicks into statistics rows: four for every link and day, or more.
 * The order is always link, dimension, day, value. Two workers that change the same rows
 * then wait for each other instead of blocking each other forever (deadlock).
 */
export function countClicks(clicks: Click[]): Count[] {
  const counts = new Map<string, Count>();
  const add = (link: number, dimension: Count['dimension'], day: string, value: string) => {
    const key = `${link} ${dimension} ${day} ${value}`;
    const count = counts.get(key);
    if (count) count.clicks += 1;
    else counts.set(key, { link, dimension, day, value, clicks: 1 });
  };
  for (const click of clicks) {
    const day = dayOf(click.at);
    add(click.link, 'total', day, '');
    add(click.link, 'country', day, click.country);
    add(click.link, 'device', day, click.device);
    add(click.link, 'referrer', day, click.referrer);
  }
  return [...counts.values()].sort(
    (a, b) =>
      a.link - b.link ||
      compare(a.dimension, b.dimension) ||
      compare(a.day, b.day) ||
      compare(a.value, b.value),
  );
}
