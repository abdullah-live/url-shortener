import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { sessionInterceptor } from '../services/session.interceptor';

/** A page for tests. It finds elements by label and name, like a user, not by CSS class. */
export class TestPage {
  private constructor(
    private readonly harness: RouterTestingHarness,
    readonly http: HttpTestingController,
  ) {}

  /** Opens a page after the server has said who is signed in. */
  static async open(
    path: string,
    user: { email: string; demo?: boolean } | null,
  ): Promise<TestPage> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
        provideRouter(routes),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(path);
    const request = await vi.waitFor(() => http.expectOne('/api/me'));
    if (user) request.flush(user);
    else request.flush({ message: 'Sign in first' }, { status: 401, statusText: 'x' });
    await navigation;
    const page = new TestPage(harness, http);
    await page.settle();
    return page;
  }

  get root(): HTMLElement {
    return this.harness.fixture.nativeElement as HTMLElement;
  }

  get url(): string {
    return TestBed.inject(Router).url;
  }

  get text(): string {
    return (this.root.textContent ?? '').replace(/\s+/g, ' ');
  }

  get error(): string | undefined {
    return this.root.querySelector('[role="alert"]')?.textContent?.trim();
  }

  field(label: string): HTMLInputElement {
    // The last one, because a dialog comes after the page.
    const match = [...this.root.querySelectorAll('label')]
      .filter((element) => element.textContent === label)
      .at(-1);
    const input = this.root.querySelector<HTMLInputElement>(`#${match?.htmlFor}`);
    if (!input) throw new Error(`No field called "${label}"`);
    return input;
  }

  fill(label: string, value: string): void {
    const input = this.field(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async press(name: string): Promise<void> {
    const button = [...this.root.querySelectorAll('button')].find(
      (element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name,
    );
    if (!button) throw new Error(`No button called "${name}"`);
    button.focus();
    button.click();
    await this.settle();
  }

  /** Answers the one open request to this address, then lets the page update. */
  async answer(method: string, url: string, body: object | null, status = 200): Promise<unknown> {
    const request = this.http.expectOne({ method, url });
    request.flush(body, { status, statusText: 'x' });
    await this.settle();
    return request.request.body;
  }

  async settle(): Promise<void> {
    // Lets the app finish its waiting steps after an answer, then updates the page.
    await new Promise((resolve) => setTimeout(resolve));
    await this.harness.fixture.whenStable();
    this.harness.detectChanges();
  }
}
