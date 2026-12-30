import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from '../auth/auth.guard.js';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';

/** What the web app must know before anyone signs in. Never add anything secret here. */
@Public()
@Controller('api/settings')
export class SettingsController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get()
  get() {
    return {
      inviteNeeded: this.config.INVITE_CODES.length > 0,
      demoSites: this.config.DEMO_SITES,
      googleCheck: this.config.SAFE_BROWSING_KEY !== '',
      contactEmail: this.config.CONTACT_EMAIL,
    };
  }
}
