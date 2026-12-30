import type { CookieOptions, Request } from 'express';

export const SESSION_DAYS = 7;

/**
 * With HTTPS, the cookie is "Secure" and the __Host- prefix ties it to this one host.
 * Local development uses plain HTTP, where browsers may refuse such cookies.
 */
export function sessionCookie(appOrigin: string): { name: string; options: CookieOptions } {
  const secure = appOrigin.startsWith('https://');
  return {
    name: secure ? '__Host-session' : 'session',
    options: { httpOnly: true, secure, sameSite: 'lax', path: '/' },
  };
}

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const split = part.indexOf('=');
    if (split > 0 && part.slice(0, split).trim() === name) return part.slice(split + 1).trim();
  }
  return undefined;
}
