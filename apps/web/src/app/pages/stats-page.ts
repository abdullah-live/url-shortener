import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { countryName, deviceIcons, deviceName, referrerName } from '../services/stats-names';
import { StatsService, ValueCount } from '../services/stats.service';
import { BarList } from '../ui/bar-list';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ColumnChart } from '../ui/column-chart';
import { Icon } from '../ui/icon';
import { Message } from '../ui/message';
import { QrCode } from '../ui/qr-code';

const named = (counts: ValueCount[], nameOf: (value: string) => string) =>
  counts.map(({ value, clicks }) => ({ name: nameOf(value), clicks }));
import { SiteHeader } from './site-header';

const deviceBars = (counts: ValueCount[]) =>
  counts.map(({ value, clicks }) => ({
    name: deviceName(value),
    clicks,
    icon: deviceIcons[value] ?? 'globe',
  }));

@Component({
  selector: 'app-stats-page',
  imports: [
    SiteHeader,
    BarList,
    Button,
    Card,
    ColumnChart,
    DecimalPipe,
    Icon,
    Message,
    QrCode,
    RouterLink,
  ],
  providers: [StatsService],
  templateUrl: './stats-page.html',
  styleUrl: './stats-page.css',
})
export class StatsPage {
  protected readonly service = inject(StatsService);
  protected readonly code = inject(ActivatedRoute).snapshot.paramMap.get('code') ?? '';

  protected readonly ranges = [7, 30, 90];
  protected readonly range = signal(30);

  protected readonly groups = computed(() => {
    const stats = this.service.stats();
    if (!stats) return [];
    return [
      { title: 'Countries', bars: named(stats.countries, countryName) },
      { title: 'Devices', bars: deviceBars(stats.devices) },
      { title: 'Websites', bars: named(stats.referrers, referrerName) },
    ];
  });

  constructor() {
    this.show(this.range());
  }

  /** Also loads new clicks if the range is already selected. */
  protected show(days: number): void {
    this.range.set(days);
    void this.service.load(this.code, days);
  }
}
