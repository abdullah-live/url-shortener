import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../config/config.js';
import type { RedisService } from '../redis/redis.service.js';
import { createRateLimitSecret } from './rate-limit-secret.js';
import { RateLimiter, networkOf } from './rate-limiter.js';

const folder = mkdtempSync(join(tmpdir(), 'limits-'));
const RATE_LIMIT_SECRET_FILE = join(folder, 'secret');
createRateLimitSecret(RATE_LIMIT_SECRET_FILE);
afterAll(() => rmSync(folder, { recursive: true }));

describe('networkOf', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:aaaa::1', '2001:db8:1:2'],
    ['2001:0DB8:1:2:bbbb:cccc:dddd:eeee', '2001:db8:1:2'],
    ['2001:db8::1', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
    ['maria@example.com', 'maria@example.com'],
  ])('turns %s into %s', (address, network) => expect(networkOf(address)).toBe(network));
});

describe('rate limiter without Redis', () => {
  const redis = { optional: () => Promise.reject(new Error('down')) } as unknown as RedisService;
  const limiter = (factor = 1) =>
    new RateLimiter(redis, { RATE_LIMIT_SECRET_FILE, RATE_LIMIT_FACTOR: factor } as AppConfig);
  const countAllowed = async (rateLimiter: RateLimiter, tries: number, ip = '203.0.113.7') => {
    let allowed = 0;
    for (let i = 0; i < tries; i++) if (await rateLimiter.allows('registerPerIp', ip)) allowed++;
    return allowed;
  };

  it('still counts, for each visitor alone', async () => {
    const rateLimiter = limiter();
    expect(await countAllowed(rateLimiter, 10)).toBe(5);
    expect(await countAllowed(rateLimiter, 10, '203.0.113.8')).toBe(5);
  });

  it('can be raised for load tests', async () => {
    expect(await countAllowed(limiter(3), 20)).toBe(15);
  });
});

describe('rate limit secret', () => {
  /** The name of the counter in Redis for one visitor. */
  const keyWith = async (file: string, DATABASE_URL = 'x') => {
    let key = '';
    const client = { countHit: (name: string) => Promise.resolve(((key = name), 1)) };
    const redis = { optional: (use: (c: typeof client) => unknown) => use(client) };
    const config = { RATE_LIMIT_SECRET_FILE: file, RATE_LIMIT_FACTOR: 1, DATABASE_URL };
    await new RateLimiter(redis as unknown as RedisService, config as AppConfig).allows(
      'loginPerEmail',
      'maria@example.com',
    );
    return key;
  };

  it('is the same for all API processes, and stays the same after an update', async () => {
    const before = await keyWith(RATE_LIMIT_SECRET_FILE);
    createRateLimitSecret(RATE_LIMIT_SECRET_FILE);
    expect(await keyWith(RATE_LIMIT_SECRET_FILE)).toBe(before);
  });

  it('is random and does not come from the database address', async () => {
    const other = join(folder, 'other');
    createRateLimitSecret(other);
    expect(readFileSync(other)).toHaveLength(32);
    expect(await keyWith(other)).not.toBe(await keyWith(RATE_LIMIT_SECRET_FILE));
    expect(await keyWith(other, 'y')).toBe(await keyWith(other, 'x'));
  });

  it('must be complete, or the API does not start', async () => {
    const broken = join(folder, 'broken');
    await expect(keyWith(broken)).rejects.toThrow();
    writeFileSync(broken, '');
    await expect(keyWith(broken)).rejects.toThrow(/complete/);
  });
});
