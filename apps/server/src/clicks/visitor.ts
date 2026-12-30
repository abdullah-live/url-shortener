import { isIP } from 'node:net';
import { isbot } from 'isbot';
import type { Device } from './click.js';

/** A rough answer is enough for a chart. New iPads say they are a Mac, so they count as desktop. */
export function deviceOf(userAgent: string | undefined): Device {
  // Every browser sends this header. Scripts often do not.
  if (!userAgent || isbot(userAgent)) return 'bot';
  // Android phones say "Mobile", Android tablets do not.
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(userAgent)) return 'tablet';
  if (/Mobi|iPhone|iPod/i.test(userAgent)) return 'mobile';
  return 'desktop';
}

/** The website name comes first and has at most 253 characters. Reading a very long text is slow. */
const MAX_REFERRER_LENGTH = 512;

/**
 * Only the website name, because the full address may contain private data.
 * Returns empty text if there is none. IP addresses and local names are private too.
 */
export function referrerOf(header: string | undefined): string {
  const address = header && URL.parse(header.slice(0, MAX_REFERRER_LENGTH));
  if (!address) return '';
  const { protocol, hostname } = address;
  if (protocol !== 'https:' && protocol !== 'http:') return '';
  const host = hostname.replace(/\.$/, '').replace(/^www\./, '');
  return host.includes('.') && !isIP(host) && host.length <= 253 ? host : '';
}
