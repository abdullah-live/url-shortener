import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';

const SLOW_QUERY_MS = 1000;

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pools: pg.Pool[] = [];
  readonly db: NodePgDatabase;
  /**
   * Searches and statistics can be slow, so each has one connection of its own in every process.
   * They wait for each other there, and never take a connection from redirects or sign-in.
   * PostgreSQL itself stops them after one second. Use them inside `orBusy`.
   */
  readonly searchDb: NodePgDatabase;
  readonly statsDb: NodePgDatabase;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const connect = (settings: pg.PoolConfig): NodePgDatabase => {
      const pool = new pg.Pool({
        connectionString: config.DATABASE_URL,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        ...settings,
      });
      // Without this listener, a lost idle connection would stop the whole process.
      pool.on('error', (error) => this.logger.error(`Connection lost: ${error.message}`));
      this.pools.push(pool);
      return drizzle(pool);
    };
    // One slow query may use only one processor core.
    const slow = {
      max: 1,
      statement_timeout: SLOW_QUERY_MS,
      options: '-c max_parallel_workers_per_gather=0',
    };
    this.db = connect({ max: 20 });
    this.searchDb = connect(slow);
    this.statsDb = connect(slow);
  }

  /** Answers 503 if a query was stopped, or did not get a connection in time. */
  async orBusy<T>(query: Promise<T>): Promise<T> {
    try {
      return await query;
    } catch (error) {
      if (!isTimeout(error)) throw error;
      throw new ServiceUnavailableException('This takes too long right now. Try again later.');
    }
  }

  async ping(): Promise<void> {
    await this.db.execute('SELECT 1');
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.pools.map((pool) => pool.end()));
  }
}

function isTimeout(error: unknown): boolean {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  const { code, message } = cause as { code?: string; message?: string };
  // 57014: PostgreSQL has stopped the query. The other one comes from the pool.
  return code === '57014' || message === 'timeout exceeded when trying to connect';
}
