import { Component, inject } from '@angular/core';
import { SettingsService } from '../services/settings.service';
import { Card } from '../ui/card';
import { SiteHeader } from './site-header';

@Component({
  selector: 'app-privacy-page',
  imports: [SiteHeader, Card],
  templateUrl: './privacy-page.html',
  styleUrl: './privacy-page.css',
})
export class PrivacyPage {
  private readonly service = inject(SettingsService);
  protected readonly settings = this.service.settings;

  constructor() {
    void this.service.load();
  }
}
