import {
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  input,
  output,
  viewChild,
} from '@angular/core';

let nextId = 0;

/** Opens as soon as it is on the page. The browser keeps the focus inside and handles the Escape key. */
@Component({
  selector: 'app-dialog',
  template: `
    <dialog #dialog [attr.aria-labelledby]="id" (cancel)="cancel($event)">
      <h2 [id]="id">{{ title() }}</h2>
      <ng-content />
    </dialog>
  `,
  styles: `
    dialog {
      width: min(var(--form-width), 100% - 2 * var(--space-3));
      padding: var(--pad);
      border: var(--line);
      border-radius: var(--radius-large);
      background: var(--color-surface);
      box-shadow: var(--shadow-dialog);
      color: inherit;
    }
    dialog::backdrop {
      background: var(--color-backdrop);
    }
    h2 {
      margin-bottom: 1.25rem;
    }
  `,
})
export class Dialog implements OnDestroy {
  readonly title = input.required<string>();
  readonly closed = output<void>();

  protected readonly id = `dialog-${nextId++}`;
  private readonly opener = document.activeElement;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  /** Gives the focus back, so keyboard users continue where they were. */
  ngOnDestroy(): void {
    if (this.opener instanceof HTMLElement && this.opener.isConnected) this.opener.focus();
  }

  protected cancel(event: Event): void {
    event.preventDefault();
    this.closed.emit();
  }
}
