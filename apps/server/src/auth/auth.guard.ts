import {
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { AuthService, type SignedInUser } from './auth.service.js';
import { readCookie, sessionCookie } from './session-cookie.js';

const PUBLIC = 'public';

/** Marks an endpoint that works without signing in. */
export const Public = () => SetMetadata(PUBLIC, true);

type RequestWithUser = Request & { user?: SignedInUser };

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<RequestWithUser>().user,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token = readCookie(request, sessionCookie(this.config.APP_ORIGIN).name);
    const user = token ? await this.auth.findUser(token) : null;
    if (!user) throw new UnauthorizedException('Sign in first');
    request.user = user;
    return true;
  }
}
