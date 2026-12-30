import { Component, computed, input } from '@angular/core';
import { encode } from 'uqr';
import { Button } from './button';
import { Icon } from './icon';

/** Pixels per square in the downloaded picture. Big enough to print. */
const SCALE = 16;

/** Made in the browser, so it needs no server and no storage. */
@Component({
  selector: 'app-qr-code',
  imports: [Button, Icon],
  template: `
    <svg
      role="img"
      [attr.aria-label]="'QR code for ' + text()"
      [attr.viewBox]="'0 0 ' + code().size + ' ' + code().size"
      shape-rendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path [attr.d]="path()" fill="#000" />
    </svg>
    <div>
      <ng-content />
      <p>{{ text() }}</p>
      <button appButton variant="secondary" type="button" (click)="download()">
        <app-icon name="download" />Download PNG
      </button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1.25rem;
    }
    svg {
      width: 148px;
    }
    div {
      min-width: 0;
    }
    p {
      margin: var(--space-1) 0 1.25rem;
      color: var(--color-text-muted);
      font: 500 var(--font-size-small) / 1.5 var(--font-code);
      letter-spacing: 0;
    }
    @media (max-width: 640px) {
      :host {
        flex-direction: column;
        text-align: center;
      }
    }
  `,
})
export class QrCode {
  readonly text = input.required<string>();
  readonly fileName = input.required<string>();

  // Scanners need the empty border of 4 squares. "M" still works if 15% is dirty or damaged.
  protected readonly code = computed(() => encode(this.text(), { ecc: 'M', border: 4 }));
  protected readonly path = computed(() =>
    this.squares()
      .map(([x, y]) => `M${x} ${y}h1v1h-1z`)
      .join(''),
  );

  private readonly squares = computed(() =>
    this.code().data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [[x, y] as const] : []))),
  );

  protected download(): void {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.code().size * SCALE;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000';
    for (const [x, y] of this.squares()) context.fillRect(x * SCALE, y * SCALE, SCALE, SCALE);
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `${this.fileName()}.png`;
    link.click();
  }
}
