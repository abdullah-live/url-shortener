import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { Icon } from './icon';

export interface Bar {
  name: string;
  clicks: number;
  icon?: string;
}

/** A list of names with a bar and a number each. What is missing from the total becomes "Other". */
@Component({
  selector: 'app-bar-list',
  imports: [DecimalPipe, Icon],
  template: `
    <ul>
      @for (bar of allBars(); track bar.name) {
        <li>
          <span class="name" [title]="bar.name">
            @if (bar.icon) {
              <app-icon [name]="bar.icon" />
            }
            <span>{{ bar.name }}</span>
          </span>
          <span class="clicks">{{ bar.clicks | number }}</span>
          <span class="track" aria-hidden="true">
            <span class="bar" [style.width.%]="bar.width"></span>
          </span>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: grid;
      gap: 19px;
      margin: 0;
      padding: 0;
      font-size: var(--font-size-small);
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--space-2);
    }
    .name {
      display: flex;
      gap: var(--space-2);
      min-width: 0;
    }
    .name span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .clicks {
      font-family: var(--font-code);
      font-weight: 500;
    }
    .track {
      grid-column: 1 / -1;
      height: 6px;
      border-radius: var(--radius-bar);
      background: var(--color-neutral-soft);
      overflow: hidden;
    }
    .bar {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--color-chart);
    }
  `,
})
export class BarList {
  readonly bars = input.required<Bar[]>();
  readonly total = input.required<number>();

  protected readonly allBars = computed(() => {
    const shown = this.bars().reduce((sum, { clicks }) => sum + clicks, 0);
    const rest = this.total() - shown;
    const bars: Bar[] = rest > 0 ? [...this.bars(), { name: 'Other', clicks: rest }] : this.bars();
    // A full bar means all clicks.
    const all = Math.max(1, this.total());
    return bars.map((bar) => ({ ...bar, width: (100 * bar.clicks) / all }));
  });
}
