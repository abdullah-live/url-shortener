import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { and, eq, isNull, lte, notInArray, sql } from 'drizzle-orm';
import { DEMO_EMAIL } from '../auth/demo-email.js';
import { DAY_MS, dayOf } from '../clicks/partitions.js';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { DatabaseService } from '../database/database.service.js';
import { links, sessions, users } from '../database/schema.js';
import { describeError } from '../http/error.filter.js';
import { LinkSync, nextVersion } from '../links/link-sync.js';
import { DEMO_PREFIX } from '../links/link-rules.js';
import { nightlySuccess } from '../metrics/metrics.js';
import { sampleCounts } from './sample-stats.js';

const RESET_HOUR = 3;
const MINUTE_MS = 60 * 1000;
const LOCK = 4_000_002;
const MAX_EXAMPLES = 3;

/** The time until the next 03:00 UTC. */
export function untilNextReset(now: number): number {
  const today = Date.parse(dayOf(now)) + RESET_HOUR * 60 * MINUTE_MS;
  return (today > now ? today : today + DAY_MS) - now;
}

/**
 * Removes ended sessions and resets the demo account, every day at 03:00 UTC. It also runs when
 * the worker starts, in case the worker was off at that time. Running twice does no harm.
 */
@Injectable()
export class NightlyService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(NightlyService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = Promise.resolve();
  private stopped = false;

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(LinkSync) private readonly sync: LinkSync,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.running = this.tryRun();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private async tryRun(): Promise<void> {
    let wait = MINUTE_MS;
    try {
      await this.database.db.delete(sessions).where(lte(sessions.expiresAt, sql`now()`));
      await this.resetDemo();
      nightlySuccess.setToCurrentTime();
      wait = untilNextReset(Date.now());
    } catch (error) {
      this.logger.error(`The nightly job failed. Trying again soon. ${describeError(error)}`);
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => (this.running = this.tryRun()), wait);
  }

  async resetDemo(): Promise<void> {
    const examples = this.config.DEMO_SITES.slice(0, MAX_EXAMPLES).map((site, index) => ({
      code: `${DEMO_PREFIX}example-${index + 1}`,
      url: `https://${site}/`,
    }));
    const removed = await this.database.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK})`);
      if (examples.length > 0) {
        // Nobody can sign in with this: the login ignores the demo account.
        await tx
          .insert(users)
          .values({ email: DEMO_EMAIL, passwordHash: 'none', role: 'demo' })
          .onConflictDoNothing();
      }
      const [demo] = await tx.select({ id: users.id }).from(users).where(eq(users.role, 'demo'));
      if (!demo) {
        if (examples.length > 0) throw new Error('The demo account could not be created');
        return undefined;
      }

      await tx.delete(sessions).where(eq(sessions.userId, demo.id));
      const old = await tx
        .update(links)
        .set({ deletedAt: sql`now()`, ...nextVersion })
        .where(
          and(
            eq(links.userId, demo.id),
            isNull(links.deletedAt),
            notInArray(
              links.code,
              examples.map(({ code }) => code),
            ),
          ),
        )
        .returning({ id: links.id });

      for (const [index, { code, url }] of examples.entries()) {
        const fresh = {
          destinationUrl: url,
          status: 'active' as const,
          paused: false,
          expiresAt: null,
          deletedAt: null,
        };
        const [link] = await tx
          .insert(links)
          .values({ code, userId: demo.id, isCustom: true, cachedVersion: 0, ...fresh })
          .onConflictDoUpdate({
            target: links.code,
            set: { ...fresh, ...nextVersion },
            setWhere: eq(links.userId, demo.id),
          })
          .returning({ id: links.id });
        if (!link) throw new Error(`"${code}" belongs to another user`);

        const counts = sampleCounts(index, Date.now());
        const column = <T>(read: (count: (typeof counts)[number]) => T) =>
          sql.param(counts.map(read));
        await tx.execute(sql`DELETE FROM link_daily_stats WHERE link_id = ${link.id}`);
        await tx.execute(sql`
          INSERT INTO link_daily_stats (link_id, dimension, day, value, clicks)
          SELECT ${link.id}::bigint, * FROM unnest(
            ${column((count) => count.dimension)}::text[],
            ${column((count) => count.day)}::date[],
            ${column((count) => count.value)}::text[],
            ${column((count) => count.clicks)}::bigint[]
          )`);
      }
      return old.length;
    });
    if (removed === undefined) return;

    if (!(await this.sync.syncWaiting())) {
      this.logger.error('Redis still has old demo links. The worker keeps trying.');
    }
    this.logger.log(`Demo reset. Removed ${removed} links.`);
  }
}
