import { Component, ChangeDetectionStrategy, signal, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DataService } from '../../core/data.service';
import { TweaksService } from '../../core/tweaks.service';
import { money, pctStr, spanishNumber } from '../../core/format';
import { Period, PendingItem } from '../../core/models';
import { MONTHS_LONG } from '../../core/mock-data';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PageHeadComponent } from '../../shared/page-head.component';
import { PeriodPickerComponent } from '../../shared/period-picker.component';
import { PendingActionsComponent } from '../../shared/pending-actions.component';
import { KpiComponent } from '../../shared/kpi.component';
import { PillComponent } from '../../shared/pill.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { DeltaCellComponent } from '../../shared/delta-cell.component';

interface FilterChip { id: string; label: string; }

@Component({
  selector: 'app-operadores-list',
  standalone: true,
  imports: [
    BreadcrumbComponent, PageHeadComponent, PeriodPickerComponent, PendingActionsComponent,
    KpiComponent, PillComponent, CarrierMarkComponent, DeltaCellComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-breadcrumb [items]="[{ label: 'Operadores' }]"/>

      <app-page-head
        eyebrow="Dashboard"
        title="Operadores logísticos"
        [sub]="totalOps + ' operadores activos · Yodeyma genera ~ 24.500 envíos / mes en promedio'">
        <app-period-picker [value]="period()" (changed)="period.set($event)"/>
        <button class="btn btn-outline btn-sm" type="button">
          <span class="material-icons">download</span> Exportar
        </button>
        <button class="btn btn-default btn-sm" type="button" (click)="go('/operadores/nuevo')">
          <span class="material-icons">add</span> Nuevo operador
        </button>
      </app-page-head>

      <app-pending-actions [items]="pendingItems()"/>

      <div class="kpi-row">
        <app-kpi eyebrow="Operadores activos" [value]="totalOps" sub="14 paquetería · 4 carga · 1 palet · 3 express"/>
        <app-kpi [eyebrow]="'Gasto · ' + monthsLong[period().month] + ' ' + period().year"
                 [value]="moneyFmt(totalSpend, 0)" sub="+ 6,8 % vs mes anterior" trend="up"/>
        <app-kpi eyebrow="Facturas recibidas"
                 [value]="(18 - pendingInvoices) + ' / 18'"
                 [sub]="pendingInvoices + ' pendiente' + (pendingInvoices === 1 ? '' : 's') + ' de recepción'"/>
        <app-kpi eyebrow="Disputas abiertas" [value]="openDisputes" sub="3 en aprobación interna · 1 enviada"/>
      </div>

      <div class="filterbar">
        <input class="input input-search" placeholder="Buscar operador…"
               [value]="search()" (input)="search.set($any($event.target).value)"/>
        @for (f of filterChips; track f.id) {
          <button [class]="'filter-chip ' + (filter() === f.id ? 'is-on' : '')"
                  type="button" (click)="filter.set(f.id)">{{ f.label }}</button>
        }
      </div>

      <div class="tbl-card">
        <table class="tbl">
          <thead>
            <tr>
              <th>Operador</th><th>Servicio</th><th>Integración</th><th>Contrato</th><th>Tarifa</th>
              <th class="tbl-num">Envíos</th><th class="tbl-num">Gasto</th><th class="tbl-num">Δ estimado</th>
              <th>Estado</th><th></th>
            </tr>
          </thead>
          <tbody>
            @for (c of filtered(); track c.id) {
              <tr (click)="go('/operadores/' + c.id)" style="cursor:pointer">
                <td>
                  <span class="carrier-chip">
                    <app-carrier-mark [carrier]="c"/>
                    <span>
                      <span style="font-weight:500">{{ c.name }}</span>
                      <span class="muted" style="font-size:11px; margin-left:6px">{{ c.country }}</span>
                    </span>
                  </span>
                </td>
                <td class="text-muted">{{ c.service }}</td>
                <td>
                  <div class="row gap-1" style="gap:4px">
                    @if (c.api) { <span class="pill pill-neutral" title="API REST">API</span> }
                    @if (c.sftp) { <span class="pill pill-neutral" title="SFTP diario">SFTP</span> }
                    @if (c.email) { <span class="pill pill-neutral" title="Email">Email</span> }
                  </div>
                </td>
                <td>
                  @switch (c.contract) {
                    @case ('vigente')    { <app-pill kind="ok" icon="check_circle">Vigente</app-pill> }
                    @case ('renegociar') { <app-pill kind="warn" icon="schedule">Renegociar</app-pill> }
                    @case ('vencido')    { <app-pill kind="err" icon="error_outline">Vencido</app-pill> }
                  }
                </td>
                <td class="text-muted mono">{{ c.tariff }}</td>
                <td class="tbl-num">{{ spanish(c.orders) }}</td>
                <td class="tbl-num"><b>{{ moneyFmt(c.spend, 0) }}</b></td>
                <td class="tbl-num">
                  <app-delta-cell
                    [value]="(c.spend * c.delta) / 100"
                    [pct]="c.delta"
                    [style]="tweaks.semaforo()"
                    [threshold]="{ abs: 500, pct: 3 }"/>
                </td>
                <td>
                  @switch (c.dispute) {
                    @case ('open')   { <app-pill kind="err" icon="gavel">Disputa abierta</app-pill> }
                    @case ('review') { <app-pill kind="warn" icon="visibility">Revisión</app-pill> }
                    @default         { <app-pill kind="ok" icon="done_all">Sin incidencias</app-pill> }
                  }
                </td>
                <td><span class="material-icons text-muted" style="font-size:18px">chevron_right</span></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `
})
export class OperadoresListComponent {
  readonly data = inject(DataService);
  readonly tweaks = inject(TweaksService);
  private readonly router = inject(Router);

  readonly search = signal('');
  readonly filter = signal<string>('all');
  readonly period = signal<Period>({ month: 2, year: 2026 });

  readonly monthsLong = MONTHS_LONG;
  readonly spanish = spanishNumber;
  readonly moneyFmt = money;

  readonly filterChips: FilterChip[] = [
    { id: 'all', label: 'Todos' },
    { id: 'paqueteria', label: 'Paquetería' },
    { id: 'palet', label: 'Palet' },
    { id: 'carga', label: 'Carga' },
    { id: 'express', label: 'Express' },
    { id: 'with-issues', label: 'Con incidencias' }
  ];

  readonly filtered = computed(() => {
    const s = this.search().toLowerCase();
    const f = this.filter();
    return this.data.carriers.filter(c => {
      if (f === 'paqueteria' && c.service !== 'Paquetería') return false;
      if (f === 'palet' && c.service !== 'Palet') return false;
      if (f === 'carga' && c.service !== 'Carga') return false;
      if (f === 'express' && c.service !== 'Express') return false;
      if (f === 'with-issues' && c.dispute === 'none') return false;
      if (s && !c.name.toLowerCase().includes(s)) return false;
      return true;
    });
  });

  get totalOps() { return this.data.carriers.length; }
  get totalSpend() { return this.data.carriers.reduce((a, b) => a + b.spend, 0); }
  get openDisputes() { return this.data.carriers.filter(c => c.dispute === 'open').length; }
  get pendingInvoices() { return this.data.carriers.reduce((a, b) => a + b.pending, 0); }

  readonly pendingItems = computed<PendingItem[]>(() => {
    const p = this.period();
    const isCurrent = p.month === 2 && p.year === 2026;
    if (isCurrent) {
      return [
        { icon: 'verified_user', title: '2 disputas pendientes de tu aprobación',
          sub: 'BRT — Marzo (595,20 €) · Envialia — Marzo (1.820,00 €)',
          amount: '2.415,20 €', urgency: 'urgent', href: '/disputas' },
        { icon: 'gavel', title: '3 facturas con discrepancia sin revisar',
          sub: 'BRT (+4,8 %) · Correos Express (+7,2 %) · Envialia (+12,4 %)',
          amount: '6.361,53 €', urgency: 'urgent', href: '/facturas' },
        { icon: 'visibility', title: 'GLS — factura en revisión',
          sub: 'Δ +1,4 % por encima del umbral de línea pero por debajo del global',
          amount: '1.920,00 €', urgency: 'soon', href: '/facturas/F-GLS-2026-03' },
        { icon: 'hourglass_top', title: '4 facturas del período aún no recibidas',
          sub: 'Schenker, DSV, Geodis, K+N — todas suelen llegar en la 2ª quincena',
          urgency: 'soon', href: '/facturas' },
        { icon: 'description', title: 'Contrato Tourline vencido',
          sub: 'Renegociar antes del próximo cierre o suspender operativa',
          urgency: 'soon', href: '/operadores/tourline' },
        { icon: 'auto_awesome', title: 'Tarificación cerrada — pedidos contables generados',
          sub: '18 PO en SAP por 648.860 € totales · sin intervención',
          urgency: 'info', href: '/tarificacion' }
      ];
    }
    return [{
      icon: 'check_circle', title: 'Período cerrado',
      sub: `${MONTHS_LONG[p.month]} ${p.year} · todas las facturas reconciliadas y disputas resueltas`,
      urgency: 'info', href: '/facturas'
    }];
  });

  go(to: string) { this.router.navigateByUrl(to); }
}
