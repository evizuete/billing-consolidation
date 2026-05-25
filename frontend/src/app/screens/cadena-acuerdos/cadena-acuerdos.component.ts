import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { AgreementRead, ChainRead } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

interface TimelineBar {
  id: number;
  name: string;
  xStart: number;   // percentage 0..100
  xEnd: number;
  vigente: boolean;
  mode: 'additive' | 'override';
  priority: number;
}

/**
 * Lista de acuerdos contractuales de una cadena, con timeline visual de validez.
 *
 * Pieza 1 de B.3. Pantalla mínima funcional: una tabla con los campos clave
 * y un timeline horizontal que mapea las fechas de validez de cada acuerdo
 * sobre un eje común (rango: min(valid_from) a max(valid_to) o hoy+6m si
 * todo es indefinido).
 *
 * El acuerdo "vigente hoy" se resalta. Click en una fila → detalle (pieza 2).
 */
@Component({
  selector: 'app-cadena-acuerdos',
  standalone: true,
  imports: [RouterLink, DatePipe, PageHeadComponent, BreadcrumbComponent, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .header-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
    .empty { padding: 50px 20px; text-align: center; color: var(--color-muted-foreground); }
    .empty .material-icons { font-size: 48px; color: var(--color-neutral-300); }

    .timeline-card { padding: 16px; margin-bottom: 16px; }
    .timeline-card h3 { margin: 0 0 12px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em; }
    .timeline-row { display: grid; grid-template-columns: 220px 1fr; gap: 12px; align-items: center; padding: 6px 0; border-bottom: 1px dashed var(--color-border); font-size: 12px; }
    .timeline-row:last-child { border-bottom: none; }
    .timeline-row .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .timeline-row .name .badge { font-size: 10px; padding: 1px 5px; border-radius: 3px; margin-right: 4px; }
    .timeline-row .name .badge.add { background: #d1fae5; color: #065f46; }
    .timeline-row .name .badge.ovr { background: #fef3c7; color: #92400e; }

    .axis { position: relative; height: 28px; background: var(--color-neutral-50); border-radius: 4px; border: 1px solid var(--color-border); }
    .axis .today-line { position: absolute; top: 0; bottom: 0; width: 2px; background: #3b82f6; opacity: 0.8; pointer-events: none; }
    .axis .today-label { position: absolute; top: -16px; transform: translateX(-50%); font-size: 9px; color: #3b82f6; font-weight: 700; white-space: nowrap; }
    .axis .bar { position: absolute; top: 4px; bottom: 4px; border-radius: 3px; padding: 0 6px; display: flex; align-items: center; font-size: 10px; font-weight: 600; color: white; min-width: 4px; overflow: hidden; }
    .axis .bar.add { background: linear-gradient(180deg, #10b981, #059669); }
    .axis .bar.ovr { background: linear-gradient(180deg, #f59e0b, #d97706); }
    .axis .bar.expired { opacity: 0.4; }
    .axis-labels { display: flex; justify-content: space-between; font-size: 10px; color: var(--color-muted-foreground); margin-top: 4px; }

    table.tbl tr.vigente td { background: #f0fdf4; }
    table.tbl tr.expired td { color: var(--color-muted-foreground); }
    .at-list { display: flex; flex-wrap: wrap; gap: 3px; }
    .at-list .at { font-size: 9px; padding: 1px 5px; background: var(--color-neutral-100); border-radius: 3px; font-family: var(--font-mono); }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: chainId(), href: '/cadenas/' + chainId() },
        { label: 'Acuerdos' }
      ]"/>
      <app-page-head
        eyebrow="Cadena {{ chainId() }}"
        title="Acuerdos contractuales"
        sub="Cada acuerdo tiene su período de validez. Cuando se cotiza un envío, se combinan todos los vigentes en la fecha del envío según mode y prioridad."/>

      @if (loading()) {
        <div class="card" style="padding: 30px; text-align: center;">
          <span class="muted">Cargando acuerdos…</span>
        </div>
      } @else {
        @let err = errorMsg();
        @if (err) {
          <div class="card" style="padding: 14px; color: #be123c; background: #ffe4e6;">
            <b>Error:</b> {{ err }}
          </div>
        } @else if (agreements().length === 0) {
        <div class="card empty">
          <span class="material-icons">description</span>
          <div style="margin-top: 12px; font-size: 14px;">Esta cadena aún no tiene acuerdos contractuales.</div>
          <div class="muted" style="font-size: 12px; margin-top: 6px;">
            Genera uno desde el wizard de widget existente, o crea uno manualmente vía API.
          </div>
        </div>
      } @else {
        <!-- Timeline -->
        <div class="card timeline-card">
          <h3>Línea temporal · {{ agreements().length }} acuerdos</h3>
          @for (bar of bars(); track bar.id) {
            <div class="timeline-row">
              <div class="name">
                <span class="badge" [class.add]="bar.mode === 'additive'" [class.ovr]="bar.mode === 'override'">{{ bar.mode }}</span>
                <span>{{ bar.name }}</span>
              </div>
              <div class="axis">
                <div class="bar"
                     [class.add]="bar.mode === 'additive'"
                     [class.ovr]="bar.mode === 'override'"
                     [class.expired]="!bar.vigente"
                     [style.left.%]="bar.xStart"
                     [style.width.%]="bar.xEnd - bar.xStart">
                  p={{ bar.priority }}
                </div>
                @if (todayPct() >= 0 && todayPct() <= 100) {
                  <div class="today-line" [style.left.%]="todayPct()"></div>
                  <div class="today-label" [style.left.%]="todayPct()">hoy</div>
                }
              </div>
            </div>
          }
          <div class="axis-labels" style="margin-left: 232px;">
            <span>{{ axisStart() | date: 'MMM yyyy' }}</span>
            <span>{{ axisEnd() | date: 'MMM yyyy' }}</span>
          </div>
        </div>

        <!-- Tabla -->
        <div class="card" style="padding: 0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>Nombre</th>
                <th style="width:90px;">Mode</th>
                <th style="width:70px;">Priority</th>
                <th style="width:170px;">Validez</th>
                <th>AT codes</th>
                <th style="width:90px;">Docs</th>
                <th style="width:90px;">Estado</th>
              </tr>
            </thead>
            <tbody>
              @for (a of agreements(); track a.id) {
                <tr [class.vigente]="a.is_vigente_today" [class.expired]="!a.is_vigente_today"
                    [routerLink]="['/cadenas', chainId(), 'acuerdos', a.id]"
                    style="cursor: pointer;">
                  <td>
                    <b style="font-size: 13px;">{{ a.name || ('#' + a.id) }}</b>
                    @if (a.active_version_label) {
                      <div class="muted" style="font-size: 11px;">{{ a.active_version_label }}</div>
                    }
                  </td>
                  <td>
                    <app-pill [kind]="a.mode === 'override' ? 'warn' : 'ok'">{{ a.mode }}</app-pill>
                  </td>
                  <td><b>{{ a.priority }}</b></td>
                  <td style="font-size: 11px;" class="mono">
                    {{ a.valid_from || '—' }} → {{ a.valid_to || '∞' }}
                  </td>
                  <td>
                    @if (a.at_codes_covered.length > 0) {
                      <div class="at-list">
                        @for (c of a.at_codes_covered; track c) {
                          <span class="at">{{ c }}</span>
                        }
                      </div>
                    } @else {
                      <span class="muted" style="font-size: 11px;">—</span>
                    }
                  </td>
                  <td>
                    @if (a.documents_count > 0) {
                      <span class="material-icons" style="font-size: 14px; vertical-align: middle;">attach_file</span>
                      {{ a.documents_count }}
                    } @else {
                      <span class="muted" style="font-size: 11px;">0</span>
                    }
                  </td>
                  <td>
                    @if (a.is_vigente_today) {
                      <app-pill kind="ok">Vigente</app-pill>
                    } @else {
                      <app-pill kind="neutral">Fuera</app-pill>
                    }
                  </td>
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
export class CadenaAcuerdosComponent {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  readonly chainId = signal<string>('');
  readonly agreements = signal<AgreementRead[]>([]);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);

  // ── Timeline ──────────────────────────────────────────────────────
  // El eje temporal va desde min(valid_from) hasta max(valid_to). Para
  // acuerdos con extremos abiertos, los reemplazamos por hoy ± 6 meses
  // como referencias visuales (no afecta el cálculo del backend).
  readonly axisStart = computed(() => {
    const dates = this.agreements()
      .map(a => a.valid_from)
      .filter((d): d is string => !!d)
      .map(d => new Date(d));
    if (dates.length === 0) return this.sixMonthsAgo();
    return new Date(Math.min(...dates.map(d => d.getTime()), this.sixMonthsAgo().getTime()));
  });

  readonly axisEnd = computed(() => {
    const dates = this.agreements()
      .map(a => a.valid_to)
      .filter((d): d is string => !!d)
      .map(d => new Date(d));
    if (dates.length === 0) return this.sixMonthsFromNow();
    return new Date(Math.max(...dates.map(d => d.getTime()), this.sixMonthsFromNow().getTime()));
  });

  readonly todayPct = computed(() => {
    return this.toPct(new Date());
  });

  readonly bars = computed<TimelineBar[]>(() => {
    return this.agreements().map(a => {
      const start = a.valid_from ? new Date(a.valid_from) : this.axisStart();
      const end = a.valid_to ? new Date(a.valid_to) : this.axisEnd();
      return {
        id: a.id,
        name: a.name || `#${a.id}`,
        xStart: Math.max(0, this.toPct(start)),
        xEnd: Math.min(100, this.toPct(end)),
        vigente: a.is_vigente_today,
        mode: a.mode,
        priority: a.priority,
      };
    });
  });

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') || '';
    this.chainId.set(id);
    this.api.listAgreements(id).subscribe({
      next: a => { this.agreements.set(a); this.loading.set(false); },
      error: e => { this.errorMsg.set(this.describe(e)); this.loading.set(false); },
    });
  }

  private toPct(date: Date): number {
    const span = this.axisEnd().getTime() - this.axisStart().getTime();
    if (span <= 0) return 50;
    return ((date.getTime() - this.axisStart().getTime()) / span) * 100;
  }

  private sixMonthsAgo(): Date {
    const d = new Date(); d.setMonth(d.getMonth() - 6); return d;
  }
  private sixMonthsFromNow(): Date {
    const d = new Date(); d.setMonth(d.getMonth() + 6); return d;
  }

  private describe(err: unknown): string {
    const e = err as { error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    return e?.message ?? 'Error desconocido';
  }
}
