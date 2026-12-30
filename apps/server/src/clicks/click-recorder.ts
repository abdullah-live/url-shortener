import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import type { Request } from 'express';
import { describeError } from '../http/error.filter.js';
import { clicksDropped, clicksWaiting } from '../metrics/metrics.js';
import { RedisService } from '../redis/redis.service.js';
import { CLICK_STREAM, type Click } from './click.js';
import { CountryLookup } from './country-lookup.js';
import { deviceOf, referrerOf } from './visitor.js';

const FLUSH_MS = 100;
const MAX_WAITING = 10_000;
const MAX_PER_FLUSH = 1000;
const MAX_IN_STREAM = 2_000_000;

/**
 * Collects clicks in memory and sends them to Redis every 100 ms.
 * Redirects never wait for this. A crash loses at most the clicks that are still in memory.
 */
@Injectable()
export class ClickRecorder
  implements OnModuleInit, BeforeApplicationShutdown, OnApplicationShutdown
{
  private readonly logger = new Logger(ClickRecorder.name);
  private waiting: string[] = [];
  private dropped = 0;
  private sending: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(CountryLookup) private readonly countries: CountryLookup,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.flush(), FLUSH_MS);
  }

  /** Call this after the answer is sent. It never throws. */
  record(request: Request, linkId: number): void {
    try {
      // The IP address and the browser details are used here and then forgotten.
      const click: Click = {
        id: randomUUID(),
        at: Date.now(),
        link: linkId,
        country: this.countries.find(request.ip),
        device: deviceOf(request.get('user-agent')),
        referrer: referrerOf(request.get('referer')),
      };
      if (this.waiting.length < MAX_WAITING) {
        this.waiting.push(JSON.stringify(click));
        return;
      }
      if (this.dropped === 0) this.logger.error('Too many clicks are waiting. Dropping new ones.');
      this.dropped += 1;
      clicksDropped.inc();
    } catch (error) {
      this.logger.error(`Click not recorded: ${describeError(error)}`);
    }
  }

  /** Sends one group at a time. If that fails, the clicks stay in memory for the next try. */
  flush(): Promise<void> {
    this.sending ??= this.send().finally(() => (this.sending = undefined));
    return this.sending;
  }

  private async send(): Promise<void> {
    clicksWaiting.set(this.waiting.length);
    const group = this.waiting.slice(0, MAX_PER_FLUSH);
    if (group.length === 0) return;
    try {
      await this.redis.background(async (client) => {
        const commands = client.pipeline();
        for (const click of group) {
          // The oldest clicks are removed if the worker is stopped for too long.
          commands.xadd(CLICK_STREAM, 'MAXLEN', '~', MAX_IN_STREAM, '*', 'click', click);
        }
        const results = await commands.exec();
        const failed = results?.find(([error]) => error)?.[0];
        if (failed) throw failed;
      });
    } catch {
      // Some clicks may have arrived, and will arrive twice. The worker counts them once.
      return;
    }
    this.waiting = this.waiting.slice(group.length);
    if (this.dropped > 0) {
      this.logger.error(`${this.dropped} clicks were lost, because Redis did not accept them`);
      this.dropped = 0;
    }
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.sending;
    let before: number;
    do {
      before = this.waiting.length;
      await this.flush();
    } while (this.waiting.length > 0 && this.waiting.length < before);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}
