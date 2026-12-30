import type { NextFunction, Request, Response } from 'express';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

/** Numbers about this process, for Prometheus. Never put user data into a label. */
export const registry = new Registry();
const registers = [registry];

/** Processor time, memory and event loop delay. */
export const collectProcessMetrics = (): void => collectDefaultMetrics({ register: registry });

const requestSeconds = new Histogram({
  name: 'http_request_seconds',
  help: 'Time from receiving a request to finishing the answer',
  labelNames: ['kind', 'status'],
  buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers,
});
export const cacheLookups = new Counter({
  name: 'link_cache_lookups_total',
  help: 'Looking for a link in Redis',
  labelNames: ['result'],
  registers,
});
export const clicksWaiting = new Gauge({
  name: 'clicks_waiting_in_memory',
  help: 'Clicks that are not in the queue yet',
  registers,
});
export const clicksDropped = new Counter({
  name: 'clicks_dropped_total',
  help: 'Clicks that were lost, because the memory buffer was full',
  registers,
});

export const queueLength = new Gauge({
  name: 'click_queue_length',
  help: 'Clicks in Redis that are not saved yet',
  registers,
});
export const clicksSaved = new Counter({
  name: 'clicks_handled_total',
  help: 'Clicks taken out of the queue',
  labelNames: ['result'],
  registers,
});
export const futurePartitions = new Gauge({
  name: 'click_future_partitions',
  help: 'Days after today that have a partition',
  registers,
});
export const nightlySuccess = new Gauge({
  name: 'nightly_last_success_seconds',
  help: 'When the nightly job last worked, as a Unix time',
  registers,
});

/** Measures redirects and API calls. The full path would create endless different labels. */
export function measureRequests(request: Request, response: Response, next: NextFunction): void {
  const kind = request.path.startsWith('/r/')
    ? 'redirect'
    : request.path.startsWith('/api/')
      ? 'api'
      : undefined;
  if (kind) {
    const start = performance.now();
    response.once('finish', () => {
      const labels = { kind, status: response.statusCode };
      requestSeconds.observe(labels, (performance.now() - start) / 1000);
    });
  }
  next();
}
