import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/auth.guard.js';
import { HealthService, type SystemStatus } from './health.service.js';

@Public()
@Controller()
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  /** Is the process running? Internal only. */
  @Get('health/live')
  live() {
    return { status: 'ok' };
  }

  /** Can this process do its work? Redis may be down, because redirects work without it. Internal only. */
  @Get('health/ready')
  async ready(): Promise<SystemStatus> {
    const status = await this.health.status();
    if (status.database === 'down') throw new ServiceUnavailableException(status);
    return status;
  }

  /** Public, for the start page. Shows only "up" or "down". */
  @Get('api/status')
  status(): Promise<SystemStatus> {
    return this.health.status();
  }
}
