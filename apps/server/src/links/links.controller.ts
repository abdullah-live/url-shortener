import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/auth.service.js';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { RateLimiter } from '../limits/rate-limiter.js';
import { LinkRules } from './link-rules.js';
import {
  createLinkSchema,
  listLinksSchema,
  updateLinkSchema,
  type CreateLink,
  type UpdateLink,
} from './links.schemas.js';
import { LinksService, type LinkPage, type LinkResponse } from './links.service.js';

@Controller('api/links')
export class LinksController {
  private readonly createBody: ZodPipe<CreateLink>;
  private readonly updateBody: ZodPipe<UpdateLink>;

  constructor(
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(LinkRules) private readonly rules: LinkRules,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    // These need the short-link address, which is known only after startup.
    this.createBody = new ZodPipe(createLinkSchema(config.SHORT_ORIGIN));
    this.updateBody = new ZodPipe(updateLinkSchema(config.SHORT_ORIGIN));
  }

  @Post()
  async create(
    @CurrentUser() user: SignedInUser,
    @Req() request: Request,
    @Body() body: unknown,
  ): Promise<LinkResponse> {
    const data = this.createBody.transform(body);
    await this.rules.check(user, request.ip, data);
    return this.links.create(user.id, data);
  }

  @Get()
  async list(
    @CurrentUser() user: SignedInUser,
    @Req() request: Request,
    @Query() query: unknown,
  ): Promise<LinkPage> {
    const data = new ZodPipe(listLinksSchema).transform(query);
    if (data.search) await this.limiter.checkUser('searches', user, request.ip);
    return this.links.list(user.id, data);
  }

  @Get(':code')
  get(@CurrentUser() user: SignedInUser, @Param('code') code: string): Promise<LinkResponse> {
    return this.links.get(user.id, code);
  }

  @Patch(':code')
  async update(
    @CurrentUser() user: SignedInUser,
    @Req() request: Request,
    @Param('code') code: string,
    @Body() body: unknown,
  ): Promise<LinkResponse> {
    const data = this.updateBody.transform(body);
    await this.rules.check(user, request.ip, data);
    return this.links.update(user.id, code, data);
  }

  @Delete(':code')
  @HttpCode(204)
  delete(@CurrentUser() user: SignedInUser, @Param('code') code: string): Promise<void> {
    return this.links.delete(user.id, code);
  }
}
