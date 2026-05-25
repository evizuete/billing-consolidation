/**
 * HTTP interceptor that injects the MSAL access token into outgoing API
 * requests as `Authorization: Bearer ...`. In dev bypass mode (no MSAL),
 * it adds no header — the backend will read the actor from the request
 * body as before.
 *
 * The interceptor is async (we await getAccessToken). Token acquisition
 * is silent for active accounts; if the silent flow fails it triggers
 * an interactive redirect via MSAL, which means in-flight requests will
 * be cancelled. This is by design — interactive auth must be initiated
 * from a user action, not from a background API call.
 */
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { from, switchMap } from 'rxjs';

import { AuthService } from './auth.service';
import { API_BASE } from './api.service';


export const authInterceptor: HttpInterceptorFn = (req, next) => {
  // Don't intercept calls to other origins, and skip /auth-config which
  // must remain publicly accessible (it tells us whether auth is on).
  if (!req.url.startsWith(API_BASE)) return next(req);
  if (req.url.endsWith('/auth-config')) return next(req);

  const auth = inject(AuthService);

  // If we're in dev bypass, no token to attach.
  if (auth.authMode() !== 'msal') return next(req);

  return from(auth.getAccessToken()).pipe(
    switchMap(token => {
      if (!token) return next(req);
      const cloned = req.clone({
        setHeaders: { Authorization: `Bearer ${token}` },
      });
      return next(cloned);
    }),
  );
};
