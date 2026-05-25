import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { ChainRead, QuoteResponse } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

/**
 * Tarificación / simulador.
 *
 * Cotiza un envío arbitrario contra los acuerdos vigentes de una cadena en
 * una fecha dada. Sirve para inspeccionar el motor de combinación de B.2:
 * qué acuerdo aplicó, qué descartó y por qué.
 */
@Component({
  selector: 'app-tarificacion',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .layout { display: grid; grid-template-columns: 360px 1fr; gap: 16px; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }

    .form-card { padding: 16px; }
    .form-card h3 { margin: 0 0 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-muted-foreground); }
    .field { margin-bottom: 12px; }
    .field label { display: block; font-size: 11px; text-transform: uppercase; color: var(--color-muted-foreground); margin-bottom: 4px; font-weight: 600; letter-spacing: 0.04em; }
    .field .hint { font-size: 11px; color: var(--color-muted-foreground); margin-top: 4px; }
    .field-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

    .result-empty { padding: 60px 20px; text-align: center; color: var(--color-muted-foreground); }
    .result-empty .material-icons { font-size: 48px; color: var(--color-neutral-300); }

    .total-card { padding: 20px; display: flex; align-items: baseline; justify-content: space-between; }
    .total-card .total { font-size: 36px; font-weight: 700; letter-spacing: -0.02em; }
    .total-card .ccy  { font-size: 16px; color: var(--color-muted-foreground); margin-left: 6px; }
    .total-card .when { font-size: 12px; color: var(--color-muted-foreground); }

    .section-title { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-muted-foreground); margin: 18px 0 8px; font-weight: 700; }

    .breakdown-table { padding: 0; }
    .breakdown-table table { width: 100%; border-collapse: collapse; }
    .breakdown-table th, .breakdown-table td { padding: 8px 12px; font-size: 12px; border-bottom: 1px solid var(--color-border); text-align: left; }
    .breakdown-table th { font-size: 10px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em; font-weight: 600; background: var(--color-neutral-50); }
    .breakdown-table .amount { font-family: var(--font-mono); text-align: right; font-weight: 600; }
    .breakdown-table .agreement-tag { font-size: 10px; padding: 1px 6px; border-radius: 4px; background: var(--color-neutral-100); color: var(--color-muted-foreground); }
    .breakdown-table tfoot td { font-weight: 700; background: var(--color-neutral-50); }

    .agreement-list { padding: 0; }
    .agreement-list .row { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--color-border); }
    .agreement-list .row:last-child { border-bottom: none; }
    .agreement-list .row.discarded { opacity: 0.6; }
    .agreement-list .row b { font-size: 12px; flex: 1; }
    .agreement-list .row .meta { font-size: 11px; color: var(--color-muted-foreground); font-family: var(--font-mono); }

    .warn-row { padding: 10px 14px; background: #fef3c7; border-left: 3px solid #f59e0b; font-size: 12px; border-radius: 6px; }
    .err-row  { padding: 14px; background: #ffe4e6; color: #be123c; font-size: 13px; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Tarificación' }]"/>
      <app-page-head
        eyebrow="Simulador"
        title="Tarificación"
        sub="Cotiza un envío contra los acuerdos vigentes de una cadena en una fecha concreta. Útil para verificar el cálculo antes de procesar una factura."/>

      <div class="layout">
        <div class="card form-card">
          <h3>Parámetros del envío</h3>

          <div class="field">
            <label>Cadena</label>
            <select class="input" [value]="chainId() ?? ''" (change)="onChainChange($any($event.target).value)">
              <option value="" disabled>Selecciona…</option>
              @for (c of chains(); track c.id) {
                <option [value]="c.id">{{ c.id }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label>Fecha del envío</label>
            <input class="input" type="date" [value]="when()" (input)="when.set($any($event.target).value)"/>
            <div class="hint">Decide qué acuerdos son aplicables.</div>
          </div>

          <div class="field-grid">
            <div class="field">
              <label>Peso (kg)</label>
              <input class="input" type="number" step="0.01" min="0" [value]="weight()" (input)="weight.set(+$any($event.target).value)"/>
            </div>
            <div class="field">
              <label>Código postal</label>
              <input class="input" type="text" [value]="cp()" (input)="cp.set($any($event.target).value)" placeholder="20121"/>
            </div>
          </div>

          <div class="field-grid">
            <div class="field">
              <label>Servicio</label>
              <select class="input" [value]="service()" (change)="service.set($any($event.target).value)">
                <option value="standard">standard</option>
                <option value="express">express</option>
                <option value="economy">economy</option>
              </select>
            </div>
            <div class="field">
              <label>Pago</label>
              <select class="input" [value]="paymentType()" (change)="paymentType.set($any($event.target).value)">
                <option value="prepaid">prepaid</option>
                <option value="cod">COD (contra reembolso)</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label>Valor declarado (€)</label>
            <input class="input" type="number" step="0.01" min="0" [value]="value()" (input)="value.set(+$any($event.target).value)"/>
            <div class="hint">Para conceptos como COD o seguro que escalan con el valor.</div>
          </div>

          <button class="btn btn-primary" type="button" (click)="quote()"
                  [disabled]="loading() || !chainId()">
            @if (loading()) {
              <span class="material-icons spin" style="font-size:16px">refresh</span>
              Cotizando…
            } @else {
              <span class="material-icons" style="font-size:16px">calculate</span>
              Cotizar
            }
          </button>
        </div>

        <div>
          @let err = errorMsg();
          @let r = result();
          @if (err) {
            <div class="card err-row">
              <b>No se pudo cotizar:</b> {{ err }}
            </div>
          } @else if (!r) {
            <div class="card result-empty">
              <span class="material-icons">calculate</span>
              <div style="margin-top:12px; font-size:14px;">Rellena el formulario y pulsa <b>Cotizar</b>.</div>
            </div>
          } @else {
            <div class="card total-card">
              <div>
                <span class="total">{{ r.total | number: '1.2-2' }}</span>
                <span class="ccy">{{ r.currency }}</span>
              </div>
              <span class="when">Fecha: {{ r.when }}</span>
            </div>

            @for (w of r.warnings; track w) {
              <div class="warn-row" style="margin-top:8px;">⚠ {{ w }}</div>
            }

            <div class="section-title">Desglose</div>
            <div class="card breakdown-table">
              <table>
                <thead>
                  <tr>
                    <th style="width:90px;">AT</th>
                    <th>Concepto</th>
                    <th style="width:200px;">Acuerdo</th>
                    <th class="amount" style="width:110px;">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  @for (l of r.breakdown; track $index) {
                    <tr>
                      <td class="mono">{{ l.code }}</td>
                      <td>{{ l.concept }}</td>
                      <td><span class="agreement-tag">{{ l.agreement_name || '—' }}</span></td>
                      <td class="amount">{{ l.amount | number: '1.2-2' }}</td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="3">Total</td>
                    <td class="amount">{{ r.total | number: '1.2-2' }} {{ r.currency }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div class="section-title">Acuerdos aplicados ({{ r.applied_agreements.length }})</div>
            <div class="card agreement-list">
              @for (a of r.applied_agreements; track a.widget_id) {
                <div class="row">
                  <app-pill [kind]="a.mode === 'override' ? 'warn' : 'ok'">{{ a.mode }}</app-pill>
                  <b>{{ a.name || ('#' + a.widget_id) }}</b>
                  <span class="meta">p={{ a.priority }} · {{ a.valid_from || '—' }} → {{ a.valid_to || '∞' }}</span>
                </div>
              }
            </div>

            @if (r.discarded_agreements.length > 0) {
              <div class="section-title">Descartados ({{ r.discarded_agreements.length }})</div>
              <div class="card agreement-list">
                @for (d of r.discarded_agreements; track d.widget_id) {
                  <div class="row discarded">
                    <span class="material-icons" style="font-size:14px;">block</span>
                    <b>{{ d.name || ('#' + d.widget_id) }}</b>
                    <span class="meta">{{ reasonLabel(d.reason) }}</span>
                  </div>
                }
              </div>
            }
          }
        </div>
      </div>
    </section>
  `
})
export class TarificacionComponent {
  private readonly api = inject(ApiService);

  readonly chains = signal<ChainRead[]>([]);
  readonly chainId = signal<string | null>(null);
  readonly when = signal<string>(this.todayIso());
  readonly weight = signal<number>(1.0);
  readonly cp = signal<string>('');
  readonly service = signal<string>('standard');
  readonly paymentType = signal<string>('prepaid');
  readonly value = signal<number>(0);

  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly result = signal<QuoteResponse | null>(null);

  constructor() {
    this.api.listChains().subscribe({
      next: cs => this.chains.set(cs.filter(c => c.is_active !== false)),
      error: e => this.errorMsg.set(this.describe(e)),
    });
  }

  onChainChange(id: string): void {
    this.chainId.set(id || null);
    this.result.set(null);
    this.errorMsg.set(null);
  }

  quote(): void {
    const id = this.chainId();
    if (!id) return;
    this.loading.set(true);
    this.errorMsg.set(null);
    this.result.set(null);
    this.api.quoteShipment(id, {
      line: {
        weight_kg: this.weight(),
        cp: this.cp() || null,
        service: this.service(),
        payment_type: this.paymentType(),
        value: this.value() || null,
      },
      when: this.when() || undefined,
    }).subscribe({
      next: r => { this.result.set(r); this.loading.set(false); },
      error: e => { this.errorMsg.set(this.describe(e)); this.loading.set(false); },
    });
  }

  reasonLabel(reason: string): string {
    switch (reason) {
      case 'out_of_validity':              return 'Fuera de validez';
      case 'shadowed_by_override':         return 'Anulado por un override vigente';
      case 'overridden_by_higher_priority':return 'Override de mayor prioridad gana';
      default:                              return reason;
    }
  }

  private todayIso(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
