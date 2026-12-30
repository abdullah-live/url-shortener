import { Global, Module } from '@nestjs/common';
import { readAppConfig } from './config.js';

export const APP_CONFIG = Symbol('APP_CONFIG');

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => readAppConfig(process.env) }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
