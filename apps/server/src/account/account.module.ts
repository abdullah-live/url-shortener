import { Module } from '@nestjs/common';
import { LinksModule } from '../links/links.module.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';

@Module({ imports: [LinksModule], controllers: [AccountController], providers: [AccountService] })
export class AccountModule {}
