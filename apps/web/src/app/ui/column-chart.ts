import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, input, linkedSignal } from '@angular/core';
import { Button } from './button';
import { Icon } from './icon';
import { Table } from './table';

export interface DayCount {
  day: string;
  clicks: number;
}

/** The top of the scale: a round number such as 10, 20, 40 or 100 that is easy to halve. */
export function scaleTop(highest: number): number {
  const half = Math.max(1, highest / 2);
  const power = 10 ** Math.floor(Math.log10(half));
  const step = [1, 2, 5, 10].find((factor) => factor * power >= half) ?? 10;
  return 2 * step * power;
}

/**
 * One column per day. The days are plain dates without a time, so they need no time zone.
 * Point at a day, or use the arrow keys, to read its number.
 */
@Component({
  selector: 'app-column-chart',
  imports: [Button, DatePipe, DecimalPipe, Icon, Table],
  template: `
    <p class="reading" aria-live="polite">
      @if (selectedDay(); as selected) {
        <strong>{{ selected.clicks | number }}</strong>
        {{ selected.clicks === 1 ? 'click' : 'clicks' }} on
        {{ selected.day | date: 'EEE, d MMM y' }}
      } @else {
        Point at a day to see its clicks
      }
    </p>
    <div class="chart">
      <div class="scale" aria-hidden="true">
        <span>{{ top() | number }}</span>
        <span>{{ top() / 2 | number }}</span>
        <span>0</span>
      </div>
      <div
        class="plot"
        role="group"
        tabindex="0"
        aria-label="Clicks per day. Use the left and right arrow keys to read each day."
        (keydown.arrowleft)="move(-1, $event)"
        (keydown.arrowright)="move(1, $event)"
        (blur)="selected.set(null)"
        (pointerleave)="selected.set(null)"
      >
        <span class="line top"></span><span class="line middle"></span>
        @for (item of days(); track item.day; let index = $index) {
          <div
            class="day"
            [class.selected]="selected() === index"
            (pointerenter)="selected.set(index)"
            (pointerdown)="selected.set(index)"
          >
            <div class="column" [style.height.%]="(100 * item.clicks) / top()"></div>
          </div>
        }
      </div>
      <div class="dates" aria-hidden="true">
        @for (label of labels(); track label.day) {
          <span [style.left.%]="label.left">{{ label.day | date: 'd MMM' }}</span>
        }
      </div>
    </div>
    <details>
      <summary appButton variant="secondary">
        <app-icon name="table" />
        <span class="when-closed">Show as a table</span>
        <span class="when-open">Hide table</span>
        <app-icon class="arrow" name="chevron-down" />
      </summary>
      <app-table>
        <table aria-label="Clicks per day">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Clicks</th>
            </tr>
          </thead>
          <tbody>
            @for (item of newestFirst(); track item.day) {
              <tr>
                <td>{{ item.day | date: 'd MMM y' }}</td>
                <td>{{ item.clicks | number }}</td>
              </tr>
            }
          </tbody>
        </table>
      </app-table>
    </details>
  `,
  styles: `
    .reading {
      color: var(--color-text-muted);
      font-size: var(--font-size-small);
    }
    .reading strong {
      color: var(--color-text);
      font-family: var(--font-code);
      font-weight: 500;
    }
    .chart {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 10px;
      margin: 1.75rem 0 var(--space-3);
      color: var(--color-text-muted);
      font-family: var(--font-code);
      font-size: 0.8125rem;
      font-weight: 500;
    }
    .scale {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      /* Puts the middle of each number on its line. */
      margin: calc(-0.5em * var(--line-height)) 0;
      text-align: right;
    }
    .plot {
      position: relative;
      display: flex;
      height: var(--chart-height);
      border-bottom: 1px dashed var(--color-grid);
    }
    .line {
      position: absolute;
      width: 100%;
      border-top: 1px dashed var(--color-grid);
    }
    .middle {
      top: 50%;
    }
    .day {
      position: relative;
      display: flex;
      flex: 1;
      align-items: flex-end;
      justify-content: center;
      min-width: 0;
    }
    .column {
      width: 74%;
      max-width: 48px;
      border-radius: var(--radius-bar) var(--radius-bar) 0 0;
      background: var(--color-chart);
    }
    .selected .column {
      background: var(--color-selected);
    }
    /* A small mark, so that the selected day is not shown only by its colour. */
    .selected::after {
      position: absolute;
      bottom: -6px;
      width: 6px;
      height: 3px;
      background: var(--color-selected);
      content: '';
    }
    .dates {
      position: relative;
      grid-column: 2;
      height: 1.25rem;
    }
    .dates span {
      position: absolute;
      transform: translateX(-50%);
      white-space: nowrap;
    }
    .dates span:first-child {
      left: 0 !important;
      transform: none;
    }
    .dates span:last-child:not(:first-child) {
      right: 0;
      left: auto !important;
      transform: none;
    }
    summary {
      margin-bottom: var(--space-3);
    }
    .arrow {
      transition: transform var(--duration) var(--ease);
    }
    [open] .arrow {
      transform: rotate(180deg);
    }
    [open] .when-closed,
    details:not([open]) .when-open {
      display: none;
    }
    @media (max-width: 640px) {
      .dates {
        font-size: 0.75rem;
      }
      /* Leaves the first, the middle and the last date. */
      .dates span:not(:first-child, :nth-child(4), :last-child) {
        display: none;
      }
    }
  `,
})
export class ColumnChart {
  readonly days = input.required<DayCount[]>();

  /** Starts again at "nothing selected" when other days are shown. */
  protected readonly selected = linkedSignal<DayCount[], number | null>({
    source: this.days,
    computation: () => null,
  });
  protected readonly top = computed(() =>
    scaleTop(Math.max(0, ...this.days().map(({ clicks }) => clicks))),
  );
  /** At most 7 dates with equal steps, each in the middle of its column. */
  protected readonly labels = computed(() => {
    const days = this.days();
    const steps = Array.from({ length: 7 }, (_, i) => Math.round((i * (days.length - 1)) / 6));
    return [...new Set(steps)].flatMap((index) => {
      const day = days[index]?.day;
      return day ? [{ day, left: (100 * (index + 0.5)) / days.length }] : [];
    });
  });
  protected readonly newestFirst = computed(() => [...this.days()].reverse());
  protected readonly selectedDay = computed(() => {
    const index = this.selected();
    return index === null ? undefined : this.days()[index];
  });

  /** Starts at the newest day. */
  protected move(step: number, event: Event): void {
    event.preventDefault();
    const last = this.days().length - 1;
    const current = this.selected();
    this.selected.set(current === null ? last : Math.min(last, Math.max(0, current + step)));
  }
}
