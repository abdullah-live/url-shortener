import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Redis } from 'ioredis';
import pg from 'pg';
import { AppModule } from '../app.module.js';
import { readMigrateConfig } from '../config/config.js';
import { configureApp } from '../http/configure-app.js';
import { createRateLimitSecret } from '../limits/rate-limit-secret.js';

const origin = process.env.APP_ORIGIN ?? '';

/** The real API with a real database, for integration tests. */
export class TestApi {
  readonly logs: string[] = [];

  private constructor(
    readonly app: NestExpressApplication,
    readonly database: pg.Client,
    readonly redis: Redis,
    readonly address: string,
  ) {}

  static async start(
    change: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
  ): Promise<TestApi> {
    const database = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await database.connect();
    await migrate(drizzle(database), { migrationsFolder: 'migrations' });
    createRateLimitSecret(readMigrateConfig(process.env).RATE_LIMIT_SECRET_FILE);
    const module = await change(Test.createTestingModule({ imports: [AppModule] })).compile();
    const app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    const redis = new Redis(process.env.REDIS_URL ?? '');
    const api = new TestApi(app, database, redis, await app.getUrl());
    const record = (...parts: unknown[]) => void api.logs.push(parts.join(' '));
    app.useLogger({ log: record, warn: record, error: record });
    return api;
  }

  async stop(): Promise<void> {
    await this.app.close();
    this.redis.disconnect();
    await this.database.end();
  }

  async clear(): Promise<void> {
    await this.database.query(
      'TRUNCATE users, sessions, links, blocked_domains, clicks, link_daily_stats RESTART IDENTITY CASCADE',
    );
    await this.redis.flushall();
    this.logs.length = 0;
  }

  send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    return fetch(this.address + path, {
      method,
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  /** Registers a user and returns their session cookie. */
  async register(email: string): Promise<string> {
    const password = 'green lamp river seven';
    return cookieOf(await this.send('POST', '/api/auth/register', { email, password }));
  }
}

export const cookieOf = (response: Response): string =>
  response.headers.getSetCookie()[0]?.split(';')[0] ?? '';
