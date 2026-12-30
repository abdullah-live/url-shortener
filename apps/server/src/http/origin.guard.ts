import {
  ForbiddenException,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';

const readOnly = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Stops other websites from sending changes in the user's name (CSRF). Browsers always add
 * the Origin header to these requests, and a website cannot fake it.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'APP_ORIGIN'>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (readOnly.has(request.method)) return true;
    if (request.headers.origin === this.config.APP_ORIGIN) return true;
    throw new ForbiddenException('This request came from another website');
  }
}
