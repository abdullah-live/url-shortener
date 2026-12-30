import { Module } from '@nestjs/common';
import { ClicksModule } from '../clicks/clicks.module.js';
import { randomCode } from './codes.js';
import { LinkCache } from './link-cache.js';
import { LinksController } from './links.controller.js';
import { LinkSync } from './link-sync.js';
import { LinkRules } from './link-rules.js';
import { CODE_GENERATOR, LinksService } from './links.service.js';
import { RedirectController } from './redirect.controller.js';
import { SafeBrowsing } from './safe-browsing.js';

@Module({
  imports: [ClicksModule],
  controllers: [LinksController, RedirectController],
  providers: [
    LinksService,
    LinkCache,
    LinkSync,
    LinkRules,
    SafeBrowsing,
    { provide: CODE_GENERATOR, useValue: randomCode },
  ],
  exports: [LinksService],
})
export class LinksModule {}
