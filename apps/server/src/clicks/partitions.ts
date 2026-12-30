// Which partitions exist: raw clicks for the last 30 days, statistics for 13 months,
// and both for the next 7 days.
export const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_KEPT = 30;
const DAYS_AHEAD = 7;
const MONTHS_KEPT = 13;

export interface Partition {
  name: string;
  /** First day in the partition, and first day after it. */
  from: string;
  to: string;
}

/** The UTC day, for example 2027-01-10. */
export const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

const startOfDay = (time: number): number => Math.floor(time / DAY_MS) * DAY_MS;
const firstDay = (now: number): number => startOfDay(now) - DAYS_KEPT * DAY_MS;
const lastDay = (now: number): number => startOfDay(now) + DAYS_AHEAD * DAY_MS;

/** Only clicks from these days can be saved. */
export const isInWindow = (time: number, now = Date.now()): boolean =>
  time >= firstDay(now) && time < lastDay(now) + DAY_MS;

export function clickPartitions(now: number): Partition[] {
  const partitions: Partition[] = [];
  for (let day = firstDay(now); day <= lastDay(now); day += DAY_MS) {
    const from = dayOf(day);
    partitions.push({ name: `clicks_${digits(from)}`, from, to: dayOf(day + DAY_MS) });
  }
  return partitions;
}

/** The months of all days that can receive clicks. */
export function statsPartitions(now: number): Partition[] {
  const partitions: Partition[] = [];
  const last = lastDay(now);
  for (let month = startOfMonth(firstDay(now)); month <= last; month = startOfMonth(month, 1)) {
    const from = dayOf(month);
    partitions.push({
      name: `link_daily_stats_${digits(from).slice(0, 6)}`,
      from,
      to: dayOf(startOfMonth(month, 1)),
    });
  }
  return partitions;
}

/** Is this partition too old? Names of other tables are never "old". */
export function isOld(name: string, now: number): boolean {
  // Dates written like 20270110 sort in the right order, so comparing the text is enough.
  const day = /^clicks_(\d{8})$/.exec(name)?.[1];
  if (day) return day < digits(dayOf(firstDay(now)));
  const month = /^link_daily_stats_(\d{6})$/.exec(name)?.[1];
  if (month) return month < digits(dayOf(startOfMonth(now, -MONTHS_KEPT))).slice(0, 6);
  return false;
}

/** How many days after today have a partition. */
export const countFutureDays = (names: string[], now: number): number =>
  names.filter((name) => /^clicks_\d{8}$/.test(name) && name > `clicks_${digits(dayOf(now))}`)
    .length;

const digits = (day: string): string => day.replaceAll('-', '');

function startOfMonth(time: number, monthsLater = 0): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthsLater, 1);
}
