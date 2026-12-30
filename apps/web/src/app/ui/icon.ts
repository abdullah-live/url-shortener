import { Component, input } from '@angular/core';

/** A small picture from public/icons.svg. It is only decoration, so the text next to it must say everything. */
@Component({
  selector: 'app-icon',
  template: `<svg aria-hidden="true"><use [attr.href]="'/icons.svg#' + name()" /></svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    svg {
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.85;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<string>();
}
