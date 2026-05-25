import { Component, ChangeDetectionStrategy, signal, output, ElementRef, inject, HostListener } from '@angular/core';
import { Router } from '@angular/router';

interface ItemProps { icon: string; label: string; badge?: string; danger?: boolean; onClick?: () => void; }

@Component({
  selector: 'app-profile-popover',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #pop
         style="position:absolute; top:calc(100% + 8px); right:0; width:320px; background:#fff; border:1px solid var(--color-border); border-radius:var(--radius-xl); box-shadow:var(--shadow-xl); z-index:60; overflow:hidden;">

      <div style="padding:16px 16px 14px; background:linear-gradient(180deg, var(--neutral-50) 0%, #fff 100%); border-bottom:1px solid var(--color-border);">
        <div class="row gap-3">
          <div style="width:44px; height:44px; border-radius:50%; background:var(--violet-100); color:var(--violet-800); display:flex; align-items:center; justify-content:center; font-size:15px; font-weight:600; flex:none;">CR</div>
          <div style="flex:1; min-width:0">
            <div style="font-size:14px; font-weight:600">Carlos Romero</div>
            <div class="muted" style="font-size:12px">Logistics Analyst · Supply Chain</div>
            <div class="muted" style="font-size:11px; margin-top:2px">c.romero&#64;yodeyma.com</div>
          </div>
        </div>

        <div style="margin-top:12px; padding:8px 10px; background:#fff; border:1px solid var(--color-border); border-radius:var(--radius-md); display:flex; align-items:center; gap:10px;">
          <svg width="20" height="20" viewBox="0 0 23 23" style="flex:none">
            <path fill="#F25022" d="M1 1h10v10H1z"/>
            <path fill="#7FBA00" d="M12 1h10v10H12z"/>
            <path fill="#00A4EF" d="M1 12h10v10H1z"/>
            <path fill="#FFB900" d="M12 12h10v10H12z"/>
          </svg>
          <div style="flex:1; font-size:11.5px; line-height:1.4;">
            <b>Gestionado por Microsoft Entra ID</b>
            <div class="muted" style="font-size:11px">Datos personales y roles sincronizados con el directorio corporativo.</div>
          </div>
        </div>
      </div>

      <div style="padding:8px 8px 6px">
        <button type="button" class="profile-item" (click)="go('/disputas')">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">verified_user</span>
          <span style="flex:1; font-size:13px; text-align:left">Mis aprobaciones</span>
          <span class="pill pill-err" style="padding:1px 8px; font-size:10px">2</span>
        </button>
        <button type="button" class="profile-item" (click)="go('/disputas')">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">gavel</span>
          <span style="flex:1; font-size:13px; text-align:left">Disputas asignadas a mí</span>
          <span class="pill pill-err" style="padding:1px 8px; font-size:10px">5</span>
        </button>
        <button type="button" class="profile-item" (click)="go('/disputas')">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">history</span>
          <span style="flex:1; font-size:13px; text-align:left">Mi actividad reciente</span>
        </button>
      </div>

      <hr style="border:none; border-top:1px solid var(--color-neutral-100); margin:0">

      <div style="padding:8px 8px 6px">
        <div style="padding:4px 10px 4px; font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:.14em; color:var(--color-muted-foreground)">Preferencias</div>
        <div style="display:flex; align-items:center; gap:10px; padding:8px 10px;">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">language</span>
          <span style="flex:1; font-size:13px">Idioma</span>
          <span class="muted" style="font-size:12px">Español</span>
        </div>
        <div style="display:flex; align-items:center; gap:10px; padding:8px 10px;">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">palette</span>
          <span style="flex:1; font-size:13px">Tema</span>
          <div class="tabs-pill" style="padding:2px;">
            @for (o of themes; track o.v) {
              <button type="button"
                      [class]="'tab-pill ' + (theme() === o.v ? 'is-active' : '')"
                      (click)="theme.set(o.v)"
                      style="padding:4px 8px" [title]="o.v">
                <span class="material-icons" style="font-size:14px">{{ o.i }}</span>
              </button>
            }
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:10px; padding:8px 10px;">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">notifications</span>
          <span style="flex:1; font-size:13px">Notificaciones por email</span>
          <span class="pill pill-ok" style="padding:1px 8px; font-size:10px">Activado</span>
        </div>
      </div>

      <hr style="border:none; border-top:1px solid var(--color-neutral-100); margin:0">

      <div style="padding:8px 8px 12px">
        <button type="button" class="profile-item">
          <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">help_outline</span>
          <span style="flex:1; font-size:13px; text-align:left">Ayuda y atajos</span>
        </button>
        <button type="button" class="profile-item profile-item-danger">
          <span class="material-icons" style="font-size:18px; color:var(--red-700)">logout</span>
          <span style="flex:1; font-size:13px; text-align:left; color:var(--red-700)">Cerrar sesión</span>
        </button>
        <div class="muted" style="padding:8px 10px 0; font-size:10px">v0.1.0 · Sesión iniciada hace 4 h · IP corporativa</div>
      </div>
    </div>
  `,
  styles: [`
    .profile-item {
      display: flex; align-items: center; gap: 10px;
      padding: 8px 10px;
      width: 100%; border: none; background: transparent;
      cursor: pointer; font-family: inherit;
      border-radius: var(--radius-md);
      color: var(--color-foreground);
    }
    .profile-item:hover { background: var(--neutral-50); }
    .profile-item-danger:hover { background: var(--red-50); }
  `]
})
export class ProfilePopoverComponent {
  readonly theme = signal<'light' | 'dark' | 'auto'>('light');
  readonly close = output<void>();

  readonly themes = [
    { v: 'light' as const, i: 'light_mode' },
    { v: 'dark' as const,  i: 'dark_mode' },
    { v: 'auto' as const,  i: 'computer' }
  ];

  private readonly host = inject(ElementRef);
  private readonly router = inject(Router);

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
}
