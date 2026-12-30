import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Click } from '../clicks/click.js';
import { ClickStore } from '../clicks/click-store.js';
import { DAY_MS, dayOf } from '../clicks/partitions.js';
import { PartitionsService } from '../clicks/partitions.service.js';
import { TestApi } from '../testing/test-api.js';
import { WorkerModule } from '../worker.module.js';

const now = Date.now();
const today = dayOf(now);
const daysAgo = (days: number) => dayOf(now - days * DAY_MS);

let api: TestApi;
let worker: TestingModule;
let maria: string;

const click = (change: Partial<Click> = {}): Click => ({
  id: randomUUID(),
  at: now,
  link: 1,
  country: 'DE',
  device: 'mobile',
  referrer: '',
  ...change,
});
const save = (...clicks: Click[]) => worker.get(ClickStore).save(clicks);
const stats = (query = '', cookie = maria) =>
  api.send('GET', `/api/links/my-link/stats${query}`, undefined, { cookie });

beforeAll(async () => {
  api = await TestApi.start();
  worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
  worker.useLogger(false);
  await worker.get(PartitionsService).update();
});
beforeEach(async () => {
  await api.clear();
  maria = await api.register('maria@example.com');
  const link = { destination: 'https://example.com/', customName: 'my-link' };
  await api.send('POST', '/api/links', link, { cookie: maria });
});
afterAll(async () => {
  await worker.close();
  await api.stop();
});

describe('link statistics', () => {
  it('shows every day and the most frequent values', async () => {
    await save(
      click(),
      click({ country: 'FR', referrer: 'google.com' }),
      click({ at: now - 2 * DAY_MS, device: 'desktop' }),
      // Outside the range, and of another link.
      click({ at: now - 5 * DAY_MS }),
      click({ link: 2 }),
    );
    const response = await stats(`?from=${daysAgo(2)}&to=${today}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      from: daysAgo(2),
      to: today,
      total: 3,
      days: [
        { day: daysAgo(2), clicks: 1 },
        { day: daysAgo(1), clicks: 0 },
        { day: today, clicks: 2 },
      ],
      countries: [
        { value: 'DE', clicks: 2 },
        { value: 'FR', clicks: 1 },
      ],
      devices: [
        { value: 'mobile', clicks: 2 },
        { value: 'desktop', clicks: 1 },
      ],
      referrers: [
        { value: '', clicks: 2 },
        { value: 'google.com', clicks: 1 },
      ],
    });
  });

  it('shows only the top 10, added up over all days', async () => {
    const clicks = Array.from({ length: 12 }, (_, i) =>
      Array.from({ length: i + 1 }, (_, n) =>
        click({ referrer: `site${i}.com`, at: now - (n % 3) * DAY_MS }),
      ),
    ).flat();
    await save(...clicks);
    const { total, referrers } = await (await stats()).json();
    expect(total).toBe(78);
    expect(referrers).toHaveLength(10);
    expect(referrers[0]).toEqual({ value: 'site11.com', clicks: 12 });
    expect(referrers.at(-1)).toEqual({ value: 'site2.com', clicks: 3 });
  });

  it('is empty for a new link', async () => {
    const { total, days, countries } = await (await stats()).json();
    expect([total, days.length, countries]).toEqual([0, 30, []]);
  });

  it('is private', async () => {
    const paul = await api.register('paul@example.com');
    expect((await stats('', paul)).status).toBe(404);
    expect((await stats('', '')).status).toBe(401);
    await api.send('DELETE', '/api/links/my-link', undefined, { cookie: maria });
    expect((await stats()).status).toBe(404);
  });

  it('explains a wrong range', async () => {
    const response = await stats('?from=2027-01-02&to=2027-01-01');
    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe('The first day must be before the last day');
  });
});
