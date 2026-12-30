import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { RedisService } from '../redis/redis.service.js';

export const SAFE_BROWSING_URL = 'https://safebrowsing.googleapis.com/v5alpha1/urls:search';
const TIMEOUT_MS = 3000;

const answerSchema = z.object({
  threats: z.array(z.unknown()).default([]),
  cacheDuration: z
    .string()
    .regex(/^\d+(\.\d+)?s$/)
    .default('0s'),
});

/** Asks Google if an address is known to be dangerous. The terms allow only non-commercial use. */
@Injectable()
export class SafeBrowsing {
  private readonly logger = new Logger(SafeBrowsing.name);
  private readonly key: string;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {
    this.key = config.SAFE_BROWSING_KEY;
    if (!this.key) this.logger.warn('No Safe Browsing key. Links are not checked with Google.');
  }

  /** If Google does not answer, the link is refused. A dangerous link would be worse. */
  async isDangerous(address: string): Promise<boolean> {
    if (!this.key) return false;
    // The part after # never leaves the browser, and it may be private.
    const url = address.split('#')[0] ?? address;
    // Google asks us to remember every answer for the time it gives.
    const cacheKey = `safe:${createHash('sha256').update(url).digest('base64url')}`;
    const known = await this.redis.optional((client) => client.get(cacheKey)).catch(() => null);
    if (known !== null) return known === 'dangerous';

    const { threats, cacheDuration } = await this.ask(url);
    const dangerous = threats.length > 0;
    const seconds = Math.floor(parseFloat(cacheDuration));
    if (seconds > 0) {
      const value = dangerous ? 'dangerous' : 'fine';
      await this.redis
        .optional((client) => client.set(cacheKey, value, 'EX', seconds))
        .catch(() => {});
    }
    return dangerous;
  }

  private async ask(url: string) {
    try {
      const query = new URLSearchParams({ key: this.key, alt: 'json', urls: url });
      const response = await fetch(`${SAFE_BROWSING_URL}?${query}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      return answerSchema.parse(await response.json());
    } catch (error) {
      // Only the name or status. The full error could contain the key or the address.
      const reason =
        error instanceof Error && error.message.startsWith('status ')
          ? error.message
          : (error as Error).name;
      this.logger.error(`Safe Browsing does not answer: ${reason}`);
      throw new ServiceUnavailableException('The address could not be checked. Try again later.');
    }
  }
}
