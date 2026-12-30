import { Component, booleanAttribute, input } from '@angular/core';

/** With `flush`, the content reaches the border, for example a table. */
@Component({
  selector: 'app-card',
  template: '<ng-content />',
  host: { '[class.flush]': 'flush()' },
  styles: `
    :host {
      display: block;
      padding: var(--pad);
      border: var(--line);
      border-radius: var(--radius-large);
      background: var(--color-surface);
      box-shadow: var(--shadow-card);
    }
    :host(.flush) {
      padding: 0;
      overflow: hidden;
    }
  `,
})
export class Card {
  readonly flush = input(false, { transform: booleanAttribute });
}
