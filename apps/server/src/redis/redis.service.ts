import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { CircuitBreaker } from './circuit-breaker.js';

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;
  private readonly backgroundClient: Redis;
  private readonly breaker = new CircuitBreaker(5, 5000);
  private connected: boolean | undefined;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const options: RedisOptions = {
      connectTimeout: 2000,
      // Fail at once while there is no connection, instead of collecting commands.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
    };
    // Redis normally answers in under 1 ms. A redirect must not wait long for it.
    this.client = new Redis(config.REDIS_URL, { ...options, commandTimeout: 50 });
    this.backgroundClient = new Redis(config.REDIS_URL, { ...options, commandTimeout: 2000 });
    // The first connection reports problems already. Without this, ioredis would print them again.
    this.backgroundClient.on('error', () => {});
    this.client.on('ready', () => {
      this.connected = true;
      this.logger.log('Connected');
    });
    // Redis reports an error on every retry. Log only the first one.
    this.client.on('error', (error: Error) => {
      if (this.connected !== false) this.logger.error(`Connection lost: ${error.message}`);
      this.connected = false;
    });
  }

  /**
   * For work that can go on without Redis. After 5 failures in a row, it fails at once
   * for 5 seconds, so that requests do not keep waiting for a slow Redis.
   */
  optional<T>(command: (client: Redis) => Promise<T>): Promise<T> {
    return this.breaker.run(() => command(this.client));
  }

  /** For work that should always be tried, such as replacing an old value. */
  required<T>(command: (client: Redis) => Promise<T>): Promise<T> {
    return command(this.client);
  }

  /**
   * For work that no visitor waits for. A busy process often reads the answer after 50 ms. With
   * `optional`, that would stop this work for 5 seconds, although Redis is fine.
   */
  background<T>(command: (client: Redis) => Promise<T>): Promise<T> {
    return command(this.backgroundClient);
  }

  async ping(): Promise<void> {
    await this.client.ping();
  }

  onApplicationShutdown(): void {
    this.client.disconnect();
    this.backgroundClient.disconnect();
  }
}
