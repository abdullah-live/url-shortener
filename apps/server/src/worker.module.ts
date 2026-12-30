import { Module } from '@nestjs/common';
import { ClickStore } from './clicks/click-store.js';
import { ClickWorker } from './clicks/click-worker.js';
import { PartitionsService } from './clicks/partitions.service.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { CacheRetry } from './links/cache-retry.js';
import { LinkCache } from './links/link-cache.js';
import { LinkSync } from './links/link-sync.js';
import { NightlyService } from './nightly/nightly.service.js';
import { RedisModule } from './redis/redis.module.js';

@Module({
  imports: [ConfigModule, DatabaseModule, RedisModule],
  providers: [
    PartitionsService,
    ClickStore,
    ClickWorker,
    LinkCache,
    LinkSync,
    CacheRetry,
    NightlyService,
  ],
})
export class WorkerModule {}
