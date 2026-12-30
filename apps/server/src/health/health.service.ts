import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { RedisService } from '../redis/redis.service.js';

export type PartStatus = 'up' | 'down';

export interface SystemStatus {
  api: PartStatus;
  database: PartStatus;
  redis: PartStatus;
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(DatabaseService) private readonly database: Pick<DatabaseService, 'ping'>,
    @Inject(RedisService) private readonly redis: Pick<RedisService, 'ping'>,
  ) {}

  async status(): Promise<SystemStatus> {
    const [database, redis] = await Promise.all([check(this.database), check(this.redis)]);
    return { api: 'up', database, redis };
  }
}

async function check(part: { ping(): Promise<void> }): Promise<PartStatus> {
  try {
    await part.ping();
    return 'up';
  } catch {
    return 'down';
  }
}
