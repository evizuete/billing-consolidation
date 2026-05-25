import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { WidgetHealthOverview, WidgetHealthRow } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

@Component({
  selector: 'app-widgets-salud',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .ratio-bar { height:6px; background:var(--color-neutral-200); border-radius:3px; position:relative; overflow:hidden; min-width:60px; }
    .ratio-bar > span { display:block; height:100%; border-radius:3px; transition:width .3s; }
    .ratio-bar > .ok   { background:var(--emerald-500, #10b981); }
    .ratio-bar > .warn { background:var(--amber-500, #f59e0b); }
    .ratio-bar > .err  { background:var(--rose-500, #f43f5e); }
    .tag-at { display:inline-block; padding:1px 6px; margin:1px; background:var(--color-neutral-100); border-radius:4px; font-size:10px; font-family:var(--font-mono); color:var(--color-muted-foreground); }
    tr.clickable { cursor:pointer; }
    tr.clickable:hover { background: var(--color-neutral-50); }
    .row-inactive { opacity: 0.55; }
    .no-data { color: var(--color-muted-foreground); font-style: italic; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Salud de widgets' }]"/>
      <app-page-head
        eyebrow="Calidad del cálculo"
        title="Salud de widgets"
        sub="Cada cadena tiene un widget de transporte. Al reconciliar facturas, el sistema mide cuántas líneas caen dentro de tolerancia. Esta vista muestra dónde el widget está dejando de acertar — empezando por los que más drift acumulan."/>

      @if (loading()) {
        <div class="card" style="padding:24px; text-align:center;"><span class="muted">Cargando…</span></div>
      } @else {
        @let err = errorMsg();
        @let ov = overview();
        @if (err) {
          <div class="card" style="padding:14px; border-color:var(--rose-300); background:var(--rose-50);">
            <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ err }}
          </div>
        } @else if (ov) {
        <!-- KPIs globales -->
        <div class="kpi-grid" style="margin-bottom:14px;">
          <div class="kpi">
            <div class="kpi-eyebrow">Widgets activos</div>
            <div class="kpi-value">{{ ov.total_widgets }}</div>
            <div class="kpi-sub">{{ ov.widgets_without_data }} sin reconciliaciones aún</div>
          </div>
          <div class="kpi">
            <div class="kpi-eyebrow">Con drift</div>
            <div class="kpi-value" style="color:var(--rose-700)">{{ ov.widgets_with_drift }}</div>
            <div class="kpi-sub">requieren atención</div>
          </div>
          <div class="kpi">
            <div class="kpi-eyebrow">Ratio medio en tolerancia</div>
            <div class="kpi-value" [style.color]="ratioColor(ov.avg_tolerance_ratio)">{{ (ov.avg_tolerance_ratio * 100).toFixed(1) }}%</div>
            <div class="kpi-sub">en último periodo procesado</div>
          </div>
          <div class="kpi">
            <div class="kpi-eyebrow">Tests reales acumulados</div>
            <div class="kpi-value">{{ ov.total_real_tests }}</div>
            <div class="kpi-sub">corpus para regresión</div>
          </div>
        </div>

        <!-- Filtros -->
        <div class="row gap-2" style="margin: 10px 0;">
          <label class="row gap-2" style="font-size:12px;">
            <input type="checkbox" [checked]="onlyDrift()"
                   (change)="onlyDrift.set($any($event.target).checked)"/>
            Solo con drift_alert
          </label>
          <label class="row gap-2" style="font-size:12px;">
            <input type="checkbox" [checked]="includeInactive()"
                   (change)="includeInactive.set($any($event.target).checked)"/>
            Incluir cadenas inactivas
          </label>
          <span class="muted" style="font-size:12px; margin-left:auto;">
            {{ filtered().length }} de {{ ov.rows.length }} widgets
          </span>
        </div>

        <!-- Tabla -->
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>Cadena · Operador</th>
                <th>Versión activa</th>
                <th>Período</th>
                <th class="tbl-num">Procesadas</th>
                <th>Ratio en tolerancia</th>
                <th>Cobertura AT</th>
                <th class="tbl-num">Tests reales</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (r of filtered(); track r.widget_id) {
                <tr class="clickable" [class.row-inactive]="!r.chain_is_active"
                    [routerLink]="['/widgets/salud', r.widget_id]">
                  <td>
                    <b style="font-size:13px;">{{ r.chain_operator_name ?? '—' }}</b>
                    <div class="muted" style="font-size:11px;">
                      <span class="mono">{{ r.chain_id }}</span> · {{ r.chain_country_name }}
                      @if (!r.chain_is_active) { · <app-pill kind="neutral">Inactiva</app-pill> }
                    </div>
                  </td>
                  <td>
                    @if (r.active_version_label) {
                      <span class="mono">{{ r.active_version_label }}</span>
                    } @else {
                      <span class="no-data">— sin widget activo —</span>
                    }
                  </td>
                  <td>
                    @if (r.latest_period) {
                      <span class="mono">{{ r.latest_period }}</span>
                    } @else {
                      <span class="no-data">—</span>
                    }
                  </td>
                  <td class="tbl-num">
                    @if (r.lines_processed > 0) {
                      <b>{{ r.lines_within_tolerance }}</b>
                      <span class="muted">/ {{ r.lines_processed }}</span>
                    } @else {
                      <span class="no-data">—</span>
                    }
                  </td>
                  <td>
                    @if (r.lines_processed > 0) {
                      <div class="row gap-2" style="align-items:center;">
                        <div class="ratio-bar" style="flex:1;">
                          <span [class]="ratioClass(r.tolerance_ratio)"
                                [style.width.%]="r.tolerance_ratio * 100"></span>
                        </div>
                        <span style="font-size:12px; font-weight:600; min-width:46px; text-align:right;"
                              [style.color]="ratioColor(r.tolerance_ratio)">
                          {{ (r.tolerance_ratio * 100).toFixed(1) }}%
                        </span>
                      </div>
                      @if (r.drift_alert) {
                        <div style="margin-top:3px;"><app-pill kind="err">drift</app-pill></div>
                        @if (r.drift_reason) {
                          <div class="muted" style="font-size:10px; margin-top:2px;">{{ r.drift_reason }}</div>
                        }
                      }
                    } @else {
                      <span class="no-data">sin datos aún</span>
                    }
                  </td>
                  <td>
                    @if (r.coverage_at_codes.length === 0) {
                      <span class="no-data">—</span>
                    } @else {
                      @for (c of r.coverage_at_codes.slice(0, 6); track c) {
                        <span class="tag-at">{{ c }}</span>
                      }
                      @if (r.coverage_at_codes.length > 6) {
                        <span class="muted" style="font-size:10px;">+{{ r.coverage_at_codes.length - 6 }}</span>
                      }
                    }
                  </td>
                  <td class="tbl-num">
                    @if (r.real_tests_count > 0) {
                      <b style="color:var(--emerald-700)">{{ r.real_tests_count }}</b>
                    } @else {
                      <span class="muted">0</span>
                    }
                  </td>
                  <td>
                    <span class="material-icons" style="color:var(--color-muted-foreground); font-size:18px">chevron_right</span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          @if (filtered().length === 0) {
            <div style="padding:24px; text-align:center;">
              <span class="muted">No hay widgets con estos filtros.</span>
            </div>
          }
        </div>

        <p class="muted" style="font-size:11px; margin-top:14px;">
          La detección de drift actual es una heurística simple ("&lt;80% en tolerancia con
          ≥20 pedidos procesados"). En una fase futura se hará más granular: detectar drift
          localizado por AT code, por rango de peso o por servicio. Por ahora, si una fila
          aparece marcada con drift, abre su widget para ver el detalle.
        </p>
        }
      }
    </section>
  `
})
export class WidgetsSaludComponent {
  private readonly api = inject(ApiService);

  readonly overview = signal<WidgetHealthOverview | null>(null);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);

  readonly onlyDrift = signal(false);
  readonly includeInactive = signal(false);

  readonly filtered = computed<WidgetHealthRow[]>(() => {
    const ov = this.overview();
    if (!ov) return [];
    return ov.rows.filter(r => {
      if (!this.includeInactive() && !r.chain_is_active) return false;
      if (this.onlyDrift() && !r.drift_alert) return false;
      return true;
    });
  });

  constructor() { this.reload(); }

  reload(): void {
    this.loading.set(true);
    this.api.getWidgetHealthOverview().subscribe({
      next: ov => { this.overview.set(ov); this.loading.set(false); },
      error: e => { this.loading.set(false); this.errorMsg.set(this.describe(e)); },
    });
  }

  ratioClass(r: number): string {
    if (r >= 0.95) return 'ok';
    if (r >= 0.80) return 'warn';
    return 'err';
  }
  ratioColor(r: number): string {
    if (r >= 0.95) return 'var(--emerald-700)';
    if (r >= 0.80) return 'var(--amber-700)';
    return 'var(--rose-700)';
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
