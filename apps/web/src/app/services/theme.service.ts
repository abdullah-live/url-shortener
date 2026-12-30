import { computed, Injectable, signal } from '@angular/core';

type Theme = 'light' | 'dark';

/** Follows the system, until the visitor chooses the other theme. The colours are in tokens.css. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly systemDark = matchMedia('(prefers-color-scheme: dark)');
  private readonly system = signal<Theme>(this.systemDark.matches ? 'dark' : 'light');
  /** The script in index.html has already read the saved choice. */
  private readonly chosen = signal(toTheme(document.documentElement.style.colorScheme));

  readonly theme = computed(() => this.chosen() ?? this.system());
  readonly other = computed<Theme>(() => (this.theme() === 'dark' ? 'light' : 'dark'));

  constructor() {
    this.systemDark.addEventListener('change', ({ matches }) =>
      this.system.set(matches ? 'dark' : 'light'),
    );
  }

  /** Going back to the theme of the system also forgets the choice, so the app follows it again. */
  switch(): void {
    const next = this.other();
    const choice = next === this.system() ? undefined : next;
    this.chosen.set(choice);
    document.documentElement.style.colorScheme = choice ?? '';
    try {
      if (choice) localStorage.setItem('theme', choice);
      else localStorage.removeItem('theme');
    } catch {
      // The browser blocks storage: the choice lasts until the page is closed.
    }
  }
}

function toTheme(value: string): Theme | undefined {
  return value === 'light' || value === 'dark' ? value : undefined;
}
