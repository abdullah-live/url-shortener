import { hash, verify } from '@node-rs/argon2';

// Argon2id with the minimum settings that OWASP recommends: 19 MiB of memory, 2 passes.
const settings = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string): Promise<string> => hash(password, settings);

let dummyHash: Promise<string> | undefined;

/**
 * Without a stored hash (unknown email), it checks against a dummy hash. Otherwise a fast
 * answer would tell an attacker that the email is not registered.
 */
export async function checkPassword(stored: string | null, password: string): Promise<boolean> {
  dummyHash ??= hashPassword('no user has this password');
  const matches = await verify(stored ?? (await dummyHash), password);
  return stored !== null && matches;
}

// Common passwords that are long enough to pass the length rule. This is a short list,
// not a full one: length does most of the work.
const commonParts = [
  'password',
  'passwort',
  'qwerty',
  'qwertz',
  'asdfgh',
  'zxcvbn',
  'letmein',
  'welcome',
  'iloveyou',
  'football',
  'baseball',
  'princess',
  'sunshine',
  'superman',
  'dragon',
  'monkey',
  'admin',
  '1q2w3e4r5t6y',
  'abcdef',
  'abc',
  '1234567890',
  '123456',
  '1234',
  '123',
];

/** True if fewer than 5 different characters are left after removing common parts. */
export function isCommonPassword(password: string, email: string): boolean {
  const name = email.split('@')[0] ?? '';
  let rest = password.toLowerCase();
  for (const part of name.length >= 4 ? [name, ...commonParts] : commonParts) {
    rest = rest.replaceAll(part, '');
  }
  return new Set(rest).size < 5;
}
