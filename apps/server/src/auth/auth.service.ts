import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, gt, isNull, lte, ne, sql } from 'drizzle-orm';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { DatabaseService } from '../database/database.service.js';
import { sessions, users } from '../database/schema.js';
import type { Credentials, Registration } from './auth.schemas.js';
import { DEMO_EMAIL } from './demo-email.js';
import { checkPassword, hashPassword } from './passwords.js';
import { SESSION_DAYS } from './session-cookie.js';

export interface SignedInUser {
  id: number;
  email: string;
  /** The shared account that visitors use to try the app. */
  demo: boolean;
}

export interface NewSession {
  token: string;
  user: SignedInUser;
}

const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();

@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register({ email, password, inviteCode }: Registration): Promise<NewSession> {
    // First, so that people without a code cannot find out which emails are registered.
    if (!this.isInvited(inviteCode)) throw new ForbiddenException('The invite code is wrong');
    // Always taken, also before the demo account exists. Otherwise it could never be created.
    if (email === DEMO_EMAIL) throw new ConflictException('This email is already registered');
    const passwordHash = await hashPassword(password);
    // The unique index decides, so two requests at the same moment cannot both succeed.
    const [user] = await this.database.db
      .insert(users)
      .values({ email, passwordHash })
      .onConflictDoNothing()
      .returning({ id: users.id });
    if (!user) throw new ConflictException('This email is already registered');
    return this.startSession({ id: user.id, email, demo: false });
  }

  /** Compares hashes, so that the time of the answer says nothing about the right code. */
  private isInvited(code: string): boolean {
    const codes = this.config.INVITE_CODES;
    return (
      codes.length === 0 || codes.some((valid) => timingSafeEqual(sha256(valid), sha256(code)))
    );
  }

  /** A session for the shared demo account. It needs no password. */
  async startDemo(): Promise<NewSession> {
    const [user] =
      this.config.DEMO_SITES.length === 0
        ? []
        : await this.database.db.select().from(users).where(eq(users.role, 'demo'));
    if (!user?.email) throw new NotFoundException('The demo is not available');
    return this.startSession({ id: user.id, email: user.email, demo: true });
  }

  async login({ email, password }: Credentials): Promise<NewSession> {
    const [user] = await this.database.db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(
        and(
          eq(sql`lower(${users.email})`, email),
          isNull(users.deletedAt),
          // The demo account has no password.
          ne(users.role, 'demo'),
        ),
      );
    const correct = await checkPassword(user?.passwordHash ?? null, password);
    if (!user || !correct) throw new UnauthorizedException('Email or password is wrong');
    return this.startSession({ id: user.id, email, demo: false });
  }

  async findUser(token: string): Promise<SignedInUser | null> {
    const [row] = await this.database.db
      .select({ id: users.id, email: users.email, role: users.role })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenHash, sha256(token)),
          gt(sessions.expiresAt, sql`now()`),
          isNull(users.deletedAt),
        ),
      );
    return row?.email ? { id: row.id, email: row.email, demo: row.role === 'demo' } : null;
  }

  async endSession(token: string): Promise<void> {
    await this.database.db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  }

  private async startSession(user: SignedInUser): Promise<NewSession> {
    const token = randomBytes(32).toString('base64url');
    await this.database.db
      .delete(sessions)
      .where(and(eq(sessions.userId, user.id), lte(sessions.expiresAt, sql`now()`)));
    await this.database.db.insert(sessions).values({
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: sql`now() + make_interval(days => ${SESSION_DAYS}::int)`,
    });
    return { token, user };
  }
}
