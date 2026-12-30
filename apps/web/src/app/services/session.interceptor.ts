import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { AuthService } from './auth.service';

/** Goes to the login page when the session has ended while the app was open. */
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  // These answer 401 for a wrong password or a visitor. That is normal.
  if (request.url.startsWith('/api/auth/') || request.url === '/api/me') return next(request);

  const auth = inject(AuthService);
  const router = inject(Router);
  return next(request).pipe(
    tap({
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          auth.sessionEnded();
          void router.navigateByUrl('/login');
        }
      },
    }),
  );
};
