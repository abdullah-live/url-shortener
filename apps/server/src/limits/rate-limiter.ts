import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { SignedInUser } from '../auth/auth.service.js';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { RedisService } from '../redis/redis.service.js';
import { readRateLimitSecret } from './rate-limit-secret.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** How often something may happen, and in how many seconds. */
const limits = {
  loginPerIp: [20, 15 * MINUTE],
  loginPerEmail: [10, 15 * MINUTE],
  registerPerIp: [5, HOUR],
  demoPerIp: [10, HOUR],
  linksPerMinute: [30, MINUTE],
  linksPerDay: [500, 24 * HOUR],
  demoLinksPerIp: [20, HOUR],
  // For the demo, these two count per address.
  searches: [60, MINUTE],
  statistics: [60, MINUTE],
  redirectsPerIp: [300, MINUTE],
} as const;

export type Limit = keyof typeof limits;

// One step in Redis, so that a counter can never stay without an end time.
const COUNT = `
  local count = redis.call('INCRBY', KEYS[1], ARGV[1])
  if count == tonumber(ARGV[1]) then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
  return count`;

type ClientWithCount = Redis & {
  countHit(key: string, cost: number, seconds: number): Promise<number>;
};

const MAX_IN_MEMORY = 10_000;

/** Counts in Redis. While Redis is down, every API process counts for itself in memory. */
@Injectable()
export class RateLimiter {
  private readonly secret: Buffer;
  private readonly factor: number;
  private readonly memory = new Map<string, { count: number; until: number }>();

  constructor(
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    // All API processes need the same secret, so that they count together.
    this.secret = readRateLimitSecret(config.RATE_LIMIT_SECRET_FILE);
    this.factor = config.RATE_LIMIT_FACTOR;
  }

  /** Answers 429 if the limit is reached. */
  async check(limit: Limit, who: string | number | undefined): Promise<void> {
    if (!(await this.allows(limit, who))) {
      throw new HttpException('Too many attempts. Please try again later.', 429);
    }
  }

  /** Visitors share the demo account, so there each address has its own limit. */
  checkUser(limit: Limit, user: SignedInUser, ip: string | undefined): Promise<void> {
    return this.check(limit, user.demo ? ip : user.id);
  }

  /** A higher cost uses up the limit faster. */
  async allows(limit: Limit, who: string | number | undefined, cost = 1): Promise<boolean> {
    const [max, seconds] = limits[limit];
    const key = `limit:${limit}:${this.hide(String(who))}`;
    let count: number;
    try {
      count = await this.redis.optional((client) => withCount(client).countHit(key, cost, seconds));
    } catch {
      count = this.countInMemory(key, cost, seconds);
    }
    return count <= max * this.factor;
  }

  /** Redis never sees an IP or email address. Without the secret, nobody can test guesses. */
  private hide(who: string): string {
    return createHmac('sha256', this.secret)
      .update(networkOf(who))
      .digest('base64url')
      .slice(0, 22);
  }

  private countInMemory(key: string, cost: number, seconds: number): number {
    const now = Date.now();
    let entry = this.memory.get(key);
    if (!entry || entry.until <= now) {
      // Many different visitors must not fill the memory.
      if (this.memory.size >= MAX_IN_MEMORY) this.memory.clear();
      entry = { count: 0, until: now + seconds * 1000 };
      this.memory.set(key, entry);
    }
    entry.count += cost;
    return entry.count;
  }
}

function withCount(client: Redis): ClientWithCount {
  if (!('countHit' in client)) client.defineCommand('countHit', { numberOfKeys: 1, lua: COUNT });
  return client as ClientWithCount;
}

/** One IPv6 customer usually has 2^64 addresses, so only the first half counts. */
export function networkOf(text: string): string {
  // ::ffff:1.2.3.4 is the IPv4 address 1.2.3.4.
  const address = text.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIPv6(address)) return address;
  const [start = '', end] = address.split('::');
  const groups = start.split(':').filter(Boolean);
  if (end !== undefined) {
    const last = end.split(':').filter(Boolean);
    while (groups.length + last.length < 8) groups.push('0');
    groups.push(...last);
  }
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}
