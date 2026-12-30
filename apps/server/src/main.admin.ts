// Commands for the person who runs the service:
//   node dist/main.admin.js block-link <code>
//   node dist/main.admin.js unblock-link <code>
//   node dist/main.admin.js block-domain <domain> [reason]
//   node dist/main.admin.js unblock-domain <domain>
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AdminService } from './admin/admin.service.js';
import { AdminModule } from './admin/admin.module.js';

const app = await NestFactory.createApplicationContext(AdminModule, {
  logger: ['error'],
});
try {
  console.log(await app.get(AdminService).run(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await app.close();
}
