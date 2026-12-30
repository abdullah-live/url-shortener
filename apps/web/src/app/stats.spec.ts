import { lastDays } from './services/dates';
import { Link } from './services/links.service';
import { LinkStats } from './services/stats.service';
import { TestPage } from './testing/page';
import { scaleTop } from './ui/column-chart';

const link: Link = {
  code: 'my-link',
  shortUrl: 'http://go.localhost:8080/my-link',
  destination: 'https://example.com/',
  status: 'active',
  expiresAt: null,
  createdAt: '2027-01-01T00:00:00.000Z',
};
const stats = (change: Partial<LinkStats> = {}): LinkStats => ({
  from: '2027-01-09',
  to: '2027-01-10',
  total: 1234,
  days: [
    { day: '2027-01-09', clicks: 1 },
    { day: '2027-01-10', clicks: 1233 },
  ],
  countries: [
    { value: 'DE', clicks: 1000 },
    { value: 'unknown', clicks: 200 },
  ],
  devices: [{ value: 'mobile', clicks: 1234 }],
  referrers: [{ value: '', clicks: 1234 }],
  ...change,
});
const statsUrl = (days: number) => {
  const { from, to } = lastDays(days);
  return `/api/links/my-link/stats?from=${from}&to=${to}`;
};

async function open(answer: LinkStats) {
  const page = await TestPage.open('/links/my-link', { email: 'maria@example.com' });
  await page.answer('GET', '/api/links/my-link', link);
  await page.answer('GET', statsUrl(30), answer);
  return page;
}
const rows = (page: TestPage) =>
  [...page.root.querySelectorAll('li')].map((row) => row.textContent?.replace(/\s+/g, ' ').trim());

describe('statistics page', () => {
  it('shows the clicks in words', async () => {
    const page = await open(stats());
    expect(page.text).toContain('1,234');
    // 34 clicks belong to countries outside the top 10.
    expect(rows(page)).toEqual([
      'Germany1,000',
      'Unknown200',
      'Other34',
      'Phone1,234',
      'Direct or unknown1,234',
    ]);
    const table = page.root.querySelector('[aria-label="Clicks per day"] tbody');
    expect(table?.textContent?.replace(/\s+/g, ' ')).toContain('10 Jan 20271,233');
    expect(page.root.querySelector('[aria-label^="QR code for http://go."]')).not.toBeNull();
    expect(page.text).toContain('created by MaxMind');
  });

  it('reads the chart with the arrow keys', async () => {
    const page = await open(stats());
    const chart = page.root.querySelector('[aria-label^="Clicks per day. Use"]');
    const press = async (key: string) => {
      chart?.dispatchEvent(new KeyboardEvent('keydown', { key }));
      await page.settle();
    };
    await press('ArrowLeft');
    expect(page.text).toContain('1,233 clicks on Sun, 10 Jan 2027');
    await press('ArrowLeft');
    await press('ArrowLeft');
    expect(page.text).toContain('1 click on Sat, 9 Jan 2027');
  });

  it('changes the time range and ignores late answers', async () => {
    const page = await open(stats());
    await page.press('90 days');
    const chart = page.root.querySelector('[aria-label^="Clicks per day. Use"]');
    chart?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    const slow = page.http.expectOne(statsUrl(90));
    await page.press('7 days');
    await page.answer('GET', statsUrl(7), stats({ total: 777 }));
    slow.flush(stats({ total: 999 }));
    await page.settle();
    expect(page.text).toContain('777');
    expect(page.text).not.toContain('999');
    expect(page.text).toContain('Point at a day');
  });

  it('explains when there are no clicks', async () => {
    const page = await open(
      stats({ total: 0, days: [], countries: [], devices: [], referrers: [] }),
    );
    expect(page.text).toContain('No clicks in this time');
  });

  it('shows the error for an unknown link', async () => {
    const page = await TestPage.open('/links/my-link', { email: 'maria@example.com' });
    page.http.expectOne(statsUrl(30));
    await page.answer('GET', '/api/links/my-link', { message: 'This link does not exist' }, 404);
    expect(page.error).toBe('This link does not exist');
  });
});

describe('scaleTop', () => {
  it.each([
    [0, 2],
    [1, 2],
    [3, 4],
    [9, 10],
    [10, 10],
    [11, 20],
    [21, 40],
    [1233, 2000],
  ])('%i -> %i', (highest, top) => {
    expect(scaleTop(highest)).toBe(top);
  });
});
