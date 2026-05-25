import { Component, ChangeDetectionStrategy, signal, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DataService } from '../../core/data.service';
import { TweaksService } from '../../core/tweaks.service';
import { money, pctStr } from '../../core/format';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { PillComponent } from '../../shared/pill.component';
import { DeltaCellComponent } from '../../shared/delta-cell.component';

@Component({
  selector: 'app-disputa-detail',
  standalone: true,
  imports: [BreadcrumbComponent, CarrierMarkComponent, PillComponent, DeltaCellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let inv = data.invoicePeriod;
    @let carrier = data.carrierById(inv.carrier);
    @let d = data.disputeBrt;
    @let lines = affectedLines();
    @let total = totalDelta();

    <div class="page">
      <app-breadcrumb [items]="[
        { label: 'Disputas', href: '/disputas' },
        { label: d.id }
      ]"/>

      <div class="page-head">
        <div class="row gap-3">
          <app-carrier-mark [carrier]="carrier"/>
          <div>
            <div class="eyebrow">{{ d.id }} · {{ inv.periodLabel }}</div>
            <h1>{{ d.title }}</h1>
            <p class="sub">Creada por {{ d.createdBy }} el {{ d.createdAt }} · {{ d.affectedLines }} líneas · {{ moneyFmt(total) }}</p>
          </div>
        </div>
        <div class="row gap-2">
          @if (approved()) {
            <app-pill kind="info" icon="send">Lista para enviar</app-pill>
          } @else {
            <app-pill kind="warn" icon="hourglass_top">Pdte. aprobación</app-pill>
          }
          <button class="btn btn-outline btn-sm" type="button" (click)="go('/facturas/F-BRT-2026-03')">
            <span class="material-icons">receipt_long</span> Ver factura
          </button>
        </div>
      </div>

      <div class="split">
        <div class="col gap-3">
          <div class="body-card">
            <h2>Resumen de la reclamación</h2>
            <p class="body-card-sub">
              La factura <b>{{ inv.invoiceNumber }}</b> incluye un recargo "zona remota" en envíos a las islas (CAP IT-90100, IT-95100, IT-09100) que no figura como cláusula en el contrato vigente con BRT.
              Importe total a regularizar: <b>{{ moneyFmt(total) }}</b> ({{ d.affectedLines }} líneas).
            </p>
            <div class="form-grid">
              <div class="field">
                <label class="label">Importe reclamado</label>
                <input class="input mono" value="595,20 €"/>
              </div>
              <div class="field">
                <label class="label">Concepto</label>
                <select class="input">
                  <option>Recargo no contractual</option>
                  <option>Tarifa incorrecta</option>
                  <option>Tramo de peso</option>
                  <option>Duplicado</option>
                </select>
              </div>
              <div class="field field-span2">
                <label class="label">Texto que se enviará al operador</label>
                <textarea class="input" rows="4" style="height:auto; padding:10px 12px; resize:vertical">{{ defaultText }}</textarea>
              </div>
              <div class="field field-span2">
                <label class="label">Adjuntos</label>
                <div class="row gap-2" style="flex-wrap:wrap">
                  <span class="filter-chip"><span class="material-icons">picture_as_pdf</span> Factura BRT 2604/26</span>
                  <span class="filter-chip"><span class="material-icons">picture_as_pdf</span> Contrato 2026 firmado</span>
                  <span class="filter-chip"><span class="material-icons">grid_on</span> Detalle líneas afectadas.xlsx</span>
                  <button class="btn btn-ghost btn-sm" type="button"><span class="material-icons">add</span> Adjuntar</button>
                </div>
              </div>
            </div>
          </div>

          <div class="body-card" style="padding:0">
            <div style="padding:14px 20px; border-bottom:1px solid var(--color-border)">
              <h2 style="margin:0">Líneas afectadas · {{ lines.length }}</h2>
              <p class="muted" style="font-size:12px; margin:2px 0 0">Se enviarán al operador como parte de la disputa.</p>
            </div>
            <table class="tbl">
              <thead>
                <tr>
                  <th>Referencia</th><th>Destino</th><th>Zona</th><th>Servicio</th>
                  <th class="tbl-num">Estimado</th>
                  <th class="tbl-num">Facturado</th>
                  <th class="tbl-num">Δ reclamado</th>
                  <th>Motivo</th>
                </tr>
              </thead>
              <tbody>
                @for (l of lines; track l.ref) {
                  <tr>
                    <td class="mono"><b>{{ l.ref }}</b></td>
                    <td>{{ l.dest }} <span class="text-muted mono" style="font-size:11px">{{ l.cp }}</span></td>
                    <td>{{ l.zone }}</td>
                    <td>{{ l.service }}</td>
                    <td class="tbl-num">{{ moneyFmt(l.est) }}</td>
                    <td class="tbl-num"><b>{{ moneyFmt(l.fact) }}</b></td>
                    <td class="tbl-num">
                      <app-delta-cell [value]="l.delta" [style]="tweaks.semaforo()" [threshold]="{ abs: 0.50, pct: 5 }"/>
                    </td>
                    <td class="text-muted" style="font-size:12px">{{ l.reason }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr style="background:var(--neutral-50); font-weight:600">
                  <td colspan="6" style="padding:12px 14px">Total reclamado</td>
                  <td class="tbl-num" style="padding:12px 14px"><b>{{ moneyFmt(total) }}</b></td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <div class="col gap-3">
          <div class="approval-card">
            <h3><span class="material-icons" style="font-size:14px; vertical-align:middle; margin-right:4px">verified_user</span>Aprobación interna</h3>
            <p style="font-size:12px; margin:0 0 12px; color:var(--emerald-700); opacity:.9">
              Antes de enviar al operador, esta disputa requiere la aprobación de:
            </p>
            <div class="row gap-2" style="padding:10px 12px; background:#fff; border-radius:var(--radius-md); border:1px solid var(--emerald-200)">
              <div style="width:32px; height:32px; border-radius:50%; background:var(--violet-100); color:var(--violet-800); display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:600">ME</div>
              <div style="flex:1">
                <div style="font-size:13px; font-weight:500">M. Esteban</div>
                <div class="text-muted" style="font-size:11px">Operations Manager</div>
              </div>
              @if (approved()) {
                <app-pill kind="ok" icon="check_circle">Aprobada</app-pill>
              } @else {
                <app-pill kind="warn" icon="schedule">Pendiente</app-pill>
              }
            </div>
            @if (!approved()) {
              <button class="btn btn-default btn-sm" type="button" style="width:100%; margin-top:12px" (click)="approved.set(true)">
                <span class="material-icons">verified</span> Aprobar y preparar envío
              </button>
            } @else {
              <button class="btn btn-default btn-sm" type="button" style="width:100%; margin-top:12px">
                <span class="material-icons">send</span> Enviar al operador
              </button>
            }
          </div>

          <div class="body-card">
            <h2>Recordatorio · impacto contable</h2>
            <p class="muted" style="font-size:12px; margin:0 0 12px">El pedido contable estimado ya está generado.</p>
            <div class="extracted-list">
              <div class="extracted-row"><div><div class="extracted-key">Pedido SAP</div><div class="extracted-val mono">{{ inv.purchaseOrder }}</div></div></div>
              <div class="extracted-row"><div><div class="extracted-key">Importe pedido</div><div class="extracted-val">{{ moneyFmt(inv.estimatedTotal) }}</div></div></div>
              <div class="extracted-row"><div><div class="extracted-key">Importe facturado</div><div class="extracted-val">{{ moneyFmt(inv.invoicedTotal) }}</div></div></div>
              <div class="extracted-row"><div><div class="extracted-key">Δ en disputa contable</div><div class="extracted-val text-amber">{{ moneyFmt(inv.deltaAbs) }} (pendiente abono)</div></div></div>
            </div>
            <p class="muted" style="font-size:11px; margin:12px 0 0">
              Si el operador acepta la disputa, el abono se aplicará contra el pedido <span class="mono">{{ inv.purchaseOrder }}</span> y se cerrará el matching.
            </p>
          </div>

          <div class="body-card">
            <h2>Historial</h2>
            <div class="timeline">
              @if (approved()) {
                <div class="tl-item">
                  <div class="tl-dot ok"><span class="material-icons">verified</span></div>
                  <div class="tl-body">
                    <div class="tl-title">M. Esteban aprobó la disputa</div>
                    <div class="tl-meta">ahora · lista para enviar al operador</div>
                  </div>
                </div>
              }
              <div class="tl-item">
                <div class="tl-dot"><span class="material-icons">person_add</span></div>
                <div class="tl-body">
                  <div class="tl-title">Asignada para aprobación a M. Esteban</div>
                  <div class="tl-meta">9 abr 2026 · 16:14 · C. Romero</div>
                </div>
              </div>
              <div class="tl-item">
                <div class="tl-dot warn"><span class="material-icons">flag</span></div>
                <div class="tl-body">
                  <div class="tl-title">12 líneas marcadas como "Recargo zona remota no contractual"</div>
                  <div class="tl-meta">9 abr 2026 · 15:58 · C. Romero</div>
                </div>
              </div>
              <div class="tl-item">
                <div class="tl-dot"><span class="material-icons">auto_awesome</span></div>
                <div class="tl-body">
                  <div class="tl-title">Disputa creada automáticamente</div>
                  <div class="tl-meta">9 abr 2026 · 09:02 · script de comparación detectó Δ {{ pctStrFmt(inv.deltaPct) }} &gt; 2,0 %</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
})
export class DisputaDetailComponent {
  readonly data = inject(DataService);
  readonly tweaks = inject(TweaksService);
  private readonly router = inject(Router);

  readonly moneyFmt = money;
  readonly pctStrFmt = pctStr;

  readonly approved = signal(false);

  readonly affectedLines = computed(() => this.data.invoiceLines.filter(l => l.status !== 'ok'));
  readonly totalDelta = computed(() => this.affectedLines().reduce((a, b) => a + b.delta, 0));

  readonly defaultText = `Buenos días,

Detectamos en la factura IT-BRT 2604/26 (marzo 2026) la aplicación de un recargo "zona remota" no previsto en el contrato vigente firmado el 14/01/2026. Adjuntamos el detalle de las 12 líneas afectadas. Solicitamos abono por importe de 595,20 €.

Quedamos a la espera.`;

  go(to: string) { this.router.navigateByUrl(to); }
}
