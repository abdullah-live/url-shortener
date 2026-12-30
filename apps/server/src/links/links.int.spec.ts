import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestApi } from '../testing/test-api.js';
import { randomCode } from './codes.js';
import { CODE_GENERATOR } from './links.service.js';

const destination = 'https://example.com/page?q=1#part';

let api: TestApi;
let maria: string;
let codes: string[] = [];

beforeAll(async () => {
  // Tests can prepare codes to force a collision. Otherwise the codes are random as usual.
  const generator = () => codes.shift() ?? randomCode();
  api = await TestApi.start((builder) =>
    builder.overrideProvider(CODE_GENERATOR).useValue(generator),
  );
});
beforeEach(async () => {
  codes = [];
  await api.clear();
  maria = await api.register('maria@example.com');
});
afterAll(() => api.stop());

const as = (cookie: string, method: string, path: string, body?: unknown) =>
  api.send(method, `/api/links${path}`, body, { cookie });
const create = (body: object = {}, cookie = maria) =>
  as(cookie, 'POST', '', { destination, ...body });
const codeOf = async (response: Response) => ((await response.json()) as { code: string }).code;
const open = (code: string, method = 'GET') => api.send(method, `/r/${code}`);

describe('create', () => {
  it('gives a random code that redirects', async () => {
    const response = await create();
    expect(response.status).toBe(201);
    const link = await response.json();
    expect(link).toMatchObject({ destination, status: 'active', expiresAt: null });
    expect(link.shortUrl).toBe(`${process.env.SHORT_ORIGIN}/${link.code}`);

    const click = await open(link.code);
    expect(click.status).toBe(302);
    expect(click.headers.get('location')).toBe(destination);
    expect(click.headers.get('cache-control')).toBe('no-store');
  });

  it('tries a new code when the first one is taken', async () => {
    codes = ['AAAAAAA', 'AAAAAAA', 'BBBBBBB'];
    expect(await codeOf(await create())).toBe('AAAAAAA');
    expect(await codeOf(await create())).toBe('BBBBBBB');
  });

  it('gives up after 5 taken codes', async () => {
    codes = Array(6).fill('AAAAAAA');
    await create();
    expect((await create()).status).toBe(503);
    expect(api.logs.join()).toContain('No free code after 5 attempts');
  });

  it('gives a custom name to only one of two simultaneous requests', async () => {
    const paul = await api.register('paul@example.com');
    const body = { customName: 'my-link' };
    const responses = await Promise.all([create(body), create(body, paul)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  });

  it('explains what is wrong', async () => {
    const response = await create({ destination: 'javascript:alert(1)' });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain('Only addresses that start with');
  });

  it('needs a signed-in user', async () => {
    expect((await create({}, '')).status).toBe(401);
  });
});

describe('list', () => {
  it('shows my links in pages, newest first, without deleted ones', async () => {
    const paul = await api.register('paul@example.com');
    for (const name of ['link-1', 'link-2', 'link-3', 'link-4']) await create({ customName: name });
    await create({ customName: 'link-of-paul' }, paul);
    await as(maria, 'DELETE', '/link-3');

    const first = await (await as(maria, 'GET', '?limit=2')).json();
    expect(first.links.map((link: { code: string }) => link.code)).toEqual(['link-4', 'link-2']);
    // The next page still works if its cursor link is deleted in the meantime.
    await as(maria, 'DELETE', '/link-2');
    const second = await (await as(maria, 'GET', `?limit=2&cursor=${first.nextCursor}`)).json();
    expect(second.links.map((link: { code: string }) => link.code)).toEqual(['link-1']);
    expect(second.nextCursor).toBeNull();
  });

  it('finds my links by a part of the name or destination', async () => {
    const paul = await api.register('paul@example.com');
    await create({ customName: 'summer-sale', destination: 'https://example.com/100%25_off' });
    await create({ customName: 'winter', destination: 'https://shop.example.com/Summer' });
    await create({ customName: 'other', destination: 'https://example.com/100-off' });
    await create({ customName: 'summer-of-paul' }, paul);
    const find = async (search: string, more = '') => {
      const query = `?search=${encodeURIComponent(search)}${more}`;
      const page = await (await as(maria, 'GET', query)).json();
      return { ...page, codes: page.links.map((link: { code: string }) => link.code) };
    };

    expect((await find(' SUMMER ')).codes).toEqual(['winter', 'summer-sale']);
    expect((await find(`${process.env.SHORT_ORIGIN}/winter`)).codes).toEqual(['winter']);
    expect((await find('nothing-like-this')).codes).toEqual([]);
    expect((await as(maria, 'GET', '?search=%00')).status).toBe(400);
    expect((await find('a'.repeat(100))).codes).toEqual([]);
    expect((await as(maria, 'GET', `?search=${'a'.repeat(101)}`)).status).toBe(400);
    expect((await find('')).codes).toHaveLength(3);
    // These characters have a special meaning in the database.
    expect((await find('%25_off')).codes).toEqual(['summer-sale']);
    expect((await find('%')).codes).toEqual(['summer-sale']);
    expect((await find('_')).codes).toEqual(['summer-sale']);
    expect((await find('\\')).codes).toEqual([]);

    const first = await find('summer', '&limit=1');
    expect(first.codes).toEqual(['winter']);
    const second = await find('summer', `&limit=1&cursor=${first.nextCursor}`);
    expect(second.codes).toEqual(['summer-sale']);
    expect(second.nextCursor).toBeNull();
  });
});

describe('edit', () => {
  it('changes only the given fields', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const code = await codeOf(await create({ expiresAt }));

    const moved = await as(maria, 'PATCH', `/${code}`, { destination: 'https://example.org/' });
    expect(await moved.json()).toMatchObject({ destination: 'https://example.org/', expiresAt });
    expect((await open(code)).headers.get('location')).toBe('https://example.org/');

    const endless = await as(maria, 'PATCH', `/${code}`, { expiresAt: null });
    expect(await endless.json()).toMatchObject({
      destination: 'https://example.org/',
      expiresAt: null,
    });
  });
});

describe('links that stop working', () => {
  it('answers 410 after the expiry date, and works again with a new one', async () => {
    const expiresAt = new Date(Date.now() + 1000).toISOString();
    const code = await codeOf(await create({ expiresAt }));
    // The link is in the cache now, so this also proves that cached links expire on time.
    expect((await open(code)).status).toBe(302);
    await sleep(1100);
    expect((await open(code)).status).toBe(410);
    expect((await (await as(maria, 'GET', `/${code}`)).json()).status).toBe('expired');

    await as(maria, 'PATCH', `/${code}`, { expiresAt: null });
    expect((await open(code)).status).toBe(302);
  });

  it('answers 410 after deleting, and never gives the name away again', async () => {
    await create({ customName: 'my-link' });
    expect((await as(maria, 'DELETE', '/my-link')).status).toBe(204);
    expect((await open('my-link')).status).toBe(410);
    expect((await as(maria, 'GET', '/my-link')).status).toBe(404);
    expect((await as(maria, 'DELETE', '/my-link')).status).toBe(404);
    expect((await create({ customName: 'my-link' })).status).toBe(409);
  });

  it('can be paused and resumed at once, also when it is cached', async () => {
    const code = await codeOf(await create());
    const pause = (paused: boolean) => as(maria, 'PATCH', `/${code}`, { paused });
    expect((await open(code)).status).toBe(302);

    expect(await (await pause(true)).json()).toMatchObject({ status: 'paused', destination });
    const page = await open(code);
    expect(page.status).toBe(404);
    expect(await page.text()).toContain('<h1>This link is paused</h1>');
    // Without the cache, the answer comes from the database.
    await api.redis.flushall();
    expect((await open(code)).status).toBe(404);
    // Other changes do not switch it on.
    await as(maria, 'PATCH', `/${code}`, { expiresAt: null });
    expect((await open(code)).status).toBe(404);

    expect(await (await pause(false)).json()).toMatchObject({ status: 'active' });
    expect((await open(code)).status).toBe(302);
  });

  it('stay blocked when the owner pauses and resumes them', async () => {
    const code = await codeOf(await create());
    await api.database.query(`UPDATE links SET status = 'blocked'`);
    await as(maria, 'PATCH', `/${code}`, { paused: true });
    const resumed = await as(maria, 'PATCH', `/${code}`, { paused: false });
    expect((await resumed.json()).status).toBe('blocked');
    expect((await open(code)).status).toBe(410);
  });

  it('keeps a blocked link blocked after an edit', async () => {
    const code = await codeOf(await create());
    await api.database.query(`UPDATE links SET status = 'blocked'`);
    await as(maria, 'PATCH', `/${code}`, { destination: 'https://example.org/' });
    expect((await open(code)).status).toBe(410);
  });
});

describe('other people', () => {
  it('cannot see, change or delete my link', async () => {
    const code = await codeOf(await create());
    const paul = await api.register('paul@example.com');
    const change = { destination: 'https://evil.example/' };
    const answers = await Promise.all([
      as(paul, 'GET', `/${code}`),
      as(paul, 'PATCH', `/${code}`, change),
      as(paul, 'PATCH', `/${code}`, { paused: true }),
      as(paul, 'DELETE', `/${code}`),
      as(paul, 'GET', `?cursor=${code}`),
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 200]);
    expect(await answers[4]?.json()).toEqual({ links: [], nextCursor: null });
    expect((await open(code)).headers.get('location')).toBe(destination);
  });
});

describe('redirect', () => {
  it('answers HEAD like GET', async () => {
    const response = await open(await codeOf(await create()), 'HEAD');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(destination);
  });

  it('cares about capital letters', async () => {
    codes = ['AbCdEfG'];
    await create();
    expect((await open('AbCdEfG')).status).toBe(302);
    expect((await open('abcdefg')).status).toBe(404);
  });

  it.each(['', 'unknown1', 'a/b', 'abc', '%3Cscript%3E', 'x'.repeat(500)])(
    'shows the "not found" page for %j',
    async (path) => {
      const response = await open(path);
      expect(response.status).toBe(404);
      expect(await response.text()).toContain('<h1>Short link not found</h1>');
    },
  );

  it('answers 503 when the database fails', async () => {
    await api.database.query('ALTER TABLE links RENAME TO links_away');
    try {
      expect((await open('abc1234')).status).toBe(503);
      expect((await open('a')).status).toBe(404);
    } finally {
      await api.database.query('ALTER TABLE links_away RENAME TO links');
    }
  });
});
