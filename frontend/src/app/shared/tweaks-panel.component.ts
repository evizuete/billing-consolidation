import { Component, ChangeDetectionStrategy, signal, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TweaksService } from '../core/tweaks.service';
import { SemaforoStyle, DensityStyle } from '../core/models';

@Component({
  selector: 'app-tweaks-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [style.right.px]="open() ? 0 : -300"
         style="position:fixed; top:80px; bottom:80px; width:300px; background:#fff; border:1px solid var(--color-border); border-right:none; border-radius:var(--radius-xl) 0 0 var(--radius-xl); box-shadow:var(--shadow-xl); z-index:25; transition:right .2s ease; display:flex; flex-direction:column; overflow:hidden;">

      <button type="button" (click)="open.set(!open())" aria-label="Tweaks"
              style="position:absolute; right:100%; top:50%; transform:translateY(-50%); width:32px; height:48px; border:1px solid var(--color-border); border-right:none; background:#fff; border-radius:var(--radius-md) 0 0 var(--radius-md); cursor:pointer; padding:0; box-shadow:-2px 0 6px rgba(0,0,0,.05);">
        <span class="material-icons" style="font-size:18px; color:var(--color-muted-foreground)">
          {{ open() ? 'chevron_right' : 'tune' }}
        </span>
      </button>

      <div style="padding:14px 16px; border-bottom:1px solid var(--color-border); background:var(--neutral-50);">
        <div class="row" style="justify-content:space-between;">
          <b style="font-size:13px">Tweaks del prototipo</b>
          <span class="muted" style="font-size:11px">v0.1.0</span>
        </div>
        <p class="muted" style="font-size:11px; margin:4px 0 0; line-height:1.4">
          Cambia el estilo del Δ y la densidad de las tablas en caliente.
        </p>
      </div>

      <div style="overflow-y:auto; padding:12px 16px; flex:1; display:flex; flex-direction:column; gap:14px;">

        <div>
          <div style="font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:.14em; color:var(--color-muted-foreground); margin-bottom:8px;">Comparación</div>
          <div style="font-size:12px; margin-bottom:6px">Estilo del Δ</div>
          <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:6px">
            @for (o of semaforoOptions; track o.value) {
              <button type="button" (click)="setSemaforo(o.value)"
                      [class]="tweaks.semaforo() === o.value ? 'tweak-btn is-active' : 'tweak-btn'">
                {{ o.label }}
              </button>
            }
          </div>
        </div>

        <div>
          <div style="font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:.14em; color:var(--color-muted-foreground); margin-bottom:8px;">Densidad</div>
          <div style="font-size:12px; margin-bottom:6px">Tablas</div>
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px">
            @for (o of densityOptions; track o.value) {
              <button type="button" (click)="setDensity(o.value)"
                      [class]="tweaks.density() === o.value ? 'tweak-btn is-active' : 'tweak-btn'">
                {{ o.label }}
              </button>
            }
          </div>
        </div>

        <div>
          <div style="font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:.14em; color:var(--color-muted-foreground); margin-bottom:8px;">Saltar a una pantalla</div>
          @for (j of jumps; track j.to) {
            <button type="button" (click)="jump(j.to)"
                    style="display:block; width:100%; text-align:left; padding:6px 8px; font-size:12px; border:none; background:transparent; cursor:pointer; border-radius:var(--radius-md); color:var(--color-neutral-700);"
                    onmouseenter="this.style.background='var(--neutral-50)'"
                    onmouseleave="this.style.background='transparent'">
              {{ j.label }}
            </button>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .tweak-btn {
      border: 1px solid var(--color-border);
      background: #fff;
      color: var(--color-foreground);
      font-size: 11px;
      padding: 6px 8px;
      border-radius: var(--radius-md);
      cursor: pointer;
      font-family: inherit;
      transition: all .15s;
    }
    .tweak-btn:hover { background: var(--neutral-50); }
    .tweak-btn.is-active {
      background: var(--color-foreground);
      color: #fff;
      border-color: var(--color-foreground);
    }
  `]
})
export class TweaksPanelComponent {
  readonly tweaks = inject(TweaksService);
  private readonly router = inject(Router);
  readonly open = signal(false);

  readonly semaforoOptions: { value: SemaforoStyle; label: string }[] = [
    { value: 'dot', label: 'Punto' },
    { value: 'chip', label: 'Chip' },
    { value: 'arrow', label: '↑↓' },
    { value: 'bar', label: 'Barra' }
  ];

  readonly densityOptions: { value: DensityStyle; label: string }[] = [
    { value: 'compact', label: 'Compacta' },
    { value: 'comfy', label: 'Cómoda' },
    { value: 'cozy', label: 'Amplia' }
  ];

  readonly jumps = [
    { label: '→ Operadores',         to: '/operadores' },
    { label: '→ Detalle BRT',        to: '/operadores/brt' },
    { label: '→ Wizard de alta',     to: '/operadores/nuevo' },
    { label: '→ Tarificación',       to: '/tarificacion' },
    { label: '→ Subir factura',      to: '/facturas/nueva' },
    { label: '→ Comparación factura',to: '/facturas/F-BRT-2026-03' },
    { label: '→ Disputa BRT',        to: '/disputas/DISP-2026-03-BRT' },
    { label: '→ Configuración',      to: '/configuracion' }
  ];

  setSemaforo(v: SemaforoStyle) { this.tweaks.setSemaforo(v); }
  setDensity(v: DensityStyle) { this.tweaks.setDensity(v); }
  jump(to: string) { this.router.navigateByUrl(to); }
}
