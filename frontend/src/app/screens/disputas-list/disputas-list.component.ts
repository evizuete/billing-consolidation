import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DataService } from '../../core/data.service';
import { money } from '../../core/format';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PageHeadComponent } from '../../shared/page-head.component';
import { KpiComponent } from '../../shared/kpi.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { PillComponent } from '../../shared/pill.component';

@Component({
  selector: 'app-disputas-list',
  standalone: true,
  imports: [BreadcrumbComponent, PageHeadComponent, KpiComponent, CarrierMarkComponent, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-breadcrumb [items]="[{ label: 'Disputas' }]"/>
      <app-page-head
        eyebrow="Reclamaciones abiertas"
        title="Disputas"
        sub="Discrepancias por encima del umbral configurado por operador o por la configuración global.">
        <button class="btn btn-outline btn-sm" type="button">
          <span class="material-icons">download</span> Exportar
        </button>
      </app-page-head>

      <div class="kpi-row">
        <app-kpi eyebrow="Importe en disputa" [value]="moneyFmt(total, 0)" [sub]="rows.length + ' disputas activas'"/>
        <app-kpi eyebrow="Pendientes de aprobación" [value]="borradorCount" sub="aprobador interno asignado"/>
        <app-kpi eyebrow="Enviadas al operador" [value]="enviadaCount" sub="esperando respuesta"/>
        <app-kpi eyebrow="Tasa de éxito 12 m" value="78 %" sub="aceptadas / cerradas" trend="up"/>
      </div>

      <div class="tbl-card">
        <table class="tbl">
          <thead>
            <tr>
              <th>ID</th><th>Operador</th><th>Período</th><th>Motivo</th>
              <th class="tbl-num">Líneas</th><th class="tbl-num">Importe</th>
              <th>Aprobación</th><th>Estado</th><th></th>
            </tr>
          </thead>
          <tbody>
            @for (d of rows; track d.id) {
              <tr (click)="go('/disputas/' + d.id)" style="cursor:pointer">
                <td class="mono"><b>{{ d.id }}</b></td>
                <td>
                  <span class="carrier-chip">
                    <app-carrier-mark [carrier]="byId[d.carrier]" size="sm"/>
                    <span>{{ byId[d.carrier].name }}</span>
                  </span>
                </td>
                <td>{{ d.period }}</td>
                <td class="text-muted">{{ d.reason }}</td>
                <td class="tbl-num">{{ d.lines }}</td>
                <td class="tbl-num"><b>{{ moneyFmt(d.amount) }}</b></td>
                <td class="text-muted">{{ d.approval }}</td>
                <td>
                  @switch (d.status) {
                    @case ('borrador')  { <app-pill kind="warn" icon="edit">Pdte. aprobación</app-pill> }
                    @case ('enviada')   { <app-pill kind="info" icon="send">Enviada</app-pill> }
                    @case ('aceptada')  { <app-pill kind="ok" icon="check_circle">Aceptada</app-pill> }
                    @case ('rechazada') { <app-pill kind="err" icon="block">Rechazada</app-pill> }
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
export class DisputasListComponent {
  readonly data = inject(DataService);
  private readonly router = inject(Router);

  readonly moneyFmt = money;
  readonly byId = this.data.byId();

  readonly rows = [
    { id: 'DISP-2026-03-BRT', carrier: 'brt',      period: 'Mar 2026', amount: 595.20,  lines: 12, status: 'borrador',  approval: 'M. Esteban', reason: 'Recargo zona remota no contractual',     created: '09/04/26' },
    { id: 'DISP-2026-03-CEX', carrier: 'cex',      period: 'Mar 2026', amount: 1840.50, lines: 38, status: 'enviada',   approval: 'aprobada',   reason: 'Tramo de peso erróneo sistémico',         created: '11/04/26' },
    { id: 'DISP-2026-03-EVA', carrier: 'envialia', period: 'Mar 2026', amount: 1820.00, lines: 24, status: 'borrador',  approval: 'M. Esteban', reason: 'Aumento de tarifa sin notificación',      created: '10/04/26' },
    { id: 'DISP-2026-03-GLS', carrier: 'gls',      period: 'Mar 2026', amount: 184.00,  lines: 4,  status: 'aceptada',  approval: 'cerrada',    reason: 'Bultos sobredimensionados duplicados',    created: '07/04/26' },
    { id: 'DISP-2026-02-TLN', carrier: 'tourline', period: 'Feb 2026', amount: 410.30,  lines: 11, status: 'enviada',   approval: 'aprobada',   reason: 'Recargo combustible mal aplicado',        created: '08/03/26' },
    { id: 'DISP-2026-02-UPS', carrier: 'ups',      period: 'Feb 2026', amount: 240.00,  lines: 3,  status: 'rechazada', approval: 'cerrada',    reason: 'Express no contemplado en contrato',      created: '06/03/26' }
  ];

  get total() { return this.rows.reduce((a, b) => a + b.amount, 0); }
  get borradorCount() { return this.rows.filter(r => r.status === 'borrador').length; }
  get enviadaCount() { return this.rows.filter(r => r.status === 'enviada').length; }

  go(to: string) { this.router.navigateByUrl(to); }
}
