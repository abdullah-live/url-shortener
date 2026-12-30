import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { SignedInUser } from '../auth/auth.service.js';
import { checkPassword } from '../auth/passwords.js';
import { DatabaseService } from '../database/database.service.js';
import { links, sessions, users } from '../database/schema.js';
import { nextVersion } from '../links/link-sync.js';
import { LinksService } from '../links/links.service.js';

@Injectable()
export class AccountService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(LinksService) private readonly links: LinksService,
  ) {}

  async delete(user: SignedInUser, password: string): Promise<void> {
    if (user.demo) throw new ForbiddenException('The demo account cannot be deleted');
    const [row] = await this.database.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id));
    // Not 401: the browser would think that the session has ended.
    if (!(await checkPassword(row?.passwordHash ?? null, password))) {
      throw new ForbiddenException('The password is wrong');
    }
    await this.database.db.transaction(async (tx) => {
      // An empty row stays, so that old links still have an owner and their codes stay taken.
      await tx
        .update(users)
        .set({ email: null, passwordHash: null, deletedAt: sql`now()` })
        .where(eq(users.id, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      // Also blocked links, so that unblocking can never open them again.
      await tx
        .update(links)
        .set({ status: 'disabled', ...nextVersion })
        .where(and(eq(links.userId, user.id), ne(links.status, 'disabled')));
    });
    await this.links.closeAllInCache(user.id);
  }
}
