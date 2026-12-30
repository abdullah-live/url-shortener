import { Component, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

let nextId = 0;

/** A text field with its label, an optional hint and an error message. */
@Component({
  selector: 'app-input',
  imports: [ReactiveFormsModule],
  template: `
    <label [for]="id">{{ label() }}</label>
    <input
      [id]="id"
      [type]="type()"
      [autocomplete]="autocomplete()"
      [formControl]="control()"
      [attr.aria-invalid]="error() ? true : null"
      [attr.aria-describedby]="error() || hint() ? id + '-note' : null"
    />
    @if (error()) {
      <p class="error" [id]="id + '-note'">{{ error() }}</p>
    } @else if (hint()) {
      <p [id]="id + '-note'">{{ hint() }}</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      align-content: start;
      gap: 7px;
      min-width: 0;
    }
    label {
      font-size: var(--font-size-small);
      font-weight: var(--font-weight-strong);
    }
    input {
      width: 100%;
      min-width: 0;
      height: 44px;
      padding: 0 12px;
      border: 1px solid var(--color-border-strong);
      border-radius: var(--radius-small);
      background: var(--color-surface);
      color: inherit;
      font: inherit;
      letter-spacing: inherit;
    }
    input[aria-invalid] {
      border-color: var(--color-danger);
    }
    p {
      color: var(--color-text-muted);
      font-size: var(--font-size-small);
      line-height: 1.45;
    }
    .error {
      color: var(--color-danger);
    }
  `,
})
export class Input {
  readonly label = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  readonly type = input<'text' | 'email' | 'password' | 'url' | 'search' | 'datetime-local'>(
    'text',
  );
  readonly autocomplete = input('off');
  readonly hint = input('');
  readonly error = input('');

  protected readonly id = `input-${nextId++}`;
}
