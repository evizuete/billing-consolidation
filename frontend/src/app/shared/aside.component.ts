import { Component, ChangeDetectionStrategy, input, output, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { YodeymaMarkComponent } from './yodeyma-mark.component';

interface NavItem { label: string; href: string; icon: string; prefix: string; badge?: number; }
interface NavGroup { group: string; items: NavItem[]; }

const NAV: NavGroup[] = [
  {
    group: 'Operación', items: [
      { label: 'Panel de operaciones', href: '/operadores', icon: 'dashboard', prefix: '/operadores' },
      { label: 'Cadenas logísticas', href: '/cadenas', icon: 'hub', prefix: '/cadenas' },
      { label: 'Catálogo AT', href: '/catalogo-at', icon: 'category', prefix: '/catalogo-at' },
      { label: 'Salud widgets', href: '/widgets/salud', icon: 'monitor_heart', prefix: '/widgets/salud' },
      { label: 'Disputas', href: '/disputas', icon: 'gavel', prefix: '/disputas' },
      { label: 'Catálogos', href: '/catalogos', icon: 'inventory_2', prefix: '/catalogos' },
    ]
  },
  {
    group: 'Vistas demo (pendientes de cablear)', items: [
      { label: 'Tarificación', href: '/tarificacion', icon: 'calculate', prefix: '/tarificacion' },
    ]
  },
  {
    group: 'Sistema', items: [
      { label: 'Configuración', href: '/configuracion', icon: 'settings', prefix: '/configuracion' },
      { label: 'Perfil', href: '/perfil', icon: 'account_circle', prefix: '/perfil' }
    ]
  }
];

@Component({
  selector: 'app-aside',
  standalone: true,
  imports: [RouterLink, YodeymaMarkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div (click)="closed.emit()"
         style="position:fixed; inset:0; background:rgba(0,0,0,.4); z-index:40; transition:opacity .2s;"
         [style.opacity]="open() ? 1 : 0"
         [style.pointerEvents]="open() ? 'auto' : 'none'"></div>

    <aside style="position:fixed; top:0; left:0; bottom:0; z-index:50; width:264px; background:#fff; border-right:1px solid var(--color-border); transition:transform .25s ease; display:flex; flex-direction:column; padding:16px;"
           [style.transform]="open() ? 'translateX(0)' : 'translateX(-100%)'">

      <div class="row" style="justify-content:space-between; margin-bottom:18px;">
        <div class="brand-container">
          <app-yodeyma-mark [size]="28"/>
          <div class="brand">
            <span class="brand-name">YODEYMA</span>
            <span class="brand-position-line">Facturas Logística</span>
          </div>
        </div>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" (click)="closed.emit()" aria-label="Close">
          <span class="material-icons">close</span>
        </button>
      </div>

      <button class="btn btn-default" type="button" (click)="go('/operadores/nuevo')"
              style="width:100%; justify-content:flex-start;">
        <span class="material-icons">add</span>
        Alta de operador
      </button>

      <nav style="display:flex; flex-direction:column; margin-top:18px;">
        @for (group of nav; track group.group; let gi = $index) {
          <div [style.marginTop.px]="gi > 0 ? 8 : 0">
            @if (gi > 0) {
              <hr style="border:none; border-top:1px solid var(--color-border); margin:4px 0 12px;">
            }
            <p style="font-size:10px; text-transform:uppercase; letter-spacing:.16em; color:var(--color-neutral-400); padding:0 8px; margin:0 0 6px; font-weight:600;">
              {{ group.group }}
            </p>
            @for (it of group.items; track it.href) {
              <a [routerLink]="it.href" (click)="closed.emit()"
                 style="display:flex; align-items:center; gap:10px; padding:8px 10px; border-radius:var(--radius-md); font-size:13px; margin-bottom:2px; text-decoration:none; transition:background-color .15s, color .15s;"
                 [style.background]="isActive(it) ? 'var(--color-emerald-50)' : 'transparent'"
                 [style.color]="isActive(it) ? 'var(--color-emerald-700)' : 'var(--color-neutral-600)'"
                 [style.fontWeight]="isActive(it) ? 500 : 400">
                <span class="material-icons" style="font-size:18px">{{ it.icon }}</span>
                <span style="flex:1">{{ it.label }}</span>
                @if (it.badge) {
                  <span style="background:var(--red-500); color:#fff; font-size:10px; font-weight:600; padding:0 6px; border-radius:9999px; min-width:18px; height:16px; display:inline-flex; align-items:center; justify-content:center;">{{ it.badge }}</span>
                }
              </a>
            }
          </div>
        }
      </nav>

      <div style="flex:1"></div>
      <div style="padding:10px 12px; background:var(--neutral-50); border:1px solid var(--color-border); border-radius:var(--radius-md); font-size:11px; color:var(--color-muted-foreground);">
        <div style="font-weight:600; color:var(--color-foreground); margin-bottom:2px">Cierre del período</div>
        Marzo 2026 — facturas pendientes: <b>4</b>
      </div>
      <div class="muted" style="font-size:11px; padding:8px 4px 0">v0.1.0 · Yodeyma 2026</div>
    </aside>
  `
})
export class AsideComponent {
  readonly open = input.required<boolean>();
  readonly route = input.required<string>();
  readonly closed = output<void>();

  readonly nav = NAV;
  private readonly router = inject(Router);

  isActive(it: NavItem) {
    const r = this.route();
    return r === it.href || r.startsWith(it.prefix);
  }

  go(href: string) {
    this.router.navigateByUrl(href);
    this.closed.emit();
  }
}
