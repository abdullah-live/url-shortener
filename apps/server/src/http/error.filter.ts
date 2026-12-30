import { Catch, HttpException, Logger, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Response } from 'express';

/**
 * Database errors contain the values of the failed query, for example an email address.
 * This filter logs only the cause, so private data never reaches the logs.
 */
@Catch()
export class ErrorFilter extends BaseExceptionFilter {
  private readonly errors = new Logger(ErrorFilter.name);

  override catch(error: unknown, host: ArgumentsHost): void {
    if (error instanceof HttpException || isClientError(error)) {
      super.catch(error, host);
      return;
    }
    this.errors.error(describeError(error));
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return;
    response.status(500).json({ statusCode: 500, message: 'Something went wrong. Try again.' });
  }
}

/** For example a request body that is not valid JSON. Express marks these with a 4xx status. */
function isClientError(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500;
}

/** The text for the log, without private data. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'Unknown error';
  if (error.message.startsWith('Failed query')) {
    const cause = error.cause as { code?: string; message?: string } | undefined;
    return `Database query failed: ${cause?.code ?? ''} ${cause?.message ?? ''}`.trim();
  }
  return error.stack ?? error.message;
}
