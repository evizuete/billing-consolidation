import { Component, ChangeDetectionStrategy, signal, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DataService } from '../../core/data.service';
import { TweaksService } from '../../core/tweaks.service';
import { money, pctStr } from '../../core/format';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { KpiComponent } from '../../shared/kpi.component';
import { PillComponent } from '../../shared/pill.component';
import { DeltaCellComponent } from '../../shared/delta-cell.component';

@Component({
  selector: 'app-factura-comparacion',
  standalone: true,
  imports: [
    BreadcrumbComponent, CarrierMarkComponent, KpiComponent, PillComponent, DeltaCellComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let inv = data.invoicePeriod;
    @let carrier = data.carrierById(inv.carrier);
    @let lines = data.invoiceLines;

    <div class="page">
      <app-breadcrumb [items]="[
        { label: 'Facturas', href: '/facturas' },
        { label: carrier.name + ' · ' + inv.periodLabel }
      ]"/>

      <div class="page-head">
        <div class="row gap-3">
          <app-carrier-mark [carrier]="carrier"/>
          <div>
            <div class="eyebrow">{{ inv.periodLabel }} · {{ inv.orders }} pedidos</div>
            <h1>Factura {{ inv.invoiceNumber }}</h1>
            <p class="sub">Recibida {{ inv.received }} · pedido contable <span class="mono">{{ inv.purchaseOrder }}</span></p>
          </div>
        </div>
        <div class="row gap-2">
          <app-pill kind="err" icon="gavel">Discrepancia {{ pctStrFmt(inv.deltaPct) }}</app-pill>
          <button class="btn btn-outline btn-sm" type="button">
            <span class="material-icons">picture_as_pdf</span> Ver PDF
          </button>
          <button class="btn btn-default btn-sm" type="button" (click)="go('/disputas/DISP-2026-03-BRT')">
            <span class="material-icons">gavel</span> Ver disputa abierta
          </button>
        </div>
      </div>

      <div class="kpi-row">
        <app-kpi eyebrow="Estimado del período" [value]="moneyFmt(inv.estimatedTotal)" [sub]="'Tarifa v2026.1 · ' + inv.orders + ' pedidos'"/>
        <app-kpi eyebrow="Facturado" [value]="moneyFmt(inv.invoicedTotal)" sub="incluye recargos no contractuales" trend="up"/>
        <app-kpi eyebrow="Δ absoluto" [value]="moneyFmt(inv.deltaAbs)" [sub]="'Umbral disputa: ' + moneyFmt(inv.threshold.abs)" trend="up"/>
        <app-kpi eyebrow="Δ relativo" [value]="pctStrFmt(inv.deltaPct)" [sub]="'Umbral disputa: ' + inv.threshold.pct.toFixed(1).replace('.', ',') + ' %'" trend="up"/>
      </div>

      <div class="banner banner-warn">
        <span class="material-icons">warning_amber</span>
        <div style="flex:1">
          <b>Discrepancia superior al umbral configurado.</b>
          17 líneas de 482 explican el 96 % de la diferencia. La causa más frecuente: aplicación del recargo "zona remota" en CAP de Islas, no documentado en el contrato.
        </div>
        <button class="btn btn-default btn-sm" type="button" (click)="go('/disputas/DISP-2026-03-BRT')">
          Abrir disputa
        </button>
      </div>

      <div class="filterbar">
        <input class="input input-search" placeholder="Buscar referencia, CP, destino…"/>
        @for (f of filterChips(); track f.id) {
          <button [class]="'filter-chip ' + (filter() === f.id ? 'is-on' : '')"
                  type="button" (click)="filter.set($any(f.id))">
            @if (f.id !== 'all') { <span [class]="'dot dot-' + f.id"></span> }
            {{ f.label }}
          </button>
        }
        <div style="flex:1"></div>
        @if (selected().size > 0) {
          <div class="row gap-2">
            <span class="text-muted" style="font-size:12px">{{ selected().size }} líneas · Δ {{ moneyFmt(selectedSum()) }}</span>
            <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">flag</span> Marcar OK</button>
            <button class="btn btn-default btn-sm" type="button"><span class="material-icons">gavel</span> Añadir a disputa</button>
          </div>
        }
      </div>

      <div class="tbl-card">
        <table class="tbl">
          <thead>
            <tr>
              <th style="width:28px"></th>
              <th>Referencia</th><th>Fecha</th><th>Destino</th><th>Zona</th>
              <th class="tbl-num">Peso</th><th>Servicio</th>
              <th class="tbl-num">Estimado</th>
              <th class="tbl-num">Facturado</th>
              <th class="tbl-num">Δ</th>
              <th>Estado</th><th>Motivo</th>
            </tr>
          </thead>
          <tbody>
            @for (l of filteredLines(); track l.ref) {
              <tr [style.background]="l.status === 'err' ? 'rgba(239,68,68,.03)' : null">
                <td>
                  <input type="checkbox" [checked]="selected().has(l.ref)" (change)="toggle(l.ref)"/>
                </td>
                <td class="mono"><b>{{ l.ref }}</b></td>
                <td class="text-muted">{{ l.date }}</td>
                <td>{{ l.dest }} <span class="text-muted mono" style="font-size:11px">{{ l.cp }}</span></td>
                <td>{{ l.zone }}</td>
                <td class="tbl-num">{{ l.weight.toFixed(1).replace('.', ',') }} kg</td>
                <td>{{ l.service }}</td>
                <td class="tbl-num">{{ moneyFmt(l.est) }}</td>
                <td class="tbl-num"><b>{{ moneyFmt(l.fact) }}</b></td>
                <td class="tbl-num">
                  <app-delta-cell [value]="l.delta" [style]="tweaks.semaforo()" [threshold]="{ abs: 0.50, pct: 5 }"/>
                </td>
                <td>
                  @switch (l.status) {
                    @case ('ok')   { <app-pill kind="ok" icon="check">OK</app-pill> }
                    @case ('warn') { <app-pill kind="warn" icon="info">Aviso</app-pill> }
                    @case ('err')  { <app-pill kind="err" icon="gavel">Disputa</app-pill> }
                  }
                </td>
                <td class="text-muted" style="font-size:12px">{{ l.reason || '—' }}</td>
              </tr>
            }
          </tbody>
          <tfoot>
            <tr style="background:var(--neutral-50); font-weight:600">
              <td colspan="7" style="padding:12px 14px; border-top:1px solid var(--color-border)">
                Mostrando {{ filteredLines().length }} de {{ lines.length }} líneas
              </td>
              <td class="tbl-num" style="padding:12px 14px; border-top:1px solid var(--color-border)">
                {{ moneyFmt(filteredSum('est')) }}
              </td>
              <td class="tbl-num" style="padding:12px 14px; border-top:1px solid var(--color-border)">
                {{ moneyFmt(filteredSum('fact')) }}
              </td>
              <td class="tbl-num" style="padding:12px 14px; border-top:1px solid var(--color-border)">
                <app-delta-cell [value]="filteredSum('delta')" [style]="tweaks.semaforo()" [threshold]="{ abs: 5, pct: 100 }"/>
              </td>
              <td colspan="2" style="border-top:1px solid var(--color-border)"></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="split">
        <div class="body-card">
          <h2>Pedido contable</h2>
          <div class="extracted-list">
            <div class="extracted-row"><div><div class="extracted-key">Pedido SAP</div><div class="extracted-val mono">{{ inv.purchaseOrder }}</div></div><app-pill kind="ok" icon="check">Generado</app-pill></div>
            <div class="extracted-row"><div><div class="extracted-key">Importe pedido</div><div class="extracted-val">{{ moneyFmt(inv.estimatedTotal) }}</div></div></div>
            <div class="extracted-row"><div><div class="extracted-key">Importe facturado</div><div class="extracted-val">{{ moneyFmt(inv.invoicedTotal) }}</div></div></div>
            <div class="extracted-row"><div><div class="extracted-key">Matching</div><div class="extracted-val text-amber">Parcial · {{ moneyFmt(inv.deltaAbs) }} en disputa contable</div></div><app-pill kind="warn" icon="warning_amber">Pendiente</app-pill></div>
          </div>
          <button class="btn btn-outline btn-sm" type="button" style="margin-top:12px">
            <span class="material-icons">open_in_new</span> Abrir en SAP
          </button>
        </div>

        <div class="body-card">
          <h2>Recargos del período · resumen</h2>
          <table class="tbl">
            <thead><tr><th>Concepto</th><th class="tbl-num">Estimado</th><th class="tbl-num">Facturado</th><th class="tbl-num">Δ</th></tr></thead>
            <tbody>
              <tr>
                <td>Transporte base</td>
                <td class="tbl-num">{{ moneyFmt(17020) }}</td>
                <td class="tbl-num">{{ moneyFmt(17020.80) }}</td>
                <td class="tbl-num"><app-delta-cell [value]="0.80" style="dot" [threshold]="{ abs: 5, pct: 100 }"/></td>
              </tr>
              <tr>
                <td>Recargo combustible (8,4 %)</td>
                <td class="tbl-num">{{ moneyFmt(1400) }}</td>
                <td class="tbl-num">{{ moneyFmt(1429.75) }}</td>
                <td class="tbl-num"><app-delta-cell [value]="29.75" style="dot" [threshold]="{ abs: 50, pct: 100 }"/></td>
              </tr>
              <tr style="background:rgba(239,68,68,.04)">
                <td><b>Recargo zonas remotas</b> <span class="text-red" style="font-size:11px">no contractual</span></td>
                <td class="tbl-num">{{ moneyFmt(0) }}</td>
                <td class="tbl-num">{{ moneyFmt(851.63) }}</td>
                <td class="tbl-num"><app-delta-cell [value]="851.63" style="dot" [threshold]="{ abs: 5, pct: 5 }"/></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `
})
export class FacturaComparacionComponent {
  readonly data = inject(DataService);
  readonly tweaks = inject(TweaksService);
  private readonly router = inject(Router);

  readonly moneyFmt = money;
  readonly pctStrFmt = pctStr;

  readonly filter = signal<'all' | 'err' | 'warn' | 'ok'>('all');
  readonly selected = signal<Set<string>>(new Set());

  readonly okCount = computed(() => this.data.invoiceLines.filter(l => l.status === 'ok').length);
  readonly warnCount = computed(() => this.data.invoiceLines.filter(l => l.status === 'warn').length);
  readonly errCount = computed(() => this.data.invoiceLines.filter(l => l.status === 'err').length);

  filterChips = computed(() => [
    { id: 'all',  label: 'Todos · ' + this.data.invoiceLines.length },
    { id: 'err',  label: 'Discrepancia · ' + this.errCount() },
    { id: 'warn', label: 'Aviso · ' + this.warnCount() },
    { id: 'ok',   label: 'OK · ' + this.okCount() }
  ]);

  filteredLines = computed(() => {
    const f = this.filter();
    if (f === 'all') return this.data.invoiceLines;
    return this.data.invoiceLines.filter(l => l.status === f);
  });

  selectedSum = computed(() => {
    const s = this.selected();
    return this.data.invoiceLines.filter(l => s.has(l.ref)).reduce((a, b) => a + b.delta, 0);
  });

  filteredSum(key: 'est' | 'fact' | 'delta'): number {
    return this.filteredLines().reduce((a, b) => a + b[key], 0);
  }

  toggle(ref: string) {
    const s = new Set(this.selected());
    if (s.has(ref)) s.delete(ref); else s.add(ref);
    this.selected.set(s);
  }

  go(to: string) { this.router.navigateByUrl(to); }
}
