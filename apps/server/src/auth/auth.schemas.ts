import { z } from 'zod';
import { isCommonPassword } from './passwords.js';

const email = z
  .string('Enter your email address')
  .trim()
  .toLowerCase()
  .max(254, 'Enter a valid email address')
  .pipe(z.email('Enter a valid email address'));

// NFKC: the same letters typed on different devices must give the same password.
// Normalizing a very long text keeps the server busy, so the first maximum comes before it.
// NFKC joins at most 4 characters into 1, so 4 * 128 only rejects what is too long anyway.
const tooLong = { error: 'Use at most 128 characters', abort: true };
/** For checking a password that already exists. */
export const passwordSchema = z
  .string('Enter your password')
  .max(4 * 128, tooLong)
  .normalize('NFKC')
  .min(1, 'Enter your password')
  .max(128, tooLong);

export const loginSchema = z.object({ email, password: passwordSchema });

export const registerSchema = z
  .object({
    email,
    password: passwordSchema.min(12, 'Use at least 12 characters'),
    inviteCode: z.string().trim().max(100).default(''),
  })
  .refine((data) => !isCommonPassword(data.password, data.email), {
    message: 'This password is too easy to guess. Try a few random words.',
    path: ['password'],
  });

export type Credentials = z.infer<typeof loginSchema>;
export type Registration = z.infer<typeof registerSchema>;
