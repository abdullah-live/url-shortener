import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, desc, eq, ilike, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { DatabaseService } from '../database/database.service.js';
import { links } from '../database/schema.js';
import { LinkCache, type CachedLink } from './link-cache.js';
import { LinkSync, nextVersion, toCached } from './link-sync.js';
import type { CreateLink, ListLinks, UpdateLink } from './links.schemas.js';

export const CODE_GENERATOR = Symbol('CODE_GENERATOR');
const MAX_ATTEMPTS = 5;

type LinkRow = typeof links.$inferSelect;

export interface LinkResponse {
  code: string;
  shortUrl: string;
  destination: string;
  status: 'active' | 'paused' | 'expired' | 'blocked';
  expiresAt: Date | null;
  createdAt: Date;
}

export interface LinkPage {
  links: LinkResponse[];
  nextCursor: string | null;
}

export type Target =
  { result: 'found'; id: number; url: string } | { result: 'unknown' | 'gone' | 'paused' };

const isExpired = (expiresAt: number | null): boolean =>
  expiresAt !== null && expiresAt <= Date.now();

/** "%" and "_" have a special meaning in LIKE. Here they are normal characters. */
const contains = (text: string): string => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

@Injectable()
export class LinksService {
  private readonly logger = new Logger(LinksService.name);
  private readonly reads = new Map<string, Promise<CachedLink>>();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LinkCache) private readonly cache: LinkCache,
    @Inject(LinkSync) private readonly sync: LinkSync,
    @Inject(CODE_GENERATOR) private readonly randomCode: () => string,
  ) {}

  async create(userId: number, data: CreateLink): Promise<LinkResponse> {
    if (data.customName) {
      const link = await this.insert(userId, data.customName, data);
      if (!link) throw new ConflictException('This name is already taken');
      return this.toResponse(link);
    }
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const link = await this.insert(userId, this.randomCode(), data);
      if (link) return this.toResponse(link);
    }
    this.logger.error(`No free code after ${MAX_ATTEMPTS} attempts`);
    throw new ServiceUnavailableException('The link could not be created. Try again.');
  }

  async list(userId: number, { cursor, limit, search }: ListLinks): Promise<LinkPage> {
    // The cursor is a code, not the internal ID, which would show how many links exist.
    const beforeCursor =
      cursor === undefined
        ? undefined
        : lt(links.id, sql`(SELECT id FROM links WHERE code = ${cursor} AND user_id = ${userId})`);
    // The index on user_id finds the links of this user. PostgreSQL then compares only those.
    // A whole short link also works: only its code is saved, so its address is removed.
    const text = contains(search.replace(`${this.config.SHORT_ORIGIN}/`, ''));
    const matches = search
      ? or(ilike(links.code, text), ilike(links.destinationUrl, text))
      : undefined;
    // One extra row tells us if there is another page.
    const query = (search ? this.database.searchDb : this.database.db)
      .select()
      .from(links)
      .where(and(eq(links.userId, userId), isNull(links.deletedAt), beforeCursor, matches))
      .orderBy(desc(links.id))
      .limit(limit + 1);
    const rows = await this.database.orBusy(query.execute());
    const page = rows.slice(0, limit);
    return {
      links: page.map((row) => this.toResponse(row)),
      nextCursor: rows.length > limit ? (page.at(-1)?.code ?? null) : null,
    };
  }

  async get(userId: number, code: string): Promise<LinkResponse> {
    const [link] = await this.database.db.select().from(links).where(this.owned(userId, code));
    return this.toResponse(orNotFound(link));
  }

  /** The internal ID, for other parts of the server. It is never sent to the browser. */
  async idOf(userId: number, code: string): Promise<number> {
    const [link] = await this.database.db
      .select({ id: links.id })
      .from(links)
      .where(this.owned(userId, code));
    return orNotFound(link).id;
  }

  async update(userId: number, code: string, data: UpdateLink): Promise<LinkResponse> {
    const [link] = await this.database.db
      .update(links)
      // Fields that are undefined stay as they are.
      .set({
        destinationUrl: data.destination,
        expiresAt: data.expiresAt,
        paused: data.paused,
        ...nextVersion,
      })
      .where(this.owned(userId, code))
      .returning();
    const changed = orNotFound(link);
    await this.updateCache(changed);
    return this.toResponse(changed);
  }

  async delete(userId: number, code: string): Promise<void> {
    const [link] = await this.database.db
      .update(links)
      .set({ deletedAt: sql`now()`, ...nextVersion })
      .where(this.owned(userId, code))
      .returning();
    await this.updateCache(orNotFound(link));
  }

  /** For the admin command. Throws if visitors could still see the old state. */
  async setBlocked(code: string, blocked: boolean): Promise<void> {
    // After an account is deleted, its links are "disabled". They stay like that for ever.
    const [link] = await this.database.db
      .update(links)
      .set({
        status: blocked
          ? sql`CASE ${links.status} WHEN 'disabled' THEN 'disabled' ELSE 'blocked' END`
          : 'active',
        ...nextVersion,
      })
      .where(and(eq(links.code, code), blocked ? undefined : ne(links.status, 'disabled')))
      .returning();
    if (!link) throw new Error(`"${code}" does not exist, or its owner deleted the account`);
    if (await this.sync.sync([link])) return;
    throw new Error(
      'Saved, but Redis did not answer, so visitors may still see the old state. ' +
        'The worker keeps trying until Redis has the change.',
    );
  }

  /** After an account is deleted. The database already says "disabled". */
  async closeAllInCache(userId: number): Promise<void> {
    if (await this.sync.syncWaiting(userId)) return;
    this.logger.error('Redis still has links of a deleted account. The worker keeps trying.');
  }

  private async updateCache(link: LinkRow): Promise<void> {
    if (await this.sync.sync([link])) return;
    this.logger.error(`Redis still has the old "${link.code}". The worker keeps trying.`);
  }

  fromCache(code: string): Promise<CachedLink | null> {
    return this.cache.get(code);
  }

  /** Finds where a short link leads. Used for every click. */
  async resolve(code: string, cached: CachedLink | null): Promise<Target> {
    const link = cached ?? (await this.readOnce(code));
    if (link === 'unknown' || link === 'paused') return { result: link };
    // The expiry date is checked on every click, because the link may be cached for longer.
    if (link === 'gone' || isExpired(link.expiresAt)) return { result: 'gone' };
    return { result: 'found', id: link.id, url: link.url };
  }

  /**
   * Reads a link from the database and caches it. Clicks on the same link share one read,
   * so a very popular link causes a single query when it leaves the cache.
   */
  private readOnce(code: string): Promise<CachedLink> {
    const running = this.reads.get(code);
    if (running) return running;
    const read = this.read(code).finally(() => this.reads.delete(code));
    this.reads.set(code, read);
    return read;
  }

  private async read(code: string): Promise<CachedLink> {
    const [row] = await this.database.db
      .select({
        id: links.id,
        destinationUrl: links.destinationUrl,
        status: links.status,
        paused: links.paused,
        expiresAt: links.expiresAt,
        deletedAt: links.deletedAt,
        version: links.version,
      })
      .from(links)
      .where(eq(links.code, code));
    const link = row ? toCached(row) : 'unknown';
    await this.cache.fill(code, link, row?.version ?? 0);
    return link;
  }

  /** Every query for one link includes the owner, so other people's links look like missing ones. */
  private owned(userId: number, code: string) {
    return and(eq(links.code, code), eq(links.userId, userId), isNull(links.deletedAt));
  }

  /** Returns undefined if the code is taken. The unique index decides, not an earlier check. */
  private async insert(
    userId: number,
    code: string,
    data: CreateLink,
  ): Promise<LinkRow | undefined> {
    const [link] = await this.database.db
      .insert(links)
      .values({
        code,
        userId,
        destinationUrl: data.destination,
        isCustom: data.customName !== undefined,
        expiresAt: data.expiresAt,
      })
      .onConflictDoNothing({ target: links.code })
      .returning();
    // Someone may have opened this code before it existed. That "unknown" must go away.
    if (link) await this.cache.overwrite(code, toCached(link), link.version);
    return link;
  }

  private toResponse(link: LinkRow): LinkResponse {
    return {
      code: link.code,
      shortUrl: `${this.config.SHORT_ORIGIN}/${link.code}`,
      destination: link.destinationUrl,
      status: statusOf(link),
      expiresAt: link.expiresAt,
      createdAt: link.createdAt,
    };
  }
}

/** What the owner sees. "Paused" comes before "expired", so that the link can always be resumed. */
function statusOf(link: LinkRow): LinkResponse['status'] {
  if (link.status !== 'active') return 'blocked';
  if (link.paused) return 'paused';
  return isExpired(link.expiresAt?.getTime() ?? null) ? 'expired' : 'active';
}

function orNotFound<T>(link: T | undefined): T {
  if (link === undefined) throw new NotFoundException('This link does not exist');
  return link;
}
