import { Component, input } from '@angular/core';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral';

@Component({
  selector: 'app-status-label',
  template: '<ng-content />',
  host: { '[attr.data-tone]': 'tone()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: var(--radius-round);
      background: var(--color-neutral-soft);
      color: var(--color-text-muted);
      font-size: 0.8125rem;
      font-weight: var(--font-weight-strong);
      white-space: nowrap;
    }
    :host::before {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
      content: '';
    }
    :host([data-tone='success']) {
      background: var(--color-success-soft);
      color: var(--color-success);
    }
    :host([data-tone='warning']) {
      background: var(--color-warning-soft);
      color: var(--color-warning);
    }
    :host([data-tone='danger']) {
      background: var(--color-danger-soft);
      color: var(--color-danger);
    }
  `,
})
export class StatusLabel {
  readonly tone = input<StatusTone>('neutral');
}
