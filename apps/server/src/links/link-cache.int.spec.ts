import { createServer, type AddressInfo, type Server } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { Switch } from '../testing/switch.js';
import { TestApi } from '../testing/test-api.js';
import { WorkerModule } from '../worker.module.js';
import { keyOf, LinkCache } from './link-cache.js';
import { LinksService } from './links.service.js';

const before = 'https://example.com/before';
const after = 'https://example.com/after';

const open = async (api: TestApi, code: string) => {
  const response = await api.send('GET', `/r/${code}`);
  return response.headers.get('location') ?? response.status;
};
const change = (api: TestApi, cookie: string, method: string, path: string, body?: object) =>
  api.send(method, `/api/links${path}`, body, { cookie });

describe('link cache', () => {
  let api: TestApi;
  let cookie: string;

  beforeAll(async () => {
    api = await TestApi.start();
  });
  beforeEach(async () => {
    await api.clear();
    cookie = await api.register('maria@example.com');
    await change(api, cookie, 'POST', '', { destination: before, customName: 'my-link' });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => api.stop());

  it('answers without the database', async () => {
    await api.database.query('ALTER TABLE links RENAME TO links_away');
    try {
      expect(await open(api, 'my-link')).toBe(before);
    } finally {
      await api.database.query('ALTER TABLE links_away RENAME TO links');
    }
  });

  it('keeps links for 50 to 60 minutes, and unknown codes for 1 minute', async () => {
    await open(api, 'nothing');
    const [link, unknown] = [
      await api.redis.ttl(keyOf('my-link')),
      await api.redis.ttl(keyOf('nothing')),
    ];
    expect(link).toBeGreaterThan(50 * 60 - 5);
    expect(link).toBeLessThanOrEqual(60 * 60);
    expect(unknown).toBeGreaterThan(55);
    expect(unknown).toBeLessThanOrEqual(60);
  });

  it('shows edits and deletes at once', async () => {
    expect(await open(api, 'my-link')).toBe(before);
    await change(api, cookie, 'PATCH', '/my-link', { destination: after });
    expect(await open(api, 'my-link')).toBe(after);
    await change(api, cookie, 'DELETE', '/my-link');
    expect(await open(api, 'my-link')).toBe(410);
  });

  it('opens a new link even if its code was unknown a moment ago', async () => {
    expect(await open(api, 'new-link')).toBe(404);
    await change(api, cookie, 'POST', '', { destination: after, customName: 'new-link' });
    expect(await open(api, 'new-link')).toBe(after);
  });

  it('does not let a slow click bring back the old destination', async () => {
    const cache = api.app.get(LinkCache);
    await change(api, cookie, 'PATCH', '/my-link', { destination: after });
    // This click read the link before the edit, but saves it only now.
    await cache.fill('my-link', { id: 1, url: before, expiresAt: null }, 1);
    expect(await open(api, 'my-link')).toBe(after);
  });

  it('does not let a slow edit open a blocked link again', async () => {
    const links = api.app.get(LinksService);
    await change(api, cookie, 'PATCH', '/my-link', { destination: after });
    await links.setBlocked('my-link', true);
    // This edit was saved before the block (version 2), but reaches Redis only now.
    await api.app.get(LinkCache).overwrite('my-link', { id: 1, url: after, expiresAt: null }, 2);
    expect(await open(api, 'my-link')).toBe(410);

    await links.setBlocked('my-link', false);
    expect(await open(api, 'my-link')).toBe(after);
  });

  it('reads a popular link only once when it leaves the cache', async () => {
    await api.redis.flushall();
    const cache = api.app.get(LinkCache);
    const get = vi.spyOn(cache, 'get').mockResolvedValue(null);
    // The first read stays open until all clicks have arrived.
    const fill = vi.spyOn(cache, 'fill').mockImplementation(() => sleep(500));
    const answers = await Promise.all(Array.from({ length: 50 }, () => open(api, 'my-link')));
    expect(new Set(answers)).toEqual(new Set([before]));
    expect(get).toHaveBeenCalledTimes(50);
    expect(fill).toHaveBeenCalledOnce();
  });
});

describe.each(['refuses connections', 'accepts connections but never answers'])(
  'when Redis %s',
  (kind) => {
    let brokenRedis: Server;
    let api: TestApi;

    beforeAll(async () => {
      brokenRedis = createServer(() => {});
      await new Promise<void>((resolve) => brokenRedis.listen(0, '127.0.0.1', resolve));
      const { port } = brokenRedis.address() as AddressInfo;
      if (kind === 'refuses connections') brokenRedis.close();
      const config = readAppConfig({
        ...process.env,
        REDIS_URL: `redis://127.0.0.1:${port}`,
      });
      api = await TestApi.start((builder) => builder.overrideProvider(APP_CONFIG).useValue(config));
    });
    afterAll(async () => {
      await api.stop();
      brokenRedis.close();
    });

    it('everything still works, only slower', async () => {
      await api.clear();
      const cookie = await api.register('maria@example.com');
      const link = { destination: before, customName: 'my-link' };
      expect((await change(api, cookie, 'POST', '', link)).status).toBe(201);
      expect(await open(api, 'my-link')).toBe(before);
      await change(api, cookie, 'PATCH', '/my-link', { destination: after });
      expect(await open(api, 'my-link')).toBe(after);
      expect(api.logs.join()).toContain('Redis still has the old "my-link"');

      const start = performance.now();
      for (let i = 0; i < 50; i++) expect(await open(api, 'my-link')).toBe(after);
      // Waiting 50 ms each time would take 2.5 seconds.
      expect(performance.now() - start).toBeLessThan(1500);
    });
  },
);

describe('when Redis fails while links are closed', () => {
  let redis: Switch;
  let api: TestApi;
  let worker: TestingModule;

  beforeAll(async () => {
    redis = await Switch.start(process.env.REDIS_URL ?? '');
    const config = readAppConfig({ ...process.env, REDIS_URL: redis.url });
    api = await TestApi.start((builder) => builder.overrideProvider(APP_CONFIG).useValue(config));
    worker = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();
    worker.useLogger(false);
  });
  afterAll(async () => {
    await worker.close();
    await api.stop();
    await redis.off();
  });

  it('the worker tries again until Redis has every change', async () => {
    await api.clear();
    const maria = await api.register('maria@example.com');
    const paul = await api.register('paul@example.com');
    const names = ['deleted', 'blocked', 'paused', 'of-paul'];
    for (const customName of names) {
      const cookie = customName === 'of-paul' ? paul : maria;
      await change(api, cookie, 'POST', '', { destination: before, customName });
    }
    const openAll = () => Promise.all(names.map((name) => open(api, name)));

    await redis.off();
    expect((await change(api, maria, 'DELETE', '/deleted')).status).toBe(204);
    await expect(api.app.get(LinksService).setBlocked('blocked', true)).rejects.toThrow(
      /worker keeps trying/,
    );
    await change(api, maria, 'PATCH', '/paused', { paused: true });
    const account = { password: 'green lamp river seven' };
    const left = await api.send('DELETE', '/api/me', account, { cookie: paul });
    expect(left.status).toBe(204);

    // The worker starts while Redis is still away, so its first try fails.
    await worker.init();
    await sleep(1500);
    for (const name of names) expect(await api.redis.get(keyOf(name))).toContain(before);

    await redis.on();
    // Read directly from Redis: the API would ask the database while it connects again.
    const inRedis = () => Promise.all(names.map((name) => api.redis.get(keyOf(name))));
    await vi.waitFor(
      async () =>
        expect(await inRedis()).toEqual(['2:"gone"', '2:"gone"', '2:"paused"', '2:"gone"']),
      10_000,
    );
    expect(await openAll()).toEqual([410, 410, 404, 410]);
    // The worker notes its success just after Redis has the change.
    await vi.waitFor(async () => {
      const { rows } = await api.database.query(
        'SELECT count(*)::int AS waiting FROM links WHERE cached_version < version',
      );
      expect(rows).toEqual([{ waiting: 0 }]);
    });
  }, 20_000);
});
