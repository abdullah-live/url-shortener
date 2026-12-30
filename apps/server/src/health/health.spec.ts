import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

const up = { ping: async () => {} };
const down = {
  ping: async () => {
    throw new Error('connection refused');
  },
};

describe('health', () => {
  it('reports every part as up', async () => {
    const controller = new HealthController(new HealthService(up, up));
    expect(await controller.ready()).toEqual({ api: 'up', database: 'up', redis: 'up' });
  });

  it('stays ready when only Redis is down', async () => {
    const controller = new HealthController(new HealthService(up, down));
    expect(await controller.ready()).toEqual({ api: 'up', database: 'up', redis: 'down' });
  });

  it('is not ready when the database is down', async () => {
    const controller = new HealthController(new HealthService(down, up));
    await expect(controller.ready()).rejects.toThrow(ServiceUnavailableException);
  });

  it('still answers the start page when the database is down', async () => {
    const controller = new HealthController(new HealthService(down, up));
    expect(await controller.status()).toEqual({ api: 'up', database: 'down', redis: 'up' });
  });
});
