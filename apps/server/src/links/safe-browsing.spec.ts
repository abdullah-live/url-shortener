import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import type { RedisService } from '../redis/redis.service.js';
import { domainsOf } from './link-rules.js';
import { SafeBrowsing } from './safe-browsing.js';

const address = 'https://example.com/page?q=1#private';
const redis = { optional: () => Promise.reject(new Error('down')) } as unknown as RedisService;
const create = (key = 'secret-key') =>
  new SafeBrowsing({ SAFE_BROWSING_KEY: key } as AppConfig, redis);

describe('Safe Browsing', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const log = vi.spyOn(Logger.prototype, 'error');

  beforeEach(() => {
    log.mockReset();
    vi.stubGlobal('fetch', fetch.mockReset());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('accepts an address that Google does not know', async () => {
    fetch.mockResolvedValue(Response.json({ cacheDuration: '300s' }));
    expect(await create().isDangerous(address)).toBe(false);
    const asked = new URL(String(fetch.mock.calls[0]?.[0]));
    // Without the part after #.
    expect(asked.searchParams.get('urls')).toBe('https://example.com/page?q=1');
  });

  it('finds a dangerous address', async () => {
    const threats = [{ url: 'example.com/', threatTypes: ['MALWARE'] }];
    fetch.mockResolvedValue(Response.json({ threats, cacheDuration: '300.5s' }));
    expect(await create().isDangerous(address)).toBe(true);
  });

  it.each([
    ['an error', () => Promise.resolve(new Response('no', { status: 403 }))],
    ['no answer', () => Promise.reject(new TypeError(`failed: ${address} secret-key`))],
    ['a strange answer', () => Promise.resolve(Response.json({ threats: 'x' }))],
  ])('refuses the link after %s, without private data in the log', async (_, answer) => {
    fetch.mockImplementation(answer);
    await expect(create().isDangerous(address)).rejects.toThrow(ServiceUnavailableException);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls)).not.toMatch(/secret-key|example\.com/);
  });

  it('asks nobody without a key', async () => {
    expect(await create('').isDangerous(address)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('domainsOf', () => {
  it('also names the parent domains', () => {
    expect(domainsOf('a.b.example.com.')).toEqual([
      'a.b.example.com',
      'b.example.com',
      'example.com',
      'com',
    ]);
  });
});
