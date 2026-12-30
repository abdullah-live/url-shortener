import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/auth.guard.js';
import { registry } from './metrics.js';

/** Internal only: Caddy never sends this path to the API. */
@Public()
@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('Content-Type', registry.contentType)
  read(): Promise<string> {
    return registry.metrics();
  }
}
