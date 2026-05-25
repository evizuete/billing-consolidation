import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ChainsStore } from '../../core/chains.store';
import {
  ReconciliationDetail, ReconciliationLineRead, ReconciliationStatus,
} from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent, PillKind } from '../../shared/pill.component';

const STATUS_META: Record<ReconciliationStatus, { kind: PillKind; label: string; icon: string }> = {
  match:                { kind: 'ok',      label: 'OK',         icon: 'check_circle' },
  discrepancy:          { kind: 'warn',    label: 'Discrepancia', icon: 'priority_high' },
  missing_in_invoice:   { kind: 'info',    label: 'No facturado', icon: 'help_outline' },
  extra_in_invoice:     { kind: 'neutral', label: 'Sin pedido',   icon: 'inbox' },
};

type FilterStatus = ReconciliationStatus | 'all';

@Component({
  selector: 'app-reconciliacion-detail',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .kpi-recon { display:grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin-bottom:12px; }
    .kpi-recon .kpi { padding:12px 14px; }
    .row-match       { background: rgba(16, 185, 129, 0.04); }
    .row-discrepancy { background: rgba(245, 158, 11, 0.06); }
    .row-missing_in_invoice { background: rgba(59, 130, 246, 0.04); }
    .row-extra_in_invoice   { background: rgba(100, 116, 139, 0.04); }
    .delta-neg { color: var(--emerald-700); font-weight:500; }
    .delta-pos { color: var(--rose-700); font-weight:500; }
    .filter-pills { display:flex; gap:6px; padding:4px; background:var(--color-neutral-100); border-radius:8px; width:fit-content; margin: 6px 0 10px; }
    .filter-pills button { background:transparent; border:none; padding:5px 12px; font-size:12px; font-weight:500; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--color-muted-foreground); }
    .filter-pills button.on { background:#fff; color:var(--color-foreground); box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
    details summary { cursor:pointer; font-size:11px; color:var(--color-muted-foreground); }
    .break-row td { font-size:11px; padding:6px 12px 10px; color:var(--color-muted-foreground); background:var(--neutral-50); border-top:1px dashed var(--color-border); }
    .break-grid { display:grid; grid-template-columns: 1fr 1fr; gap:14px; }
    .break-grid b { font-size:11px; }
    .break-grid table { width:100%; font-size:11px; }
  `],
  template: `
    @let det = detail();
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: 'Reconciliaciones' }
      ]"/>

      @if (!det) {
        <div class="card" style="padding:24px; text-align:center;"><span class="muted">Cargando reconciliación…</span></div>
      } @else {
        @let s = det.summary;
        <app-page-head
          [eyebrow]="'Widget ' + (s.widget_version_label || '?') + ' · ' + s.shipments_count + ' pedidos'"
          title="Reconciliación de factura"
          sub="Tabla cruzada por pedido. Verde = dentro de tolerancia. Ámbar = discrepancia. Azul = pedido sin factura. Gris = factura sin pedido.">
          <a class="btn btn-outline btn-sm" [routerLink]="['/invoices', s.invoice_id]" *ngIf="false">
            <span class="material-icons" style="font-size:16px">description</span> Ver factura
          </a>
        </app-page-head>

        <!-- KPIs -->
        <div class="kpi-recon">
          <div class="kpi"><div class="kpi-eyebrow">Pedidos en período</div><div class="kpi-value">{{ s.shipments_count }}</div></div>
          <div class="kpi"><div class="kpi-eyebrow">OK</div><div class="kpi-value" style="color:var(--emerald-700)">{{ s.matched_count }}</div></div>
          <div class="kpi"><div class="kpi-eyebrow">Discrepancias</div><div class="kpi-value" style="color:var(--amber-700)">{{ s.discrepancy_count }}</div></div>
          <div class="kpi"><div class="kpi-eyebrow">Sin facturar</div><div class="kpi-value" style="color:var(--color-muted-foreground)">{{ s.missing_in_invoice_count }}</div></div>
          <div class="kpi"><div class="kpi-eyebrow">Extras</div><div class="kpi-value" style="color:var(--color-muted-foreground)">{{ s.extra_in_invoice_count }}</div></div>
          <div class="kpi">
            <div class="kpi-eyebrow">Δ total</div>
            <div class="kpi-value" [style.color]="s.delta_abs > 0 ? 'var(--rose-700)' : 'var(--emerald-700)'">
              {{ s.delta_abs > 0 ? '+' : '' }}{{ s.delta_abs.toFixed(2) }}
            </div>
            <div class="kpi-sub">{{ s.delta_pct.toFixed(2) }}%</div>
          </div>
        </div>

        <div class="card" style="padding:14px; margin-bottom:12px; font-size:13px;">
          <b>Resumen del período:</b>
          <span class="muted">Widget estimó</span> <b>{{ s.estimated_total.toFixed(2) }}</b>,
          <span class="muted">operador factura</span> <b>{{ s.invoiced_total.toFixed(2) }}</b>,
          <span [class]="s.delta_abs > 0 ? 'delta-pos' : 'delta-neg'">
            diferencia {{ s.delta_abs > 0 ? '+' : '' }}{{ s.delta_abs.toFixed(2) }} ({{ s.delta_pct.toFixed(2) }}%)
          </span>.
          Tolerancia aplicada: {{ s.tolerance_abs }} € / {{ s.tolerance_pct }}%.
        </div>

        <!-- Confirmación / generación de tests reales (Fase 5) -->
        @if (s.confirmed_at) {
          <div class="card" style="padding:12px 14px; margin-bottom:12px; background:var(--emerald-50, #ecfdf5); border-color:var(--emerald-300, #6ee7b7);">
            <b style="color:var(--emerald-700)">✓ Reconciliación confirmada.</b>
            <span class="muted" style="font-size:12px;">
              Por <b>{{ s.confirmed_by }}</b> el {{ formatDate(s.confirmed_at) }}.
              Generados <b>{{ s.tests_generated_count }}</b> tests reales
              que se ejecutarán como regresión en futuras versiones del widget.
              @if (s.confirmation_note) {
                <br/>Nota: <i>"{{ s.confirmation_note }}"</i>
              }
            </span>
          </div>
        } @else if (s.matched_count > 0) {
          <div class="card" style="padding:12px 14px; margin-bottom:12px; background:var(--neutral-50);">
            <div class="row" style="justify-content:space-between; align-items:flex-start; gap:14px;">
              <div style="font-size:13px; flex:1;">
                <b>¿Has revisado y das esta reconciliación por buena?</b>
                <div class="muted" style="font-size:12px; margin-top:4px;">
                  Al confirmar, las <b>{{ s.matched_count }}</b> líneas en estado match se
                  convierten en tests reales del widget para regresión futura. El widget
                  se quedará validado contra estos casos cada vez que se regenere.
                </div>
              </div>
              <button class="btn btn-primary btn-sm" type="button"
                      (click)="showConfirmModal.set(true)"
                      [disabled]="confirming()">
                @if (confirming()) { Confirmando… }
                @else {
                  <span class="material-icons" style="font-size:16px">check_circle</span>
                  Confirmar reconciliación
                }
              </button>
            </div>
          </div>
        }

        @if (showConfirmModal()) {
          <div style="position:fixed; inset:0; background:rgba(0,0,0,0.4); z-index:50; display:flex; align-items:center; justify-content:center;"
               (click)="showConfirmModal.set(false)">
            <div class="card" style="max-width:520px; width:90%; padding:20px;"
                 (click)="$event.stopPropagation()">
              <h3 style="margin:0 0 8px;">Confirmar reconciliación #{{ reconId() }}</h3>
              <p class="muted" style="font-size:13px; margin:0 0 12px;">
                Se generarán <b>{{ s.matched_count }}</b> tests reales (uno por
                línea match). Quedan asociados al widget, no a esta versión —
                seguirán ejecutándose contra versiones futuras como regresión.
              </p>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; display:block; margin-bottom:4px;">
                Nota (opcional, queda en el histórico)
              </label>
              <textarea class="input" rows="2"
                        [value]="confirmNote()"
                        (input)="confirmNote.set($any($event.target).value)"
                        placeholder="Ej: Cierre marzo OK tras renegociación de tarifas."></textarea>
              @if (confirmError(); as e) {
                <div style="margin-top:10px; padding:8px 10px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:6px; font-size:12px;">
                  <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
                </div>
              }
              <div class="row" style="margin-top:14px; justify-content:flex-end; gap:8px;">
                <button class="btn btn-ghost btn-sm" (click)="showConfirmModal.set(false)">Cancelar</button>
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="confirming()"
                        (click)="doConfirm()">
                  @if (confirming()) { Confirmando… }
                  @else { Confirmar y generar tests }
                </button>
              </div>
            </div>
          </div>
        }

        <!-- Filtros -->
        <div class="filter-pills">
          @for (f of filters; track f.id) {
            <button [class.on]="filter() === f.id" (click)="filter.set(f.id)">{{ f.label }} ({{ countFor(f.id) }})</button>
          }
        </div>

        <!-- Tabla -->
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:32px;"></th>
                <th>Tracking / origen</th>
                <th class="tbl-num">Peso</th>
                <th>Modo</th>
                <th class="tbl-num">Widget</th>
                <th class="tbl-num">Operador</th>
                <th class="tbl-num">Δ €</th>
                <th class="tbl-num">Δ %</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (l of filteredLines(); track l.id) {
                @let meta = statusMeta(l.status);
                <tr [class]="'row-' + l.status">
                  <td><span class="material-icons" [style.color]="iconColor(l.status)">{{ meta.icon }}</span></td>
                  <td>
                    @if (l.tracking) {
                      <span class="mono" style="font-size:11px;"><b>{{ l.tracking }}</b></span>
                      @if (l.shipment_cp) {
                        <div class="muted" style="font-size:11px;">CP {{ l.shipment_cp }}{{ l.shipment_zone ? ' · ' + l.shipment_zone : '' }}{{ l.shipment_service ? ' · ' + l.shipment_service : '' }}</div>
                      }
                    } @else {
                      <span class="muted">— sin tracking —</span>
                    }
                    @if (l.note) {
                      <div style="font-size:11px; color:var(--color-muted-foreground); font-style:italic;">{{ l.note }}</div>
                    }
                  </td>
                  <td class="tbl-num">{{ l.shipment_weight_kg !== null ? l.shipment_weight_kg.toFixed(2) : '—' }}</td>
                  <td>
                    @if (l.match_mode === 'tracking') { <app-pill kind="neutral">por tracking</app-pill> }
                    @else if (l.match_mode === 'aggregate_prorated_by_weight') { <app-pill kind="info">prorrateado</app-pill> }
                    @else if (l.match_mode === 'mixed') { <app-pill kind="info">mixto</app-pill> }
                    @else if (l.match_mode) { <app-pill kind="neutral">{{ l.match_mode }}</app-pill> }
                  </td>
                  <td class="tbl-num">{{ l.estimated_total !== null ? l.estimated_total.toFixed(2) : '—' }}</td>
                  <td class="tbl-num">{{ l.invoiced_total !== null ? l.invoiced_total.toFixed(2) : '—' }}</td>
                  <td class="tbl-num">
                    @if (l.delta_abs !== null) {
                      <span [class]="l.delta_abs > 0 ? 'delta-pos' : (l.delta_abs < 0 ? 'delta-neg' : '')">
                        {{ l.delta_abs > 0 ? '+' : '' }}{{ l.delta_abs.toFixed(2) }}
                      </span>
                    } @else { — }
                  </td>
                  <td class="tbl-num">
                    @if (l.delta_pct !== null) {
                      <span class="muted">{{ l.delta_pct.toFixed(1) }}%</span>
                    } @else { — }
                  </td>
                  <td>
                    @if (l.status === 'discrepancy' || l.status === 'extra_in_invoice') {
                      <button class="btn btn-ghost btn-sm" type="button" (click)="openDispute(l)">
                        <span class="material-icons" style="font-size:14px">gavel</span>
                        Disputar
                      </button>
                    }
                  </td>
                </tr>
                <tr class="break-row">
                  <td colspan="9">
                    <details>
                      <summary>Desglose</summary>
                      <div class="break-grid" style="margin-top:8px;">
                        <div>
                          <b>Widget estimó:</b>
                          @if (l.breakdown_estimate && l.breakdown_estimate.length > 0) {
                            <table>
                              @for (b of l.breakdown_estimate; track $index) {
                                <tr><td>{{ b.code }} {{ b.concept }}</td><td class="tbl-num">{{ b.amount.toFixed(2) }}</td></tr>
                              }
                            </table>
                          } @else { <span class="muted">—</span> }
                        </div>
                        <div>
                          <b>Operador facturó:</b>
                          @if (l.breakdown_invoice && l.breakdown_invoice.length > 0) {
                            <table>
                              @for (b of l.breakdown_invoice; track $index) {
                                <tr><td>{{ b.code }} {{ b.concept }}</td><td class="tbl-num">{{ b.amount.toFixed(2) }}</td></tr>
                              }
                            </table>
                          } @else { <span class="muted">—</span> }
                        </div>
                      </div>
                    </details>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (errorMsg(); as e) {
          <div class="card" style="padding:14px; margin-top:12px; border-color:var(--rose-300); background:var(--rose-50);">
            <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
          </div>
        }
        @if (lastDisputeId(); as id) {
          <div class="card" style="padding:14px; margin-top:12px; border-color:var(--amber-300); background:#fffbeb;">
            <b style="color:var(--amber-700)">Disputa abierta:</b> #{{ id }}. Revisa el listado de disputas.
          </div>
        }
      }
    </section>
  `
})
export class ReconciliacionDetailComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly chainsStore = inject(ChainsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly reconId = computed(() => Number(this.params().get('id') ?? 0));

  readonly detail = signal<ReconciliationDetail | null>(null);
  readonly errorMsg = signal<string | null>(null);
  readonly lastDisputeId = signal<number | null>(null);

  readonly filter = signal<FilterStatus>('all');
  readonly filters: { id: FilterStatus; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'discrepancy', label: 'Discrepancias' },
    { id: 'match', label: 'OK' },
    { id: 'missing_in_invoice', label: 'Sin facturar' },
    { id: 'extra_in_invoice', label: 'Extras' },
  ];

  readonly filteredLines = computed<ReconciliationLineRead[]>(() => {
    const d = this.detail(); if (!d) return [];
    const f = this.filter();
    return f === 'all' ? d.lines : d.lines.filter(l => l.status === f);
  });

  constructor() {
    this.chainsStore.ensureLoaded();
    this.api.getReconciliation(this.reconId()).subscribe({
      next: d => this.detail.set(d),
      error: e => this.errorMsg.set(this.describeError(e)),
    });
  }

  statusMeta(s: ReconciliationStatus) { return STATUS_META[s]; }
  iconColor(s: ReconciliationStatus): string {
    return s === 'match' ? 'var(--emerald-600)'
      : s === 'discrepancy' ? 'var(--amber-600)'
      : s === 'missing_in_invoice' ? 'var(--info-500)' : 'var(--color-muted-foreground)';
  }

  countFor(f: FilterStatus): number {
    const d = this.detail(); if (!d) return 0;
    return f === 'all' ? d.lines.length : d.lines.filter(l => l.status === f).length;
  }

  openDispute(line: ReconciliationLineRead): void {
    const desc =
      `Tracking ${line.tracking ?? 'agregado'}, peso ${line.shipment_weight_kg ?? '—'}kg. ` +
      `Widget estimó ${line.estimated_total?.toFixed(2) ?? '—'}, operador facturó ${line.invoiced_total?.toFixed(2) ?? '—'}. ` +
      `Diferencia ${line.delta_abs?.toFixed(2) ?? '—'} (${line.delta_pct?.toFixed(1) ?? '—'}%).`;
    const title = `Discrepancia ${line.tracking ?? line.status} #${line.id}`;
    this.api.openDispute(this.reconId(), line.id, title, desc, this.auth.currentUser()).subscribe({
      next: d => {
        this.lastDisputeId.set(d.id);
        // Tras crear, ir directo al detalle de la disputa
        this.router.navigateByUrl(`/disputas/${d.id}`);
      },
      error: e => this.errorMsg.set(this.describeError(e)),
    });
  }

  // ── Fase 5: confirmar reconciliación ─────────────────────────────
  readonly showConfirmModal = signal(false);
  readonly confirmNote = signal('');
  readonly confirming = signal(false);
  readonly confirmError = signal<string | null>(null);

  doConfirm(): void {
    this.confirming.set(true);
    this.confirmError.set(null);
    this.api.confirmReconciliation(this.reconId(), {
      actor: this.auth.currentUser(),
      note: this.confirmNote().trim() || null,
    }).subscribe({
      next: summary => {
        this.confirming.set(false);
        this.showConfirmModal.set(false);
        this.confirmNote.set('');
        // Refresca el detail completo para que aparezca el banner verde
        const det = this.detail();
        if (det) {
          this.detail.set({ summary, lines: det.lines });
        }
      },
      error: e => {
        this.confirming.set(false);
        this.confirmError.set(this.describeError(e));
      },
    });
  }

  formatDate(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) +
      ' ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
