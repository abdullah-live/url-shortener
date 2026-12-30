import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, lt, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { links } from '../database/schema.js';
import { describeError } from '../http/error.filter.js';
import { LinkCache, type CachedLink } from './link-cache.js';

const PAGE = 1000;
const GROUP = 100;

type LinkRow = typeof links.$inferSelect;

/** Part of every change that visitors can see. The worker then knows that Redis is behind. */
export const nextVersion = {
  version: sql`${links.version} + 1`,
  updatedAt: sql`now()`,
};

export const toCached = (
  row: Pick<LinkRow, 'id' | 'destinationUrl' | 'status' | 'paused' | 'expiresAt' | 'deletedAt'>,
): CachedLink => {
  if (row.deletedAt || row.status !== 'active') return 'gone';
  if (row.paused) return 'paused';
  return { id: row.id, url: row.destinationUrl, expiresAt: row.expiresAt?.getTime() ?? null };
};

/**
 * Brings changes from the database to the cache, and notes in the database what has arrived.
 * Both methods never throw, because the change itself is already saved. They return false if
 * something is still missing. The worker then keeps trying.
 */
@Injectable()
export class LinkSync {
  private readonly logger = new Logger(LinkSync.name);

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(LinkCache) private readonly cache: LinkCache,
  ) {}

  async sync(rows: LinkRow[]): Promise<boolean> {
    try {
      for (let start = 0; start < rows.length; start += GROUP) {
        const group = rows.slice(start, start + GROUP);
        const answers = await Promise.all(
          group.map((row) => this.cache.overwrite(row.code, toCached(row), row.version)),
        );
        const arrived = group.filter((_, index) => answers[index]);
        if (arrived.length > 0) await this.markAsCached(arrived);
        // Redis has a problem, so the other groups would only wait for it too.
        if (arrived.length < group.length) return false;
      }
      return true;
    } catch (error) {
      this.logger.error(`Could not update the link cache. ${describeError(error)}`);
      return false;
    }
  }

  /** All changes that Redis does not have yet, or only those of one user. */
  async syncWaiting(userId?: number): Promise<boolean> {
    try {
      for (;;) {
        const rows = await this.database.db
          .select()
          .from(links)
          .where(
            and(
              lt(links.cachedVersion, links.version),
              userId === undefined ? undefined : eq(links.userId, userId),
            ),
          )
          .orderBy(links.id)
          .limit(PAGE);
        if (rows.length === 0) return true;
        if (!(await this.sync(rows))) return false;
      }
    } catch (error) {
      this.logger.error(`Could not read the waiting links. ${describeError(error)}`);
      return false;
    }
  }

  /** A change from the meantime has a higher version, so it stays waiting. */
  private async markAsCached(rows: LinkRow[]): Promise<void> {
    await this.database.db.execute(sql`
      UPDATE links SET cached_version = greatest(cached_version, done.version)
      FROM unnest(
        ${sql.param(rows.map((row) => row.id))}::bigint[],
        ${sql.param(rows.map((row) => row.version))}::bigint[]
      ) AS done (id, version)
      WHERE links.id = done.id`);
  }
}
