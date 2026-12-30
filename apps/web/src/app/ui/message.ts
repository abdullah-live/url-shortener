import { Component, input } from '@angular/core';
import { Icon } from './icon';

export type MessageTone = 'info' | 'error';

/** Errors are read out at once by screen readers. Other messages wait their turn. */
@Component({
  selector: 'app-message',
  imports: [Icon],
  template: `
    <app-icon [name]="tone() === 'error' ? 'circle-alert' : 'info'" />
    <div><ng-content /></div>
  `,
  host: {
    '[attr.role]': "tone() === 'error' ? 'alert' : 'status'",
    '[attr.data-tone]': 'tone()',
  },
  styles: `
    :host {
      display: flex;
      gap: 10px;
      padding: 12px 16px;
      border-radius: 10px;
      background: var(--color-info-soft);
      color: var(--color-info);
      font-size: var(--font-size-small);
      line-height: 1.45;
    }
    div {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    :host([data-tone='error']) {
      background: var(--color-danger-soft);
      color: var(--color-danger);
    }
  `,
})
export class Message {
  readonly tone = input<MessageTone>('info');
}
