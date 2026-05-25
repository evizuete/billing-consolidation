import { Component, ChangeDetectionStrategy, signal, inject } from '@angular/core';
import { Router } from '@angular/router';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PageHeadComponent } from '../../shared/page-head.component';
import { DropzoneComponent } from '../../shared/dropzone.component';

interface ExtRow { k: string; v: string; conf: 'high' | 'med' | 'low'; f?: string; }

@Component({
  selector: 'app-factura-nueva',
  standalone: true,
  imports: [BreadcrumbComponent, PageHeadComponent, DropzoneComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (stage() === 0) {
      <div class="page page-narrow">
        <app-breadcrumb [items]="[
          { label: 'Facturas', href: '/facturas' },
          { label: 'Nueva factura' }
        ]"/>
        <app-page-head
          eyebrow="Paso 1 de 3"
          title="Subir factura"
          sub="PDF, XLSX o CSV. Detectaremos automáticamente el operador, el período y el detalle de líneas."/>
        <app-dropzone (upload)="stage.set(1)"/>
      </div>
    } @else {
      <div class="page">
        <app-breadcrumb [items]="[
          { label: 'Facturas', href: '/facturas' },
          { label: 'Nueva factura' }
        ]"/>

        <app-page-head
          eyebrow="Paso 2 de 3 · revisión humana"
          title="Factura IT-BRT 2604/26"
          sub="Hemos extraído los datos del PDF. Revisa los campos resaltados antes de continuar.">
          <button class="btn btn-outline btn-sm" type="button" (click)="stage.set(0)">Cancelar</button>
          <button class="btn btn-default btn-sm" type="button" (click)="go('/facturas/F-BRT-2026-03')">
            Confirmar y comparar <span class="material-icons">arrow_forward</span>
          </button>
        </app-page-head>

        <div class="split">
          <div class="body-card" style="padding:0; overflow:hidden">
            <div class="row" style="padding:10px 14px; border-bottom:1px solid var(--color-border); background:var(--neutral-50)">
              <span class="material-icons" style="color:var(--red-500)">picture_as_pdf</span>
              <span style="font-size:13px; font-weight:500; margin-left:8px">Factura_BRT_marzo_2026.pdf</span>
              <span class="muted" style="font-size:11px; margin-left:8px">2,1 MB · 14 páginas</span>
              <div style="flex:1"></div>
              <div class="row gap-1">
                <button class="btn btn-ghost btn-icon btn-sm" type="button"><span class="material-icons">zoom_out</span></button>
                <button class="btn btn-ghost btn-icon btn-sm" type="button"><span class="material-icons">zoom_in</span></button>
                <button class="btn btn-ghost btn-icon btn-sm" type="button"><span class="material-icons">download</span></button>
              </div>
            </div>
            <div class="pdf-preview">
              <div class="pdf-page">
                <div class="row" style="justify-content:space-between; margin-bottom:16px">
                  <div>
                    <div style="font-size:18px; font-weight:700; letter-spacing:1px; color:#E30613">BRT</div>
                    <div style="font-size:10px; margin-top:2px">Corriere Espresso · S.p.A. — Bartolini</div>
                    <div style="font-size:9px; color:#777">via dell'Industria 17 — 40050 Funo BO · IT</div>
                  </div>
                  <div style="text-align:right">
                    <div style="font-size:16px; font-weight:700">FATTURA</div>
                    <div style="font-size:10px">Nº <span [class]="hlClass('invoice')" (click)="activeField.set('invoice')">IT-BRT 2604/26</span></div>
                    <div style="font-size:10px">Fecha <span [class]="hlClass('date')" (click)="activeField.set('date')">04/04/2026</span></div>
                  </div>
                </div>
                <div style="font-size:10px; margin-bottom:12px">
                  <b>Cliente</b><br/>
                  YODEYMA S.L. · Cuenta <span class="mono">YODEYMA-BRT-001</span><br/>
                  CIF ES-B-12345678
                </div>

                <h3>Periodo di fatturazione</h3>
                <p style="font-size:10px; margin:0 0 14px">
                  Dal <span [class]="hlClass('periodStart')" (click)="activeField.set('periodStart')">01/03/2026</span>
                  al <span [class]="hlClass('periodEnd')" (click)="activeField.set('periodEnd')">31/03/2026</span>
                  · <span [class]="hlClass('orders')" (click)="activeField.set('orders')">482 spedizioni</span>
                </p>

                <h3>Riepilogo importi</h3>
                <table style="width:100%; font-size:10px; border-collapse:collapse">
                  <thead>
                    <tr style="border-bottom:1px solid #888">
                      <th style="text-align:left; padding:4px 0">Voce</th>
                      <th style="text-align:right; padding:4px 0">Importo (€)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td>Trasporto base · 482 spedizioni</td><td style="text-align:right">17 020,80</td></tr>
                    <tr><td>Supplemento carburante (8,4 %)</td><td style="text-align:right">1 429,75</td></tr>
                    <tr><td>Supplemento zone remote · 12 spedizioni</td><td style="text-align:right">851,63</td></tr>
                    <tr style="border-top:1px solid #ccc; font-weight:700">
                      <td style="padding-top:4px">Totale imponibile</td>
                      <td style="text-align:right; padding-top:4px">
                        <span [class]="hlClass('total')" (click)="activeField.set('total')">19 302,18</span>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <p style="font-size:9px; color:#888; margin-top:18px">
                  Pagamento a 60 giorni data fattura — IBAN IT60 X054 2811 1010 0000 1234 567.<br/>
                  Il dettaglio delle spedizioni è riportato nelle pagine 2–14 della presente fattura.
                </p>
              </div>
            </div>
          </div>

          <div class="col gap-3">
            <div class="body-card">
              <h2>Datos extraídos</h2>
              <p class="body-card-sub">Haz clic en un campo para ubicarlo en el PDF.</p>
              <div class="extracted-list">
                @for (r of extractedRows; track r.k) {
                  <div class="extracted-row" (click)="onClickField(r.f)"
                       [style.cursor]="r.f ? 'pointer' : 'default'">
                    <div>
                      <div class="extracted-key">{{ r.k }}</div>
                      <div class="extracted-val">{{ r.v }}</div>
                    </div>
                    <span [class]="'extracted-conf ' + r.conf">
                      {{ r.conf === 'high' ? '✓ OK' : r.conf === 'med' ? '! Revisar' : '✗ Falta' }}
                    </span>
                  </div>
                }
              </div>
            </div>

            <div class="banner banner-warn">
              <span class="material-icons" style="font-size:18px">warning_amber</span>
              <div>
                <b>Recargo zonas remotas no documentado en contrato</b>
                <div style="font-size:12px; margin-top:4px">
                  BRT está facturando 851,63 € en concepto de zonas remotas pero esta cláusula no aparece en el contrato vigente. Al confirmar, se abrirá disputa automática para estas líneas.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .pdf-hl {
      background: oklch(0.95 0.12 165 / 0.4);
      outline: 1px solid var(--emerald-400);
      padding: 1px 3px;
      border-radius: 2px;
      cursor: pointer;
    }
    .pdf-hl.is-active {
      background: oklch(0.88 0.15 165 / 0.7);
    }
  `]
})
export class FacturaNuevaComponent {
  private readonly router = inject(Router);

  readonly stage = signal<number>(2);
  readonly activeField = signal<string>('total');

  readonly extractedRows: ExtRow[] = [
    { k: 'Operador',  v: 'BRT — match con YODEYMA-BRT-001', conf: 'high', f: 'invoice' },
    { k: 'Nº factura',  v: 'IT-BRT 2604/26', conf: 'high', f: 'invoice' },
    { k: 'Fecha emisión', v: '04/04/2026',   conf: 'high', f: 'date' },
    { k: 'Período',     v: '01/03/2026 — 31/03/2026', conf: 'high', f: 'periodStart' },
    { k: 'Nº pedidos',  v: '482',             conf: 'high', f: 'orders' },
    { k: 'Base imponible', v: '17.020,80 €', conf: 'high', f: 'total' },
    { k: 'Recargo combustible', v: '1.429,75 €  (8,4 %)', conf: 'high', f: 'total' },
    { k: 'Recargo zonas remotas', v: '851,63 €  · 12 envíos', conf: 'med', f: 'total' },
    { k: 'Total imponible', v: '19.302,18 €', conf: 'high', f: 'total' },
    { k: 'Plazo de pago', v: '60 días fecha factura', conf: 'high' },
    { k: 'IBAN cobro', v: 'IT60 X054 2811 1010 0000 1234 567', conf: 'high' }
  ];

  hlClass(field: string) {
    return 'pdf-hl' + (this.activeField() === field ? ' is-active' : '');
  }

  onClickField(f: string | undefined) {
    if (f) this.activeField.set(f);
  }

  go(to: string) { this.router.navigateByUrl(to); }
}
