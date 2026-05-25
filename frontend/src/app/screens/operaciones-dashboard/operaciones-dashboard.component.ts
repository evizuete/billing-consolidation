import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { OperationsOverview } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

@Component({
  selector: 'app-operaciones-dashboard',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .grid-4 { display:grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
    .grid-2 { display:grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    @media (max-width: 900px) { .grid-4, .grid-2 { grid-template-columns: 1fr; } }
    .block { padding: 16px; }
    .block h3 { margin: 0 0 10px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em; font-weight: 600; }
    .block .big { font-size: 28px; font-weight: 700; line-height: 1; }
    .block .sub { font-size: 12px; color: var(--color-muted-foreground); margin-top: 6px; }
    .stripe { display:flex; height:8px; border-radius:4px; overflow:hidden; margin-top:8px; background:var(--color-neutral-200); }
    .stripe .seg-ok   { background: var(--emerald-500, #10b981); }
    .stripe .seg-warn { background: var(--amber-500,   #f59e0b); }
    .stripe .seg-err  { background: var(--rose-500,    #f43f5e); }
    .legend { display:flex; gap:10px; margin-top: 6px; font-size:11px; color: var(--color-muted-foreground); }
    .legend .dot { width:8px; height:8px; border-radius:50%; display:inline-block; margin-right:4px; vertical-align:middle; }
    .small-row { display:flex; justify-content:space-between; padding:6px 0; font-size:13px; border-bottom: 1px dashed var(--color-border); }
    .small-row:last-child { border-bottom: none; }
    .small-row a { color: var(--color-foreground); text-decoration: none; }
    .small-row a:hover { text-decoration: underline; }
    .empty { color: var(--color-muted-foreground); font-style: italic; padding: 14px; text-align: center; font-size: 12px; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover { background: var(--color-neutral-50); }
    .ratio-pill { padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; display: inline-block; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Operación' }]"/>
      <app-page-head
        eyebrow="Visión general"
        title="Panel de operaciones"
        sub="Estado actual del sistema: cadenas, reconciliaciones de los últimos 30 días, disputas abiertas y salud de los widgets. Para detalle navega a cada sección."/>

      @if (loading()) {
        <div class="card" style="padding:24px; text-align:center;">
          <span class="muted">Cargando datos…</span>
        </div>
      } @else {
        @let err = errorMsg();
        @let ov = overview();
        @if (err) {
          <div class="card" style="padding:14px; border-color:var(--rose-300); background:var(--rose-50);">
            <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ err }}
          </div>
        } @else if (ov) {

        <!-- KPI blocks ────────────────────────────────────────────── -->
        <div class="grid-4" style="margin-bottom:18px;">
          <a class="card block" [routerLink]="['/cadenas']" style="text-decoration:none; color:inherit;">
            <h3><span class="material-icons" style="font-size:14px; vertical-align:middle;">link</span> Cadenas</h3>
            <div class="big">{{ ov.chains.total }}</div>
            <div class="sub">
              <b style="color:var(--emerald-700)">{{ ov.chains.active }}</b> activas ·
              <b style="color:var(--color-muted-foreground)">{{ ov.chains.inactive }}</b> inactivas
            </div>
          </a>

          <div class="card block">
            <h3><span class="material-icons" style="font-size:14px; vertical-align:middle;">receipt_long</span> Reconciliaciones (30 d)</h3>
            <div class="big">{{ ov.reconciliations.last_30d_count }}</div>
            <div class="sub">
              <b style="color:var(--emerald-700)">{{ ov.reconciliations.last_30d_confirmed }}</b> confirmadas
              @if (ov.reconciliations.last_30d_count > 0) {
                · ratio en tolerancia
                <b [style.color]="ratioColor(ov.reconciliations.last_30d_avg_tolerance_ratio)">
                  {{ (ov.reconciliations.last_30d_avg_tolerance_ratio * 100).toFixed(1) }}%
                </b>
              }
            </div>
            @if (ov.reconciliations.last_30d_count > 0) {
              <div class="sub" style="margin-top:8px;">
                Facturado <b>{{ ov.reconciliations.last_30d_invoiced_total.toFixed(2) }}</b> ·
                Δ <b [style.color]="ov.reconciliations.last_30d_delta_abs > 0 ? 'var(--rose-700)' : 'var(--emerald-700)'">
                  {{ ov.reconciliations.last_30d_delta_abs > 0 ? '+' : '' }}{{ ov.reconciliations.last_30d_delta_abs.toFixed(2) }}
                </b>
              </div>
            }
          </div>

          <a class="card block" [routerLink]="['/disputas']" style="text-decoration:none; color:inherit;">
            <h3><span class="material-icons" style="font-size:14px; vertical-align:middle;">gavel</span> Disputas abiertas</h3>
            <div class="big" [style.color]="ov.disputes.open_count > 0 ? 'var(--amber-700)' : ''">{{ ov.disputes.open_count }}</div>
            <div class="sub">
              en disputa: <b>{{ ov.disputes.open_amount.toFixed(2) }}</b>
              · recuperado: <b style="color:var(--emerald-700)">{{ ov.disputes.recovered_amount.toFixed(2) }}</b>
            </div>
          </a>

          <a class="card block" [routerLink]="['/widgets/salud']" style="text-decoration:none; color:inherit;">
            <h3><span class="material-icons" style="font-size:14px; vertical-align:middle;">monitor_heart</span> Salud widgets</h3>
            <div class="big" [style.color]="ov.widgets.with_drift > 0 ? 'var(--rose-700)' : ''">{{ ov.widgets.with_drift }}</div>
            <div class="sub">
              con drift · {{ ov.widgets.total }} total · {{ ov.widgets.without_data }} sin datos
            </div>
            @if (ov.widgets.total > 0) {
              <div class="sub" style="margin-top:6px;">
                ratio medio
                <b [style.color]="ratioColor(ov.widgets.avg_tolerance_ratio)">
                  {{ (ov.widgets.avg_tolerance_ratio * 100).toFixed(1) }}%
                </b>
              </div>
            }
          </a>
        </div>

        <!-- Two-column section: top operators + oldest disputes -->
        <div class="grid-2">
          <div class="card block">
            <h3 style="margin-bottom:14px;">
              <span class="material-icons" style="font-size:14px; vertical-align:middle;">leaderboard</span>
              Top operadores por volumen facturado (últimos 30 d)
            </h3>
            @if (ov.top_operators.length === 0) {
              <div class="empty">Sin reconciliaciones en los últimos 30 días.</div>
            } @else {
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Operador</th>
                    <th class="tbl-num">Cadenas</th>
                    <th class="tbl-num">Recs</th>
                    <th class="tbl-num">Facturado</th>
                    <th>Ratio</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of ov.top_operators; track r.operator_3pl_id) {
                    <tr>
                      <td><b style="font-size:13px;">{{ r.operator_3pl_name }}</b></td>
                      <td class="tbl-num">{{ r.chains_count }}</td>
                      <td class="tbl-num">{{ r.reconciliations_last_30d }}</td>
                      <td class="tbl-num"><b>{{ r.invoiced_total_last_30d.toFixed(2) }}</b></td>
                      <td>
                        <span class="ratio-pill"
                              [style.background]="ratioBg(r.avg_tolerance_ratio)"
                              [style.color]="ratioColor(r.avg_tolerance_ratio)">
                          {{ (r.avg_tolerance_ratio * 100).toFixed(1) }}%
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>

          <div class="card block">
            <h3 style="margin-bottom:14px;">
              <span class="material-icons" style="font-size:14px; vertical-align:middle;">history</span>
              Disputas abiertas más antiguas
            </h3>
            @if (ov.disputes.top_oldest.length === 0) {
              <div class="empty">No hay disputas abiertas. 🎉</div>
            } @else {
              @for (d of ov.disputes.top_oldest; track d.id) {
                <div class="small-row">
                  <a [routerLink]="['/disputas', d.id]" style="flex:1; min-width:0;">
                    <b style="font-size:12px; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                      {{ d.title }}
                    </b>
                    <span class="muted" style="font-size:11px;">
                      <span class="mono">{{ d.chain_id }}</span> ·
                      <app-pill [kind]="d.status === 'sent' ? 'info' : 'warn'">{{ d.status }}</app-pill>
                      · {{ d.age_days }}d
                    </span>
                  </a>
                  <div style="text-align:right; min-width:80px;">
                    <b>{{ d.amount_disputed.toFixed(2) }}</b>
                  </div>
                </div>
              }
            }
          </div>
        </div>
        }
      }
    </section>
  `
})
export class OperacionesDashboardComponent {
  private readonly api = inject(ApiService);

  readonly overview = signal<OperationsOverview | null>(null);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);

  constructor() {
    this.api.getOperationsOverview().subscribe({
      next: ov => { this.overview.set(ov); this.loading.set(false); },
      error: e => {
        this.loading.set(false);
        this.errorMsg.set(this.describe(e));
      },
    });
  }

  ratioColor(r: number): string {
    if (r >= 0.95) return 'var(--emerald-700)';
    if (r >= 0.80) return 'var(--amber-700)';
    return 'var(--rose-700)';
  }
  ratioBg(r: number): string {
    if (r >= 0.95) return 'var(--emerald-50, #ecfdf5)';
    if (r >= 0.80) return 'var(--amber-50, #fffbeb)';
    return 'var(--rose-50, #fff1f2)';
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
