import { Component, ChangeDetectionStrategy, signal, output, ElementRef, inject, HostListener } from '@angular/core';
import { Router } from '@angular/router';
import { PillComponent } from './pill.component';

interface Notif {
  id: string; when: string; day: 'hoy' | 'ayer' | 'antes'; unread: boolean;
  icon: string; kind: 'urgent' | 'warn' | 'ok' | 'info';
  title: string; sub: string; href: string;
}

const NOTIFICATIONS: Notif[] = [
  { id: 'n1', when: 'hace 12 min', day: 'hoy', unread: true, icon: 'verified_user', kind: 'urgent',
    title: 'Disputa pendiente de tu aprobación',
    sub: 'DISP-2026-03-BRT · 595,20 € · vence en 18 h',
    href: '/disputas/DISP-2026-03-BRT' },
  { id: 'n2', when: 'hace 1 h', day: 'hoy', unread: true, icon: 'gavel', kind: 'urgent',
    title: 'Factura Correos Express con discrepancia +7,2 %',
    sub: 'Supera el umbral de 2 % — abrir disputa o reconciliar',
    href: '/facturas' },
  { id: 'n3', when: 'hace 2 h', day: 'hoy', unread: true, icon: 'auto_awesome', kind: 'info',
    title: 'Factura IT-BRT 2604/26 recibida',
    sub: 'Extracción asistida completa · 482 líneas',
    href: '/facturas/F-BRT-2026-03' },
  { id: 'n4', when: 'ayer · 16:42', day: 'ayer', unread: false, icon: 'check_circle', kind: 'ok',
    title: 'Disputa DISP-2026-02-TLN aceptada',
    sub: 'Tourline ha abonado 410,30 € · cerrada automáticamente',
    href: '/disputas' },
  { id: 'n5', when: 'ayer · 10:08', day: 'ayer', unread: false, icon: 'schedule', kind: 'warn',
    title: 'Contrato Tourline vence en 11 días',
    sub: 'Renegociar o suspender operativa antes del próximo cierre',
    href: '/operadores/tourline' },
  { id: 'n6', when: '8 abr', day: 'antes', unread: false, icon: 'account_balance', kind: 'info',
    title: 'PO CP-2026-00417 generado en SAP',
    sub: 'Pedido contable estimado · 18.420,65 € · BRT marzo',
    href: '/facturas/F-BRT-2026-03' }
];

@Component({
  selector: 'app-notifications-popover',
  standalone: true,
  imports: [PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #pop class="notif-popover"
         style="position:absolute; top:calc(100% + 8px); right:0; width:420px; background:#fff; border:1px solid var(--color-border); border-radius:var(--radius-xl); box-shadow:var(--shadow-xl); z-index:60; overflow:hidden;">
      <div style="padding:14px 16px; border-bottom:1px solid var(--color-border);">
        <div class="row" style="justify-content:space-between">
          <div class="row gap-2">
            <b style="font-size:14px">Notificaciones</b>
            @if (unreadCount() > 0) {
              <app-pill kind="err">{{ unreadCount() }} sin leer</app-pill>
            }
          </div>
          <button class="btn btn-ghost btn-sm" type="button" style="font-size:12px; height:26px; padding:0 8px;">
            Marcar todas como leídas
          </button>
        </div>
        <div style="margin-top:10px">
          <div class="tabs-pill" style="width:100%; display:flex;">
            <button [class]="'tab-pill ' + (tab() === 'unread' ? 'is-active' : '')"
                    type="button" (click)="tab.set('unread')" style="flex:1">
              Sin leer ({{ unreadCount() }})
            </button>
            <button [class]="'tab-pill ' + (tab() === 'all' ? 'is-active' : '')"
                    type="button" (click)="tab.set('all')" style="flex:1">
              Todas ({{ all.length }})
            </button>
          </div>
        </div>
      </div>

      <div style="max-height:440px; overflow-y:auto;">
        @if (visible().length === 0) {
          <div style="padding:40px 20px; text-align:center;">
            <span class="material-icons" style="font-size:36px; color:var(--neutral-300)">done_all</span>
            <div style="font-size:13px; font-weight:500; margin-top:6px">Todo al día</div>
            <div class="muted" style="font-size:12px">No tienes notificaciones sin leer.</div>
          </div>
        } @else {
          @for (day of days(); track day) {
            <div>
              <div style="padding:8px 16px 4px; font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:.14em; color:var(--color-muted-foreground); background:var(--neutral-50); border-bottom:1px solid var(--color-neutral-100); border-top:1px solid var(--color-neutral-100);">
                {{ dayLabel[day] || day }}
              </div>
              @for (n of byDay(day); track n.id) {
                <button type="button" (click)="go(n.href)"
                        style="display:grid; grid-template-columns:32px 1fr auto; gap:12px; align-items:flex-start; padding:12px 16px; width:100%; text-align:left; border:none; cursor:pointer; font-family:inherit; position:relative; border-bottom:1px solid var(--color-neutral-100);"
                        [style.background]="n.unread ? 'rgba(16,185,129,.04)' : 'transparent'">
                  @if (n.unread) {
                    <span style="position:absolute; top:18px; left:6px; width:6px; height:6px; border-radius:50%; background:var(--emerald-500);"></span>
                  }
                  <span style="width:32px; height:32px; border-radius:8px; display:inline-flex; align-items:center; justify-content:center; border:1px solid; flex:none;"
                        [style.background]="iconBg(n.kind)"
                        [style.color]="iconFg(n.kind)"
                        [style.borderColor]="iconBorder(n.kind)">
                    <span class="material-icons" style="font-size:18px">{{ n.icon }}</span>
                  </span>
                  <div style="min-width:0">
                    <div style="font-size:13px; color:var(--color-foreground); line-height:1.35;"
                         [style.fontWeight]="n.unread ? 600 : 500">{{ n.title }}</div>
                    <div class="muted" style="font-size:12px; margin-top:2px; line-height:1.4;">{{ n.sub }}</div>
                  </div>
                  <span class="muted nowrap" style="font-size:11px; padding-top:2px">{{ n.when }}</span>
                </button>
              }
            </div>
          }
        }
      </div>

      <div class="row" style="padding:10px 16px; border-top:1px solid var(--color-border); background:var(--neutral-50); justify-content:space-between;">
        <button class="btn btn-ghost btn-sm" type="button" style="font-size:12px; height:28px">
          <span class="material-icons">tune</span> Preferencias
        </button>
        <button class="btn btn-ghost btn-sm" type="button" style="font-size:12px; height:28px"
                (click)="go('/notificaciones')">
          Ver todas <span class="material-icons">arrow_forward</span>
        </button>
      </div>
    </div>
  `
})
export class NotificationsPopoverComponent {
  readonly tab = signal<'unread' | 'all'>('unread');
  readonly close = output<void>();
  readonly all = NOTIFICATIONS;
  readonly dayLabel: Record<string, string> = { hoy: 'Hoy', ayer: 'Ayer', antes: 'Anteriores' };

  private readonly host = inject(ElementRef);
  private readonly router = inject(Router);

  visible() { return this.all.filter(n => this.tab() === 'all' || n.unread); }
  unreadCount() { return this.all.filter(n => n.unread).length; }
  days(): ('hoy' | 'ayer' | 'antes')[] {
    const set = new Set<'hoy' | 'ayer' | 'antes'>();
    for (const n of this.visible()) set.add(n.day);
    return Array.from(set);
  }
  byDay(d: 'hoy' | 'ayer' | 'antes') { return this.visible().filter(n => n.day === d); }

  go(href: string) {
    this.router.navigateByUrl(href);
    this.close.emit();
  }

  @HostListener('document:mousedown', ['$event'])
  onDoc(ev: MouseEvent) {
    if (!this.host.nativeElement.contains(ev.target)) this.close.emit();
  }

  @HostListener('document:keydown.escape')
  onEsc() { this.close.emit(); }

  iconBg(kind: string) {
    return kind === 'urgent' ? 'var(--red-50)'
         : kind === 'warn'   ? '#fef3c7'
         : kind === 'ok'     ? 'var(--emerald-50)'
         : 'var(--neutral-50)';
  }
  iconFg(kind: string) {
    return kind === 'urgent' ? 'var(--red-700)'
         : kind === 'warn'   ? '#b45309'
         : kind === 'ok'     ? 'var(--emerald-700)'
         : 'var(--color-muted-foreground)';
  }
  iconBorder(kind: string) {
    return kind === 'urgent' ? '#fca5a5'
         : kind === 'warn'   ? '#fcd34d'
         : kind === 'ok'     ? 'var(--emerald-200)'
         : 'var(--color-border)';
  }
}
