import { z } from 'zod';
import { isMisleading } from './codes.js';
import { checkDestination } from './destination.js';

const expiresAt = z.iso
  .datetime({ offset: true, error: 'Enter a valid expiry date' })
  .transform((value) => new Date(value))
  .refine((date) => date.getTime() > Date.now(), 'The expiry date must be in the future')
  .refine((date) => date.getUTCFullYear() < 2100, 'The expiry date is too far away')
  .nullable();

const customName = z
  .string('Enter a valid custom name')
  .regex(/^[a-z0-9-]{4,32}$/, 'Use 4 to 32 lowercase letters, numbers or hyphens')
  .refine((name) => !isMisleading(name), 'This name could mislead people. Choose another one.');

const destination = (shortOrigin: string) =>
  z.string('Enter a web address').transform((value, context) => {
    const result = checkDestination(value, shortOrigin);
    if ('url' in result) return result.url;
    context.addIssue({ code: 'custom', message: result.problem });
    return z.NEVER;
  });

export const createLinkSchema = (shortOrigin: string) =>
  z.strictObject({
    destination: destination(shortOrigin),
    customName: customName.optional(),
    expiresAt: expiresAt.optional(),
  });

export const updateLinkSchema = (shortOrigin: string) =>
  z
    .strictObject({ destination: destination(shortOrigin), expiresAt, paused: z.boolean() })
    .partial()
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
      message: 'Nothing to change',
    });

// Comparing a long text with many long addresses is slow.
const MAX_SEARCH_LENGTH = 100;

export const listLinksSchema = z.object({
  cursor: z.string().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z
    .string()
    .trim()
    .max(MAX_SEARCH_LENGTH, `Search for at most ${MAX_SEARCH_LENGTH} characters`)
    // PostgreSQL cannot read this character.
    .refine((text) => !text.includes('\0'), 'Enter a valid search')
    .default(''),
});

export type CreateLink = z.infer<ReturnType<typeof createLinkSchema>>;
export type UpdateLink = z.infer<ReturnType<typeof updateLinkSchema>>;
export type ListLinks = z.infer<typeof listLinksSchema>;
