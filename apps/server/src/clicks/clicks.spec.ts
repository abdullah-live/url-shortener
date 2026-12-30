import type { Request } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/config.js';
import type { RedisService } from '../redis/redis.service.js';
import { parseClick, type Click } from './click.js';
import { ClickRecorder } from './click-recorder.js';
import { isBadData } from './click-worker.js';
import { countClicks } from './count-clicks.js';
import { CountryLookup } from './country-lookup.js';
import {
  clickPartitions,
  countFutureDays,
  isInWindow,
  isOld,
  statsPartitions,
} from './partitions.js';
import { deviceOf, referrerOf } from './visitor.js';

const newYear = Date.parse('2027-01-01T00:30:00Z');

const click = (change: Partial<Click> = {}): Click => ({
  id: '0b7e7a52-3c5c-4c4e-9a0e-0d2f8f3f1a11',
  at: Date.now(),
  link: 1,
  country: 'DE',
  device: 'mobile',
  referrer: 'google.com',
  ...change,
});

describe('deviceOf', () => {
  const android = 'Mozilla/5.0 (Linux; Android 16; X) AppleWebKit/537.36 Chrome/150.0.0.0';
  it.each([
    ['desktop', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150.0.0.0'],
    ['mobile', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Mobile/15E148'],
    ['mobile', `${android} Mobile Safari/537.36`],
    ['tablet', `${android} Safari/537.36`],
    ['tablet', 'Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) Version/12.1 Mobile/15E148'],
    ['bot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
    ['bot', 'curl/8.10.0'],
    ['bot', undefined],
  ])('finds %s', (device, userAgent) => {
    expect(deviceOf(userAgent)).toBe(device);
  });
});

describe('referrerOf', () => {
  it.each([
    ['https://www.Google.com/search?q=private', 'google.com'],
    ['http://news.example.co.uk:8080/a', 'news.example.co.uk'],
    ['https://user@example.com/', 'example.com'],
    ['https://192.168.1.20/router', ''],
    ['https://[2001:db8::1]/', ''],
    ['http://localhost:4200/', ''],
    ['android-app://com.example.app/', ''],
    ['not an address', ''],
    [undefined, ''],
  ])('%s -> "%s"', (referrer, host) => {
    expect(referrerOf(referrer)).toBe(host);
  });

  it('reads only the start of a very long address', () => {
    const parse = vi.spyOn(URL, 'parse');
    expect(referrerOf(`https://example.com/${'a'.repeat(16_000)}`)).toBe('example.com');
    // Cut in the middle of a character code. The website name is still right.
    expect(referrerOf(`https://example.com/${'%C3%BC'.repeat(3000)}`)).toBe('example.com');
    expect(referrerOf(`https://${'ü'.repeat(16_000)}.com/`)).toBe('');
    for (const [text] of parse.mock.calls) expect(String(text)).toHaveLength(512);
    expect(parse).toHaveBeenCalledTimes(3);
    parse.mockRestore();
  });
});

describe('parseClick', () => {
  it('accepts a click and refuses everything else', () => {
    expect(parseClick(JSON.stringify(click()))).toEqual(
      click({ at: expect.any(Number) as number }),
    );
    for (const bad of [
      'no JSON',
      undefined,
      JSON.stringify(click({ link: -1 })),
      JSON.stringify(click({ country: 'Germany' })),
      JSON.stringify(click({ at: Date.now() - 40 * 24 * 60 * 60 * 1000 })),
    ]) {
      expect(parseClick(bad)).toBeUndefined();
    }
  });
});

describe('CountryLookup', () => {
  it('says "unknown" while the GeoLite2 file is missing', async () => {
    const countries = new CountryLookup({ GEOIP_FILE: '/no/such/file.mmdb' } as AppConfig);
    await countries.onModuleInit();
    expect(countries.find('9.8.7.6')).toBe('unknown');
    countries.onApplicationShutdown();
  });
});

describe('countClicks', () => {
  it('counts per link, day and dimension, always in the same order', () => {
    const at = Date.parse('2027-01-10T23:59:59Z');
    const clicks = [
      click({ at, link: 10 }),
      click({ at, link: 9, country: 'unknown' }),
      click({ at, link: 9, device: 'desktop' }),
      click({ at: at + 1000, link: 9 }),
    ];
    const lines = (list: Click[]) =>
      countClicks(list).map((c) => `${c.link} ${c.dimension} ${c.day} ${c.value} ${c.clicks}`);
    expect(lines(clicks)).toEqual([
      '9 country 2027-01-10 DE 1',
      '9 country 2027-01-10 unknown 1',
      '9 country 2027-01-11 DE 1',
      '9 device 2027-01-10 desktop 1',
      '9 device 2027-01-10 mobile 1',
      '9 device 2027-01-11 mobile 1',
      '9 referrer 2027-01-10 google.com 2',
      '9 referrer 2027-01-11 google.com 1',
      '9 total 2027-01-10  2',
      '9 total 2027-01-11  1',
      '10 country 2027-01-10 DE 1',
      '10 device 2027-01-10 mobile 1',
      '10 referrer 2027-01-10 google.com 1',
      '10 total 2027-01-10  1',
    ]);
    expect(lines([...clicks].reverse())).toEqual(lines(clicks));
  });
});

describe('partitions', () => {
  it('cover 30 days back and 7 days ahead, without gaps', () => {
    const days = clickPartitions(newYear);
    expect(days).toHaveLength(38);
    expect(days[0]).toEqual({ name: 'clicks_20261202', from: '2026-12-02', to: '2026-12-03' });
    expect(days.at(-1)?.name).toBe('clicks_20270108');
    for (const [i, day] of days.slice(1).entries()) expect(day.from).toBe(days[i]?.to);
    expect(statsPartitions(newYear).map(({ name }) => name)).toEqual([
      'link_daily_stats_202612',
      'link_daily_stats_202701',
    ]);
    expect(
      countFutureDays(
        days.map(({ name }) => name),
        newYear,
      ),
    ).toBe(7);
  });

  it('accept exactly the clicks that have a partition', () => {
    expect(isInWindow(Date.parse('2026-12-02T00:00:00Z'), newYear)).toBe(true);
    expect(isInWindow(Date.parse('2026-12-01T23:59:59Z'), newYear)).toBe(false);
    expect(isInWindow(Date.parse('2027-01-08T23:59:59Z'), newYear)).toBe(true);
    expect(isInWindow(Date.parse('2027-01-09T00:00:00Z'), newYear)).toBe(false);
  });

  it('are old after 30 days and 13 months', () => {
    expect(isOld('clicks_20261201', newYear)).toBe(true);
    expect(isOld('clicks_20261202', newYear)).toBe(false);
    expect(isOld('link_daily_stats_202511', newYear)).toBe(true);
    expect(isOld('link_daily_stats_202512', newYear)).toBe(false);
    expect(isOld('links', newYear)).toBe(false);
  });
});

describe('isBadData', () => {
  it('blames the click only for wrong values', () => {
    const wrapped = (cause: object) => Object.assign(new Error('Failed query'), { cause });
    expect(isBadData(wrapped({ code: '22021' }))).toBe(true);
    expect(isBadData(wrapped({ code: '23514', constraint: 'clicks_country_check' }))).toBe(true);
    // A missing partition is our problem. The click must wait, not die.
    expect(isBadData(wrapped({ code: '23514' }))).toBe(false);
    expect(isBadData(wrapped({ code: '40P01' }))).toBe(false);
    expect(isBadData(new Error('Connection terminated'))).toBe(false);
  });
});

describe('ClickRecorder', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const request = { ip: '203.0.113.7', get: () => undefined } as unknown as Request;
  const countries = { find: () => 'DE' } as unknown as CountryLookup;

  it('keeps at most 10,000 clicks while Redis is down, then sends them in groups', async () => {
    const sent: string[] = [];
    let down = true;
    const redis = {
      background: async (command: (client: object) => Promise<void>) => {
        if (down) throw new Error('down');
        const group: string[] = [];
        await command({
          pipeline: () => ({
            xadd: (...parts: string[]) => void group.push(parts.at(-1) ?? ''),
            exec: async () => (sent.push(...group), group.map(() => [null, 'id'])),
          }),
        });
      },
    } as unknown as RedisService;
    const recorder = new ClickRecorder(redis, countries);
    recorder.onModuleInit();
    for (let i = 0; i < 10_050; i++) recorder.record(request, i + 1);
    await vi.advanceTimersByTimeAsync(500);
    expect(sent).toHaveLength(0);

    down = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(1000);
    await vi.advanceTimersByTimeAsync(2000);
    // In the original order, each exactly once. The last 50 are lost.
    expect(sent.map((text) => (JSON.parse(text) as Click).link)).toEqual(
      Array.from({ length: 10_000 }, (_, i) => i + 1),
    );
    expect(sent.join()).not.toContain(request.ip);
    recorder.onApplicationShutdown();
  });

  it('never throws, because the visitor already has the answer', () => {
    const broken = {
      find: () => {
        throw new Error('broken file');
      },
    } as unknown as CountryLookup;
    const recorder = new ClickRecorder({} as RedisService, broken);
    expect(() => recorder.record(request, 1)).not.toThrow();
  });
});
