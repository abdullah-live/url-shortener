import { randomInt } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const LENGTH = 7;

/** Seven random characters: 62^7, about 3.5 trillion possible codes. */
export function randomCode(): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/** The shape of every code we could have created. Anything else needs no database query. */
export const isPossibleCode = (code: string): boolean => /^[A-Za-z0-9-]{4,32}$/.test(code);

// Names that could trick people into trusting a link.
const misleading = new Set([
  ...['admin', 'account', 'billing', 'help', 'login', 'official', 'password', 'payment'],
  ...['security', 'signin', 'support', 'verify', 'verification', 'wallet'],
  ...['amazon', 'apple', 'facebook', 'github', 'google', 'icloud', 'instagram', 'microsoft'],
  ...['netflix', 'paypal', 'sparkasse', 'whatsapp', 'dhl', 'youtube', 'linkedin', 'tiktok'],
]);

/** Checks each part, so "paypal-login" is misleading but "pineapple" is not. */
export const isMisleading = (name: string): boolean =>
  name.split('-').some((part) => misleading.has(part));
