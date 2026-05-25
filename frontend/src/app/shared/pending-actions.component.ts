import { Component, ChangeDetectionStrategy, input, inject } from '@angular/core';
import { Router } from '@angular/router';
import { PendingItem } from '../core/models';
import { PillComponent } from './pill.component';

@Component({
  selector: 'app-pending-actions',
  standalone: true,
  imports: [PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length === 0) {
      <div style="display:flex; align-items:center; gap:12px; padding:14px 18px; background:var(--emerald-50); border:1px solid var(--emerald-200); border-radius:var(--radius-xl);">
        <span class="material-icons" style="color:var(--emerald-700)">check_circle</span>
        <div style="flex:1">
          <div style="font-size:14px; font-weight:600; color:var(--emerald-700)">Sin acciones pendientes</div>
          <div style="font-size:12px; color:var(--emerald-700); opacity:.8">Todas las facturas del período están reconciliadas.</div>
        </div>
      </div>
    } @else {
      <div style="border:1px solid #fcd34d; background:linear-gradient(180deg, #fffbeb 0%, #ffffff 60%); border-radius:var(--radius-xl); overflow:hidden; box-shadow:var(--shadow-sm);">
        <div class="row" style="padding:14px 18px; border-bottom:1px solid #fcd34d; background:#fef3c7; gap:12px;">
          <span class="material-icons" style="color:#b45309">notifications_active</span>
          <div style="flex:1">
            <div style="font-size:14px; font-weight:600; color:#92400e">
              Requiere tu atención · {{ items().length }} {{ items().length === 1 ? 'asunto' : 'asuntos' }}
            </div>
            <div style="font-size:12px; color:#92400e; opacity:.85">
              @if (urgentCount() > 0) {
                {{ urgentCount() }} urgente{{ urgentCount() > 1 ? 's' : '' }} · resto de la lista no bloquea el cierre
              } @else {
                Ningún asunto urgente — revisa cuando puedas
              }
            </div>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" style="color:#92400e">
            <span class="material-icons">tune</span> Filtros
          </button>
        </div>

        <div style="padding:4px 0">
          @for (item of items(); track $index; let last = $last) {
            <button type="button" (click)="go(item.href)"
                    style="display:grid; grid-template-columns:36px 1fr auto auto; align-items:center; gap:14px; padding:12px 18px; border:none; background:transparent; width:100%; cursor:pointer; text-align:left; font-family:inherit; transition:background .15s;"
                    [style.borderBottom]="last ? 'none' : '1px solid var(--color-neutral-100)'"
                    (mouseenter)="hover($event, true)" (mouseleave)="hover($event, false)">
              <span style="width:32px; height:32px; border-radius:8px; display:inline-flex; align-items:center; justify-content:center; border:1px solid;"
                    [style.background]="item.urgency === 'urgent' ? 'var(--red-50)' : '#fff'"
                    [style.color]="item.urgency === 'urgent' ? 'var(--red-700)' : 'var(--color-muted-foreground)'"
                    [style.borderColor]="item.urgency === 'urgent' ? '#fca5a5' : 'var(--color-border)'">
                <span class="material-icons" style="font-size:18px">{{ item.icon }}</span>
              </span>
              <div>
                <div style="font-size:13.5px; font-weight:500; color:var(--color-foreground)">{{ item.title }}</div>
                <div style="font-size:12px; color:var(--color-muted-foreground); margin-top:1px">{{ item.sub }}</div>
              </div>
              <div class="row gap-2">
                @if (item.amount) {
                  <span style="font-size:13px; font-variant-numeric:tabular-nums; font-weight:600">{{ item.amount }}</span>
                }
                @switch (item.urgency) {
                  @case ('urgent') { <app-pill kind="err" icon="priority_high">Urgente</app-pill> }
                  @case ('soon')   { <app-pill kind="warn" icon="schedule">Próximo</app-pill> }
                  @case ('info')   { <app-pill kind="neutral" icon="info">Informativo</app-pill> }
                }
              </div>
              <span class="material-icons" style="color:var(--color-muted-foreground)">chevron_right</span>
            </button>
          }
        </div>
      </div>
    }
  `
})
export class PendingActionsComponent {
  readonly items = input.required<PendingItem[]>();
  private readonly router = inject(Router);

  urgentCount() { return this.items().filter(i => i.urgency === 'urgent').length; }

  go(href: string) { this.router.navigateByUrl(href); }

  hover(ev: MouseEvent, on: boolean) {
    (ev.currentTarget as HTMLElement).style.background = on ? 'var(--neutral-50)' : 'transparent';
  }
}
