import { Component, ChangeDetectionStrategy, inject, signal, effect, computed } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { NotificationRead, NotificationSummary } from '../core/api-models';

/**
 * Bell icon + dropdown popover en la cabecera.
 *
 * Polling cada 60s del endpoint /notifications (recipient = currentUser). El
 * polling es naive — si el usuario tiene el popover abierto, el refresco al
 * marcar como leído es inmediato; cuando lo cierra el siguiente poll trae
 * los nuevos. Sin WebSocket por simplicidad: añadirlo es un upgrade no-breaking.
 *
 * Cuando hay >0 no leídas, muestra badge rojo sobre la campana. Click → abre
 * popover con las últimas 20. Click en un item → mark-read + navega al
 * link_path. Click "Marcar todas leídas" → mark-read sin ids.
 */
@Component({
  selector: 'app-notifications-bell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .wrap { position: relative; }
    .btn-bell { background: transparent; border: none; cursor: pointer; padding: 6px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; color: var(--color-foreground); }
    .btn-bell:hover { background: var(--color-neutral-100); }
    .badge { position: absolute; top: 2px; right: 2px; background: var(--rose-600, #e11d48); color: white; font-size: 10px; font-weight: 700; min-width: 16px; height: 16px; border-radius: 8px; padding: 0 4px; display: inline-flex; align-items: center; justify-content: center; pointer-events: none; }

    .popover { position: absolute; top: calc(100% + 6px); right: 0; min-width: 360px; max-width: 420px; background: white; border: 1px solid var(--color-border); border-radius: 8px; box-shadow: 0 10px 24px rgba(0,0,0,0.10); z-index: 60; }
    .popover-head { padding: 10px 14px; border-bottom: 1px solid var(--color-border); display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .popover-head h4 { margin: 0; font-size: 13px; }
    .popover-head .mark-all { background: transparent; border: none; color: var(--info-700, #1d4ed8); font-size: 11px; cursor: pointer; padding: 0; font-family: inherit; }
    .popover-head .mark-all:hover { text-decoration: underline; }
    .popover-head .mark-all:disabled { color: var(--color-muted-foreground); cursor: default; text-decoration: none; }
    .popover-list { max-height: 480px; overflow-y: auto; }
    .item { padding: 10px 14px; border-bottom: 1px solid var(--color-border); cursor: pointer; display: block; text-decoration: none; color: inherit; }
    .item:last-child { border-bottom: none; }
    .item:hover { background: var(--color-neutral-50); }
    .item.unread { background: var(--color-info-soft, #eff6ff); }
    .item.unread:hover { background: var(--color-info-soft-h, #dbeafe); }
    .item-title { font-size: 12px; font-weight: 600; line-height: 1.3; }
    .item-body  { font-size: 11px; color: var(--color-muted-foreground); margin-top: 3px; line-height: 1.35; white-space: pre-line; max-height: 56px; overflow: hidden; }
    .item-time  { font-size: 10px; color: var(--color-muted-foreground); margin-top: 4px; }
    .empty { padding: 30px 14px; text-align: center; color: var(--color-muted-foreground); font-size: 12px; }

    .icon-kind { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%; margin-right: 6px; vertical-align: middle; }
    .icon-kind .material-icons { font-size: 12px !important; color: white; }
    .icon-recon  { background: var(--info-500, #3b82f6); }
    .icon-drift  { background: var(--rose-600, #e11d48); }
    .icon-dispute { background: var(--amber-500, #f59e0b); }
    .icon-operator { background: var(--emerald-500, #10b981); }
    .icon-other { background: var(--color-muted-foreground); }
  `],
  template: `
    <div class="wrap">
      <button class="btn-bell" type="button" (click)="toggle()"
              [attr.aria-label]="'Notificaciones (' + summary().unread_count + ' sin leer)'">
        <span class="material-icons" style="font-size:20px;">notifications</span>
        @if (summary().unread_count > 0) {
          <span class="badge">{{ summary().unread_count > 99 ? '99+' : summary().unread_count }}</span>
        }
      </button>

      @if (open()) {
        <!-- Click outside catcher -->
        <div style="position:fixed; inset:0; z-index:55;" (click)="open.set(false)"></div>

        <div class="popover" (click)="$event.stopPropagation()">
          <div class="popover-head">
            <h4>Notificaciones</h4>
            <button class="mark-all" type="button"
                    [disabled]="summary().unread_count === 0 || marking()"
                    (click)="markAllRead()">
              @if (marking()) { Marcando… }
              @else { Marcar todas como leídas }
            </button>
          </div>
          <div class="popover-list">
            @if (summary().items.length === 0) {
              <div class="empty">
                <span class="material-icons" style="font-size:28px; color: var(--color-neutral-300);">inbox</span>
                <div style="margin-top: 8px;">No hay notificaciones aún.</div>
              </div>
            } @else {
              @for (n of summary().items; track n.id) {
                <a class="item"
                   [class.unread]="!n.read_at"
                   [routerLink]="n.link_path"
                   (click)="onItemClick(n)">
                  <div class="item-title">
                    <span class="icon-kind" [class]="iconClass(n.kind)">
                      <span class="material-icons">{{ iconName(n.kind) }}</span>
                    </span>
                    {{ n.title }}
                  </div>
                  @if (n.body) {
                    <div class="item-body">{{ n.body }}</div>
                  }
                  <div class="item-time">{{ relativeTime(n.created_at) }}</div>
                </a>
              }
            }
          </div>
        </div>
      }
    </div>
  `,
  imports: [RouterLink],
})
export class NotificationsBellComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly open = signal(false);
  readonly marking = signal(false);
  readonly summary = signal<NotificationSummary>({
    unread_count: 0, total_count: 0, items: [],
  });

  private pollHandle: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // Re-fetch al cambiar de usuario o al boot
    effect(() => {
      const u = this.auth.currentUser();
      if (u) this.refresh();
    });
    // Polling cada 60s
    this.pollHandle = setInterval(() => this.refresh(), 60_000);
  }

  ngOnDestroy(): void {
    if (this.pollHandle) clearInterval(this.pollHandle);
  }

  toggle(): void {
    this.open.update(o => !o);
    if (this.open()) this.refresh();
  }

  refresh(): void {
    const me = this.auth.currentUser();
    if (!me) return;
    this.api.getNotifications(me, 20, false).subscribe({
      next: s => this.summary.set(s),
      error: () => { /* silent: cabecera no debe romper la app si /notifications falla */ },
    });
  }

  markAllRead(): void {
    this.marking.set(true);
    const me = this.auth.currentUser();
    this.api.markNotificationsRead(me).subscribe({
      next: s => { this.summary.set(s); this.marking.set(false); },
      error: () => { this.marking.set(false); },
    });
  }

  onItemClick(n: { id: number; read_at: string | null; link_path: string | null }): void {
    this.open.set(false);
    if (!n.read_at) {
      const me = this.auth.currentUser();
      this.api.markNotificationsRead(me, [n.id]).subscribe({
        next: s => this.summary.set(s),
        error: () => { /* ignore — navegamos igualmente */ },
      });
    }
  }

  iconName(kind: string): string {
    switch (kind) {
      case 'reconciliation_created': return 'receipt_long';
      case 'drift_detected':         return 'warning';
      case 'dispute_state_changed':  return 'gavel';
      case 'operator_changed':       return 'swap_horiz';
      default:                       return 'circle';
    }
  }
  iconClass(kind: string): string {
    switch (kind) {
      case 'reconciliation_created': return 'icon-recon';
      case 'drift_detected':         return 'icon-drift';
      case 'dispute_state_changed':  return 'icon-dispute';
      case 'operator_changed':       return 'icon-operator';
      default:                       return 'icon-other';
    }
  }

  relativeTime(iso: string): string {
    const d = new Date(iso);
    const diffMin = (Date.now() - d.getTime()) / 60_000;
    if (diffMin < 1) return 'ahora mismo';
    if (diffMin < 60) return `hace ${Math.floor(diffMin)} min`;
    const diffHr = diffMin / 60;
    if (diffHr < 24) return `hace ${Math.floor(diffHr)} h`;
    const diffDay = diffHr / 24;
    if (diffDay < 7) return `hace ${Math.floor(diffDay)} d`;
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  }
}
