import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminService } from './admin/admin.service.js';
import { PartitionsService } from './clicks/partitions.service.js';
import { readAppConfig } from './config/config.js';
import { APP_CONFIG } from './config/config.module.js';
import { DatabaseService } from './database/database.service.js';
import { LinkCache, keyOf } from './links/link-cache.js';
import { LinkSync } from './links/link-sync.js';
import { LinksService } from './links/links.service.js';
import { SafeBrowsing } from './links/safe-browsing.js';
import { NightlyService } from './nightly/nightly.service.js';
import { TestApi, cookieOf } from './testing/test-api.js';

const password = 'green lamp river seven';
const maria = { email: 'maria@example.com', password };
const safe = 'https://example.com/';

/** Like Google, but it knows only one dangerous address. */
const google = { isDangerous: (url: string) => Promise.resolve(url.includes('dangerous')) };

function start(settings: Record<string, string> = {}): Promise<TestApi> {
  const config = readAppConfig({ ...process.env, ...settings });
  return TestApi.start((builder) =>
    builder
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(SafeBrowsing)
      .useValue(google),
  );
}

const helpers = (get: () => TestApi) => ({
  post: (path: string, body?: object, headers?: Record<string, string>) =>
    get().send('POST', path, body, headers),
  from: (ip: string) => ({ 'x-forwarded-for': ip }),
  as: (cookie: string, method: string, path: string, body?: object, ip = '203.0.113.1') =>
    get().send(method, path, body, { cookie, 'x-forwarded-for': ip }),
  open: async (code: string, ip = '203.0.113.1') =>
    (await get().send('GET', `/r/${code}`, undefined, { 'x-forwarded-for': ip })).status,
});

const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;

/** How many of these requests were not refused with 429. */
async function countAllowed(tries: number, send: (i: number) => Promise<{ status: number }>) {
  let allowed = 0;
  for (let i = 0; i < tries; i++) if ((await send(i)).status !== 429) allowed++;
  return allowed;
}

describe('with the normal settings', () => {
  let api: TestApi;
  let cookie: string;
  let admin: AdminService;
  const { post, from, as, open } = helpers(() => api);

  beforeAll(async () => {
    api = await start();
    admin = new AdminService(api.app.get(DatabaseService), api.app.get(LinksService));
  });
  beforeEach(async () => {
    await api.clear();
    cookie = await api.register(maria.email);
  });
  afterAll(() => api.stop());

  const create = (destination: string, customName?: string) =>
    as(cookie, 'POST', '/api/links', { destination, ...(customName && { customName }) });

  describe('rate limits', () => {
    it('stop guessing one password from many addresses', async () => {
      const guess = { ...maria, password: 'wrong' };
      const allowed = await countAllowed(12, (i) =>
        post('/api/auth/login', guess, from(`203.0.113.${i}`)),
      );
      expect(allowed).toBe(10);
      // The same email cannot be guessed by trying to delete the account instead.
      expect((await as(cookie, 'DELETE', '/api/me', { password })).status).toBe(429);
    });

    it('stop one address from trying many emails', async () => {
      const allowed = await countAllowed(22, (i) =>
        post('/api/auth/login', { email: `user${i}@example.com`, password: 'x' }, from('::1')),
      );
      expect(allowed).toBe(20);
    });

    it('stop one address from creating many accounts', async () => {
      const allowed = await countAllowed(7, (i) =>
        post('/api/auth/register', { ...maria, email: `u${i}@example.com` }, from('198.51.100.1')),
      );
      expect(allowed).toBe(5);
    });

    it('allow 30 new links per minute for each user', async () => {
      expect(await countAllowed(32, () => create(safe))).toBe(30);
      const paul = await api.register('paul@example.com');
      expect((await as(paul, 'POST', '/api/links', { destination: safe })).status).toBe(201);
    });

    it.each(['?search=sale', '/my-link/stats'])(
      'allow 60 slow requests per minute for each user: %s',
      async (path) => {
        await create(safe, 'my-link');
        expect(await countAllowed(62, () => as(cookie, 'GET', `/api/links${path}`))).toBe(60);
        // The list without a search still works, and so do other people.
        expect((await as(cookie, 'GET', '/api/links')).status).toBe(200);
        const paul = await api.register('paul@example.com');
        expect((await as(paul, 'GET', `/api/links${path}`)).status).not.toBe(429);
      },
    );

    it('allow 300 redirects per minute for each address', async () => {
      await create(safe, 'my-link');
      const results = await Promise.all(Array.from({ length: 310 }, () => open('my-link')));
      expect(results.filter((status) => status === 302)).toHaveLength(300);
      expect(results.filter((status) => status === 429)).toHaveLength(10);
      expect(await open('my-link', '203.0.113.2')).toBe(302);
    });

    it('slow down people who try unknown codes', async () => {
      const allowed = await countAllowed(35, async (i) => ({
        status: await open(`unknown${i}`, '203.0.113.9'),
      }));
      expect(allowed).toBe(30);
    });

    it('keep addresses and emails out of Redis, and forget them within an hour', async () => {
      await post('/api/auth/login', maria, from('203.0.113.77'));
      await open('unknown1', '203.0.113.77');
      const keys = await api.redis.keys('limit:*');
      expect(keys.length).toBeGreaterThanOrEqual(3);
      expect(keys.join()).not.toMatch(/203|maria/);
      for (const key of keys) {
        const seconds = await api.redis.ttl(key);
        expect(seconds).toBeGreaterThan(0);
        expect(seconds).toBeLessThanOrEqual(3600);
      }
    });
  });

  describe('slow searches and statistics', () => {
    it('are stopped after one second', async () => {
      const database = api.app.get(DatabaseService);
      for (const db of [database.searchDb, database.statsDb]) {
        const start = performance.now();
        await expect(database.orBusy(db.execute('SELECT pg_sleep(4)'))).rejects.toThrow(
          /takes too long/,
        );
        expect(performance.now() - start).toBeLessThan(2000);
      }
    });

    it('do not hold up redirects, sign-in or each other', async () => {
      await create(safe, 'my-link');
      await api.redis.flushall();
      // Holds the only connection for searches until the end, so nothing here depends on timing.
      const taken = Promise.withResolvers<void>();
      const done = Promise.withResolvers<void>();
      const holding = api.app.get(DatabaseService).searchDb.transaction(async () => {
        taken.resolve();
        await done.promise;
      });
      await Promise.race([taken.promise, holding]);
      try {
        // The link is not in the cache, so this needs the database.
        expect(await open('my-link')).toBe(302);
        expect((await post('/api/auth/login', maria)).status).toBe(200);
        expect((await as(cookie, 'GET', '/api/links/my-link/stats')).status).toBe(200);

        const search = await as(cookie, 'GET', '/api/links?search=my');
        expect(search.status).toBe(503);
        expect(await messageOf(search)).toMatch(/takes too long/);
      } finally {
        done.resolve();
        await holding;
      }
      expect((await as(cookie, 'GET', '/api/links?search=my')).status).toBe(200);
    });
  });

  describe('dangerous websites', () => {
    it('cannot be linked, also not by editing or with a subdomain', async () => {
      await admin.run(['block-domain', 'Evil.example.', 'phishing']);
      await create(safe, 'my-link');
      const answers = [
        await create('https://evil.example/'),
        await create('https://login.evil.example/x'),
        await as(cookie, 'PATCH', '/api/links/my-link', { destination: 'https://evil.example/' }),
      ];
      expect(answers.map((answer) => answer.status)).toEqual([400, 400, 400]);
      expect((await create('https://notevil.example/')).status).toBe(201);

      await admin.run(['unblock-domain', 'evil.example']);
      expect((await create('https://evil.example/')).status).toBe(201);
    });

    it('are refused if Google knows them, and Google is named', async () => {
      await create(safe, 'my-link');
      const bad = { destination: 'https://example.com/dangerous' };
      const answer = await create(bad.destination);
      expect(answer.status).toBe(400);
      expect(await messageOf(answer)).toContain('Advisory provided by Google');
      expect((await as(cookie, 'PATCH', '/api/links/my-link', bad)).status).toBe(400);
    });
  });

  describe('admin command', () => {
    it('blocks a link at once, and can undo it', async () => {
      await create(safe, 'my-link');
      expect(await open('my-link')).toBe(302);
      await admin.run(['block-link', 'my-link']);
      expect(await open('my-link')).toBe(410);
      // Running it again also works.
      await admin.run(['block-link', 'my-link']);
      await admin.run(['unblock-link', 'my-link']);
      expect(await open('my-link')).toBe(302);
    });

    it('explains mistakes', async () => {
      await expect(admin.run(['block-link', 'nothing'])).rejects.toThrow(/does not exist/);
      await expect(admin.run(['block-domain', 'com'])).rejects.toThrow(/not a domain/);
      await expect(admin.run([])).rejects.toThrow(/block-link <code>/);
    });

    it('says so when the cache was not updated', async () => {
      await create(safe, 'my-link');
      const broken = { sync: () => Promise.resolve(false) } as unknown as LinkSync;
      const links = new LinksService(
        api.app.get(DatabaseService),
        api.app.get(APP_CONFIG),
        api.app.get(LinkCache),
        broken,
        () => '',
      );
      const command = new AdminService(api.app.get(DatabaseService), links).run([
        'block-link',
        'my-link',
      ]);
      await expect(command).rejects.toThrow(/may still see the old state/);
    });
  });

  describe('account deletion', () => {
    it('needs the right password', async () => {
      const answer = await as(cookie, 'DELETE', '/api/me', { password: 'wrong' });
      expect(answer.status).toBe(403);
      expect((await as(cookie, 'GET', '/api/me')).status).toBe(200);
    });

    it('removes the private data and closes the links', async () => {
      const paul = await api.register('paul@example.com');
      await as(paul, 'POST', '/api/links', { destination: safe, customName: 'link-of-paul' });
      await create(safe, 'my-link');
      expect(await open('my-link')).toBe(302);

      expect((await as(cookie, 'DELETE', '/api/me', { password })).status).toBe(204);
      expect((await as(cookie, 'GET', '/api/me')).status).toBe(401);
      expect(await open('my-link')).toBe(410);
      expect(await open('link-of-paul')).toBe(302);

      const { rows } = await api.database.query(
        `SELECT email, password_hash, deleted_at IS NOT NULL AS deleted,
                (SELECT count(*)::int FROM sessions WHERE user_id = users.id) AS sessions
         FROM users ORDER BY id LIMIT 1`,
      );
      expect(rows).toEqual([{ email: null, password_hash: null, deleted: true, sessions: 0 }]);
    });

    it('closes blocked links for ever, so unblocking cannot open them', async () => {
      await create(safe, 'my-link');
      await admin.run(['block-link', 'my-link']);
      await as(cookie, 'DELETE', '/api/me', { password });
      await expect(admin.run(['unblock-link', 'my-link'])).rejects.toThrow(/deleted the account/);
      expect(await open('my-link')).toBe(410);
      await api.redis.flushall();
      expect(await open('my-link')).toBe(410);
    });

    it('still lets the admin remove an old copy from the cache', async () => {
      await create(safe, 'my-link');
      const old = (await api.redis.get(keyOf('my-link'))) ?? '';
      await as(cookie, 'DELETE', '/api/me', { password });
      await api.redis.set(keyOf('my-link'), old);
      expect(await open('my-link')).toBe(302);
      await admin.run(['block-link', 'my-link']);
      expect(await open('my-link')).toBe(410);
      await expect(admin.run(['unblock-link', 'my-link'])).rejects.toThrow(/deleted the account/);
    });

    it('lets the same email register again, without the old links', async () => {
      await create(safe, 'my-link');
      await as(cookie, 'DELETE', '/api/me', { password });
      const again = await api.register(maria.email);
      expect(await (await as(again, 'GET', '/api/links')).json()).toMatchObject({ links: [] });
      const taken = { destination: safe, customName: 'my-link' };
      expect((await as(again, 'POST', '/api/links', taken)).status).toBe(409);
    });
  });

  it('has no demo account', async () => {
    expect((await post('/api/auth/demo')).status).toBe(404);
  });

  it('keeps the email of the demo account free, and only that one', async () => {
    const register = (email: string) => post('/api/auth/register', { ...maria, email });
    for (const email of ['demo@demo.invalid', ' Demo@DEMO.Invalid ']) {
      const answer = await register(email);
      expect(answer.status, email).toBe(409);
      expect(await messageOf(answer)).toBe('This email is already registered');
    }
    expect((await register('other@demo.invalid')).status).toBe(201);
  });
});

describe('with invite codes and a demo account', () => {
  let api: TestApi;
  let nightly: NightlyService;
  let demo: string;
  const { post, from, as, open } = helpers(() => api);

  beforeAll(async () => {
    api = await start({
      INVITE_CODES: 'first-code, second-code',
      DEMO_SITES: 'example.com,www.example.org',
      CONTACT_EMAIL: 'help@example.com',
    });
    const database = api.app.get(DatabaseService);
    await new PartitionsService(database).update();
    nightly = new NightlyService(database, api.app.get(LinkSync), api.app.get(APP_CONFIG));
  });
  beforeEach(async () => {
    await api.clear();
    await nightly.resetDemo();
    demo = cookieOf(await post('/api/auth/demo'));
  });
  afterAll(() => api.stop());

  const create = (destination: string, customName?: string, ip?: string) =>
    as(demo, 'POST', '/api/links', { destination, ...(customName && { customName }) }, ip);

  it('registers only people with a code', async () => {
    const register = (inviteCode?: string) =>
      post('/api/auth/register', { ...maria, inviteCode }, from('203.0.113.5'));
    expect((await register()).status).toBe(403);
    expect((await register('wrong')).status).toBe(403);
    expect((await register(' second-code ')).status).toBe(201);
  });

  it('tells the web app what it needs, and no secrets', async () => {
    const settings = await (await api.send('GET', '/api/settings')).json();
    expect(settings).toEqual({
      inviteNeeded: true,
      demoSites: ['example.com', 'www.example.org'],
      googleCheck: false,
      contactEmail: 'help@example.com',
    });
  });

  it('starts the demo without a password', async () => {
    expect(await (await as(demo, 'GET', '/api/me')).json()).toMatchObject({ demo: true });
    const login = { email: 'demo@demo.invalid', password: 'none' };
    expect((await post('/api/auth/login', login)).status).toBe(401);
  });

  it('starts the demo even if someone tried to register its email first', async () => {
    await api.clear();
    const taken = { email: 'demo@demo.invalid', password };
    expect((await post('/api/auth/register', taken)).status).toBe(403);
    const invited = { ...taken, inviteCode: 'first-code' };
    expect((await post('/api/auth/register', invited)).status).toBe(409);

    await nightly.resetDemo();
    const answer = await post('/api/auth/demo');
    expect(answer.status).toBe(200);
    const user = await as(cookieOf(answer), 'GET', '/api/me');
    expect(await user.json()).toEqual({ email: 'demo@demo.invalid', demo: true });
  });

  it('links only to the allowed websites, also when editing', async () => {
    expect((await create('https://example.com/any/page', 'demo-mine')).status).toBe(201);
    const refused = [
      'https://evil.example/',
      'http://example.com/',
      'https://sub.example.com/',
      'https://example.com:8443/',
      'https://example.com.evil.example/',
    ];
    for (const destination of refused) {
      expect((await create(destination)).status, destination).toBe(400);
      const edit = await as(demo, 'PATCH', '/api/links/demo-mine', { destination });
      expect(edit.status, destination).toBe(400);
    }
  });

  it('keeps good names free, and demo names for the demo', async () => {
    expect((await create(safe, 'good-name')).status).toBe(400);
    const registration = { ...maria, inviteCode: 'first-code' };
    const cookie = cookieOf(await post('/api/auth/register', registration));
    const link = { destination: safe, customName: 'demo-mine' };
    expect((await as(cookie, 'POST', '/api/links', link)).status).toBe(400);
  });

  it('limits each visitor alone', async () => {
    expect(await countAllowed(22, () => create(safe))).toBe(20);
    expect((await create(safe, undefined, '203.0.113.2')).status).toBe(201);
    const sessions = await countAllowed(12, () =>
      post('/api/auth/demo', undefined, from('203.0.113.3')),
    );
    expect(sessions).toBe(10);
    const search = (ip: string) => as(demo, 'GET', '/api/links?search=x', undefined, ip);
    expect(await countAllowed(62, () => search('203.0.113.4'))).toBe(60);
    expect((await search('203.0.113.5')).status).toBe(200);
  });

  it('cannot be deleted', async () => {
    expect((await as(demo, 'DELETE', '/api/me', { password: 'none' })).status).toBe(403);
  });

  it('is clean again after the reset, which can run twice', async () => {
    await create(safe, 'demo-mine');
    await as(demo, 'PATCH', '/api/links/demo-example-1', {
      paused: true,
      destination: 'https://www.example.org/changed',
    });
    await as(demo, 'DELETE', '/api/links/demo-example-2');
    expect([await open('demo-mine'), await open('demo-example-2')]).toEqual([302, 410]);

    await Promise.all([nightly.resetDemo(), nightly.resetDemo()]);

    expect((await as(demo, 'GET', '/api/me')).status).toBe(401);
    expect([await open('demo-mine'), await open('demo-example-2')]).toEqual([410, 302]);
    expect(await api.redis.get(keyOf('demo-example-1'))).toContain('"https://example.com/"');

    const cookie = cookieOf(await post('/api/auth/demo'));
    const { links } = (await (await as(cookie, 'GET', '/api/links')).json()) as {
      links: { code: string }[];
    };
    expect(links.map((link) => link.code).sort()).toEqual(['demo-example-1', 'demo-example-2']);
    const stats = await (await as(cookie, 'GET', '/api/links/demo-example-1/stats')).json();
    expect(stats.total).toBeGreaterThan(1000);
    expect(stats.total).toBeLessThan(3000);
  });

  it('closes old links in the cache on the next try if Redis failed', async () => {
    await create(safe, 'demo-mine');
    const overwrite = vi.spyOn(api.app.get(LinkCache), 'overwrite').mockResolvedValue(false);
    await nightly.resetDemo();
    expect(await open('demo-mine')).toBe(302);
    overwrite.mockRestore();
    expect(await api.app.get(LinkSync).syncWaiting()).toBe(true);
    expect(await open('demo-mine')).toBe(410);
  });

  it('does not touch other accounts', async () => {
    const registration = { ...maria, inviteCode: 'first-code' };
    const cookie = cookieOf(await post('/api/auth/register', registration));
    await as(cookie, 'POST', '/api/links', { destination: safe, customName: 'my-link' });
    await nightly.resetDemo();
    expect((await as(cookie, 'GET', '/api/me')).status).toBe(200);
    expect(await open('my-link')).toBe(302);
  });
});
