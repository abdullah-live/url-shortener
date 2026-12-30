import { TestBed } from '@angular/core/testing';
import { toLocalValue, toUtc } from './services/dates';
import { Link, LinksService } from './services/links.service';
import { TestPage } from './testing/page';

const link = (code: string, change: Partial<Link> = {}): Link => ({
  code,
  shortUrl: `http://go.localhost:8080/${code}`,
  destination: 'https://example.com/',
  status: 'active',
  expiresAt: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  ...change,
});

async function open(links: Link[], nextCursor: string | null = null) {
  const page = await TestPage.open('/', { email: 'maria@example.com' });
  await page.answer('GET', '/api/links', { links, nextCursor });
  return page;
}

const codes = (page: TestPage) =>
  [...page.root.querySelectorAll('tbody td:first-child a')].map((element) => element.textContent);

describe('links page', () => {
  beforeAll(() => {
    // The test browser cannot open real dialogs.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  it('says when there are no links', async () => {
    expect((await open([])).text).toContain('You have no links yet');
  });

  it('creates a link and shows it first', async () => {
    const page = await open([link('older-one')]);
    page.fill('Destination', 'https://example.org');
    page.fill('Custom name (optional)', 'My-Link');
    page.fill('Expires (optional)', '2030-05-01T18:00');
    await page.press('Create link');
    const sent = await page.answer('POST', '/api/links', link('my-link'), 201);
    expect(sent).toEqual({
      destination: 'https://example.org',
      customName: 'my-link',
      expiresAt: new Date(2030, 4, 1, 18).toISOString(),
    });
    expect(codes(page)).toEqual(['my-link', 'older-one']);
    expect(page.field('Destination').value).toBe('');
  });

  it('keeps the form when the name is taken', async () => {
    const page = await open([]);
    page.fill('Destination', 'https://example.org');
    page.fill('Custom name (optional)', 'taken-name');
    await page.press('Create link');
    await page.answer('POST', '/api/links', { message: 'This name is already taken' }, 409);
    expect(page.error).toBe('This name is already taken');
    expect(page.field('Destination').value).toBe('https://example.org');
  });

  it('names Google and links to its advisory', async () => {
    const page = await open([]);
    page.fill('Destination', 'https://example.org');
    await page.press('Create link');
    const message = 'This website may be dangerous. Advisory provided by Google.';
    await page.answer('POST', '/api/links', { message }, 400);
    expect(page.error).toContain('Safe Browsing Advisory');
  });

  it('sends only what changed when editing an expired link', async () => {
    const page = await open([
      link('old-link', { status: 'expired', expiresAt: '2020-01-01T10:00:30.000Z' }),
    ]);
    await page.press('Edit old-link');
    page.fill('Destination', 'https://example.org/');
    await page.press('Save');
    const answer = link('old-link', { destination: 'https://example.org/' });
    const sent = await page.answer('PATCH', '/api/links/old-link', answer);
    expect(sent).toEqual({ destination: 'https://example.org/' });
    expect(page.text).toContain('https://example.org/');
    expect(page.root.querySelector('dialog')).toBeNull();
  });

  it('removes the expiry date', async () => {
    const page = await open([link('my-link', { expiresAt: '2030-01-01T10:00:00.000Z' })]);
    await page.press('Edit my-link');
    page.fill('Expires (optional)', '');
    await page.press('Save');
    const sent = await page.answer('PATCH', '/api/links/my-link', link('my-link'));
    expect(sent).toEqual({ expiresAt: null });
  });

  it('deletes only after asking', async () => {
    const page = await open([link('my-link'), link('other-link')]);
    await page.press('Delete my-link');
    await page.press('Cancel');
    page.http.expectNone('/api/links/my-link');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Delete my-link');

    await page.press('Delete my-link');
    await page.press('Delete link');
    await page.answer('DELETE', '/api/links/my-link', null, 204);
    expect(codes(page)).toEqual(['other-link']);
  });

  it('loads more links', async () => {
    const page = await open([link('newer')], 'newer');
    await page.press('Show more');
    await page.answer('GET', '/api/links?cursor=newer', {
      links: [link('older')],
      nextCursor: null,
    });
    expect(codes(page)).toEqual(['newer', 'older']);
    expect(page.text).not.toContain('Show more');
  });

  it('searches after the typing stops, and says when nothing matches', async () => {
    const page = await open([link('summer'), link('winter')]);
    const type = async (text: string) => {
      page.fill('Search by name or destination', text);
      await new Promise((resolve) => setTimeout(resolve, 350));
    };
    page.fill('Search by name or destination', 'su');
    await type(' summer ');
    await page.answer('GET', '/api/links?search=summer', {
      links: [link('summer')],
      nextCursor: 'summer',
    });
    expect(codes(page)).toEqual(['summer']);

    await page.press('Show more');
    await page.answer('GET', '/api/links?search=summer&cursor=summer', {
      links: [link('summer-2')],
      nextCursor: null,
    });
    expect(codes(page)).toEqual(['summer', 'summer-2']);

    await type('nothing');
    await page.answer('GET', '/api/links?search=nothing', { links: [], nextCursor: null });
    expect(page.text).toContain('No links match “nothing”.');

    await type('');
    await page.answer('GET', '/api/links', { links: [link('winter')], nextCursor: null });
    expect(codes(page)).toEqual(['winter']);
  });

  it('ignores the answer to an older search', async () => {
    const page = await open([link('summer')]);
    const service = TestBed.inject(LinksService);
    void service.find('old');
    void service.find('new');
    await page.answer('GET', '/api/links?search=new', { links: [link('new-1')], nextCursor: null });
    await page.answer('GET', '/api/links?search=old', { links: [link('old-1')], nextCursor: null });
    expect(codes(page)).toEqual(['new-1']);
  });

  it('pauses and resumes a link', async () => {
    const page = await open([link('my-link'), link('ended', { status: 'expired' })]);
    await page.press('Pause my-link');
    const paused = link('my-link', { status: 'paused' });
    expect(await page.answer('PATCH', '/api/links/my-link', paused)).toEqual({ paused: true });
    expect(page.text).toContain('Paused');

    await page.press('Resume my-link');
    const sent = await page.answer('PATCH', '/api/links/my-link', link('my-link'));
    expect(sent).toEqual({ paused: false });
    expect(page.text).not.toContain('Paused');
    await expect(page.press('Pause ended')).rejects.toThrow('No button');
  });

  it('goes to the login page when the session has ended', async () => {
    const page = await TestPage.open('/', { email: 'maria@example.com' });
    await page.answer('GET', '/api/links', { message: 'Sign in first' }, 401);
    await vi.waitFor(() => expect(page.url).toBe('/login'));
  });
});

describe('dates', () => {
  it('gives back the same local time', () => {
    expect(toLocalValue(toUtc('2030-05-01T18:05'))).toBe('2030-05-01T18:05');
  });
});
