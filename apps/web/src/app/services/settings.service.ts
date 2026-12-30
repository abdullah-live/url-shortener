import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface Settings {
  inviteNeeded: boolean;
  /** The demo can link only to these. Empty: there is no demo. */
  demoSites: string[];
  googleCheck: boolean;
  contactEmail: string;
}

/** What the server allows. Without an answer, pages show nothing extra. */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly current = signal<Settings | null>(null);

  readonly settings = this.current.asReadonly();

  async load(): Promise<void> {
    if (this.current()) return;
    try {
      this.current.set(await firstValueFrom(this.http.get<Settings>('/api/settings')));
    } catch {
      // The next page tries again.
    }
  }
}
