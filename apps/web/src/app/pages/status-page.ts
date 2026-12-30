import { Component, inject } from '@angular/core';
import { SystemStatusService } from '../services/system-status.service';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Message } from '../ui/message';
import { StatusLabel } from '../ui/status-label';
import { SiteHeader } from './site-header';

@Component({
  selector: 'app-status-page',
  imports: [SiteHeader, Button, Card, Message, StatusLabel],
  templateUrl: './status-page.html',
  styleUrl: './status-page.css',
})
export class StatusPage {
  protected readonly system = inject(SystemStatusService);

  constructor() {
    void this.system.load();
  }
}
