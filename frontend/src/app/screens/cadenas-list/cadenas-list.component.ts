import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ChainsStore } from '../../core/chains.store';
import { AuthService } from '../../core/auth.service';
import { PageHeadComponent } from '../../shared/page-head.component';
import { PillComponent } from '../../shared/pill.component';

@Component({
  selector: 'app-cadenas-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeadComponent, PillComponent, RouterLink],
  template: `
    <section class="page">
      <app-page-head
        eyebrow="Operación"
        title="Cadenas logísticas"
        sub="Cada cadena combina un <b>operador 3PL</b>, su(s) <b>transportista(s) de última milla</b> y la <b>empresa Yodeyma</b> que recibe la factura. Datos reales extraídos del catálogo del proyecto.">
        @if (auth.isOperationsManager()) {
          <a class="btn btn-primary btn-sm" routerLink="/cadenas/nueva">
            <span class="material-icons" style="font-size:16px">add</span> Nueva cadena
          </a>
        }
        <button class="btn btn-outline btn-sm" type="button" (click)="store.refresh()">
          <span class="material-icons" style="font-size:16px">refresh</span> Refrescar
        </button>
      </app-page-head>

      @if (store.isLoading()) {
        <div class="card" style="padding:24px; text-align:center;">
          <span class="material-icons" style="font-size:28px; color:var(--color-muted-foreground)">hourglass_top</span>
          <div class="muted" style="margin-top:8px">Cargando cadenas desde el backend…</div>
        </div>
      } @else {
        @let err = store.errorMessage();
        @if (err) {
        <div class="card" style="padding:24px; border-color:var(--rose-300); background:var(--rose-50);">
          <div style="font-weight:600; color:var(--rose-700); margin-bottom:6px;">No se ha podido contactar con el backend</div>
          <div style="font-size:13px;">{{ err }}</div>
          <pre class="mono" style="margin-top:12px; padding:8px; background:#fff; border:1px solid var(--color-border); border-radius:6px; font-size:11px;">cd yodeyma-backend
pip install -r requirements.txt
python -m app.seed.load
uvicorn app.main:app --reload</pre>
        </div>
      } @else {
        <!-- Filtros -->
        <div class="row gap-2" style="margin: 12px 0 8px;">
          <input class="input input-sm" type="search" placeholder="Buscar país, 3PL, transportista…"
                 [value]="searchTerm()"
                 (input)="searchTerm.set($any($event.target).value)"
                 style="flex:1; max-width:320px;"/>
          <select class="select select-sm" [value]="filterCurrency()"
                  (change)="filterCurrency.set($any($event.target).value)">
            <option value="">Todas las divisas</option>
            @for (c of currencies(); track c) { <option [value]="c">{{ c }}</option> }
          </select>
          <select class="select select-sm" [value]="filterSupervisor()"
                  (change)="filterSupervisor.set($any($event.target).value)">
            <option value="">Todas las supervisoras</option>
            @for (s of supervisors(); track s) { <option [value]="s">{{ s }}</option> }
          </select>
          <label class="row gap-2" style="font-size:12px; cursor:pointer; padding:0 8px; user-select:none;">
            <input type="checkbox" [checked]="showInactive()"
                   (change)="showInactive.set($any($event.target).checked)"/>
            Mostrar inactivas
            @if (inactiveCount() > 0) {
              <span class="muted" style="font-size:11px;">({{ inactiveCount() }})</span>
            }
          </label>
          <span class="muted" style="font-size:12px; margin-left:auto;">
            {{ filtered().length }} de {{ store.chains().length }} cadenas
          </span>
        </div>

        <!-- KPIs resumen -->
        <div class="kpi-grid" style="margin-bottom:16px;">
          <div class="kpi">
            <div class="kpi-eyebrow">Países cubiertos</div>
            <div class="kpi-value">{{ uniqueCountries() }}</div>
            <div class="kpi-sub">cada uno con su empresa Yodeyma local</div>
          </div>
          <div class="kpi">
            <div class="kpi-eyebrow">Operadores 3PL distintos</div>
            <div class="kpi-value">{{ uniqueOperators() }}</div>
            <div class="kpi-sub">Distrimedia y NoLimit operan multi-país</div>
          </div>
          <div class="kpi">
            <div class="kpi-eyebrow">Divisas en curso</div>
            <div class="kpi-value">{{ currencies().length }}</div>
            <div class="kpi-sub">EUR · USD · GBP · RON · RUB · UAH</div>
          </div>
          <div class="kpi">
            <div class="kpi-eyebrow">Supervisoras activas</div>
            <div class="kpi-value">{{ supervisors().length }}</div>
            <div class="kpi-sub">una persona por agrupación regional</div>
          </div>
        </div>

        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>Cadena</th>
                <th>País</th>
                <th>Operador 3PL</th>
                <th>Transportista(s)</th>
                <th>Factura</th>
                <th>Empresa Yodeyma</th>
                <th>Supervisora</th>
                <th class="tbl-num">Divisa</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (c of filtered(); track c.id) {
                <tr style="cursor:pointer;"
                    [style.opacity]="c.is_active ? '1' : '0.55'"
                    (click)="open(c.id)">
                  <td class="mono" style="font-size:11px;">
                    {{ c.id }}
                    @if (!c.is_active) {
                      <div style="margin-top:2px;"><app-pill kind="neutral">Inactiva</app-pill></div>
                    }
                  </td>
                  <td><b>{{ c.country_name }}</b> <span class="muted">·</span> <span class="mono" style="font-size:11px">{{ c.country_iso }}</span></td>
                  <td>{{ c.operator_3pl_name }}<br/><span class="muted" style="font-size:11px;">{{ c.operator_3pl_legal_name }}</span></td>
                  <td>
                    @for (lm of c.last_mile_carriers; track lm; let last = $last) {
                      {{ lm }}@if (!last) {<span class="muted"> · </span>}
                    }
                  </td>
                  <td style="font-size:12px;">{{ c.invoiced_by }}</td>
                  <td>
                    @if (c.yodeyma_entity_code) {
                      <app-pill kind="info">{{ c.yodeyma_entity_code }}</app-pill>
                      <div class="muted" style="font-size:11px; margin-top:2px;">{{ c.yodeyma_entity_name }}</div>
                    } @else {
                      <span class="muted" style="font-size:12px;">— no asignada —</span>
                    }
                  </td>
                  <td>{{ c.supervisor_name ?? '—' }}</td>
                  <td class="tbl-num mono">{{ c.currency }}</td>
                  <td><span class="material-icons" style="color:var(--color-muted-foreground); font-size:18px">chevron_right</span></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      }
    </section>
  `
})
export class CadenasListComponent {
  readonly store = inject(ChainsStore);
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly searchTerm = signal('');
  readonly filterCurrency = signal('');
  readonly filterSupervisor = signal('');
  readonly showInactive = signal(false);

  constructor() { this.store.ensureLoaded(); }

  readonly currencies = computed(() => {
    const s = new Set<string>();
    for (const c of this.store.chains()) s.add(c.currency);
    return [...s].sort();
  });

  readonly supervisors = computed(() => {
    const s = new Set<string>();
    for (const c of this.store.chains()) if (c.supervisor_name) s.add(c.supervisor_name);
    return [...s].sort();
  });

  readonly uniqueCountries = computed(() =>
    new Set(this.store.chains().map(c => c.country_iso)).size);

  readonly uniqueOperators = computed(() =>
    new Set(this.store.chains().map(c => c.operator_3pl_code)).size);

  readonly filtered = computed(() => {
    const q = this.searchTerm().toLowerCase().trim();
    const cur = this.filterCurrency();
    const sup = this.filterSupervisor();
    const showInact = this.showInactive();
    const rows = this.store.chains().filter(c => {
      if (!showInact && !c.is_active) return false;
      if (cur && c.currency !== cur) return false;
      if (sup && c.supervisor_name !== sup) return false;
      if (!q) return true;
      return (
        c.country_name.toLowerCase().includes(q) ||
        c.operator_3pl_name.toLowerCase().includes(q) ||
        c.last_mile_carriers.some(l => l.toLowerCase().includes(q)) ||
        c.id.toLowerCase().includes(q)
      );
    });
    // Inactivas al final
    return [...rows].sort((a, b) => {
      if (a.is_active === b.is_active) return 0;
      return a.is_active ? -1 : 1;
    });
  });

  readonly inactiveCount = computed(() =>
    this.store.chains().filter(c => !c.is_active).length);

  open(id: string): void {
    this.router.navigateByUrl(`/cadenas/${id}`);
  }
}
