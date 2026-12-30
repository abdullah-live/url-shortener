import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { describeError } from '../http/error.filter.js';
import { futurePartitions } from '../metrics/metrics.js';
import { clickPartitions, countFutureDays, isOld, statsPartitions } from './partitions.js';

const MINUTE_MS = 60 * 1000;
const MIN_FUTURE_DAYS = 3;
/** Any fixed number works, as long as nothing else uses it as a lock. */
const LOCK = 4_000_001;

/**
 * Creates partitions 7 days ahead and drops old ones. There is new work only once a day,
 * but it looks every hour. A failed run is repeated after a minute.
 */
@Injectable()
export class PartitionsService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(PartitionsService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = Promise.resolve();
  private stopped = false;

  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    await this.tryUpdate();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private async tryUpdate(): Promise<void> {
    let minutes = 60;
    try {
      await this.update();
    } catch (error) {
      minutes = 1;
      this.logger.error(`Partitions were not updated. ${describeError(error)}`);
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => (this.running = this.tryUpdate()), minutes * MINUTE_MS);
  }

  async update(now = Date.now()): Promise<void> {
    const futureDays = await this.database.db.transaction(async (tx) => {
      // Creating and dropping need the whole table for a moment. Give up instead of blocking others.
      await tx.execute(sql`SET LOCAL lock_timeout = '3s'`);
      // Only one worker at a time. The lock ends with the transaction.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK})`);

      const list = async () => {
        const { rows } = await tx.execute<{ name: string }>(sql`
          SELECT relname AS name FROM pg_inherits JOIN pg_class ON pg_class.oid = inhrelid
          WHERE inhparent IN ('clicks'::regclass, 'link_daily_stats'::regclass)`);
        return rows.map((row) => row.name);
      };
      const existing = new Set(await list());

      // The names and dates come from our own code, never from users.
      const create = async (table: string, partitions: ReturnType<typeof clickPartitions>) => {
        for (const { name, from, to } of partitions) {
          if (existing.has(name)) continue;
          const zone = table === 'clicks' ? ' 00:00:00+00' : '';
          await tx.execute(
            sql.raw(
              `CREATE TABLE ${name} PARTITION OF ${table}
               FOR VALUES FROM ('${from}${zone}') TO ('${to}${zone}')`,
            ),
          );
        }
      };
      await create('clicks', clickPartitions(now));
      await create('link_daily_stats', statsPartitions(now));

      for (const name of existing) {
        if (!isOld(name, now)) continue;
        await tx.execute(sql.raw(`DROP TABLE ${name}`));
        this.logger.log(`Dropped ${name}`);
      }
      return countFutureDays(await list(), now);
    });
    futurePartitions.set(futureDays);
    if (futureDays < MIN_FUTURE_DAYS) {
      this.logger.error(`Only ${futureDays} future click partitions exist`);
    }
  }
}
