import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { OriginGuard } from '../http/origin.guard.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import { checkPassword, hashPassword, isCommonPassword } from './passwords.js';
import { readCookie, sessionCookie } from './session-cookie.js';

describe('passwords', () => {
  it('stores an Argon2id hash and accepts only the right password', async () => {
    const stored = await hashPassword('green lamp river seven');
    expect(stored).toMatch(/^\$argon2id\$/);
    expect(await checkPassword(stored, 'green lamp river seven')).toBe(true);
    expect(await checkPassword(stored, 'green lamp river eight')).toBe(false);
  });

  it('never accepts a password for an unknown user', async () => {
    expect(await checkPassword(null, 'no user has this password')).toBe(false);
  });

  it.each(['password1234', 'Password!2027', 'aaaaaaaaaaaa', '123456789012', 'maria.k-12345'])(
    'finds that %s is easy to guess',
    (password) => expect(isCommonPassword(password, 'maria.k@example.com')).toBe(true),
  );

  it.each(['green lamp river seven', '8237-4921-7756-x', 'kT9#vLq2!mZx'])(
    'accepts %s',
    (password) => expect(isCommonPassword(password, 'maria.k@example.com')).toBe(false),
  );
});

describe('sign-in data', () => {
  it('ignores spaces and capital letters in the email', () => {
    const data = loginSchema.parse({ email: ' Maria@Example.com ', password: 'x' });
    expect(data.email).toBe('maria@example.com');
  });

  it('treats the same letters typed on different devices as equal', () => {
    const read = (password: string) => loginSchema.parse({ email: 'a@b.de', password }).password;
    expect(read('Gr\u00fcn')).toBe(read('Gru\u0308n'));
  });

  it('accepts 128 letters that a device sends as 4 characters each', () => {
    const password = '\u1f82'.repeat(128);
    const typed = password.normalize('NFD');
    expect(typed).toHaveLength(512);
    expect(loginSchema.parse({ email: 'a@b.de', password: typed }).password).toBe(password);
  });

  it('rejects a very long password without normalizing it', () => {
    const password = '\u0300'.repeat(25_000) + '\u0316'.repeat(25_000);
    const normalize = vi.spyOn(String.prototype, 'normalize');
    const results = [loginSchema, registerSchema].map((schema) =>
      schema.safeParse({ email: 'a@b.de', password }),
    );
    const calls = normalize.mock.calls.length;
    normalize.mockRestore();
    expect(calls).toBe(0);
    for (const { error } of results) {
      expect(error?.issues.map(({ message }) => message)).toEqual(['Use at most 128 characters']);
    }
  });

  it('does not search a password that is too long for common words', () => {
    const { error } = registerSchema.safeParse({ email: 'a@b.de', password: 'x'.repeat(129) });
    expect(error?.issues.map(({ message }) => message)).toEqual(['Use at most 128 characters']);
  });

  it.each([
    [{ email: 'maria', password: 'green lamp river seven' }, /valid email/],
    [{ email: 'maria@example.com', password: 'short' }, /12 characters/],
    [{ email: 'maria@example.com', password: 'x'.repeat(129) }, /128 characters/],
    [{ email: 'maria@example.com', password: 'password1234' }, /easy to guess/],
    [{ email: { $ne: null }, password: ['x'] }, /email/],
    [undefined, /./],
  ])('rejects bad registration data %#', (data, message) => {
    const result = registerSchema.safeParse(data);
    expect(result.error?.issues[0]?.message).toMatch(message);
  });
});

describe('session cookie', () => {
  it('is locked to HTTPS and one host in production', () => {
    const { name, options } = sessionCookie('https://app.example.com');
    expect(name).toBe('__Host-session');
    expect(options).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  });

  it('finds the right cookie among others', () => {
    const request = { headers: { cookie: 'my-session=wrong; session=abc=; x=1' } } as Request;
    expect(readCookie(request, 'session')).toBe('abc=');
    expect(readCookie(request, 'missing')).toBeUndefined();
  });
});

describe('origin guard', () => {
  const guard = new OriginGuard({ APP_ORIGIN: 'https://app.example.com' });
  const allows = (method: string, origin?: string) =>
    guard.canActivate({
      switchToHttp: () => ({ getRequest: () => ({ method, headers: { origin } }) }),
    } as unknown as ExecutionContext);

  it('allows changes from the app, and reading from anywhere', () => {
    expect(allows('POST', 'https://app.example.com')).toBe(true);
    expect(allows('GET')).toBe(true);
  });

  it.each(['https://evil.example', 'https://app.example.com.evil.example', 'null', undefined])(
    'blocks changes from %s',
    (origin) => expect(() => allows('POST', origin)).toThrow(ForbiddenException),
  );
});
