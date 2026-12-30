import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/auth.service.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { RateLimiter } from '../limits/rate-limiter.js';
import { statsRangeSchema } from './stats.schemas.js';
import { StatsService, type LinkStats } from './stats.service.js';

@Controller('api/links/:code/stats')
export class StatsController {
  constructor(
    @Inject(StatsService) private readonly stats: StatsService,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  @Get()
  async get(
    @CurrentUser() user: SignedInUser,
    @Req() request: Request,
    @Param('code') code: string,
    @Query() query: unknown,
  ): Promise<LinkStats> {
    const range = new ZodPipe(statsRangeSchema).transform(query);
    await this.limiter.checkUser('statistics', user, request.ip);
    return this.stats.get(user.id, code, range);
  }
}
