import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { describeError } from '../http/error.filter.js';
import { clicksSaved, queueLength } from '../metrics/metrics.js';
import { CLICK_STREAM, DEAD_STREAM, parseClick, type Click } from './click.js';
import { ClickStore } from './click-store.js';

const GROUP = 'worker';
const MAX_BATCH = 1000;
/** Waiting a little makes batches bigger, and big batches cost PostgreSQL less per click. */
const PAUSE_MS = 500;
const ABANDONED_AFTER_MS = 60_000;
const MAX_ATTEMPTS = 5;
const MAX_DEAD = 10_000;

/** A stream entry: its ID in Redis, and its fields as [name, value]. */
type Entry = [id: string, fields: string[]];

/** Moves clicks from the Redis Stream to PostgreSQL. Several workers can run at the same time. */
@Injectable()
export class ClickWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ClickWorker.name);
  private readonly redis: Redis;
  private readonly consumer = `${hostname()}-${process.pid}`;
  private readonly stopping = new AbortController();
  private running: Promise<void> | undefined;
  private groupExists = false;
  /** The batch we are working on. It stays here until it is saved and confirmed. */
  private batch: Entry[] = [];

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(ClickStore) private readonly store: ClickStore,
  ) {
    // Not the shared connection: that one gives up after 50 ms, which is too short for big batches.
    this.redis = new Redis(config.REDIS_URL, {
      lazyConnect: true,
      commandTimeout: 5000,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
    });
    // The loop below reports problems. Without this listener, ioredis would print them again.
    this.redis.on('error', () => {});
  }

  onApplicationBootstrap(): void {
    this.running = this.run();
  }

  /** Finishes the current batch before the process ends. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await this.running;
    this.redis.disconnect();
  }

  private async run(): Promise<void> {
    let failures = 0;
    while (!this.stopping.signal.aborted) {
      let pause = 0;
      try {
        await this.measureQueue();
        const saved = await this.workOnce();
        if (failures > 0) this.logger.log('Working again');
        failures = 0;
        if (saved < MAX_BATCH) pause = PAUSE_MS;
      } catch (error) {
        // Usually PostgreSQL or Redis is down. Nothing is confirmed, so nothing is lost.
        pause = Math.min(2 ** failures, 30) * 1000;
        failures += 1;
        this.groupExists = false;
        this.logger.error(`Trying again in ${pause / 1000} s. ${describeError(error)}`);
      }
      await sleep(pause, undefined, { signal: this.stopping.signal }).catch(() => {});
    }
  }

  /** Handles one batch and returns its size. After an error, the next call repeats the same batch. */
  async workOnce(): Promise<number> {
    if (this.batch.length === 0) this.batch = await this.read();
    const size = this.batch.length;
    if (size > 0) {
      const dead = await this.save(this.batch);
      // If the worker dies here, the clicks are delivered again and the database skips them.
      await this.confirm(this.batch, dead);
      this.batch = [];
      clicksSaved.inc({ result: 'saved' }, size - dead.length);
      clicksSaved.inc({ result: 'bad' }, dead.length);
    }
    return size;
  }

  /** Also while PostgreSQL is down, because the queue grows exactly then. */
  private async measureQueue(): Promise<void> {
    if (this.redis.status === 'ready') queueLength.set(await this.redis.xlen(CLICK_STREAM));
  }

  private async read(): Promise<Entry[]> {
    if (!this.groupExists) await this.createGroup();
    // First the clicks that a crashed worker has read but never confirmed.
    const claimed = await this.redis.xautoclaim(
      CLICK_STREAM,
      GROUP,
      this.consumer,
      ABANDONED_AFTER_MS,
      '0',
      'COUNT',
      MAX_BATCH,
    );
    const abandoned = claimed[1] as Entry[];
    if (abandoned.length > 0) {
      this.logger.warn(`Taking over ${abandoned.length} unfinished clicks`);
      return abandoned;
    }
    const streams = (await this.redis.xreadgroup(
      'GROUP',
      GROUP,
      this.consumer,
      'COUNT',
      MAX_BATCH,
      'STREAMS',
      CLICK_STREAM,
      '>',
    )) as [string, Entry[]][] | null;
    return streams?.[0]?.[1] ?? [];
  }

  private async createGroup(): Promise<void> {
    // "wait" means: never connected so far.
    if (this.redis.status === 'wait') await this.redis.connect();
    try {
      // "0" means: also read the clicks that arrived before the first worker started.
      await this.redis.xgroup('CREATE', CLICK_STREAM, GROUP, '0', 'MKSTREAM');
    } catch (error) {
      if (!(error as Error).message.startsWith('BUSYGROUP')) throw error;
    }
    this.groupExists = true;
  }

  /** Returns the clicks that can never be saved. */
  private async save(entries: Entry[]): Promise<Entry[]> {
    const dead: Entry[] = [];
    const valid: { entry: Entry; click: Click }[] = [];
    for (const entry of entries) {
      const click = parseClick(entry[1][1]);
      if (click) valid.push({ entry, click });
      // Trying again cannot repair this one.
      else dead.push(entry);
    }
    try {
      await this.store.save(valid.map(({ click }) => click));
    } catch (error) {
      if (!isBadData(error)) throw error;
      // One bad click stops the whole batch, so save them one at a time to find it.
      for (const { entry, click } of valid) {
        if (!(await this.saveAlone(click))) dead.push(entry);
      }
    }
    return dead;
  }

  private async saveAlone(click: Click): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await this.store.save([click]);
        return true;
      } catch (error) {
        if (!isBadData(error)) throw error;
      }
    }
    return false;
  }

  /** In one step: keep bad clicks for inspection, and remove all of them from the queue. */
  private async confirm(entries: Entry[], dead: Entry[]): Promise<void> {
    const ids = entries.map(([id]) => id);
    const commands = this.redis.multi();
    for (const [, fields] of dead) {
      commands.xadd(DEAD_STREAM, 'MAXLEN', '~', MAX_DEAD, '*', ...fields);
    }
    commands.xack(CLICK_STREAM, GROUP, ...ids);
    commands.xdel(CLICK_STREAM, ...ids);
    const results = await commands.exec();
    const failed = results?.find(([error]) => error)?.[0];
    if (failed) throw failed;
    if (dead.length > 0) this.logger.error(`${dead.length} bad clicks moved to ${DEAD_STREAM}`);
  }
}

/**
 * Is a click the problem, and not the database? PostgreSQL error codes that start with 22 or 23
 * mean wrong data. A missing partition also has code 23514, but then no constraint is named.
 */
export function isBadData(error: unknown): boolean {
  const cause = (error as { cause?: unknown } | null)?.cause ?? error;
  const { code, constraint } = cause as { code?: string; constraint?: string };
  if (code === '23514') return constraint !== undefined;
  return typeof code === 'string' && /^2[23]/.test(code);
}
