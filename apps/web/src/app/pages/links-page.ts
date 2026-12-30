import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { Link, LinksService } from '../services/links.service';
import { SettingsService } from '../services/settings.service';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { Input } from '../ui/input';
import { Message } from '../ui/message';
import { StatusLabel, StatusTone } from '../ui/status-label';
import { Table } from '../ui/table';
import { CreateLinkForm } from './create-link-form';
import { DeleteAccount } from './delete-account';
import { EditLinkForm } from './edit-link-form';
import { SiteHeader } from './site-header';

@Component({
  selector: 'app-links-page',
  imports: [
    SiteHeader,
    Button,
    Card,
    CreateLinkForm,
    DatePipe,
    DeleteAccount,
    Dialog,
    EditLinkForm,
    Icon,
    Input,
    Message,
    RouterLink,
    StatusLabel,
    Table,
  ],
  templateUrl: './links-page.html',
  styleUrl: './links-page.css',
})
export class LinksPage {
  private readonly auth = inject(AuthService);
  protected readonly service = inject(LinksService);

  private readonly settings = inject(SettingsService);

  protected readonly user = this.auth.user;
  protected readonly demoSites = computed(() => this.settings.settings()?.demoSites.join(', '));
  protected readonly error = signal('');
  protected readonly copied = signal('');
  protected readonly editing = signal<Link | null>(null);
  protected readonly deleting = signal<Link | null>(null);

  protected readonly search = new FormControl('', { nonNullable: true });
  /** Read aloud by screen readers. */
  protected readonly news = computed(() => {
    if (this.copied()) return `Copied ${this.copied()}`;
    if (!this.service.search()) return '';
    const count = this.service.links().length;
    if (this.service.hasMore()) return `More than ${count} links found`;
    return count === 1 ? '1 link found' : `${count} links found`;
  });

  protected readonly statuses: Record<Link['status'], { text: string; tone: StatusTone }> = {
    active: { text: 'Active', tone: 'success' },
    paused: { text: 'Paused', tone: 'warning' },
    expired: { text: 'Expired', tone: 'neutral' },
    blocked: { text: 'Blocked', tone: 'danger' },
  };

  constructor() {
    void this.run(this.service.load());
    if (this.user()?.demo) void this.settings.load();
    // Waits until the typing stops, so that not every letter causes a request.
    this.search.valueChanges.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((text) => {
      this.copied.set('');
      void this.run(this.service.find(text.trim()));
    });
  }

  protected loadMore(): Promise<void> {
    return this.run(this.service.loadMore());
  }

  protected setPaused(link: Link, paused: boolean): Promise<void> {
    return this.run(this.service.change(link.code, { paused }));
  }

  protected async confirmDelete(link: Link): Promise<void> {
    await this.run(this.service.delete(link.code));
    this.deleting.set(null);
  }

  protected async copy(link: Link): Promise<void> {
    try {
      await navigator.clipboard.writeText(link.shortUrl);
      this.error.set('');
      this.copied.set(link.code);
    } catch {
      this.error.set('Copying did not work. Copy the link by hand.');
    }
  }

  /** "go.localhost:8080/", shown in front of the code. */
  protected hostOf(link: Link): string {
    return `${new URL(link.shortUrl).host}/`;
  }

  private async run(action: Promise<string | null>): Promise<void> {
    this.error.set('');
    this.error.set((await action) ?? '');
  }
}
