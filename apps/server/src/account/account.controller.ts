import { Body, Controller, Delete, HttpCode, Inject } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { passwordSchema } from '../auth/auth.schemas.js';
import type { SignedInUser } from '../auth/auth.service.js';
import { ZodPipe } from '../http/zod.pipe.js';
import { RateLimiter } from '../limits/rate-limiter.js';
import { AccountService } from './account.service.js';

const deleteSchema = z.object({ password: passwordSchema });

@Controller('api/me')
export class AccountController {
  constructor(
    @Inject(AccountService) private readonly account: AccountService,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  @Delete()
  @HttpCode(204)
  async delete(
    @CurrentUser() user: SignedInUser,
    @Body(new ZodPipe(deleteSchema)) { password }: z.infer<typeof deleteSchema>,
  ): Promise<void> {
    // The same limit as for signing in, so that this is no second way to guess a password.
    await this.limiter.check('loginPerEmail', user.email);
    await this.account.delete(user, password);
  }
}
