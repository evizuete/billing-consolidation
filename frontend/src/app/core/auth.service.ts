/**
 * Authentication service with two modes:
 *
 *   1. **MSAL mode** — when /auth-config from backend reports auth_enabled=true.
 *      Uses @azure/msal-browser to handle login, token acquisition, and refresh.
 *      Current user identity comes from the ID token / /me endpoint.
 *
 *   2. **Dev bypass** — when backend reports auth_enabled=false.
 *      Mantains the manual switcher (María Esteban / C. Romero) used during
 *      development before Azure AD was wired up. localStorage persists the
 *      selection between reloads.
 *
 * The mode is decided at app boot — see ensureInitialized(). The rest of the
 * application interacts with this service through the same API regardless of
 * mode (currentUser(), isOperationsManager(), setCurrentUser()).
 */
import { Injectable, signal, computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  PublicClientApplication, IPublicClientApplication, Configuration,
  AccountInfo, AuthenticationResult, BrowserCacheLocation,
  LogLevel,
} from '@azure/msal-browser';

import { API_BASE } from './api.service';


export const OPERATIONS_MANAGER = 'María Esteban';
export const ALL_USERS = ['María Esteban', 'C. Romero'] as const;

const STORAGE_KEY = 'yodeyma.currentUser';

interface AuthConfigResponse {
  auth_enabled: boolean;
  azure_tenant_id: string | null;
  azure_client_id: string | null;
  azure_audience: string | null;
}

interface MeResponse {
  actor: string;
  upn: string | null;
  oid: string | null;
  roles: string[];
  is_operations_manager: boolean;
  auth_mode: 'msal' | 'dev_bypass';
}


@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  /** True once we've fetched /auth-config and (if needed) MSAL is ready. */
  readonly initialized = signal(false);

  /** 'msal' | 'dev_bypass' | null (still loading). */
  readonly authMode = signal<'msal' | 'dev_bypass' | null>(null);

  /** Display name of the current user. In dev mode it's the switcher value;
   *  in MSAL mode it's the .name claim from the ID token. */
  readonly currentUser = signal<string>(this._loadStorage());

  /** App roles assigned to the current user (MSAL mode). In dev bypass we
   *  derive a synthetic role list from the switcher: María → ['OperationsManager']. */
  readonly roles = signal<string[]>([]);

  /** True if the user can perform OM-only actions. */
  readonly isOperationsManager = computed(() => {
    if (this.authMode() === 'msal') {
      return this.roles().includes('OperationsManager');
    }
    // Dev bypass: legacy logic
    return this.currentUser() === OPERATIONS_MANAGER;
  });

  private msalInstance: IPublicClientApplication | null = null;
  private azureClientId: string | null = null;

  /** Idempotent boot. Called from app.config.ts via APP_INITIALIZER. */
  async ensureInitialized(): Promise<void> {
    if (this.initialized()) return;
    let cfg: AuthConfigResponse;
    try {
      cfg = await firstValueFrom(this.http.get<AuthConfigResponse>(`${API_BASE}/auth-config`));
    } catch (err) {
      console.warn('[auth] /auth-config not reachable, falling back to dev mode', err);
      this.authMode.set('dev_bypass');
      this.initialized.set(true);
      return;
    }

    if (!cfg.auth_enabled || !cfg.azure_client_id || !cfg.azure_tenant_id) {
      this.authMode.set('dev_bypass');
      this.initialized.set(true);
      // Persist switcher selection
      this._persistOnChange();
      return;
    }

    // MSAL mode
    this.authMode.set('msal');
    this.azureClientId = cfg.azure_client_id;
    const msalConfig: Configuration = {
      auth: {
        clientId: cfg.azure_client_id,
        authority: `https://login.microsoftonline.com/${cfg.azure_tenant_id}`,
        redirectUri: window.location.origin,
        postLogoutRedirectUri: window.location.origin,
      },
      cache: {
        cacheLocation: BrowserCacheLocation.LocalStorage,
      },
      system: {
        loggerOptions: {
          logLevel: LogLevel.Warning,
          loggerCallback: (level, message) => {
            if (level <= LogLevel.Warning) {
              console.warn('[msal]', message);
            }
          },
          piiLoggingEnabled: false,
        },
      },
    };
    this.msalInstance = new PublicClientApplication(msalConfig);
    await this.msalInstance.initialize();

    // Handle the redirect if we're returning from Azure AD's login page
    await this.msalInstance.handleRedirectPromise();

    // Pick the active account (most recent successful login)
    const accounts = this.msalInstance.getAllAccounts();
    if (accounts.length > 0) {
      this.msalInstance.setActiveAccount(accounts[0]);
      await this._refreshMeFromBackend();
    }

    this.initialized.set(true);
  }

  /** Trigger MSAL redirect login. After Azure AD redirects back, the boot
   *  flow above will pick up the new account automatically. */
  async login(): Promise<void> {
    if (!this.msalInstance) {
      throw new Error('MSAL not initialized; running in dev mode');
    }
    await this.msalInstance.loginRedirect({
      scopes: this.azureClientId ? [`api://${this.azureClientId}/.default`] : ['User.Read'],
    });
  }

  /** Sign the user out and redirect to a public page. */
  async logout(): Promise<void> {
    if (!this.msalInstance) {
      // Dev bypass: just clear the switcher
      this.currentUser.set(OPERATIONS_MANAGER);
      return;
    }
    await this.msalInstance.logoutRedirect();
  }

  /** Used by the HTTP interceptor to attach a Bearer token. Returns null
   *  in dev bypass — the interceptor then sends no Authorization header. */
  async getAccessToken(): Promise<string | null> {
    if (!this.msalInstance || this.authMode() !== 'msal') return null;

    const account = this.msalInstance.getActiveAccount();
    if (!account) return null;

    const scope = this.azureClientId
      ? `api://${this.azureClientId}/.default`
      : 'User.Read';

    try {
      const result: AuthenticationResult = await this.msalInstance.acquireTokenSilent({
        scopes: [scope],
        account,
      });
      return result.accessToken;
    } catch (err) {
      // Silent failure usually means token expired and refresh requires interaction
      console.warn('[auth] acquireTokenSilent failed, redirecting', err);
      await this.msalInstance.acquireTokenRedirect({ scopes: [scope], account });
      return null;
    }
  }

  /** Switch user in dev bypass mode. No-op in MSAL mode. */
  setCurrentUser(name: string): void {
    if (this.authMode() === 'msal') {
      console.warn('setCurrentUser ignored in MSAL mode — use logout/login');
      return;
    }
    this.currentUser.set(name);
  }

  /** Whether the current account in MSAL is logged in. False in dev bypass
   *  (which is always "logged in" as the switcher value). */
  readonly isLoggedIn = computed(() => {
    if (this.authMode() === 'dev_bypass') return true;
    return !!this.msalInstance?.getActiveAccount();
  });

  // ─── Private ─────────────────────────────────────────────────────
  private async _refreshMeFromBackend(): Promise<void> {
    try {
      const token = await this.getAccessToken();
      if (!token) return;
      const me = await firstValueFrom(this.http.get<MeResponse>(
        `${API_BASE}/me`,
        { headers: { Authorization: `Bearer ${token}` } },
      ));
      this.currentUser.set(me.actor);
      this.roles.set(me.roles);
    } catch (err) {
      console.error('[auth] /me failed', err);
    }
  }

  private _loadStorage(): string {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored && (ALL_USERS as readonly string[]).includes(stored)) return stored;
    } catch { /* ignore */ }
    return OPERATIONS_MANAGER;
  }

  private _persistOnChange(): void {
    // Persist switcher on every change in dev mode (signals don't have a
    // built-in way to react to changes without effect(), so we hook it here
    // via a small subscription pattern).
    // We use a manual approach: anywhere setCurrentUser is called we could
    // persist directly, but doing it in a single effect is cleaner.
    import('@angular/core').then(({ effect }) => {
      // Need an injection context; do this via a wrapper component instead
      // (see app.config.ts where AuthService is provided)
    });
    // Instead, override setCurrentUser to persist:
    const original = this.setCurrentUser.bind(this);
    this.setCurrentUser = (name: string) => {
      original(name);
      try { localStorage.setItem(STORAGE_KEY, name); } catch { /* ignore */ }
    };
  }
}
