// Applies new SQL migrations and creates the rate limit secret, then exits. It runs before the API starts.
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { readMigrateConfig } from './config/config.js';
import { createRateLimitSecret } from './limits/rate-limit-secret.js';

const config = readMigrateConfig(process.env);
createRateLimitSecret(config.RATE_LIMIT_SECRET_FILE);
const client = new pg.Client({ connectionString: config.DATABASE_URL });
await client.connect();
try {
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)),
  });
  console.log('Migrations are up to date');
} finally {
  await client.end();
}
