import { Module } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { LinksModule } from '../links/links.module.js';
import { AdminService } from './admin.service.js';

@Module({ imports: [AppModule, LinksModule], providers: [AdminService] })
export class AdminModule {}
