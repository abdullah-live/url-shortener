import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import type { SignedInUser } from '../auth/auth.service.js';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { DatabaseService } from '../database/database.service.js';
import { blockedDomains } from '../database/schema.js';
import { RateLimiter } from '../limits/rate-limiter.js';
import { SafeBrowsing } from './safe-browsing.js';

export const DEMO_PREFIX = 'demo-';

/** Who may save which link, and how often. Used for creating and for editing. */
@Injectable()
export class LinkRules {
  constructor(
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(SafeBrowsing) private readonly safeBrowsing: SafeBrowsing,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async check(
    user: SignedInUser,
    ip: string | undefined,
    { destination, customName }: { destination?: string; customName?: string },
  ): Promise<void> {
    if (user.demo) {
      // Visitors share this account, so one visitor must not use up the limit of all others.
      await this.limiter.check('demoLinksPerIp', ip);
    } else {
      await this.limiter.check('linksPerMinute', user.id);
      await this.limiter.check('linksPerDay', user.id);
    }
    if (customName !== undefined && customName.startsWith(DEMO_PREFIX) !== user.demo) {
      throw new BadRequestException(
        user.demo
          ? `In the demo, custom names must start with ${DEMO_PREFIX}`
          : `Names that start with ${DEMO_PREFIX} are reserved for the demo`,
      );
    }
    if (destination !== undefined) await this.checkDestination(destination, user.demo);
  }

  private async checkDestination(destination: string, demo: boolean): Promise<void> {
    const url = new URL(destination);
    if (demo && !(url.protocol === 'https:' && this.config.DEMO_SITES.includes(url.host))) {
      const sites = this.config.DEMO_SITES.map((site) => `https://${site}`).join(', ');
      throw new BadRequestException(`The demo can only link to these websites: ${sites}`);
    }
    const blocked = await this.database.db
      .select({ domain: blockedDomains.domain })
      .from(blockedDomains)
      .where(inArray(blockedDomains.domain, domainsOf(url.hostname)));
    if (blocked.length > 0) throw new BadRequestException('Links to this website are not allowed');
    if (await this.safeBrowsing.isDangerous(destination)) {
      // Google's rules: say that it is only suspected, and name the source.
      throw new BadRequestException(
        'This website may be dangerous, so the link was not saved. Advisory provided by Google.',
      );
    }
  }
}

/** a.b.example.com -> itself, b.example.com, example.com and com. */
export function domainsOf(hostname: string): string[] {
  const parts = hostname.replace(/\.+$/, '').split('.');
  return parts.map((_, index) => parts.slice(index).join('.'));
}
