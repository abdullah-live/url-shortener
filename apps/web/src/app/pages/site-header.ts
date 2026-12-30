import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { ThemeService } from '../services/theme.service';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { Message } from '../ui/message';

/** The logo, who is signed in, and the button for the light or dark theme. */
@Component({
  selector: 'app-site-header',
  imports: [Button, Icon, Message, RouterLink],
  template: `
    <header>
      <a routerLink="/">
        <img
          [src]="'/brand/logo-' + theme.theme() + '.svg'"
          alt="Shortline"
          width="154"
          height="32"
        />
      </a>
      @if (user(); as user) {
        <div>
          <span>{{ user.demo ? 'Demo account' : user.email }}</span>
          <button appButton variant="plain" type="button" (click)="signOut()">
            <app-icon name="log-out" />Sign out
          </button>
        </div>
      }
      <button
        appButton
        class="theme"
        variant="plain"
        type="button"
        [title]="'Switch to ' + theme.other() + ' theme'"
        [attr.aria-label]="'Switch to ' + theme.other() + ' theme'"
        (click)="theme.switch()"
      >
        <app-icon [name]="theme.other() === 'dark' ? 'moon' : 'sun'" />
      </button>
    </header>
    @if (error()) {
      <app-message tone="error">{{ error() }}</app-message>
    }
  `,
  styles: `
    :host {
      display: block;
      width: min(100% - 2 * var(--pad), var(--page-width));
      margin: 0 auto;
    }
    header,
    div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
    header {
      min-height: 84px;
      border-bottom: var(--line);
    }
    a,
    img {
      display: block;
    }
    div {
      min-width: 0;
      margin-left: auto;
    }
    .theme {
      min-width: 44px;
    }
    span {
      min-width: 0;
      color: var(--color-text-muted);
      font-size: var(--font-size-small);
      overflow-wrap: anywhere;
    }
    app-message {
      margin-top: var(--space-3);
    }
    @media (max-width: 640px) {
      header {
        flex-wrap: wrap;
        min-height: 70px;
        padding: 12px 0;
      }
      /* The account gets its own row below the logo and the theme button. */
      div {
        order: 1;
        width: 100%;
      }
    }
  `,
})
export class SiteHeader {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly theme = inject(ThemeService);
  protected readonly user = this.auth.user;
  protected readonly error = signal('');

  protected async signOut(): Promise<void> {
    this.error.set('');
    const error = await this.auth.logout();
    if (error) this.error.set(error);
    else await this.router.navigateByUrl('/login');
  }
}
