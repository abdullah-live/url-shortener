import { randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { cacheLookups } from '../metrics/metrics.js';
import { RedisService } from '../redis/redis.service.js';

/** What a redirect needs to know. "gone" means deleted, blocked or disabled. */
export type CachedLink =
  { id: number; url: string; expiresAt: number | null } | 'gone' | 'paused' | 'unknown';

const UNKNOWN_SECONDS = 60;
const OVERWRITE_ATTEMPTS = 3;

/** Increase the number when the cached value changes, so that old values are never read. */
export const keyOf = (code: string): string => `link:4:${code}`;

/** The version of the link comes first, so that the script below can compare it. */
const toValue = (link: CachedLink, version: number): string => `${version}:${JSON.stringify(link)}`;
const fromValue = (value: string): CachedLink =>
  JSON.parse(value.slice(value.indexOf(':') + 1)) as CachedLink;

// One step in Redis. Two changes at the same moment can arrive in the wrong order, for example an
// edit after a block. The older one must not win.
const REPLACE_OLDER = `
  local current = redis.call('GET', KEYS[1])
  if current and tonumber(string.match(current, '^%d+')) > tonumber(ARGV[1]) then return end
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])`;

/** 50 to 60 minutes. The random part stops many links from expiring at the same moment. */
const secondsFor = (link: CachedLink): number =>
  link === 'unknown' ? UNKNOWN_SECONDS : randomInt(50 * 60, 60 * 60 + 1);

@Injectable()
export class LinkCache {
  private readonly enabled: boolean;

  constructor(
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.enabled = config.CACHE_ENABLED;
  }

  /** Returns null if the link is not cached, or if Redis does not answer. */
  async get(code: string): Promise<CachedLink | null> {
    if (!this.enabled) return null;
    try {
      const value = await this.redis.optional((client) => client.get(keyOf(code)));
      cacheLookups.inc({ result: value === null ? 'miss' : 'hit' });
      return value === null ? null : fromValue(value);
    } catch {
      cacheLookups.inc({ result: 'error' });
      return null;
    }
  }

  /**
   * Saves what a click has read from the database, but only if nothing is there (NX).
   * A slow click could otherwise replace a newer value with an old one.
   */
  async fill(code: string, link: CachedLink, version: number): Promise<void> {
    if (!this.enabled) return;
    await this.redis
      .optional((client) =>
        client.set(keyOf(code), toValue(link, version), 'EX', secondsFor(link), 'NX'),
      )
      .catch(() => {});
  }

  /**
   * Replaces the value after a change, but never a newer one.
   * Returns false if Redis did not answer.
   */
  async overwrite(code: string, link: CachedLink, version: number): Promise<boolean> {
    if (!this.enabled) return true;
    for (let attempt = 1; attempt <= OVERWRITE_ATTEMPTS; attempt++) {
      try {
        await this.redis.required((client) =>
          client.eval(
            REPLACE_OLDER,
            1,
            keyOf(code),
            version,
            toValue(link, version),
            secondsFor(link),
          ),
        );
        return true;
      } catch {
        if (attempt < OVERWRITE_ATTEMPTS) await sleep(attempt * 100);
      }
    }
    return false;
  }
}
