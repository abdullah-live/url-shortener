import { HttpErrorResponse } from '@angular/common/http';

/** The explanation from the server, or a general message if there is none. */
export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status >= 400 && error.status !== 500) {
    const message: unknown = error.error?.message;
    if (typeof message === 'string') return message;
  }
  return 'The server does not answer. Try again in a moment.';
}
