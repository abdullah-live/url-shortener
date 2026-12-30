import { createHash } from 'node:crypto';
import { Controller, Get, Inject, Logger, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/auth.guard.js';
import { ClickRecorder } from '../clicks/click-recorder.js';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';
import { describeError } from '../http/error.filter.js';
import { RateLimiter } from '../limits/rate-limiter.js';
import { isPossibleCode } from './codes.js';
import { LinksService, type Target } from './links.service.js';

/** An unknown code uses up the limit 10 times faster: 30 per minute instead of 300. */
const EXTRA_COST_OF_UNKNOWN = 9;

const pages = {
  unknown: { status: 404, title: 'Short link not found', text: 'Check the address for typos.' },
  gone: { status: 410, title: 'This link is no longer available', text: 'It has ended.' },
  // Not 410, which means "gone for ever".
  paused: { status: 404, title: 'This link is paused', text: 'It may work again later.' },
  limited: { status: 429, title: 'Too many requests', text: 'Please try again in a minute.' },
  failed: { status: 503, title: 'Please try again', text: 'The link cannot be opened right now.' },
};

/** The brand colours. No file and no font, so this page works alone. */
const css =
  'body{max-width:38rem;margin:14vh auto;padding:1.25rem;background:#f8f7f4;color:#201f1d;font:1rem/1.5 system-ui,sans-serif}' +
  'h1{line-height:1.15;letter-spacing:-.04em}a{color:#ba390f}a:focus-visible{outline:3px solid;outline-offset:4px}' +
  '@media(prefers-color-scheme:dark){body{background:#161615;color:#faf8f4}a{color:#ff9369}}';
/** Browsers accept exactly this style and nothing else. */
const policy = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(css).digest('base64')}'`;

/** Caddy sends everything from the short-link host here, with /r in front of the path. */
@Public()
@Controller('r')
export class RedirectController {
  private readonly logger = new Logger(RedirectController.name);
  private readonly footer: string;

  constructor(
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(ClickRecorder) private readonly clicks: ClickRecorder,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.footer = `<p><a href="${config.APP_ORIGIN}/privacy">Privacy and reporting a bad link</a></p>`;
  }

  @Get(['', '*path'])
  async open(@Req() request: Request, @Res() response: Response): Promise<void> {
    // Every click must reach us, so that edits, expiry and statistics work.
    response.setHeader('Cache-Control', 'no-store');

    const target = await this.find(request.path.slice('/r/'.length), request.ip);
    if (target.result === 'found') {
      // "finish" comes after the answer is sent, so visitors never wait for statistics.
      // Programs use HEAD to check a link without opening it. That is not a click.
      if (request.method === 'GET') {
        response.once('finish', () => this.clicks.record(request, target.id));
      }
      response.status(302).setHeader('Location', target.url).end();
      return;
    }
    const { status, title, text } = pages[target.result];
    if (target.result === 'limited') response.setHeader('Retry-After', '60');
    response
      .status(status)
      .setHeader('Content-Security-Policy', policy)
      .setHeader('X-Content-Type-Options', 'nosniff')
      .type('html')
      .send(
        `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">` +
          `<title>${title}</title><style>${css}</style><h1>${title}</h1><p>${text}</p>${this.footer}</html>`,
      );
  }

  private async find(
    code: string,
    ip: string | undefined,
  ): Promise<Target | { result: 'failed' | 'limited' }> {
    if (!isPossibleCode(code)) return { result: 'unknown' };
    try {
      // Both questions go to Redis at the same time, so the limit costs no extra waiting.
      const [allowed, cached] = await Promise.all([
        this.limiter.allows('redirectsPerIp', ip),
        this.links.fromCache(code),
      ]);
      if (!allowed) return { result: 'limited' };
      const target = await this.links.resolve(code, cached);
      // Slows down people who try many codes to find other people's links.
      if (target.result === 'unknown') {
        await this.limiter.allows('redirectsPerIp', ip, EXTRA_COST_OF_UNKNOWN);
      }
      return target;
    } catch (error) {
      this.logger.error(describeError(error));
      return { result: 'failed' };
    }
  }
}
