import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { Click } from './click.js';
import { compare, countClicks } from './count-clicks.js';

/** Saves clicks in PostgreSQL. Saving the same click again changes nothing. */
@Injectable()
export class ClickStore {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  /** Saves all clicks and their statistics, or nothing. */
  async save(clicks: Click[]): Promise<void> {
    if (clicks.length === 0) return;
    // One array per column. The same order in every worker prevents deadlocks.
    const sorted = [...clicks].sort((a, b) => a.at - b.at || compare(a.id, b.id));
    const column = <T>(read: (click: Click) => T) => sql.param(sorted.map(read));

    await this.database.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ event_id: string }>(sql`
        INSERT INTO clicks (event_id, clicked_at, link_id, country, device, referrer_host)
        SELECT * FROM unnest(
          ${column((click) => click.id)}::uuid[],
          ${column((click) => new Date(click.at).toISOString())}::timestamptz[],
          ${column((click) => click.link)}::bigint[],
          ${column((click) => click.country)}::text[],
          ${column((click) => click.device)}::text[],
          ${column((click) => click.referrer)}::text[]
        )
        ON CONFLICT DO NOTHING
        RETURNING event_id`);

      // Count only what is really new. Everything else was counted before.
      const byId = new Map(clicks.map((click) => [click.id, click]));
      const counts = countClicks(rows.flatMap((row) => byId.get(row.event_id) ?? []));
      if (counts.length === 0) return;
      const stats = <T>(read: (count: (typeof counts)[number]) => T) => sql.param(counts.map(read));
      await tx.execute(sql`
        INSERT INTO link_daily_stats AS saved (link_id, dimension, day, value, clicks)
        SELECT * FROM unnest(
          ${stats((count) => count.link)}::bigint[],
          ${stats((count) => count.dimension)}::text[],
          ${stats((count) => count.day)}::date[],
          ${stats((count) => count.value)}::text[],
          ${stats((count) => count.clicks)}::bigint[]
        )
        ON CONFLICT (link_id, dimension, day, value)
        DO UPDATE SET clicks = saved.clicks + excluded.clicks`);
    });
  }
}
