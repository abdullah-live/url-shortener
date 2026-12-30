import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from './error-message';

export interface Link {
  code: string;
  shortUrl: string;
  destination: string;
  status: 'active' | 'paused' | 'expired' | 'blocked';
  expiresAt: string | null;
  createdAt: string;
}

export interface NewLink {
  destination: string;
  customName?: string;
  expiresAt?: string;
}

export interface LinkChange {
  destination?: string;
  expiresAt?: string | null;
  paused?: boolean;
}

interface LinkPage {
  links: Link[];
  nextCursor: string | null;
}

/** Each action returns an error message, or null when it worked. */
@Injectable({ providedIn: 'root' })
export class LinksService {
  private readonly http = inject(HttpClient);
  private readonly list = signal<Link[]>([]);
  private readonly nextCursor = signal<string | null>(null);

  private readonly shownSearch = signal('');
  private searches = 0;

  readonly links = this.list.asReadonly();
  /** The search that the shown links belong to. */
  readonly search = this.shownSearch.asReadonly();
  readonly loaded = signal(false);
  readonly hasMore = computed(() => this.nextCursor() !== null);

  /** Loads the first page and forgets what was shown before. */
  load(): Promise<string | null> {
    this.list.set([]);
    this.nextCursor.set(null);
    this.shownSearch.set('');
    this.loaded.set(false);
    return this.find('');
  }

  /** Shows only the links that contain this text. The old links stay until the answer arrives. */
  find(search: string): Promise<string | null> {
    const number = ++this.searches;
    return this.attempt(async () => {
      const page = await this.getPage(search);
      // The answer to an older search can arrive last.
      if (number !== this.searches) return;
      this.list.set(page.links);
      this.nextCursor.set(page.nextCursor);
      this.shownSearch.set(search);
      this.loaded.set(true);
    });
  }

  loadMore(): Promise<string | null> {
    return this.attempt(async () => {
      const cursor = this.nextCursor();
      if (cursor === null) return;
      const search = this.search();
      const page = await this.getPage(search, cursor);
      // In the meantime, another search or a second click has changed the list.
      if (search !== this.search() || cursor !== this.nextCursor()) return;
      this.list.update((links) => [...links, ...page.links]);
      this.nextCursor.set(page.nextCursor);
    });
  }

  create(link: NewLink): Promise<string | null> {
    return this.attempt(async () => {
      const created = await firstValueFrom(this.http.post<Link>('/api/links', link));
      this.list.update((links) => [created, ...links]);
    });
  }

  change(code: string, change: LinkChange): Promise<string | null> {
    return this.attempt(async () => {
      const changed = await firstValueFrom(this.http.patch<Link>(`/api/links/${code}`, change));
      this.list.update((links) => links.map((link) => (link.code === code ? changed : link)));
    });
  }

  delete(code: string): Promise<string | null> {
    return this.attempt(async () => {
      await firstValueFrom(this.http.delete<void>(`/api/links/${code}`));
      this.list.update((links) => links.filter((link) => link.code !== code));
    });
  }

  private getPage(search: string, cursor?: string): Promise<LinkPage> {
    const params = { ...(search && { search }), ...(cursor && { cursor }) };
    return firstValueFrom(this.http.get<LinkPage>('/api/links', { params }));
  }

  private async attempt(action: () => Promise<void>): Promise<string | null> {
    try {
      await action();
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }
}
