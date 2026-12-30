import { createServer } from 'node:http';
import { registry } from './metrics.js';

/** A tiny web server for the worker, which has no other one. Only for the internal network. */
export function serveMetrics(port: number): void {
  const server = createServer((_, response) => {
    registry.metrics().then(
      (text) => response.setHeader('Content-Type', registry.contentType).end(text),
      () => response.writeHead(500).end(),
    );
  }).listen(port);
  // An open server would keep the stopped worker running, until Docker ends it by force.
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
}
