import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { WidgetTimeline, WidgetTimelinePoint } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

@Component({
  selector: 'app-widget-timeline',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .bars { display: flex; align-items: flex-end; gap: 6px; height: 180px; padding: 14px; background: var(--color-neutral-50); border-radius: 8px; }
    .bar-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; }
    .bar { width: 100%; max-width: 60px; border-radius: 4px 4px 0 0; transition: filter .2s; }
    .bar:hover { filter: brightness(1.1); }
    .bar.ok   { background: linear-gradient(180deg, var(--emerald-300, #6ee7b7), var(--emerald-500, #10b981)); }
    .bar.warn { background: linear-gradient(180deg, var(--amber-300, #fcd34d), var(--amber-500, #f59e0b)); }
    .bar.err  { background: linear-gradient(180deg, var(--rose-300, #fca5a5), var(--rose-500, #f43f5e)); }
    .bar-label { font-size: 10px; color: var(--color-muted-foreground); font-family: var(--font-mono); }
    .bar-value { font-size: 10px; font-weight: 600; }
    .bar-drift { font-size: 9px; color: var(--rose-700); font-weight: 600; }

    .tag-at { display: inline-block; padding: 1px 6px; margin: 1px; background: var(--color-neutral-100); border-radius: 4px; font-size: 10px; font-family: var(--font-mono); color: var(--color-muted-foreground); }
    .input-json { font-size: 10px; font-family: var(--font-mono); color: var(--color-muted-foreground); background: var(--color-neutral-50); padding: 4px 6px; border-radius: 3px; overflow-x: auto; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Salud de widgets', href: '/widgets/salud' },
        { label: chainLabel() }
      ]"/>

      @if (loading()) {
        <div class="card" style="padding:24px; text-align:center;">
          <span class="muted">Cargando…</span>
        </div>
      } @else {
        @let err = errorMsg();
        @let tl = timeline();
        @if (err) {
          <div class="card" style="padding:14px; border-color:var(--rose-300); background:var(--rose-50);">
            <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ err }}
          </div>
        } @else if (tl) {
        <app-page-head
          [eyebrow]="(tl.chain_operator_name ?? '—') + ' · ' + (tl.chain_country_name ?? '—')"
          [title]="'Histórico de salud del widget'"
          [sub]="'Evolución mes a mes del ratio dentro de tolerancia + corpus de tests reales acumulados desde la confirmación de reconciliaciones.'">
          <a class="btn btn-outline btn-sm" [routerLink]="['/cadenas', tl.chain_id, 'widget']">
            <span class="material-icons" style="font-size:16px">code</span>
            Ver widget completo
          </a>
        </app-page-head>

        <div class="card" style="padding:14px; margin-bottom:14px; font-size:13px;">
          <span class="muted">Versión activa:</span>
          @if (tl.active_version_label) {
            <span class="mono"><b>{{ tl.active_version_label }}</b></span>
          } @else {
            <span class="muted">— sin widget activo —</span>
          }
          ·
          <span class="muted">Cadena:</span>
          <a [routerLink]="['/cadenas', tl.chain_id]" class="mono">{{ tl.chain_id }}</a>
          ·
          <span class="muted">Tests reales acumulados:</span>
          <b style="color:var(--emerald-700)">{{ tl.real_tests_count }}</b>
        </div>

        <!-- Histórico mes a mes -->
        <div class="card" style="padding:16px; margin-bottom:14px;">
          <h3 style="margin:0 0 14px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em;">
            Histórico de ratio en tolerancia
          </h3>
          @if (tl.timeline.length === 0) {
            <div class="muted" style="text-align:center; padding:20px;">
              Aún no hay períodos procesados. La primera reconciliación que se confirme creará el primer punto.
            </div>
          } @else {
            <div class="bars">
              @for (p of tl.timeline; track p.period_yyyymm) {
                <div class="bar-wrap" [title]="tooltip(p)">
                  <span class="bar-value" [style.color]="ratioColor(p.tolerance_ratio)">
                    {{ (p.tolerance_ratio * 100).toFixed(0) }}%
                  </span>
                  <div class="bar" [class]="ratioClass(p.tolerance_ratio)"
                       [style.height.%]="Math.max(p.tolerance_ratio * 100, 4)"></div>
                  <span class="bar-label">{{ shortPeriod(p.period_yyyymm) }}</span>
                  @if (p.drift_alert) {
                    <span class="bar-drift">⚠ drift</span>
                  }
                </div>
              }
            </div>
            <div class="muted" style="font-size:11px; margin-top:10px; text-align:right;">
              Verde ≥ 95% · Ámbar 80–95% · Rojo &lt; 80%. Los meses con drift_alert tienen el badge ⚠.
            </div>
          }
        </div>

        <!-- Tests reales -->
        <div class="card" style="padding:0;">
          <div style="padding:16px 16px 0;">
            <h3 style="margin:0 0 4px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em;">
              Tests reales acumulados ({{ tl.real_tests.length }})
            </h3>
            <p class="muted" style="font-size:12px; margin: 0 0 12px;">
              Cada vez que confirmes una reconciliación con líneas match, se generan tests reales. Se ejecutan en cada
              <code style="font-size: 11px;">run-tests</code> como suite de regresión. Si un día rompen, sabes que el widget
              está dejando de acertar en casos que antes acertaba.
            </p>
          </div>
          @if (tl.real_tests.length === 0) {
            <div class="muted" style="text-align:center; padding:14px 14px 24px;">
              Aún no hay tests reales generados. Confirma alguna reconciliación para crear los primeros.
            </div>
          } @else {
            <table class="tbl">
              <thead>
                <tr>
                  <th style="width:160px;">Nombre</th>
                  <th>Input</th>
                  <th class="tbl-num" style="width:90px;">Esperado</th>
                  <th class="tbl-num" style="width:120px;">Tolerancia</th>
                  <th style="width:100px;">Factura</th>
                  <th style="width:130px;">Generado</th>
                </tr>
              </thead>
              <tbody>
                @for (t of tl.real_tests; track t.id) {
                  <tr>
                    <td class="mono" style="font-size:11px;">{{ t.name }}</td>
                    <td>
                      <code class="input-json">{{ inputSummary(t.input_line) }}</code>
                    </td>
                    <td class="tbl-num"><b>{{ t.expected_total.toFixed(2) }}</b></td>
                    <td class="tbl-num" style="font-size:11px;">
                      ±{{ t.tolerance_abs.toFixed(2) }} / {{ t.tolerance_pct.toFixed(1) }}%
                    </td>
                    <td class="mono" style="font-size:11px;">
                      @if (t.invoice_id) { #{{ t.invoice_id }} } @else { — }
                    </td>
                    <td class="mono" style="font-size:11px;">
                      @if (t.created_at) { {{ shortDate(t.created_at) }} } @else { — }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
        }
      }
    </section>
  `
})
export class WidgetTimelineComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly widgetId = computed(() => Number(this.params().get('widget_id') ?? 0));

  readonly timeline = signal<WidgetTimeline | null>(null);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);

  readonly chainLabel = computed(() => {
    const tl = this.timeline();
    if (!tl) return 'Widget';
    return (tl.chain_operator_name ?? tl.chain_id) + ' · histórico';
  });

  readonly Math = Math;

  constructor() {
    const id = this.widgetId();
    if (!id) {
      this.loading.set(false);
      this.errorMsg.set('Widget ID inválido en la URL');
      return;
    }
    this.api.getWidgetTimeline(id).subscribe({
      next: tl => { this.timeline.set(tl); this.loading.set(false); },
      error: e => {
        this.loading.set(false);
        this.errorMsg.set(this.describe(e));
      },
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
  shortPeriod(yyyymm: string): string {
    // "2026-03" → "Mar 26"
    const [y, m] = yyyymm.split('-');
    const months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    return `${months[parseInt(m, 10) - 1] ?? '?'} ${y.slice(2)}`;
  }
  shortDate(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  }
  inputSummary(input: Record<string, unknown>): string {
    // Compacta el input a algo legible
    const keep = ['tracking', 'weight_kg', 'cp', 'zone', 'service'];
    const parts: string[] = [];
    for (const k of keep) {
      if (input[k] !== undefined && input[k] !== null) {
        parts.push(`${k}=${input[k]}`);
      }
    }
    return parts.join(' · ') || JSON.stringify(input);
  }
  tooltip(p: WidgetTimelinePoint): string {
    return `${p.period_yyyymm}: ${p.lines_within_tolerance}/${p.lines_processed} líneas en tolerancia`
      + (p.drift_alert ? ` — drift (${p.drift_reason})` : '');
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
