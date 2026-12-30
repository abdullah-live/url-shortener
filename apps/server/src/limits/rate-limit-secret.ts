import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const BYTES = 32;

/** Keeps a secret that exists, because running API processes use it. */
export function createRateLimitSecret(file: string): void {
  try {
    readRateLimitSecret(file);
  } catch {
    // Renamed when it is complete, so that nobody can read half of a secret.
    writeFileSync(`${file}.new`, randomBytes(BYTES), { mode: 0o600 });
    renameSync(`${file}.new`, file);
  }
}

export function readRateLimitSecret(file: string): Buffer {
  const secret = readFileSync(file);
  if (secret.length !== BYTES) throw new Error(`${file} does not contain a complete secret`);
  return secret;
}
