import { Component, input } from '@angular/core';

/** Use on a real button, or on a link that should look like one: `<button appButton>Save</button>` */
@Component({
  // An attribute keeps the native button, with its keyboard and form behaviour.
  selector: 'button[appButton], a[appButton], summary[appButton]',
  template: '<ng-content />',
  host: { '[attr.data-variant]': 'variant()' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      min-height: 44px;
      padding: 0 15px;
      border: 1px solid transparent;
      border-radius: var(--radius-small);
      background: var(--color-primary);
      color: var(--color-on-primary);
      font: inherit;
      font-size: var(--font-size-small);
      font-weight: var(--font-weight-strong);
      line-height: 1.25;
      letter-spacing: inherit;
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
      transition:
        background-color var(--duration) var(--ease),
        color var(--duration) var(--ease);
    }
    :host(:hover:not(:disabled)) {
      background: var(--color-primary-hover);
    }
    :host([data-variant='secondary']) {
      border-color: var(--color-border-strong);
      background: var(--color-surface);
      color: var(--color-text);
    }
    :host([data-variant='plain']) {
      padding: 0 6px;
      background: transparent;
      color: var(--color-text-muted);
    }
    :host([data-variant='secondary']:hover:not(:disabled)),
    :host([data-variant='plain']:hover:not(:disabled)) {
      background: var(--color-neutral-soft);
      color: var(--color-text);
    }
    :host([data-variant='danger']) {
      background: var(--color-danger);
    }
    :host([data-variant='danger']:hover:not(:disabled)) {
      background: var(--color-danger-hover);
    }
    :host(:disabled) {
      border-color: var(--color-border-strong);
      background: var(--color-neutral-soft);
      color: var(--color-text-muted);
      cursor: not-allowed;
    }
  `,
})
export class Button {
  readonly variant = input<'primary' | 'secondary' | 'danger' | 'plain'>('primary');
}
