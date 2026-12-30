import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DAY_MS, dayOf } from '../clicks/partitions.js';
import { DatabaseService } from '../database/database.service.js';
import { LinksService } from '../links/links.service.js';
import type { StatsRange } from './stats.schemas.js';

const TOP = 10;

export interface ValueCount {
  value: string;
  clicks: number;
}

export interface LinkStats extends StatsRange {
  total: number;
  /** Every day in the range, also days without clicks. */
  days: { day: string; clicks: number }[];
  /** The 10 most frequent values. The rest is the difference to `total`. */
  countries: ValueCount[];
  devices: ValueCount[];
  referrers: ValueCount[];
}

/** Reads only the daily counts, never the raw clicks. So it stays fast for very popular links. */
@Injectable()
export class StatsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(LinksService) private readonly links: LinksService,
  ) {}

  async get(userId: number, code: string, { from, to }: StatsRange): Promise<LinkStats> {
    const linkId = await this.links.idOf(userId, code);
    const { statsDb } = this.database;
    const queries = Promise.all([
      statsDb.execute<{ day: string; clicks: string }>(sql`
        SELECT day::text, clicks FROM link_daily_stats
        WHERE link_id = ${linkId} AND dimension = 'total'
          AND day BETWEEN ${from}::date AND ${to}::date`),
      statsDb.execute<{ dimension: string; value: string; clicks: string }>(sql`
        SELECT dimension, value, clicks FROM (
          SELECT dimension, value, sum(clicks) AS clicks,
                 row_number() OVER (PARTITION BY dimension ORDER BY sum(clicks) DESC, value) AS place
          FROM link_daily_stats
          WHERE link_id = ${linkId} AND dimension IN ('country', 'device', 'referrer')
            AND day BETWEEN ${from}::date AND ${to}::date
          GROUP BY dimension, value
        ) AS ranked
        WHERE place <= ${TOP}
        ORDER BY dimension, place`),
    ]);
    const [perDay, top] = await this.database.orBusy(queries);

    // PostgreSQL sends big numbers as text.
    const clicksOn = new Map(perDay.rows.map((row) => [row.day, Number(row.clicks)]));
    const days: LinkStats['days'] = [];
    for (let time = Date.parse(from); time <= Date.parse(to); time += DAY_MS) {
      const day = dayOf(time);
      days.push({ day, clicks: clicksOn.get(day) ?? 0 });
    }
    const topOf = (dimension: string): ValueCount[] =>
      top.rows
        .filter((row) => row.dimension === dimension)
        .map(({ value, clicks }) => ({ value, clicks: Number(clicks) }));

    return {
      from,
      to,
      total: days.reduce((sum, { clicks }) => sum + clicks, 0),
      days,
      countries: topOf('country'),
      devices: topOf('device'),
      referrers: topOf('referrer'),
    };
  }
}
