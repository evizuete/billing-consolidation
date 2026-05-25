import { Component, ChangeDetectionStrategy, inject, signal, computed, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService, ALL_USERS, OPERATIONS_MANAGER } from '../core/auth.service';
import { YodeymaMarkComponent } from './yodeyma-mark.component';
import { NotificationsBellComponent } from './notifications-bell.component';
import { ProfilePopoverComponent } from './profile-popover.component';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, YodeymaMarkComponent, NotificationsBellComponent, ProfilePopoverComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header style="position:sticky; top:0; z-index:30; height:52px; background:#fff; border-bottom:1px solid var(--color-border); display:flex; align-items:center; justify-content:space-between; padding:0 16px;">
      <div class="row gap-3">
        <button class="btn btn-chrome btn-sm btn-icon" type="button" (click)="menu.emit()" aria-label="Menu">
          <span class="material-icons">menu</span>
        </button>
        <a routerLink="/operadores" class="brand-container" style="text-decoration:none;">
          <app-yodeyma-mark [size]="26"/>
          <div class="brand">
            <span class="brand-name">YODEYMA</span>
            <span class="brand-position-line">Facturas Logística</span>
          </div>
        </a>
      </div>

      <div class="row gap-2" style="flex:1; justify-content:center; max-width:520px;">
        <div class="row gap-2"
             style="height:34px; padding:0 12px; background:var(--color-neutral-50); border:1px solid var(--color-border); border-radius:9999px; font-size:12px; color:var(--color-muted-foreground); width:100%; max-width:360px;">
          <span class="material-icons" style="font-size:16px">search</span>
          <span style="flex:1">Buscar operador, factura, pedido…</span>
          <span class="mono" style="font-size:10px; padding:2px 6px; background:#fff; border:1px solid var(--color-border); border-radius:4px;">⌘K</span>
        </div>
      </div>

      <div class="row gap-3">
        <!-- Identidad del usuario actual -->
        @if (auth.authMode() === 'dev_bypass') {
          <!-- Dev: selector entre María y C. Romero -->
          <div class="row gap-2" style="padding:4px 10px; background:var(--color-neutral-50); border:1px solid var(--color-border); border-radius:20px;">
            <span style="font-size:11px; color:var(--color-muted-foreground);" title="Modo desarrollo: sin auth real">Dev</span>
            <select [value]="auth.currentUser()"
                    (change)="auth.setCurrentUser($any($event.target).value)"
                    style="background:transparent; border:none; font-size:12px; font-weight:600; color:var(--color-foreground); padding:0; cursor:pointer; font-family:inherit;">
              @for (u of users; track u) {
                <option [value]="u">{{ u }}{{ u === OPS_MANAGER ? ' (Ops Manager)' : '' }}</option>
              }
            </select>
          </div>
        } @else if (auth.authMode() === 'msal') {
          <!-- MSAL: identidad real, no editable -->
          <div class="row gap-2" style="padding:4px 10px; background:var(--color-neutral-50); border:1px solid var(--color-border); border-radius:20px;">
            <span style="font-size:11px; color:var(--color-muted-foreground);">
              <span class="material-icons" style="font-size:11px; vertical-align:middle;">verified_user</span>
            </span>
            <span style="font-size:12px; font-weight:600;">{{ auth.currentUser() }}</span>
            @if (auth.isOperationsManager()) {
              <span style="font-size:10px; padding:1px 6px; background:var(--emerald-100); color:var(--emerald-700); border-radius:8px; font-weight:600;">OM</span>
            }
            <button type="button" (click)="auth.logout()" title="Cerrar sesión"
                    style="background:transparent; border:none; padding:0 4px; cursor:pointer;">
              <span class="material-icons" style="font-size:14px; color:var(--color-muted-foreground);">logout</span>
            </button>
          </div>
        }

        <app-notifications-bell/>
        <div style="position:relative">
          <button type="button" (click)="toggleProfile()" aria-label="Profile"
                  [style.background]="initialsBg()"
                  [style.color]="initialsFg()"
                  style="width:32px; height:32px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:500; cursor:pointer; padding:0; font-family:inherit; border:2px solid transparent;"
                  [style.border]="profileOpen() ? '2px solid var(--color-foreground)' : '2px solid transparent'">
            {{ initials() }}
          </button>
          @if (profileOpen()) {
            <app-profile-popover (close)="profileOpen.set(false)"/>
          }
        </div>
      </div>
    </header>
  `
})
export class HeaderComponent {
  readonly auth = inject(AuthService);
  readonly users = ALL_USERS;
  readonly OPS_MANAGER = OPERATIONS_MANAGER;

  readonly notifOpen = signal(false);
  readonly profileOpen = signal(false);
  readonly menu = output<void>();

  readonly initials = computed(() => {
    const name = this.auth.currentUser();
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  });
  readonly initialsBg = computed(() =>
    this.auth.isOperationsManager() ? 'var(--emerald-100, #d1fae5)' : 'var(--violet-100)');
  readonly initialsFg = computed(() =>
    this.auth.isOperationsManager() ? 'var(--emerald-700, #047857)' : 'var(--violet-800)');

  toggleNotif() { this.notifOpen.update(v => !v); this.profileOpen.set(false); }
  toggleProfile() { this.profileOpen.update(v => !v); this.notifOpen.set(false); }
}
