import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StatusPage } from './status-page';

describe('StatusPage', () => {
  function open() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(StatusPage);
    const page = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    return { fixture, page, request: () => http.expectOne('/api/status') };
  }

  it('shows the state of each part', async () => {
    const { fixture, page, request } = open();
    request().flush({ api: 'up', database: 'up', redis: 'down' });
    await fixture.whenStable();

    const rows = [...page.querySelectorAll('li')].map((row) =>
      row.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual(['API Running', 'PostgreSQL Running', 'Redis Not running']);
  });

  it('shows an error, then recovers with "Check again"', async () => {
    const { fixture, page, request } = open();
    request().flush(null, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('The API does not answer');

    page.querySelector<HTMLButtonElement>('main button')?.click();
    request().flush({ api: 'up', database: 'up', redis: 'up' });
    await fixture.whenStable();
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.querySelectorAll('li').length).toBe(3);
  });
});
