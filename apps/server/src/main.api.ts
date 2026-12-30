import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/config.js';
import { APP_CONFIG } from './config/config.module.js';
import { configureApp } from './http/configure-app.js';
import { collectProcessMetrics } from './metrics/metrics.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  logger: new ConsoleLogger({ json: true }),
});
collectProcessMetrics();
configureApp(app);
app.enableShutdownHooks();
await app.listen(app.get<AppConfig>(APP_CONFIG).PORT, '0.0.0.0');
