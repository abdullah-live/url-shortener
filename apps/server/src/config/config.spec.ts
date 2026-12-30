import { describe, expect, it } from 'vitest';
import { readAppConfig } from './config.js';

const valid = {
  DATABASE_URL: 'postgresql://localhost:5432/test',
  REDIS_URL: 'redis://localhost:6379',
  APP_ORIGIN: 'http://app.localhost:8080',
  SHORT_ORIGIN: 'http://go.localhost:8080',
};

describe('readAppConfig', () => {
  it('uses port 3000 when no port is given', () => {
    expect(readAppConfig(valid).PORT).toBe(3000);
  });

  it('names the missing setting', () => {
    expect(() => readAppConfig({ ...valid, REDIS_URL: undefined })).toThrow(/REDIS_URL/);
  });

  it('does not show the value of an invalid setting', () => {
    const read = () => readAppConfig({ ...valid, DATABASE_URL: 'private-value' });
    expect(read).toThrow(/DATABASE_URL/);
    expect(read).not.toThrow(/private-value/);
  });

  it('rejects an app address with a path', () => {
    const read = () => readAppConfig({ ...valid, APP_ORIGIN: 'http://app.localhost:8080/' });
    expect(read).toThrow(/APP_ORIGIN/);
  });

  it('rejects a port that is not a number', () => {
    expect(() => readAppConfig({ ...valid, PORT: 'abc' })).toThrow(/PORT/);
  });

  it('reads lists, and accepts empty settings', () => {
    const lists = { INVITE_CODES: ' a, b ,', DEMO_SITES: 'example.com' };
    expect(readAppConfig({ ...valid, ...lists })).toMatchObject({
      INVITE_CODES: ['a', 'b'],
      DEMO_SITES: ['example.com'],
    });
    const empty = { INVITE_CODES: '', DEMO_SITES: '', CONTACT_EMAIL: '' };
    expect(readAppConfig({ ...valid, ...empty })).toMatchObject({
      INVITE_CODES: [],
      DEMO_SITES: [],
    });
  });

  it('rejects a demo website written as a full address', () => {
    const read = () => readAppConfig({ ...valid, DEMO_SITES: 'https://example.com/' });
    expect(read).toThrow(/DEMO_SITES/);
  });
});
