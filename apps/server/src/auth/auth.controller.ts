import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { RateLimiter } from '../limits/rate-limiter.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { CurrentUser, Public } from './auth.guard.js';
import {
  loginSchema,
  registerSchema,
  type Credentials,
  type Registration,
} from './auth.schemas.js';
import { AuthService, type NewSession, type SignedInUser } from './auth.service.js';
import { SESSION_DAYS, readCookie, sessionCookie } from './session-cookie.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

interface UserResponse {
  email: string;
  demo: boolean;
}

const toResponse = ({ email, demo }: SignedInUser): UserResponse => ({ email, demo });

@Controller('api')
export class AuthController {
  private readonly cookie: ReturnType<typeof sessionCookie>;

  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.cookie = sessionCookie(config.APP_ORIGIN);
  }

  @Public()
  @Post('auth/register')
  async register(
    @Body(new ZodPipe(registerSchema)) registration: Registration,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<UserResponse> {
    await this.limiter.check('registerPerIp', request.ip);
    return this.signIn(await this.auth.register(registration), request, response);
  }

  @Public()
  @Post('auth/demo')
  @HttpCode(200)
  async demo(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<UserResponse> {
    await this.limiter.check('demoPerIp', request.ip);
    return this.signIn(await this.auth.startDemo(), request, response);
  }

  @Public()
  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) credentials: Credentials,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<UserResponse> {
    await this.limiter.check('loginPerIp', request.ip);
    await this.limiter.check('loginPerEmail', credentials.email);
    return this.signIn(await this.auth.login(credentials), request, response);
  }

  /** Public, so signing out also works when the session has already ended. */
  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.endOldSession(request);
    response.clearCookie(this.cookie.name, this.cookie.options);
  }

  @Get('me')
  me(@CurrentUser() user: SignedInUser): UserResponse {
    return toResponse(user);
  }

  private async signIn(
    { token, user }: NewSession,
    request: Request,
    response: Response,
  ): Promise<UserResponse> {
    await this.endOldSession(request);
    response.cookie(this.cookie.name, token, {
      ...this.cookie.options,
      maxAge: SESSION_DAYS * DAY_IN_MS,
    });
    return toResponse(user);
  }

  private async endOldSession(request: Request): Promise<void> {
    const oldToken = readCookie(request, this.cookie.name);
    if (oldToken) await this.auth.endSession(oldToken);
  }
}
