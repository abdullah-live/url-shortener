// The second process: saves clicks, looks after the partitions and resets the demo. Its only web page is for metrics.
import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { serveMetrics } from './metrics/metrics-server.js';
import { collectProcessMetrics } from './metrics/metrics.js';
import { WorkerModule } from './worker.module.js';

const app = await NestFactory.createApplicationContext(WorkerModule, {
  logger: new ConsoleLogger({ json: true }),
});
app.enableShutdownHooks();
collectProcessMetrics();
serveMetrics(3001);
