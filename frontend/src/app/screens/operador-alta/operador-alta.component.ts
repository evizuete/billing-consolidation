import { Component, ChangeDetectionStrategy, signal, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DataService } from '../../core/data.service';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PageHeadComponent } from '../../shared/page-head.component';
import { ToggleComponent } from '../../shared/toggle.component';
import { PillComponent } from '../../shared/pill.component';
import { DropzoneComponent } from '../../shared/dropzone.component';

interface WizardStep { key: string; label: string; sub: string; }

interface WizardData {
  name: string; country: string; vat: string; service: string;
  api: boolean; sftp: boolean; email: boolean;
  contractFile: string | null;
  tariffFile: string | null;
}

@Component({
  selector: 'app-operador-alta',
  standalone: true,
  imports: [BreadcrumbComponent, PageHeadComponent, ToggleComponent, PillComponent, DropzoneComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-breadcrumb [items]="[
        { label: 'Operadores', href: '/operadores' },
        { label: 'Alta de operador' }
      ]"/>

      <app-page-head
        eyebrow="Nuevo"
        title="Alta de operador logístico"
        sub="Configura el operador paso a paso. Puedes guardar como borrador en cualquier momento.">
        <button class="btn btn-outline btn-sm" type="button">Guardar borrador</button>
        <button class="btn btn-ghost btn-sm" type="button" (click)="go('/operadores')">Cancelar</button>
      </app-page-head>

      <div class="wizard">
        <div class="wizard-rail">
          @for (s of steps; track s.key; let i = $index) {
            <button [class]="wizardStepClass(i)" type="button" (click)="step.set(i)">
              <span class="num">
                @if (i < step()) {
                  <span class="material-icons" style="font-size:14px">check</span>
                } @else {
                  {{ i + 1 }}
                }
              </span>
              <div style="flex:1">
                <div class="label">{{ s.label }}</div>
                <div class="sub">{{ s.sub }}</div>
              </div>
            </button>
          }
        </div>

        <div class="col gap-3">
          <div class="body-card">

            @switch (step()) {
              @case (0) {
                <div class="col gap-3">
                  <h2>Identificación</h2>
                  <p class="body-card-sub">Datos básicos del operador. La razón social puede diferir del nombre comercial.</p>
                  <div class="form-grid">
                    <div class="field">
                      <label class="label">Nombre comercial</label>
                      <input class="input" [value]="d().name || 'BRT'"
                             (input)="setName($any($event.target).value)"/>
                    </div>
                    <div class="field">
                      <label class="label">País</label>
                      <select class="input" [value]="d().country"
                              (change)="setCountry($any($event.target).value)">
                        <option value="IT">Italia (IT)</option>
                        <option value="ES">España (ES)</option>
                        <option value="DE">Alemania (DE)</option>
                        <option value="FR">Francia (FR)</option>
                      </select>
                    </div>
                    <div class="field">
                      <label class="label">Razón social</label>
                      <input class="input" value="BRT S.p.A. — Bartolini"/>
                    </div>
                    <div class="field">
                      <label class="label">CIF / VAT</label>
                      <input class="input mono" value="IT 04507990150"/>
                    </div>
                    <div class="field">
                      <label class="label">Tipo de servicio</label>
                      <select class="input" [value]="d().service"
                              (change)="setService($any($event.target).value)">
                        <option>Paquetería</option>
                        <option>Express</option>
                        <option>Palet</option>
                        <option>Carga</option>
                      </select>
                    </div>
                    <div class="field">
                      <label class="label">Cuenta cliente</label>
                      <input class="input mono" value="YODEYMA-BRT-001"/>
                    </div>
                    <div class="field field-span2">
                      <label class="label">Contacto operativo</label>
                      <input class="input" value="claims-es&#64;brt.it"/>
                      <span class="field-help">A esta dirección se enviarán las notificaciones de disputa.</span>
                    </div>
                  </div>
                </div>
              }

              @case (1) {
                <div class="col gap-3">
                  <h2>Integración</h2>
                  <p class="body-card-sub">Define cómo se reciben los datos operativos y las facturas. Puedes habilitar varios canales — el sistema priorizará API &gt; SFTP &gt; email.</p>
                  <div class="col gap-3">
                    <div class="intg-row" [class.is-off]="!d().api">
                      <div class="row gap-3" style="align-items:flex-start">
                        <span class="material-icons" [style.color]="d().api ? 'var(--emerald-700)' : 'var(--muted-foreground)'" style="margin-top:2px">api</span>
                        <div class="col" style="flex:1; gap:2px">
                          <div class="row gap-2">
                            <b style="font-size:14px">API REST · tracking y etiquetas</b>
                            @if (d().api) { <app-pill kind="ok" icon="check">Activo</app-pill> }
                          </div>
                          <div class="muted" style="font-size:12px">Tiempo real, requiere credenciales del operador.</div>
                        </div>
                        <app-toggle [on]="d().api" (changed)="setApi($event)"/>
                      </div>
                      @if (d().api) {
                        <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--color-neutral-100)">
                          <div class="form-grid">
                            <div class="field"><label class="label">Endpoint</label><input class="input mono" value="https://api.brt.it/v3/yodeyma"/></div>
                            <div class="field"><label class="label">API Key</label><input class="input mono" type="password" value="●●●●●●●●●●●●47BC"/></div>
                          </div>
                        </div>
                      }
                    </div>

                    <div class="intg-row" [class.is-off]="!d().sftp">
                      <div class="row gap-3" style="align-items:flex-start">
                        <span class="material-icons" [style.color]="d().sftp ? 'var(--emerald-700)' : 'var(--muted-foreground)'" style="margin-top:2px">folder_shared</span>
                        <div class="col" style="flex:1; gap:2px">
                          <div class="row gap-2">
                            <b style="font-size:14px">SFTP · facturación mensual</b>
                            @if (d().sftp) { <app-pill kind="ok" icon="check">Activo</app-pill> }
                          </div>
                          <div class="muted" style="font-size:12px">El operador deposita un CSV con el detalle de envíos.</div>
                        </div>
                        <app-toggle [on]="d().sftp" (changed)="setSftp($event)"/>
                      </div>
                      @if (d().sftp) {
                        <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--color-neutral-100)">
                          <div class="form-grid">
                            <div class="field"><label class="label">Host · puerto</label><input class="input mono" value="sftp.brt.it:22"/></div>
                            <div class="field"><label class="label">Carpeta</label><input class="input mono" value="/yodeyma/billing/"/></div>
                            <div class="field field-span2"><label class="label">Patrón de nombre</label><input class="input mono" value="YOD_BRT_YYYYMM_*.csv"/></div>
                          </div>
                        </div>
                      }
                    </div>

                    <div class="intg-row" [class.is-off]="!d().email">
                      <div class="row gap-3" style="align-items:flex-start">
                        <span class="material-icons" [style.color]="d().email ? 'var(--emerald-700)' : 'var(--muted-foreground)'" style="margin-top:2px">mail</span>
                        <div class="col" style="flex:1; gap:2px">
                          <div class="row gap-2">
                            <b style="font-size:14px">Email · fallback manual</b>
                            @if (d().email) { <app-pill kind="ok" icon="check">Activo</app-pill> }
                          </div>
                          <div class="muted" style="font-size:12px">Buzón monitorizado para recibir facturas PDF.</div>
                        </div>
                        <app-toggle [on]="d().email" (changed)="setEmail($event)"/>
                      </div>
                      @if (d().email) {
                        <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--color-neutral-100)">
                          <div class="form-grid">
                            <div class="field field-span2"><label class="label">Dirección de buzón</label><input class="input mono" value="facturas-brt&#64;maestro.yodeyma.com"/></div>
                          </div>
                        </div>
                      }
                    </div>
                  </div>
                </div>
              }

              @case (2) {
                <div class="col gap-3">
                  <h2>Contrato</h2>
                  <p class="body-card-sub">Sube el PDF firmado. Extraeremos automáticamente las condiciones comerciales clave — podrás revisarlas y corregirlas antes de confirmar.</p>
                  <app-dropzone [filename]="d().contractFile" (upload)="setContract('Contrato_BRT_2026.pdf')"/>

                  <div class="banner banner-info">
                    <span class="material-icons" style="font-size:18px">auto_awesome</span>
                    Extracción asistida completada — 14 campos detectados, 12 con alta confianza.
                  </div>

                  <h3 class="section-title">Condiciones extraídas (revísalas)</h3>
                  <div class="extracted-list">
                    <div class="extracted-row"><div><div class="extracted-key">Tipo de tarifa</div><div class="extracted-val">Zonal × tramo de peso (Standard)</div></div><span class="extracted-conf high">99 %</span></div>
                    <div class="extracted-row"><div><div class="extracted-key">Volumen mínimo mensual</div><div class="extracted-val">3.500 envíos</div></div><span class="extracted-conf high">98 %</span></div>
                    <div class="extracted-row"><div><div class="extracted-key">Recargo combustible</div><div class="extracted-val">Indexado mensual — fórmula Anexo II</div></div><span class="extracted-conf high">96 %</span></div>
                    <div class="extracted-row"><div><div class="extracted-key">Plazo de pago</div><div class="extracted-val">60 días, fecha factura</div></div><span class="extracted-conf high">100 %</span></div>
                    <div class="extracted-row"><div><div class="extracted-key">Penalización demora</div><div class="extracted-val">3 % retraso &gt; 48 h sobre coste envío</div></div><span class="extracted-conf med">82 %</span></div>
                    <div class="extracted-row"><div><div class="extracted-key">Cláusula zonas remotas</div><div class="extracted-val text-muted">No detectada</div></div><span class="extracted-conf low">Falta</span></div>
                  </div>
                </div>
              }

              @case (3) {
                <div class="col gap-3">
                  <h2>Tarifas</h2>
                  <p class="body-card-sub">Captura la matriz Zona × Tramo de peso del contrato. Puedes importar un CSV o introducir manualmente.</p>
                  <div class="row gap-2">
                    <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">upload_file</span> Importar desde Anexo I del PDF</button>
                    <button class="btn btn-outline btn-sm" type="button"><span class="material-icons">grid_on</span> Importar CSV</button>
                    <button class="btn btn-ghost btn-sm" type="button">Plantilla manual</button>
                  </div>
                  <div style="overflow-x:auto">
                    <table class="tarifa-matrix">
                      <thead>
                        <tr>
                          <th style="min-width:120px">Zona / Tramo</th>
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
                  <div class="banner banner-info">
                    <span class="material-icons" style="font-size:18px">info</span>
                    Detectamos un Servicio único <b>Standard</b>. Si el contrato incluye Express o Punto de recogida, se podrán añadir como variantes con multiplicador desde el detalle del operador.
                  </div>
                </div>
              }

              @case (4) {
                <div class="col gap-3">
                  <h2>Revisión final</h2>
                  <p class="body-card-sub">Confirma los datos. Al crear el operador, se activarán los canales de integración seleccionados y se generará la versión <b>v2026.1</b> de la tarifa.</p>
                  <div class="extracted-list">
                    <div class="extracted-row"><div><div class="extracted-key">Operador</div><div class="extracted-val">BRT (Italia) · Paquetería</div></div></div>
                    <div class="extracted-row"><div><div class="extracted-key">VAT</div><div class="extracted-val mono">IT 04507990150</div></div></div>
                    <div class="extracted-row"><div><div class="extracted-key">Integración</div><div class="extracted-val">API REST · Email</div></div></div>
                    <div class="extracted-row"><div><div class="extracted-key">Contrato</div><div class="extracted-val">Contrato_BRT_2026.pdf · 6 condiciones extraídas, 1 a completar manualmente</div></div></div>
                    <div class="extracted-row"><div><div class="extracted-key">Tarifa</div><div class="extracted-val">28 celdas · 4 zonas × 7 tramos de peso</div></div></div>
                    <div class="extracted-row"><div><div class="extracted-key">Umbrales de disputa</div><div class="extracted-val">Heredados de la configuración global · 2,0 % / 250,00 €</div></div></div>
                  </div>

                  <div class="alert alert-warn" style="margin-top:8px">
                    <span class="material-icons">warning_amber</span>
                    <div class="alert-title">1 campo pendiente</div>
                    <span></span>
                    <div class="alert-desc">La cláusula <b>zonas remotas</b> no se ha detectado en el PDF. Si el operador aplica este recargo, deberías documentarlo antes de habilitarlo en producción — de lo contrario se abrirá disputa automáticamente.</div>
                  </div>
                </div>
              }
            }

            <div class="row gap-2" style="justify-content:space-between; margin-top:20px; padding-top:16px; border-top:1px solid var(--color-neutral-100);">
              <button class="btn btn-outline btn-sm" type="button"
                      [disabled]="step() === 0" (click)="step.set(step() - 1)">
                <span class="material-icons">arrow_back</span> Atrás
              </button>
              @if (step() < steps.length - 1) {
                <button class="btn btn-default btn-sm" type="button" (click)="step.set(step() + 1)">
                  Siguiente <span class="material-icons">arrow_forward</span>
                </button>
              } @else {
                <button class="btn btn-default btn-sm" type="button" (click)="go('/operadores/brt')">
                  <span class="material-icons">check</span> Crear operador
                </button>
              }
            </div>
          </div>
        </div>
      </div>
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
export class OperadorAltaComponent {
  readonly data = inject(DataService);
  private readonly router = inject(Router);

  readonly step = signal(0);
  readonly d = signal<WizardData>({
    name: '', country: 'IT', vat: '', service: 'Paquetería',
    api: false, sftp: false, email: true,
    contractFile: 'Contrato_BRT_2026.pdf',
    tariffFile: null
  });

  readonly steps: WizardStep[] = [
    { key: 'id',  label: 'Identificación', sub: 'Razón social, CIF, servicio' },
    { key: 'int', label: 'Integración',    sub: 'API, SFTP o email manual' },
    { key: 'ctr', label: 'Contrato',       sub: 'PDF con extracción asistida' },
    { key: 'tar', label: 'Tarifas',        sub: 'Zona × peso × servicio' },
    { key: 'rev', label: 'Revisión',       sub: 'Confirmar y crear' }
  ];

  wizardStepClass(i: number) {
    const s = this.step();
    return 'wizard-step' + (i === s ? ' is-active' : '') + (i < s ? ' is-done' : '');
  }

  formatCell(v: number | string): string {
    return typeof v === 'number' ? v.toFixed(2).replace('.', ',') + ' €' : String(v);
  }

  setName(v: string) { this.d.update(x => ({ ...x, name: v })); }
  setCountry(v: string) { this.d.update(x => ({ ...x, country: v })); }
  setService(v: string) { this.d.update(x => ({ ...x, service: v })); }
  setApi(v: boolean) { this.d.update(x => ({ ...x, api: v })); }
  setSftp(v: boolean) { this.d.update(x => ({ ...x, sftp: v })); }
  setEmail(v: boolean) { this.d.update(x => ({ ...x, email: v })); }
  setContract(v: string) { this.d.update(x => ({ ...x, contractFile: v })); }

  go(to: string) { this.router.navigateByUrl(to); }
}
