import { Component, ChangeDetectionStrategy, signal, inject, computed } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { DataService } from '../../core/data.service';
import { TweaksService } from '../../core/tweaks.service';
import { money, pctStr, spanishNumber } from '../../core/format';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { KpiComponent } from '../../shared/kpi.component';
import { PillComponent } from '../../shared/pill.component';
import { DeltaCellComponent } from '../../shared/delta-cell.component';
import { ToggleComponent } from '../../shared/toggle.component';
import { DropzoneComponent } from '../../shared/dropzone.component';

type TabId = 'general' | 'integracion' | 'contrato' | 'tarifas' | 'facturas' | 'disputas';

@Component({
  selector: 'app-operador-detail',
  standalone: true,
  imports: [
    BreadcrumbComponent, CarrierMarkComponent, KpiComponent,
    PillComponent, DeltaCellComponent, ToggleComponent, DropzoneComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let carrier = c();
    @let isBrt = carrier.id === 'brt';
    <div class="page">
      <app-breadcrumb [items]="[
        { label: 'Operadores', href: '/operadores' },
        { label: carrier.name }
      ]"/>

      <div class="page-head">
        <div class="row gap-3">
          <app-carrier-mark [carrier]="carrier"/>
          <div>
            <div class="eyebrow">{{ carrier.country }} · {{ carrier.service }}</div>
            <h1>{{ carrier.name }}</h1>
            <p class="sub">{{ spanish(carrier.orders) }} envíos · {{ moneyFmt(carrier.spend, 0) }} en el período</p>
          </div>
        </div>
        <div class="row gap-2">
          <button class="btn btn-outline btn-sm" type="button">
            <span class="material-icons">edit</span> Editar
          </button>
          <button class="btn btn-default btn-sm" type="button" (click)="go('/facturas/F-BRT-2026-03')">
            <span class="material-icons">receipt_long</span> Ver factura del período
          </button>
        </div>
      </div>

      <div class="tabs">
        @for (t of tabs; track t.id) {
          <button [class]="'tab ' + (tab() === t.id ? 'tab-active' : '')"
                  type="button" (click)="tab.set(t.id)">{{ t.label }}</button>
        }
      </div>

      @switch (tab()) {
        @case ('general') {
          <div class="split">
            <div class="col gap-3">
              <div class="body-card">
                <h2>Resumen del período</h2>
                <div class="kpi-row" style="grid-template-columns:repeat(3, 1fr)">
                  <app-kpi eyebrow="Coste estimado"
                           [value]="moneyFmt(carrier.spend * (1 - carrier.delta / 100), 0)"
                           sub="con tarifa vigente"/>
                  <app-kpi eyebrow="Coste facturado"
                           [value]="moneyFmt(carrier.spend, 0)"
                           [sub]="pctStrFmt(carrier.delta)"
                           [trend]="carrier.delta > 0 ? 'up' : 'down'"/>
                  <app-kpi eyebrow="Δ acumulado"
                           [value]="moneyFmt(carrier.spend * carrier.delta / 100, 0)"
                           [sub]="carrier.orders + ' pedidos'"/>
                </div>
              </div>

              <div class="body-card">
                <h2>Actividad reciente</h2>
                <div class="timeline">
                  <div class="tl-item">
                    <div class="tl-dot warn"><span class="material-icons">gavel</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Disputa <b>DISP-2026-03-{{ carrier.id.toUpperCase() }}</b> creada</div>
                      <div class="tl-meta">9 abr 2026 · C. Romero · {{ isBrt ? '12 líneas afectadas — recargo zona remota' : 'pendiente de revisión' }}</div>
                    </div>
                  </div>
                  <div class="tl-item">
                    <div class="tl-dot"><span class="material-icons">upload_file</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Factura <b>IT-BRT 2604/26</b> recibida</div>
                      <div class="tl-meta">8 abr 2026 · email automático · {{ moneyFmt(carrier.spend) }} ({{ carrier.orders }} pedidos)</div>
                    </div>
                  </div>
                  <div class="tl-item">
                    <div class="tl-dot ok"><span class="material-icons">calculate</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Tarificación cerrada · marzo 2026</div>
                      <div class="tl-meta">31 mar 2026 · script automático · {{ carrier.orders }} envíos · {{ moneyFmt(carrier.spend * (1 - carrier.delta / 100), 0) }} estimado</div>
                    </div>
                  </div>
                  <div class="tl-item">
                    <div class="tl-dot ok"><span class="material-icons">description</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Tarifas actualizadas a <b>{{ carrier.tariff }}</b></div>
                      <div class="tl-meta">14 ene 2026 · anexo I del contrato · revisado por M. Esteban</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="col gap-3">
              <div class="body-card">
                <h2>Ficha</h2>
                <div class="extracted-list">
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Razón social</div>
                      <div class="extracted-val">{{ carrier.name }} {{ carrier.country === 'IT' ? 'S.p.A.' : carrier.country === 'ES' ? 'España S.A.U.' : 'GmbH' }}</div>
                    </div>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">CIF / VAT</div>
                      <div class="extracted-val mono">IT 04507990150</div>
                    </div>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Contacto operativo</div>
                      <div class="extracted-val">claims-es&#64;{{ carrier.id }}.com</div>
                    </div>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Cuenta cliente</div>
                      <div class="extracted-val mono">YODEYMA-{{ carrier.id.toUpperCase() }}-001</div>
                    </div>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Contrato vigente hasta</div>
                      <div class="extracted-val">{{ carrier.contractEnd }}</div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="body-card">
                <h2>Umbrales de disputa</h2>
                <p class="muted" style="font-size:12px; margin:0 0 10px">Heredados de la configuración global. Personalizable.</p>
                <div class="extracted-list">
                  <div class="extracted-row"><div><div class="extracted-key">Diferencia &gt; %</div><div class="extracted-val mono">2,0 %</div></div></div>
                  <div class="extracted-row"><div><div class="extracted-key">Diferencia &gt; valor abs.</div><div class="extracted-val mono">250,00 €</div></div></div>
                  <div class="extracted-row"><div><div class="extracted-key">Aprobador disputa</div><div class="extracted-val">M. Esteban</div></div></div>
                </div>
              </div>
            </div>
          </div>
        }

        @case ('integracion') {
          <div class="split">
            <div class="col gap-3">
              <div class="body-card">
                <h2>Canales de integración</h2>
                <p class="body-card-sub">Define cómo intercambia datos Yodeyma con {{ carrier.name }}. Cada canal sirve un propósito distinto y puede convivir con los demás.</p>

                <div class="col gap-3">
                  <div class="intg-row" [class.is-off]="!api()">
                    <div class="row gap-3" style="align-items:flex-start">
                      <span class="material-icons" [style.color]="api() ? 'var(--emerald-700)' : 'var(--muted-foreground)'" style="margin-top:2px">api</span>
                      <div class="col" style="flex:1; gap:2px">
                        <div class="row gap-2">
                          <b style="font-size:14px">API REST</b>
                          @if (api()) { <app-pill kind="ok" icon="check">Activo</app-pill> }
                        </div>
                        <div class="muted" style="font-size:12px">Tracking en tiempo real, etiquetas y manifiestos.</div>
                      </div>
                      <app-toggle [on]="api()" (changed)="api.set($event)"/>
                    </div>
                    @if (api()) {
                      <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--color-neutral-100)">
                        <div class="extracted-list">
                          <div class="extracted-row"><div><div class="extracted-key">Endpoint</div><div class="extracted-val mono">https://api.brt.it/v3/yodeyma</div></div></div>
                          <div class="extracted-row"><div><div class="extracted-key">API Key</div><div class="extracted-val mono">●●●●●●●● 47BC</div></div><button class="btn btn-ghost btn-sm" type="button">Rotar</button></div>
                          <div class="extracted-row"><div><div class="extracted-key">Última llamada OK</div><div class="extracted-val">hace 4 minutos</div></div></div>
                        </div>
                      </div>
                    }
                  </div>

                  <div class="intg-row" [class.is-off]="!sftp()">
                    <div class="row gap-3" style="align-items:flex-start">
                      <span class="material-icons" [style.color]="sftp() ? 'var(--emerald-700)' : 'var(--muted-foreground)'" style="margin-top:2px">folder_shared</span>
                      <div class="col" style="flex:1; gap:2px">
                        <div class="row gap-2">
                          <b style="font-size:14px">SFTP — facturación</b>
                          @if (sftp()) { <app-pill kind="ok" icon="check">Activo</app-pill> }
                        </div>
                        <div class="muted" style="font-size:12px">Detalle mensual de envíos en CSV el día 3 de cada mes.</div>
                      </div>
                      <app-toggle [on]="sftp()" (changed)="sftp.set($event)"/>
                    </div>
                    @if (sftp()) {
                      <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--color-neutral-100)">
                        <div class="extracted-list">
                          <div class="extracted-row"><div><div class="extracted-key">Host</div><div class="extracted-val mono">sftp.brt.it · puerto 22</div></div></div>
                          <div class="extracted-row"><div><div class="extracted-key">Carpeta</div><div class="extracted-val mono">/yodeyma/billing/</div></div></div>
                          <div class="extracted-row"><div><div class="extracted-key">Patrón fichero</div><div class="extracted-val mono">YOD_BRT_YYYYMM_*.csv</div></div></div>
                        </div>
                      </div>
                    }
                  </div>

                  <div class="intg-row" [class.is-off]="!email()">
                    <div class="row gap-3" style="align-items:flex-start">
                      <span class="material-icons" [style.color]="email() ? 'var(--emerald-700)' : 'var(--muted-foreground)'" style="margin-top:2px">mail</span>
                      <div class="col" style="flex:1; gap:2px">
                        <div class="row gap-2">
                          <b style="font-size:14px">Buzón email</b>
                          @if (email()) { <app-pill kind="ok" icon="check">Activo</app-pill> }
                        </div>
                        <div class="muted" style="font-size:12px">Fallback manual — facturas adjuntas como PDF.</div>
                      </div>
                      <app-toggle [on]="email()" (changed)="email.set($event)"/>
                    </div>
                    @if (email()) {
                      <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--color-neutral-100)">
                        <div class="extracted-list">
                          <div class="extracted-row"><div><div class="extracted-key">Dirección</div><div class="extracted-val mono">facturas-{{ carrier.id }}&#64;maestro.yodeyma.com</div></div></div>
                          <div class="extracted-row"><div><div class="extracted-key">Reconocimiento OCR</div><div class="extracted-val">Activado</div></div></div>
                        </div>
                      </div>
                    }
                  </div>
                </div>
              </div>
            </div>

            <div class="col gap-3">
              <div class="body-card">
                <h2>Mapeo de campos</h2>
                <p class="body-card-sub">Cómo se mapean las columnas del archivo de {{ carrier.name }} a los campos del modelo Yodeyma.</p>
                <table class="tbl">
                  <thead><tr><th>Origen</th><th>Destino</th></tr></thead>
                  <tbody>
                    <tr><td class="mono">BRT_TRACK_ID</td><td>shipment.reference</td></tr>
                    <tr><td class="mono">CAP_DEST</td><td>shipment.postal_code</td></tr>
                    <tr><td class="mono">PESO_KG</td><td>shipment.weight_kg</td></tr>
                    <tr><td class="mono">ZONA</td><td>shipment.zone</td></tr>
                    <tr><td class="mono">IMPORTO_NETTO</td><td>shipment.invoiced_amount</td></tr>
                    <tr><td class="mono">SUPP_REMOTO</td><td>shipment.surcharge_remote</td></tr>
                  </tbody>
                </table>
                <button class="btn btn-ghost btn-sm" type="button" style="margin-top:8px">
                  <span class="material-icons">add</span> Añadir mapeo
                </button>
              </div>
            </div>
          </div>
        }

        @case ('contrato') {
          <div class="split">
            <div class="col gap-3">
              <div class="body-card">
                <h2>Contrato vigente</h2>
                <p class="body-card-sub">PDF firmado y campos extraídos. Vigencia hasta {{ carrier.contractEnd }}.</p>
                <app-dropzone [filename]="'Contrato_' + carrier.name.split(' ').join('_') + '_2026.pdf'"
                              (replace)="go('/operadores/' + carrier.id + '/contrato/nuevo')"/>
                <div class="row gap-2" style="margin-top:12px">
                  <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">visibility</span> Ver PDF</button>
                  <button class="btn btn-default btn-sm" type="button" (click)="go('/operadores/' + carrier.id + '/contrato/nuevo')">
                    <span class="material-icons">upload_file</span> Subir adenda / nueva versión
                  </button>
                </div>
              </div>

              <div class="body-card">
                <h2>Condiciones comerciales extraídas</h2>
                <p class="body-card-sub">Última extracción: 14 ene 2026 · revisada por M. Esteban.</p>
                <div class="extracted-list">
                  <div class="extracted-row"><div><div class="extracted-key">Tipo de tarifa</div><div class="extracted-val">Zonal × tramo de peso (Standard)</div></div><span class="extracted-conf high">99 % · revisado</span></div>
                  <div class="extracted-row"><div><div class="extracted-key">Recargo combustible</div><div class="extracted-val">Indexado mensual, fórmula Anexo II</div></div><span class="extracted-conf high">96 % · revisado</span></div>
                  <div class="extracted-row"><div><div class="extracted-key">Volumen mínimo mensual</div><div class="extracted-val">3.500 envíos</div></div><span class="extracted-conf high">98 % · revisado</span></div>
                  <div class="extracted-row"><div><div class="extracted-key">Plazo de pago</div><div class="extracted-val">60 días, fecha factura</div></div><span class="extracted-conf high">100 %</span></div>
                  <div class="extracted-row"><div><div class="extracted-key">Penalización demora</div><div class="extracted-val">3 % retraso &gt; 48 h sobre coste envío</div></div><span class="extracted-conf med">82 % · validar</span></div>
                  <div class="extracted-row"><div><div class="extracted-key">Cláusula zonas remotas</div><div class="extracted-val text-red">No documentada en contrato</div></div><span class="extracted-conf low">— · falta</span></div>
                </div>
              </div>
            </div>

            <div class="col gap-3">
              <div class="body-card">
                <h2>Historial</h2>
                <div class="timeline">
                  <div class="tl-item">
                    <div class="tl-dot ok"><span class="material-icons">description</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Contrato 2026 — vigente</div>
                      <div class="tl-meta">14 ene 2026 · M. Esteban · v2026.1</div>
                    </div>
                  </div>
                  <div class="tl-item">
                    <div class="tl-dot"><span class="material-icons">description</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Adenda Q3 2025 · ajuste combustible</div>
                      <div class="tl-meta">12 sep 2025 · v2025.4</div>
                    </div>
                  </div>
                  <div class="tl-item">
                    <div class="tl-dot"><span class="material-icons">description</span></div>
                    <div class="tl-body">
                      <div class="tl-title">Contrato marco 2024</div>
                      <div class="tl-meta">3 ene 2024 · v2024.1</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        }

        @case ('tarifas') {
          <div class="col gap-3">
            <div class="body-card">
              <div class="row" style="justify-content:space-between; margin-bottom:14px;">
                <div>
                  <h2 style="margin-bottom:2px">Tarifa Standard {{ carrier.tariff }}</h2>
                  <p class="muted" style="font-size:12px; margin:0">€ / envío. Las celdas son editables y se versionan al guardar.</p>
                </div>
                <div class="row gap-2">
                  <app-pill kind="ok" icon="check_circle">Vigente</app-pill>
                  <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">history</span> Comparar versiones</button>
                  <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">upload_file</span> Importar CSV</button>
                  <button class="btn btn-default btn-sm" type="button"><span class="material-icons">add</span> Nueva versión</button>
                </div>
              </div>
              <div style="overflow-x:auto">
                <table class="tarifa-matrix">
                  <thead>
                    <tr>
                      <th style="min-width:120px">Zona ▾ / Tramo ▸</th>
                      @for (w of data.brtWeightBands; track w.label) {
                        <th>{{ w.label }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (z of data.brtZones; track z) {
                      <tr>
                        <td>{{ z }}</td>
                        @for (v of data.brtMatrix[z]; track $index) {
                          <td class="cell-editable" contentEditable="true">{{ formatCell(v) }}</td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>

            <div class="split">
              <div class="body-card">
                <h2>Servicio · Tipo de cliente</h2>
                <p class="body-card-sub">Multiplicadores sobre la tarifa Standard.</p>
                <table class="tbl">
                  <thead>
                    <tr><th>Servicio</th><th>Cliente B2C</th><th>Cliente B2B</th><th>Cliente Marketplace</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>Standard</td><td>1,00 ×</td><td>0,92 ×</td><td>0,98 ×</td></tr>
                    <tr><td>Express 24h</td><td>1,45 ×</td><td>1,35 ×</td><td>1,42 ×</td></tr>
                    <tr><td>Punto recogida</td><td>0,82 ×</td><td>0,82 ×</td><td>0,80 ×</td></tr>
                    <tr><td>Devolución</td><td>1,10 ×</td><td>1,05 ×</td><td>1,08 ×</td></tr>
                  </tbody>
                </table>
              </div>

              <div class="body-card">
                <h2>Recargos vigentes</h2>
                <div class="extracted-list">
                  @for (s of data.brtSurcharges; track s.id) {
                    <div class="extracted-row">
                      <div>
                        <div class="extracted-key">{{ s.name }}</div>
                        <div class="extracted-val">{{ s.value }} <span class="muted" style="font-size:12px; font-weight:400">· {{ s.desc }}</span></div>
                      </div>
                      @if (s.period) { <span class="extracted-conf high">{{ s.period }}</span> }
                    </div>
                  }
                </div>
              </div>
            </div>
          </div>
        }

        @case ('facturas') {
          <div class="body-card" style="padding:0">
            <div style="padding:16px 20px; border-bottom:1px solid var(--color-border)">
              <h2 style="margin:0">Facturas recibidas</h2>
              <p class="muted" style="font-size:12px; margin:2px 0 0">Las facturas se cruzan contra el pedido contable estimado del período.</p>
            </div>
            <table class="tbl">
              <thead>
                <tr>
                  <th>Período</th><th>Nº factura</th><th>Recibida</th>
                  <th class="tbl-num">Pedidos</th>
                  <th class="tbl-num">Estimado</th>
                  <th class="tbl-num">Facturado</th>
                  <th class="tbl-num">Δ</th>
                  <th>Estado</th><th></th>
                </tr>
              </thead>
              <tbody>
                @for (r of facturasRows; track r.id) {
                  <tr (click)="go('/facturas/' + r.id)" style="cursor:pointer">
                    <td><b>{{ r.period }}</b></td>
                    <td class="mono">{{ r.n }}</td>
                    <td class="text-muted">{{ r.received }}</td>
                    <td class="tbl-num">{{ r.orders }}</td>
                    <td class="tbl-num">{{ moneyFmt(r.est) }}</td>
                    <td class="tbl-num"><b>{{ moneyFmt(r.fact) }}</b></td>
                    <td class="tbl-num">
                      <app-delta-cell [value]="r.fact - r.est" [pct]="r.delta" [threshold]="{ abs: 250, pct: 2 }"/>
                    </td>
                    <td>
                      @if (r.status === 'reconciliada') {
                        <app-pill kind="ok" icon="check_circle">Reconciliada</app-pill>
                      } @else {
                        <app-pill kind="err" icon="gavel">Discrepancia</app-pill>
                      }
                    </td>
                    <td><span class="material-icons text-muted" style="font-size:18px">chevron_right</span></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        @case ('disputas') {
          <div class="body-card" style="padding:0">
            <div style="padding:16px 20px; border-bottom:1px solid var(--color-border)">
              <h2 style="margin:0">Disputas</h2>
              <p class="muted" style="font-size:12px; margin:2px 0 0">Histórico de reclamaciones abiertas con {{ carrier.name }}.</p>
            </div>
            <table class="tbl">
              <thead>
                <tr>
                  <th>ID</th><th>Período</th><th>Motivo</th>
                  <th class="tbl-num">Líneas</th>
                  <th class="tbl-num">Importe</th>
                  <th>Estado</th><th></th>
                </tr>
              </thead>
              <tbody>
                @for (d of disputasRows; track d.id) {
                  <tr (click)="go('/disputas/' + d.id)" style="cursor:pointer">
                    <td class="mono">{{ d.id }}</td>
                    <td>{{ d.period }}</td>
                    <td class="text-muted">{{ d.reason }}</td>
                    <td class="tbl-num">{{ d.lines }}</td>
                    <td class="tbl-num"><b>{{ moneyFmt(d.amount) }}</b></td>
                    <td>
                      @switch (d.status) {
                        @case ('borrador')  { <app-pill kind="warn" icon="edit">Borrador · aprobación</app-pill> }
                        @case ('aceptada')  { <app-pill kind="ok" icon="check_circle">Aceptada · abonada</app-pill> }
                        @case ('rechazada') { <app-pill kind="err" icon="block">Rechazada</app-pill> }
                      }
                    </td>
                    <td><span class="material-icons text-muted" style="font-size:18px">chevron_right</span></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .intg-row {
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      padding: 16px;
      background: #fff;
    }
    .intg-row.is-off { background: var(--neutral-50); }
  `]
})
export class OperadorDetailComponent {
  readonly data = inject(DataService);
  readonly tweaks = inject(TweaksService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly idSig = toSignal(this.route.paramMap, { requireSync: true });
  readonly c = computed(() => this.data.carrierById(this.idSig().get('id')));

  readonly tab = signal<TabId>('general');

  readonly tabs: { id: TabId; label: string }[] = [
    { id: 'general',     label: 'General' },
    { id: 'integracion', label: 'Integración' },
    { id: 'contrato',    label: 'Contrato' },
    { id: 'tarifas',     label: 'Tarifas' },
    { id: 'facturas',    label: 'Facturas' },
    { id: 'disputas',    label: 'Disputas' }
  ];

  // integration toggles
  readonly api = signal(true);
  readonly sftp = signal(false);
  readonly email = signal(false);

  readonly facturasRows = [
    { id: 'F-BRT-2026-03', period: 'Mar 2026', n: 'IT-BRT 2604/26', received: '08/04/26', orders: 482, est: 18420.65, fact: 19302.18, delta: 4.78,  status: 'discrepancia' },
    { id: 'F-BRT-2026-02', period: 'Feb 2026', n: 'IT-BRT 2120/26', received: '06/03/26', orders: 451, est: 17280.40, fact: 17320.80, delta: 0.23,  status: 'reconciliada' },
    { id: 'F-BRT-2026-01', period: 'Ene 2026', n: 'IT-BRT 1018/26', received: '05/02/26', orders: 412, est: 15920.10, fact: 16442.65, delta: 3.28,  status: 'reconciliada' },
    { id: 'F-BRT-2025-12', period: 'Dic 2025', n: 'IT-BRT 9821/25', received: '07/01/26', orders: 538, est: 21080.50, fact: 21010.20, delta: -0.33, status: 'reconciliada' }
  ];

  readonly disputasRows = [
    { id: 'DISP-2026-03-BRT', period: 'Mar 2026', amount: 595.20, lines: 12, status: 'borrador',  reason: 'Recargo zona remota no contractual' },
    { id: 'DISP-2025-11-BRT', period: 'Nov 2025', amount: 184.50, lines: 5,  status: 'aceptada',  reason: 'Tramo de peso facturado superior' },
    { id: 'DISP-2025-08-BRT', period: 'Ago 2025', amount: 240.80, lines: 8,  status: 'rechazada', reason: 'Sobredimensión justificada' }
  ];

  readonly moneyFmt = money;
  readonly pctStrFmt = pctStr;
  readonly spanish = spanishNumber;

  ngOnInit() {
    const init = this.c();
    this.api.set(init.api);
    this.sftp.set(init.sftp);
    this.email.set(init.email);
  }

  formatCell(v: number | string): string {
    return typeof v === 'number' ? v.toFixed(2).replace('.', ',') + ' €' : String(v);
  }

  go(to: string) { this.router.navigateByUrl(to); }
}
