// Describes the tables for typed queries. The SQL files in /migrations create them.
import { bigint, boolean, customType, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const users = pgTable('users', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  email: text(),
  passwordHash: text('password_hash'),
  role: text({ enum: ['user', 'demo', 'admin'] })
    .notNull()
    .default('user'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const sessions = pgTable('sessions', {
  tokenHash: bytea('token_hash').primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const blockedDomains = pgTable('blocked_domains', {
  domain: text().primaryKey(),
  reason: text().notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const links = pgTable('links', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  code: text().notNull(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  destinationUrl: text('destination_url').notNull(),
  isCustom: boolean('is_custom').notNull(),
  /** Goes up with every change. Redis has the change when `cachedVersion` is the same. */
  version: bigint({ mode: 'number' }).notNull().default(1),
  cachedVersion: bigint('cached_version', { mode: 'number' }).notNull().default(1),
  status: text({ enum: ['active', 'blocked', 'disabled'] })
    .notNull()
    .default('active'),
  paused: boolean().notNull().default(false),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});
