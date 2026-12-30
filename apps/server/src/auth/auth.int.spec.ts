import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestApi, cookieOf } from '../testing/test-api.js';

const maria = { email: 'maria@example.com', password: 'green lamp river seven' };

let api: TestApi;

beforeAll(async () => {
  api = await TestApi.start();
});
beforeEach(() => api.clear());
afterAll(() => api.stop());

const post = (path: string, body?: object, headers?: Record<string, string>) =>
  api.send('POST', path, body, headers);
const me = (cookie: string) => api.send('GET', '/api/me', undefined, { cookie });
const register = () => api.register(maria.email);

describe('register', () => {
  it('creates the account and signs in', async () => {
    const response = await post('/api/auth/register', maria);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ email: maria.email, demo: false });
    expect(response.headers.getSetCookie()[0]).toMatch(/HttpOnly.*SameSite=Lax/);

    const user = await me(cookieOf(response));
    expect(await user.json()).toEqual({ email: maria.email, demo: false });
  });

  it('stores neither the password nor the session token', async () => {
    const token = (await register()).split('=')[1] ?? '';
    const { rows: users } = await api.database.query('SELECT password_hash FROM users');
    expect(users[0].password_hash).toMatch(/^\$argon2id\$/);
    const { rows: sessions } = await api.database.query('SELECT token_hash FROM sessions');
    expect(sessions).toEqual([{ token_hash: createHash('sha256').update(token).digest() }]);
  });

  it('lets only one of five simultaneous requests have the email', async () => {
    const emails = [
      'maria@example.com',
      'MARIA@example.com',
      ' maria@example.com',
      'Maria@Example.com',
      'maria@EXAMPLE.com',
    ];
    const responses = await Promise.all(
      emails.map((email) => post('/api/auth/register', { ...maria, email })),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });
});

describe('login', () => {
  it('works with the right password', async () => {
    await register();
    const response = await post('/api/auth/login', { ...maria, email: 'Maria@Example.com' });
    expect(response.status).toBe(200);
    expect((await me(cookieOf(response))).status).toBe(200);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await register();
    const wrong = await post('/api/auth/login', { ...maria, password: 'wrong password here' });
    const unknown = await post('/api/auth/login', { ...maria, email: 'nobody@example.com' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(cookieOf(wrong)).toBe('');
  });

  it('replaces the old session in the same browser', async () => {
    const old = await register();
    const response = await post('/api/auth/login', maria, { cookie: old });
    expect((await me(old)).status).toBe(401);
    expect((await me(cookieOf(response))).status).toBe(200);
  });
});

describe('sessions', () => {
  it('end at once when signing out, but only in that browser', async () => {
    const phone = await register();
    const laptop = cookieOf(await post('/api/auth/login', maria));
    const response = await post('/api/auth/logout', undefined, { cookie: phone });
    expect(response.status).toBe(204);
    expect((await me(phone)).status).toBe(401);
    expect((await me(laptop)).status).toBe(200);
  });

  it('last 7 days', async () => {
    const cookie = await register();
    const { rows } = await api.database.query(
      `SELECT round(extract(epoch FROM expires_at - now()) / 3600) AS hours FROM sessions`,
    );
    expect(Number(rows[0].hours)).toBe(7 * 24);
    await api.database.query(`UPDATE sessions SET expires_at = now() - interval '1 second'`);
    expect((await me(cookie)).status).toBe(401);
  });

  it('stop working when the account is deleted', async () => {
    const cookie = await register();
    await api.database.query('UPDATE users SET deleted_at = now()');
    expect((await me(cookie)).status).toBe(401);
    expect((await post('/api/auth/login', maria)).status).toBe(401);
  });

  it('are refused with a made-up token', async () => {
    expect((await me('session=made-up')).status).toBe(401);
    expect((await me('')).status).toBe(401);
  });
});

describe('protection', () => {
  it('blocks changes from other websites', async () => {
    const response = await post('/api/auth/register', maria, { origin: 'https://evil.example' });
    expect(response.status).toBe(403);
    expect((await api.database.query('SELECT 1 FROM users')).rowCount).toBe(0);
  });

  it('answers 400 to a broken request body', async () => {
    const response = await fetch(`${api.address}/api/auth/login`, {
      method: 'POST',
      headers: { origin: process.env.APP_ORIGIN ?? '', 'content-type': 'application/json' },
      body: '{broken',
    });
    expect(response.status).toBe(400);
  });

  it('keeps private data out of answers and logs when the database fails', async () => {
    await api.database.query('ALTER TABLE users RENAME TO users_away');
    try {
      api.logs.length = 0;
      const response = await post('/api/auth/register', maria);
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain('users');
      expect(api.logs.join()).toContain('Database query failed: 42P01');
      expect(api.logs.join()).not.toContain(maria.email);
      expect(api.logs.join()).not.toContain('argon2');
    } finally {
      await api.database.query('ALTER TABLE users_away RENAME TO users');
    }
  });
});
