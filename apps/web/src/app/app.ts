import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  template: `
    <router-outlet />
    <footer><a routerLink="/privacy">Privacy</a></footer>
  `,
  styles: `
    footer {
      width: min(100% - 2 * var(--pad), var(--page-width));
      margin: 2.5rem auto 0;
      padding: 1.25rem 0 2rem;
      border-top: var(--line);
      font-size: var(--font-size-small);
    }
  `,
})
export class App {}
