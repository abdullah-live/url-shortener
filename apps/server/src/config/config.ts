import { z } from 'zod';

const migrateSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Created before the first start. All API processes read the same file.
  RATE_LIMIT_SECRET_FILE: z.string().default('/secrets/rate-limit'),
});

const origin = z
  .url({ protocol: /^https?$/ })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value);

/** Several values, separated by commas. */
const list = z
  .string()
  .default('')
  .transform((text) =>
    text
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  );

const appSchema = migrateSchema.extend({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Switched off only to measure what the cache changes.
  CACHE_ENABLED: z.stringbool().default(true),
  // Without this file, everything works, but countries are unknown.
  GEOIP_FILE: z.string().default('/usr/share/GeoIP/GeoLite2-Country.mmdb'),
  // Sign-up needs one of these codes. Empty: everyone can sign up.
  INVITE_CODES: list,
  // The demo account can link only to these websites. Empty: there is no demo account.
  DEMO_SITES: list.pipe(z.array(z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/))),
  // Empty: links are not checked with Google.
  SAFE_BROWSING_KEY: z.string().default(''),
  // Shown on the privacy page and the error pages.
  CONTACT_EMAIL: z.union([z.literal(''), z.email()]).default(''),
  // Multiplies all limits. Load tests come from a single address and need more.
  RATE_LIMIT_FACTOR: z.coerce.number().positive().default(1),
  // The address of the app in the browser, without a path: https://app.example.com
  APP_ORIGIN: origin,
  // The address in front of every short code: https://go.example.com
  SHORT_ORIGIN: origin,
});

export type AppConfig = z.infer<typeof appSchema>;

type Env = Record<string, string | undefined>;

export const readAppConfig = (env: Env): AppConfig => read(appSchema, env);
export const readMigrateConfig = (env: Env) => read(migrateSchema, env);

/** Stops at startup if a setting is missing. Shows only names, never values. */
function read<T>(schema: z.ZodType<T>, env: Env): T {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Missing or invalid settings: ${names.join(', ')}`);
  }
  return result.data;
}
