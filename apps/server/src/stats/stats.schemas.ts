import { z } from 'zod';
import { DAY_MS, dayOf } from '../clicks/partitions.js';

const MAX_DAYS = 400;
const DEFAULT_DAYS = 30;

const day = z.iso.date('Use a date such as 2027-01-31');

/** Both days are included. Without dates: the last 30 days. All days are UTC days. */
export const statsRangeSchema = z
  .object({ from: day.optional(), to: day.optional() })
  .transform(({ from, to = dayOf(Date.now()) }) => ({
    from: from ?? dayOf(Date.parse(to) - (DEFAULT_DAYS - 1) * DAY_MS),
    to,
  }))
  .refine(({ from, to }) => from <= to, 'The first day must be before the last day')
  .refine(
    ({ from, to }) => Date.parse(to) - Date.parse(from) < MAX_DAYS * DAY_MS,
    `Choose at most ${MAX_DAYS} days`,
  );

export type StatsRange = z.infer<typeof statsRangeSchema>;
