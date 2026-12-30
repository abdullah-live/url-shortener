import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { PrivacyPage } from './pages/privacy-page';
import { TestPage } from './testing/page';

const maria = { email: 'maria@example.com' };
const settings = {
  inviteNeeded: true,
  demoSites: ['example.com', 'example.org'],
  googleCheck: true,
  contactEmail: 'help@example.com',
};
const noLinks = { links: [], nextCursor: null };

describe('sign-in', () => {
  it('sends visitors to the login page', async () => {
    const page = await TestPage.open('/', null);
    expect(page.url).toBe('/login');
  });

  it('sends signed-in users away from the login page', async () => {
    const page = await TestPage.open('/login', maria);
    expect(page.url).toBe('/');
    expect(page.text).toContain(maria.email);
  });

  it('shows the server error, then signs in', async () => {
    const page = await TestPage.open('/login', null);
    page.fill('Email', maria.email);
    page.fill('Password', 'wrong');
    await page.press('Sign in');
    await page.answer('POST', '/api/auth/login', { message: 'Email or password is wrong' }, 401);
    expect(page.error).toBe('Email or password is wrong');

    page.fill('Password', 'right');
    await page.press('Sign in');
    const sent = await page.answer('POST', '/api/auth/login', maria);
    expect(sent).toEqual({ email: maria.email, password: 'right' });
    await vi.waitFor(() => expect(page.url).toBe('/'));
  });

  it('explains a short password without asking the server', async () => {
    const page = await TestPage.open('/register', null);
    page.fill('Email', maria.email);
    page.fill('Password', 'short');
    await page.press('Create account');
    expect(page.text).toContain('Use 12 to 128 characters');
    page.http.expectNone('/api/auth/register');
  });

  it('stays signed in when signing out fails', async () => {
    const page = await TestPage.open('/', maria);
    await page.answer('GET', '/api/links', noLinks);
    await page.press('Sign out');
    await page.answer('POST', '/api/auth/logout', null, 500);
    expect(page.url).toBe('/');
    expect(page.error).toContain('did not work');

    await page.press('Sign out');
    await page.answer('POST', '/api/auth/logout', null);
    await vi.waitFor(() => expect(page.url).toBe('/login'));
  });

  it('asks for an invite code only when one is needed', async () => {
    const page = await TestPage.open('/register', null);
    expect(page.text).not.toContain('Invite code');
    await page.answer('GET', '/api/settings', settings);
    page.fill('Email', maria.email);
    page.fill('Password', 'green lamp river seven');
    page.fill('Invite code', 'my-code');
    await page.press('Create account');
    const sent = await page.answer('POST', '/api/auth/register', maria, 201);
    expect(sent).toMatchObject({ email: maria.email, inviteCode: 'my-code' });
  });

  it('starts the demo with one click and explains it', async () => {
    const page = await TestPage.open('/login', null);
    await page.answer('GET', '/api/settings', settings);
    await page.press('Try the demo');
    await page.answer('POST', '/api/auth/demo', { email: 'demo@demo.invalid', demo: true });
    await vi.waitFor(() => expect(page.url).toBe('/'));
    await page.settle();
    expect(page.text).toContain('You share this demo with other visitors');
    expect(page.text).toContain('statistics of the example links are invented');
    expect(page.text).toContain('example.com, example.org');
    expect(page.text).not.toContain('Delete my account');
  });

  it('deletes the account only with the right password', async () => {
    const page = await TestPage.open('/', maria);
    await page.answer('GET', '/api/links', noLinks);
    await page.press('Delete my account');
    await page.press('Delete account');
    expect(page.text).toContain('Enter your password');
    page.http.expectNone('/api/me');

    page.fill('Your password', 'wrong');
    await page.press('Delete account');
    await page.answer('DELETE', '/api/me', { message: 'The password is wrong' }, 403);
    expect(page.error).toBe('The password is wrong');

    page.fill('Your password', 'right');
    await page.press('Delete account');
    expect(await page.answer('DELETE', '/api/me', null)).toEqual({ password: 'right' });
    await vi.waitFor(() => expect(page.url).toBe('/login'));
  });

  it('shows the privacy page to everyone, with the contact address', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(PrivacyPage);
    TestBed.inject(HttpTestingController).expectOne('/api/settings').flush(settings);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Google Safe Browsing');
    expect(text).toContain('help@example.com');
  });
});
