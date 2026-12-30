import { Component, ViewEncapsulation } from '@angular/core';

/** Put a normal table inside. On small screens it scrolls sideways. */
@Component({
  selector: 'app-table',
  template: '<ng-content />',
  // The rows come from the page, so these styles must reach outside this component.
  encapsulation: ViewEncapsulation.None,
  styles: `
    app-table {
      display: block;
      overflow-x: auto;
    }
    app-table table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--font-size-small);
      line-height: 1.45;
      white-space: nowrap;
    }
    app-table th,
    app-table td {
      padding: 16px 14px;
      border-bottom: var(--line);
      text-align: left;
      vertical-align: middle;
    }
    app-table th {
      padding-block: 12px;
      background: var(--color-neutral-soft);
      color: var(--color-text-muted);
      font-size: 0.8125rem;
      font-weight: var(--font-weight-strong);
    }
    app-table :is(th, td):first-child {
      padding-left: var(--pad);
    }
    app-table :is(th, td):last-child {
      padding-right: var(--pad);
      text-align: right;
    }
  `,
})
export class Table {}
