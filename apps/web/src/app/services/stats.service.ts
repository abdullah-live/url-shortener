import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { lastDays } from './dates';
import { errorMessage } from './error-message';
import { Link } from './links.service';

export interface ValueCount {
  value: string;
  clicks: number;
}

export interface LinkStats {
  from: string;
  to: string;
  total: number;
  days: { day: string; clicks: number }[];
  countries: ValueCount[];
  devices: ValueCount[];
  referrers: ValueCount[];
}

/** One link and its clicks. Each page gets its own copy, see `providers` there. */
@Injectable()
export class StatsService {
  private readonly http = inject(HttpClient);
  private lastRequest = 0;

  readonly link = signal<Link | null>(null);
  readonly stats = signal<LinkStats | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');

  /** The old numbers stay visible until the new ones arrive. */
  async load(code: string, days: number): Promise<void> {
    const request = ++this.lastRequest;
    const path = `/api/links/${encodeURIComponent(code)}`;
    this.loading.set(true);
    this.error.set('');
    try {
      const [link, stats] = await Promise.all([
        this.link() ?? firstValueFrom(this.http.get<Link>(path)),
        firstValueFrom(this.http.get<LinkStats>(`${path}/stats`, { params: lastDays(days) })),
      ]);
      // The user may have chosen another range in the meantime. Only the last choice counts.
      if (request !== this.lastRequest) return;
      this.link.set(link);
      this.stats.set(stats);
    } catch (error) {
      if (request === this.lastRequest) this.error.set(errorMessage(error));
    } finally {
      if (request === this.lastRequest) this.loading.set(false);
    }
  }
}
