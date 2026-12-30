import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { LinkSync } from './link-sync.js';

const WAIT_MS = 1000;

/**
 * Runs in the worker. If Redis failed while a link was changed, this tries again every second
 * until it works. The list is in the database, so a restart does not lose it.
 */
@Injectable()
export class CacheRetry implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(CacheRetry.name);
  private timer: NodeJS.Timeout | undefined;
  private running = Promise.resolve();
  private stopped = false;
  private failing = false;

  constructor(@Inject(LinkSync) private readonly sync: LinkSync) {}

  onApplicationBootstrap(): void {
    this.running = this.run();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private async run(): Promise<void> {
    const failed = !(await this.sync.syncWaiting());
    // Not on every try, because Redis can be away for a long time.
    if (failed && !this.failing) this.logger.error('Redis still has old links. Trying again.');
    if (!failed && this.failing) this.logger.log('Redis has all link changes now');
    this.failing = failed;
    if (this.stopped) return;
    this.timer = setTimeout(() => (this.running = this.run()), WAIT_MS);
  }
}
