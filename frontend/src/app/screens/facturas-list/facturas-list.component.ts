import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DataService } from '../../core/data.service';
import { TweaksService } from '../../core/tweaks.service';
import { money, spanishNumber } from '../../core/format';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PageHeadComponent } from '../../shared/page-head.component';
import { KpiComponent } from '../../shared/kpi.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { PillComponent } from '../../shared/pill.component';
import { DeltaCellComponent } from '../../shared/delta-cell.component';

@Component({
  selector: 'app-facturas-list',
  standalone: true,
  imports: [
    BreadcrumbComponent, PageHeadComponent, KpiComponent,
    CarrierMarkComponent, PillComponent, DeltaCellComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-breadcrumb [items]="[{ label: 'Facturas' }]"/>
      <app-page-head
        eyebrow="Período Marzo 2026"
        title="Facturas recibidas"
        sub="8 facturas cerradas · 4 pendientes de recepción · 3 en discrepancia">
        <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">download</span> Exportar</button>
        <button class="btn btn-default btn-sm" type="button" (click)="go('/facturas/nueva')">
          <span class="material-icons">upload_file</span> Subir factura
        </button>
      </app-page-head>

      <div class="kpi-row">
        <app-kpi eyebrow="Estimado del período" [value]="moneyFmt(648860, 0)" sub="18 operadores · 24.230 envíos"/>
        <app-kpi eyebrow="Facturado" [value]="moneyFmt(659082, 0)" sub="+ 1,6 % vs estimado" trend="up"/>
        <app-kpi eyebrow="En disputa" [value]="moneyFmt(2840, 0)" sub="3 disputas · 25 líneas"/>
        <app-kpi eyebrow="Reconciliado" value="8 / 18" sub="44 % cerradas · 22 % discrepancia · 33 % pendiente"/>
      </div>

      <div class="tbl-card">
        <table class="tbl">
          <thead>
            <tr>
              <th>Período</th><th>Operador</th><th>Nº factura</th><th>Recibida</th>
              <th class="tbl-num">Pedidos</th>
              <th class="tbl-num">Estimado</th>
              <th class="tbl-num">Facturado</th>
              <th class="tbl-num">Δ</th><th>Estado</th><th></th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows; track r.id) {
              <tr (click)="go('/facturas/' + r.id)" style="cursor:pointer">
                <td><b>{{ r.period }}</b></td>
                <td>
                  <span class="carrier-chip">
                    <app-carrier-mark [carrier]="byId[r.carrier]" size="sm"/>
                    <span>{{ byId[r.carrier].name }}</span>
                  </span>
                </td>
                <td class="mono">{{ r.n }}</td>
                <td class="text-muted">{{ r.received }}</td>
                <td class="tbl-num">{{ spanish(r.orders) }}</td>
                <td class="tbl-num">{{ moneyFmt(r.est, 0) }}</td>
                <td class="tbl-num"><b>{{ moneyFmt(r.fact, 0) }}</b></td>
                <td class="tbl-num">
                  <app-delta-cell [value]="r.fact - r.est" [pct]="r.delta"
                                  [style]="tweaks.semaforo()"
                                  [threshold]="{ abs: 250, pct: 2 }"/>
                </td>
                <td>
                  @switch (r.status) {
                    @case ('reconciliada')  { <app-pill kind="ok" icon="check_circle">Reconciliada</app-pill> }
                    @case ('revision')      { <app-pill kind="warn" icon="visibility">En revisión</app-pill> }
                    @case ('discrepancia')  { <app-pill kind="err" icon="gavel">Discrepancia</app-pill> }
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
export class FacturasListComponent {
  readonly data = inject(DataService);
  readonly tweaks = inject(TweaksService);
  private readonly router = inject(Router);

  readonly moneyFmt = money;
  readonly spanish = spanishNumber;
  readonly byId = this.data.byId();

  readonly rows = [
    { id: 'F-BRT-2026-03',   carrier: 'brt',      period: 'Mar 2026', n: 'IT-BRT 2604/26',  received: '08/04/26', orders: 482,  est: 18420.65, fact: 19302.18, delta: 4.78,  status: 'discrepancia' },
    { id: 'F-SEUR-2026-03',  carrier: 'seur',     period: 'Mar 2026', n: 'SE-2026-03-018',  received: '04/04/26', orders: 4180, est: 162000,   fact: 162050,   delta: 0.03,  status: 'reconciliada' },
    { id: 'F-GLS-2026-03',   carrier: 'gls',      period: 'Mar 2026', n: 'GLS/26/03/2841',  received: '07/04/26', orders: 3640, est: 136780,   fact: 138700,   delta: 1.40,  status: 'revision' },
    { id: 'F-CEX-2026-03',   carrier: 'cex',      period: 'Mar 2026', n: 'CEX-3/2604',      received: '10/04/26', orders: 1740, est: 59890,    fact: 64210,    delta: 7.21,  status: 'discrepancia' },
    { id: 'F-EVA-2026-03',   carrier: 'envialia', period: 'Mar 2026', n: 'EVA/03/2026',     received: '09/04/26', orders: 980,  est: 25400,    fact: 28560,    delta: 12.44, status: 'discrepancia' },
    { id: 'F-DHL-2026-03',   carrier: 'dhl',      period: 'Mar 2026', n: 'DHL-IT-1228',     received: '05/04/26', orders: 2840, est: 121850,   fact: 121480,   delta: -0.30, status: 'reconciliada' },
    { id: 'F-MRW-2026-03',   carrier: 'mrw',      period: 'Mar 2026', n: 'MRW-2603-2026',   received: '06/04/26', orders: 1920, est: 76270,    fact: 76420,    delta: 0.20,  status: 'reconciliada' },
    { id: 'F-NACEX-2026-03', carrier: 'nacex',    period: 'Mar 2026', n: 'NCX 26/03 12',    received: '04/04/26', orders: 1260, est: 48750,    fact: 48360,    delta: -0.80, status: 'reconciliada' }
  ];

  go(to: string) { this.router.navigateByUrl(to); }
}
