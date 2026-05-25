/**
 * Route guard: enforces authentication.
 *
 * - **MSAL mode**: if user has no active account, triggers login redirect.
 *   Returns `false` so the router cancels the navigation (the redirect
 *   to Azure AD will navigate away anyway).
 * - **Dev bypass**: always allows (the switcher in the header is enough
 *   to identify the user for the backend).
 *
 * Use on protected routes by adding `canActivate: [authGuard]`. For now
 * we apply it broadly to all routes except the implicit landing page,
 * which is acceptable for an internal tool. The /auth-config endpoint
 * remains public for the boot-time check.
 */
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = async (_route, _state) => {
  const auth = inject(AuthService);

  // Ensure init has finished (APP_INITIALIZER should have run, but just in case)
  if (!auth.initialized()) await auth.ensureInitialized();

  // Dev bypass → always allowed
  if (auth.authMode() === 'dev_bypass') return true;

  // MSAL → require active account
  if (auth.isLoggedIn()) return true;

  // No account: trigger login redirect and cancel current navigation
  try {
    await auth.login();
  } catch (err) {
    console.error('[guard] login redirect failed', err);
  }
  return false;
};
