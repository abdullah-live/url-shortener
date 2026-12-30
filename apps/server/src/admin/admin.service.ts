import { domainToASCII } from 'node:url';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { blockedDomains } from '../database/schema.js';
import { LinksService } from '../links/links.service.js';

const HELP = `Use one of these:
  block-link <code>
  unblock-link <code>
  block-domain <domain> [reason]
  unblock-domain <domain>`;

@Injectable()
export class AdminService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(LinksService) private readonly links: LinksService,
  ) {}

  /** Returns what happened. Throws if the command did not work completely. */
  async run([command, target, ...rest]: string[]): Promise<string> {
    if (!target) throw new Error(HELP);
    switch (command) {
      case 'block-link':
        await this.links.setBlocked(target, true);
        return `${target} is blocked`;
      case 'unblock-link':
        await this.links.setBlocked(target, false);
        return `${target} works again`;
      case 'block-domain': {
        const domain = toDomain(target);
        await this.database.db
          .insert(blockedDomains)
          .values({ domain, reason: rest.join(' ') })
          .onConflictDoNothing();
        return `New links to ${domain} are refused. Links that exist already still work.`;
      }
      case 'unblock-domain': {
        const domain = toDomain(target);
        await this.database.db.delete(blockedDomains).where(eq(blockedDomains.domain, domain));
        return `New links to ${domain} are allowed`;
      }
      default:
        throw new Error(HELP);
    }
  }
}

function toDomain(text: string): string {
  const domain = domainToASCII(text.toLowerCase().replace(/\.+$/, ''));
  if (!domain.includes('.')) throw new Error(`"${text}" is not a domain such as example.com`);
  return domain;
}
