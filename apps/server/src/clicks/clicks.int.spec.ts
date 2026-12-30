import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { RedisService } from '../redis/redis.service.js';
import { Switch } from '../testing/switch.js';
import { TestApi } from '../testing/test-api.js';
import { tinyGeoIpFile } from '../testing/tiny-geoip.js';
import { WorkerModule } from '../worker.module.js';
import { CLICK_STREAM, DEAD_STREAM, type Click } from './click.js';
import { ClickWorker } from './click-worker.js';
import { PartitionsService } from './partitions.service.js';

const phone =
  'Mozilla/5.0 (Linux; Android 16; X) AppleWebKit/537.36 Chrome/150.0.0.0 Mobile Safari';
const today = () => new Date().toISOString().slice(0, 10);

const click = (change: Partial<Click> = {}): Click => ({
  id: randomUUID(),
  at: Date.now(),
  link: 1,
  country: 'DE',
  device: 'mobile',
  referrer: '',
  ...change,
});

let api: TestApi;
let redisSwitch: Switch;
let databaseSwitch: Switch;
let folder: string;
const workers: TestingModule[] = [];

/** A worker that does nothing until a test calls workOnce() or starts it with init(). */
async function newWorker(settings: Record<string, string> = {}) {
  const module = await Test.createTestingModule({ imports: [WorkerModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(readAppConfig({ ...process.env, ...settings }))
    .compile();
  module.useLogger(false);
  workers.push(module);
  return { module, worker: module.get(ClickWorker) };
}

const send = async (...clicks: (Click | string)[]) => {
  for (const item of clicks) {
    const text = typeof item === 'string' ? item : JSON.stringify(item);
    await api.redis.xadd(CLICK_STREAM, '*', 'click', text);
  }
};

/** The number of saved clicks, and the total in the statistics. They must always agree. */
async function saved(): Promise<[number, number]> {
  const { rows } = await api.database.query<{ raw: number; counted: number }>(`
    SELECT (SELECT count(*)::int FROM clicks) AS raw,
           (SELECT coalesce(sum(clicks), 0)::int FROM link_daily_stats
            WHERE dimension = 'total') AS counted`);
  return [rows[0]?.raw ?? -1, rows[0]?.counted ?? -1];
}

const waiting = async () => {
  const pending = (await api.redis.xpending(CLICK_STREAM, 'worker')) as [number];
  return { inStream: await api.redis.xlen(CLICK_STREAM), unconfirmed: pending[0] };
};
const nothingWaiting = { inStream: 0, unconfirmed: 0 };

const within = (seconds: number) => ({ timeout: seconds * 1000, interval: 50 });

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'geoip-'));
  await writeFile(join(folder, 'country.mmdb'), tinyGeoIpFile());
  redisSwitch = await Switch.start(process.env.REDIS_URL ?? '');
  databaseSwitch = await Switch.start(process.env.DATABASE_URL ?? '');
  const config = readAppConfig({
    ...process.env,
    REDIS_URL: redisSwitch.url,
    GEOIP_FILE: join(folder, 'country.mmdb'),
  });
  api = await TestApi.start((builder) => builder.overrideProvider(APP_CONFIG).useValue(config));
  const { module } = await newWorker();
  await module.get(PartitionsService).update();
});
beforeEach(() => api.clear());
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(workers.splice(0).map((module) => module.close()));
});
afterAll(async () => {
  await api.stop();
  await redisSwitch.off();
  await databaseSwitch.off();
  await rm(folder, { recursive: true });
});

describe('recording', { timeout: 20_000 }, () => {
  const headers = {
    'x-forwarded-for': '9.8.7.6',
    'user-agent': phone,
    referer: 'https://www.google.com/search?q=private',
  };

  beforeEach(async () => {
    const cookie = await api.register('maria@example.com');
    const link = { destination: 'https://example.com/', customName: 'my-link' };
    await api.send('POST', '/api/links', link, { cookie });
  });

  it('saves country, device and website, but never the IP address', async () => {
    expect((await api.send('GET', '/r/my-link', undefined, headers)).status).toBe(302);
    await vi.waitFor(async () => expect(await api.redis.xlen(CLICK_STREAM)).toBe(1), within(2));
    const queued = JSON.stringify(await api.redis.xrange(CLICK_STREAM, '-', '+'));

    const { worker } = await newWorker();
    expect(await worker.workOnce()).toBe(1);
    const { rows } = await api.database.query('SELECT * FROM clicks');
    expect(rows).toEqual([
      expect.objectContaining({ country: 'DE', device: 'mobile', referrer_host: 'google.com' }),
    ]);
    const stats = await api.database.query(
      `SELECT link_id::int, day::text, dimension, value, clicks::int
       FROM link_daily_stats ORDER BY dimension`,
    );
    const row = { link_id: 1, day: today(), clicks: 1 };
    expect(stats.rows).toEqual([
      { ...row, dimension: 'country', value: 'DE' },
      { ...row, dimension: 'device', value: 'mobile' },
      { ...row, dimension: 'referrer', value: 'google.com' },
      { ...row, dimension: 'total', value: '' },
    ]);
    for (const text of [queued, JSON.stringify(rows), api.logs.join()]) {
      expect(text).not.toContain('9.8.7.6');
      expect(text).not.toContain('private');
      expect(text).not.toContain('Android');
    }
  });

  it('does not count HEAD requests or links that do not work', async () => {
    expect((await api.send('HEAD', '/r/my-link', undefined, headers)).status).toBe(302);
    expect((await api.send('GET', '/r/nothing', undefined, headers)).status).toBe(404);
    // This one counts, and shows that the others had enough time.
    await api.send('GET', '/r/my-link', undefined, headers);
    await vi.waitFor(async () => expect(await api.redis.xlen(CLICK_STREAM)).toBe(1), within(2));
  });

  it('keeps redirecting while Redis is stopped, and sends the clicks later', async () => {
    await redisSwitch.off();
    try {
      for (let i = 0; i < 20; i++) {
        expect((await api.send('GET', '/r/my-link', undefined, headers)).status).toBe(302);
      }
      expect(await api.redis.xlen(CLICK_STREAM)).toBe(0);
    } finally {
      await redisSwitch.on();
    }
    // The API needs up to 2 seconds to connect again.
    await vi.waitFor(async () => expect(await api.redis.xlen(CLICK_STREAM)).toBe(20), within(10));
  });
});

describe('worker', { timeout: 20_000 }, () => {
  it('counts a click once, even if it is delivered twice', async () => {
    const twice = click();
    await send(twice, twice, click());
    const { worker } = await newWorker();
    await worker.workOnce();
    expect(await saved()).toEqual([2, 2]);

    await send(twice, click());
    await worker.workOnce();
    expect(await saved()).toEqual([3, 3]);
    expect(await waiting()).toEqual(nothingWaiting);
  });

  it('counts correctly if a worker dies after saving but before confirming', async () => {
    await send(click(), click(), click());
    const { worker: first } = await newWorker();
    vi.spyOn(first as unknown as { confirm(): Promise<void> }, 'confirm').mockRejectedValue(
      new Error('killed'),
    );
    await expect(first.workOnce()).rejects.toThrow('killed');
    expect(await saved()).toEqual([3, 3]);
    expect(await waiting()).toEqual({ inStream: 3, unconfirmed: 3 });

    // The next worker leaves the clicks alone, until they are unconfirmed for 60 seconds.
    const { worker: second } = await newWorker();
    expect(await second.workOnce()).toBe(0);
    const ids = (await api.redis.xrange(CLICK_STREAM, '-', '+')).map(([id]) => id);
    await api.redis.xclaim(CLICK_STREAM, 'worker', 'dead-worker', 0, ...ids, 'IDLE', 61_000);
    expect(await second.workOnce()).toBe(3);
    expect(await saved()).toEqual([3, 3]);
    expect(await waiting()).toEqual(nothingWaiting);
  });

  it('continues after PostgreSQL was away', async () => {
    const { module } = await newWorker({ DATABASE_URL: databaseSwitch.url });
    await module.init();
    await send(click());
    await vi.waitFor(async () => expect(await saved()).toEqual([1, 1]), within(5));

    await databaseSwitch.off();
    try {
      await send(click(), click());
      // The worker has read them, but cannot save them.
      await vi.waitFor(async () => expect((await waiting()).unconfirmed).toBe(2), within(5));
    } finally {
      await databaseSwitch.on();
    }
    await vi.waitFor(async () => expect(await waiting()).toEqual(nothingWaiting), within(10));
    expect(await saved()).toEqual([3, 3]);
  });

  it('continues after Redis lost everything', async () => {
    const { module } = await newWorker();
    await module.init();
    await send(click());
    await vi.waitFor(async () => expect(await saved()).toEqual([1, 1]), within(5));
    await api.redis.flushall();
    await send(click());
    await vi.waitFor(async () => expect(await saved()).toEqual([2, 2]), within(10));
  });

  it('puts bad clicks aside and saves the others', async () => {
    // PostgreSQL refuses this character in a text. Our own check does not know that.
    const refused = click({ referrer: 'bad\u0000.com' });
    await send(click(), 'no JSON', refused, click());
    const { worker } = await newWorker();
    await worker.workOnce();
    expect(await saved()).toEqual([2, 2]);
    expect(await waiting()).toEqual(nothingWaiting);
    const dead = await api.redis.xrange(DEAD_STREAM, '-', '+');
    expect(dead.map(([, fields]) => fields[1])).toEqual(['no JSON', JSON.stringify(refused)]);
  });

  it('two workers can change the same rows at the same time', async () => {
    const links = Array.from({ length: 200 }, (_, i) => i + 1);
    const { worker: first } = await newWorker();
    const { worker: second } = await newWorker();
    for (let round = 1; round <= 5; round++) {
      const commands = api.redis.pipeline();
      // 1000 clicks for each worker, the second half in the opposite order.
      for (const order of [links, links.toReversed()]) {
        for (let i = 0; i < 5; i++) {
          for (const link of order) {
            commands.xadd(CLICK_STREAM, '*', 'click', JSON.stringify(click({ link })));
          }
        }
      }
      await commands.exec();
      expect(await Promise.all([first.workOnce(), second.workOnce()])).toEqual([1000, 1000]);
    }
    expect(await saved()).toEqual([10_000, 10_000]);
  });
});

describe('partitions', () => {
  it('are created again if missing, and dropped when old', async () => {
    const names = async () => {
      const { rows } = await api.database.query<{ name: string }>(
        `SELECT inhrelid::regclass::text AS name FROM pg_inherits
         WHERE inhparent IN ('clicks'::regclass, 'link_daily_stats'::regclass) ORDER BY 1`,
      );
      return rows.map(({ name }) => name);
    };
    const expected = await names();
    const tomorrow = `clicks_${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10).replaceAll('-', '')}`;
    await api.database.query(`
      DROP TABLE ${tomorrow};
      CREATE TABLE clicks_20200101 PARTITION OF clicks
        FOR VALUES FROM ('2020-01-01 00:00:00+00') TO ('2020-01-02 00:00:00+00');
      CREATE TABLE link_daily_stats_202001 PARTITION OF link_daily_stats
        FOR VALUES FROM ('2020-01-01') TO ('2020-02-01');`);
    // Two workers may start at the same time.
    const services = [await newWorker(), await newWorker()].map(({ module }) =>
      module.get(PartitionsService),
    );
    await Promise.all(services.map((service) => service.update()));
    expect(await names()).toEqual(expected);
  });
});

describe('a busy API process', () => {
  it('sends new clicks at once, also after it was blocked for a moment', async () => {
    const link = { destination: 'https://example.com/', customName: 'busy-link' };
    const cookie = await api.register('busy@example.com');
    await api.send('POST', '/api/links', link, { cookie });
    // Redis answers in time, but the process is too busy to read the answers within 50 ms.
    const redis = api.app.get(RedisService);
    const reads = Array.from({ length: 10 }, () =>
      redis.optional((client) => client.get('any')).catch(() => 'too late'),
    );
    const end = performance.now() + 200;
    while (performance.now() < end);
    expect(await Promise.all(reads)).toContain('too late');

    expect((await api.send('GET', '/r/busy-link')).status).toBe(302);
    await vi.waitFor(async () => expect(await api.redis.xlen(CLICK_STREAM)).toBe(1), 1500);
  });
});
