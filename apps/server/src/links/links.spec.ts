import { describe, expect, it } from 'vitest';
import { isMisleading, isPossibleCode, randomCode } from './codes.js';
import { checkDestination } from './destination.js';
import { createLinkSchema, updateLinkSchema } from './links.schemas.js';

const shortOrigin = 'https://go.example.com';
const check = (url: string) => checkDestination(url, shortOrigin);

describe('codes', () => {
  it('creates different codes with 7 letters or numbers', () => {
    const codes = Array.from({ length: 1000 }, randomCode);
    expect(new Set(codes).size).toBe(1000);
    for (const code of codes) expect(code).toMatch(/^[A-Za-z0-9]{7}$/);
  });

  it.each(['', 'abc', 'a/b/c', 'abcd.php', 'x'.repeat(33), 'abc%20d'])(
    'knows that %j cannot be a code',
    (code) => expect(isPossibleCode(code)).toBe(false),
  );

  it('finds misleading names, but not inside other words', () => {
    expect(isMisleading('paypal-login')).toBe(true);
    expect(isMisleading('pineapple')).toBe(false);
  });
});

describe('destination', () => {
  it.each([
    [' https://example.com ', 'https://example.com/'],
    ['HTTP://Example.com/Path?q=1#part', 'http://example.com/Path?q=1#part'],
    ['https://münchen.example.com/ü', 'https://xn--mnchen-3ya.example.com/%C3%BC'],
    ['https://8.8.8.8/', 'https://8.8.8.8/'],
    ['https://[2606:4700::1111]/', 'https://[2606:4700::1111]/'],
    // Over the limit as text, but not after parsing, which removes the default port.
    [`https://8.8.8.8:443/${'a'.repeat(2032)}`, `https://8.8.8.8/${'a'.repeat(2032)}`],
  ])('accepts %s', (input, url) => expect(check(input)).toEqual({ url }));

  it.each([
    ['example.com', /full web address/],
    ['javascript:alert(1)', /Only addresses/],
    ['java\nscript:alert(1)', /Only addresses/],
    ['data:text/html,hello', /Only addresses/],
    ['https://google.com@evil.example/', /username/],
    ['https://go.example.com/abc1234', /another short link/],
    ['https://GO.example.com./abc1234', /another short link/],
    ['http://localhost:3000/', /public internet/],
    ['http://printer/', /public internet/],
    ['http://nas.local/', /public internet/],
    ['http://127.0.0.1/', /public internet/],
    ['http://2130706433/', /public internet/],
    ['http://0x7f.1/', /public internet/],
    ['http://192.168.1.1./', /public internet/],
    ['http://169.254.169.254/', /public internet/],
    ['http://[::1]/', /public internet/],
    ['http://[::ffff:10.0.0.1]/', /public internet/],
    ['http://[fd00::1]/', /public internet/],
    [`https://example.com/${'x'.repeat(2048)}`, /too long/],
    // Not a web address, so this answer shows that the length is checked before parsing.
    ['x'.repeat(3000), /too long/],
  ])('rejects %s', (input, problem) => {
    expect(check(input)).toEqual({ problem: expect.stringMatching(problem) });
  });
});

describe('link data', () => {
  const problem = (data: object) =>
    createLinkSchema(shortOrigin).safeParse({ destination: 'https://example.com', ...data }).error
      ?.issues[0]?.message;

  it.each([
    [{ customName: 'abc' }, /4 to 32/],
    [{ customName: 'My-Link' }, /lowercase/],
    [{ customName: 'my link' }, /4 to 32/],
    [{ customName: 'google-login' }, /mislead/],
    [{ expiresAt: '2020-01-01T00:00:00Z' }, /future/],
    [{ expiresAt: '2030-01-01' }, /valid expiry/],
    [{ expiresAt: '9999-01-01T00:00:00Z' }, /too far/],
    [{ userId: 1 }, /userId/],
  ])('rejects %j', (data, message) => expect(problem(data)).toMatch(message));

  it('does not allow changing the code, or an empty change', () => {
    const update = updateLinkSchema(shortOrigin);
    expect(update.safeParse({ code: 'other-name' }).success).toBe(false);
    expect(update.safeParse({}).error?.issues[0]?.message).toBe('Nothing to change');
    expect(update.parse({ expiresAt: null })).toEqual({ expiresAt: null });
  });
});
