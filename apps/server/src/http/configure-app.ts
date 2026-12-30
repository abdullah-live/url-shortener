import type { NestExpressApplication } from '@nestjs/platform-express';
import { measureRequests } from '../metrics/metrics.js';

/** Express settings that the real API and the tests share. */
export function configureApp(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  // Caddy writes the visitor's address into X-Forwarded-For. Trust only that one step.
  // Only Caddy can reach the API, because its port is not open to the outside.
  app.set('trust proxy', 1);
  app.use(measureRequests);
}
