import { Component, ChangeDetectionStrategy, signal, inject, computed } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { DataService } from '../../core/data.service';
import { money } from '../../core/format';

import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { CarrierMarkComponent } from '../../shared/carrier-mark.component';
import { PillComponent } from '../../shared/pill.component';
import { DropzoneComponent } from '../../shared/dropzone.component';
import { ToggleComponent } from '../../shared/toggle.component';

type Mode = 'inicial' | 'sustituir' | 'adenda';
type Stage = 'upload' | 'processing' | 'review' | 'confirm';

interface DiffRow {
  k: string;
  old?: string;
  now: string;
  changed?: boolean;
  conf: 'high' | 'med' | 'low';
}

@Component({
  selector: 'app-contrato-nuevo',
  standalone: true,
  imports: [BreadcrumbComponent, CarrierMarkComponent, PillComponent, DropzoneComponent, ToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let carrier = c();
    @let hasExisting = carrier.contract !== 'vencido';
    @let showDiff = mode() === 'sustituir' && hasExisting;
    @let rows = currentRows();
    @let changedCount = rows.length ? rowsChanged() : 0;

    @if (stage() === 'upload') {
      <div class="page page-narrow">
        <app-breadcrumb [items]="[
          { label: 'Operadores', href: '/operadores' },
          { label: carrier.name, href: '/operadores/' + carrier.id },
          { label: hasExisting ? 'Sustituir contrato' : 'Primer contrato' }
        ]"/>

        <div class="page-head">
          <div class="row gap-3">
            <app-carrier-mark [carrier]="carrier"/>
            <div>
              <div class="eyebrow">{{ carrier.country }} · {{ carrier.service }}</div>
              <h1>{{ hasExisting ? 'Sustituir contrato' : 'Subir primer contrato' }}</h1>
              <p class="sub">
                @if (hasExisting) {
                  {{ carrier.name }} · contrato vigente <span class="mono">{{ carrier.tariff }}</span> hasta {{ carrier.contractEnd }}
                } @else {
                  {{ carrier.name }} aún no tiene contrato firmado en el sistema
                }
              </p>
            </div>
          </div>
        </div>

        @if (hasExisting) {
          <div class="body-card">
            <h2 style="margin-bottom:4px">¿Qué estás subiendo?</h2>
            <p class="body-card-sub">Elige el tipo de documento — afecta cómo se versiona y se notifica al equipo.</p>
            <div class="row gap-3" style="flex-wrap:wrap">
              <button type="button" class="mode-card" [class.active]="mode() === 'sustituir'" (click)="mode.set('sustituir')">
                <span class="mode-icon" [class.active]="mode() === 'sustituir'">
                  <span class="material-icons" style="font-size:20px">autorenew</span>
                </span>
                <div>
                  <div style="font-size:14px; font-weight:600">Sustituir contrato completo</div>
                  <div style="font-size:12px; color:var(--color-muted-foreground); margin-top:4px; line-height:1.45">
                    Renovación o nuevo contrato marco. El anterior se archiva y la versión nueva pasa a ser la única vigente.
                  </div>
                </div>
                @if (mode() === 'sustituir') {
                  <span class="material-icons" style="color:var(--color-foreground); margin-left:auto">radio_button_checked</span>
                }
              </button>
              <button type="button" class="mode-card" [class.active]="mode() === 'adenda'" (click)="mode.set('adenda')">
                <span class="mode-icon" [class.active]="mode() === 'adenda'">
                  <span class="material-icons" style="font-size:20px">add_link</span>
                </span>
                <div>
                  <div style="font-size:14px; font-weight:600">Añadir adenda</div>
                  <div style="font-size:12px; color:var(--color-muted-foreground); margin-top:4px; line-height:1.45">
                    Modifica condiciones puntuales del contrato vigente (recargo combustible, tarifas, cláusulas). Convive con el contrato base.
                  </div>
                </div>
                @if (mode() === 'adenda') {
                  <span class="material-icons" style="color:var(--color-foreground); margin-left:auto">radio_button_checked</span>
                }
              </button>
            </div>
          </div>
        }

        <div class="body-card">
          <h2 style="margin-bottom:4px">Documento</h2>
          <p class="body-card-sub">PDF firmado por ambas partes. Detectaremos las condiciones automáticamente.</p>
          <app-dropzone hint="Arrastra el contrato o haz clic para subir" (upload)="stage.set('review')"/>
        </div>

        <div class="row gap-2" style="justify-content:flex-end">
          <button class="btn btn-outline btn-sm" type="button" (click)="go('/operadores/' + carrier.id)">Cancelar</button>
        </div>
      </div>
    } @else {
      <div class="page">
        <app-breadcrumb [items]="[
          { label: 'Operadores', href: '/operadores' },
          { label: carrier.name, href: '/operadores/' + carrier.id },
          { label: hasExisting ? (mode() === 'sustituir' ? 'Sustituir contrato' : 'Añadir adenda') : 'Primer contrato' }
        ]"/>

        <div class="page-head">
          <div class="row gap-3">
            <app-carrier-mark [carrier]="carrier"/>
            <div>
              <div class="eyebrow">
                @if (hasExisting) {
                  {{ mode() === 'sustituir' ? 'Sustitución del contrato vigente' : 'Adenda al contrato vigente' }}
                } @else {
                  Alta de contrato inicial
                }
              </div>
              <h1>
                @if (hasExisting) { Contrato {{ carrier.name }} {{ versionName() }} }
                @else { Contrato {{ carrier.name }} }
              </h1>
              <p class="sub">Revisa los campos extraídos antes de archivar la versión anterior.</p>
            </div>
          </div>
          <div class="row gap-2">
            @if (showDiff) {
              <app-pill kind="warn" icon="track_changes">{{ changedCount }} cambios respecto al contrato vigente</app-pill>
            }
            <button class="btn btn-outline btn-sm" type="button" (click)="stage.set('upload')">Cambiar PDF</button>
            <button class="btn btn-default btn-sm" type="button" (click)="stage.set('confirm')">
              Continuar <span class="material-icons">arrow_forward</span>
            </button>
          </div>
        </div>

        @if (hasExisting) {
          <div class="banner banner-warn">
            <span class="material-icons" style="font-size:18px">warning_amber</span>
            <div style="flex:1">
              <b>Al confirmar, el contrato anterior se archivará</b> — quedará accesible en el historial pero dejará de aplicarse a partir de la fecha efectiva.
              Las facturas pendientes del período actual seguirán comparándose contra la versión anterior.
            </div>
          </div>
        }

        @if (stage() === 'confirm') {
          <div class="split">
            <div class="col gap-3">
              <div class="body-card">
                <h2>Vigencia y versionado</h2>
                <p class="body-card-sub">Esta información determina a partir de cuándo se aplica el nuevo contrato y cómo se recalculan las tarificaciones.</p>
                <div class="form-grid">
                  <div class="field">
                    <label class="label">Etiqueta de versión</label>
                    <input class="input mono" [value]="versionName()" (input)="versionName.set($any($event.target).value)"/>
                    <span class="field-help">Convención sugerida: v&lt;año&gt;.&lt;nº&gt; — p. ej. v2026.2</span>
                  </div>
                  <div class="field">
                    <label class="label">Fecha efectiva</label>
                    <input class="input mono" type="date" [value]="effectiveDate()" (input)="effectiveDate.set($any($event.target).value)"/>
                    <span class="field-help">A partir de este día se aplica para tarificar.</span>
                  </div>
                  <div class="field">
                    <label class="label">Vigencia hasta</label>
                    <input class="input mono" type="date" value="2027-12-31"/>
                  </div>
                  <div class="field">
                    <label class="label">Tipo de operación</label>
                    <input class="input" [value]="modeLabel()" disabled/>
                  </div>
                </div>
              </div>

              <div class="body-card">
                <h2>¿A qué afecta esta nueva versión?</h2>
                <div class="extracted-list">
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Tarifas vigentes</div>
                      <div class="extracted-val">Se generará automáticamente <b>v2026.2</b> de la tarifa con los nuevos importes de Anexo I</div>
                    </div>
                    <app-pill kind="ok" icon="check">Sincronizado</app-pill>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Tarificaciones en curso</div>
                      <div class="extracted-val">12 pedidos del 1–17 abr → siguen con el contrato anterior</div>
                    </div>
                    <app-pill kind="neutral" icon="info">Sin cambio</app-pill>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Pedidos contables (SAP)</div>
                      <div class="extracted-val">No afecta a los PO ya generados de Mar 2026</div>
                    </div>
                    <app-pill kind="neutral" icon="info">Sin cambio</app-pill>
                  </div>
                  <div class="extracted-row">
                    <div>
                      <div class="extracted-key">Umbrales de disputa</div>
                      <div class="extracted-val">Se mantienen los valores actuales del operador</div>
                    </div>
                    <app-pill kind="ok" icon="check">Mantenidos</app-pill>
                  </div>
                </div>
              </div>

              @if (hasExisting) {
                <div class="body-card">
                  <h2>Aviso al equipo</h2>
                  <div class="row gap-3" style="align-items:center">
                    <app-toggle [on]="notify()" (changed)="notify.set($event)"/>
                    <div style="flex:1">
                      <div style="font-size:14px; font-weight:500">Notificar al equipo de logística y finanzas</div>
                      <div class="muted" style="font-size:12px">3 destinatarios · email + Teams</div>
                    </div>
                  </div>
                </div>
              }
            </div>

            <div class="col gap-3">
              <div class="approval-card">
                <h3>
                  <span class="material-icons" style="font-size:14px; vertical-align:middle; margin-right:4px">verified_user</span>
                  Resumen del cambio
                </h3>
                <div class="extracted-list" style="background:#fff; border-radius:8px; padding:4px 12px; margin-top:8px">
                  <div class="extracted-row"><div><div class="extracted-key">Operador</div><div class="extracted-val">{{ carrier.name }}</div></div></div>
                  <div class="extracted-row"><div><div class="extracted-key">Tipo</div><div class="extracted-val">{{ modeLabelShort() }}</div></div></div>
                  <div class="extracted-row"><div><div class="extracted-key">Versión</div><div class="extracted-val mono">{{ versionName() }}</div></div></div>
                  <div class="extracted-row"><div><div class="extracted-key">Efectivo desde</div><div class="extracted-val">{{ effectiveDate() }}</div></div></div>
                </div>
                <div class="row gap-2" style="margin-top:14px">
                  <button class="btn btn-outline btn-sm" type="button" (click)="stage.set('review')" style="flex:1">
                    <span class="material-icons">arrow_back</span> Atrás
                  </button>
                  <button class="btn btn-default btn-sm" type="button" (click)="go('/operadores/' + carrier.id)" style="flex:1">
                    <span class="material-icons">check</span> Confirmar
                  </button>
                </div>
              </div>

              <div class="body-card">
                <h2>Historial del operador</h2>
                <div class="timeline">
                  <div class="tl-item">
                    <div class="tl-dot ok"><span class="material-icons">description</span></div>
                    <div class="tl-body">
                      <div class="tl-title">{{ versionName() }} · {{ historyTitle() }}</div>
                      <div class="tl-meta">Pendiente de confirmar · C. Romero</div>
                    </div>
                  </div>
                  @if (hasExisting) {
                    <div class="tl-item">
                      <div class="tl-dot"><span class="material-icons">description</span></div>
                      <div class="tl-body">
                        <div class="tl-title">v2026.1 · vigente</div>
                        <div class="tl-meta">14 ene 2026 · M. Esteban</div>
                      </div>
                    </div>
                    <div class="tl-item">
                      <div class="tl-dot"><span class="material-icons">description</span></div>
                      <div class="tl-body">
                        <div class="tl-title">v2025.4 · adenda Q3</div>
                        <div class="tl-meta">12 sep 2025</div>
                      </div>
                    </div>
                    <div class="tl-item">
                      <div class="tl-dot"><span class="material-icons">description</span></div>
                      <div class="tl-body">
                        <div class="tl-title">v2024.1 · contrato marco</div>
                        <div class="tl-meta">3 ene 2024</div>
                      </div>
                    </div>
                  }
                </div>
              </div>
            </div>
          </div>
        } @else {
          <!-- Stage 'review' -->
          <div class="split">
            <!-- PDF preview -->
            <div class="body-card" style="padding:0; overflow:hidden">
              <div class="row" style="padding:10px 14px; border-bottom:1px solid var(--color-border); background:var(--neutral-50)">
                <span class="material-icons" style="color:var(--red-500)">picture_as_pdf</span>
                <span style="font-size:13px; font-weight:500; margin-left:8px">Contrato_BRT_2026_v2.pdf</span>
                <span class="muted" style="font-size:11px; margin-left:8px">2,4 MB · 22 páginas · firma digital validada</span>
                <div style="flex:1"></div>
                <div class="row gap-1">
                  <button class="btn btn-ghost btn-icon btn-sm" type="button"><span class="material-icons">zoom_out</span></button>
                  <button class="btn btn-ghost btn-icon btn-sm" type="button"><span class="material-icons">zoom_in</span></button>
                  <button class="btn btn-ghost btn-icon btn-sm" type="button"><span class="material-icons">download</span></button>
                </div>
              </div>
              <div class="pdf-preview">
                <div class="pdf-page">
                  <div style="text-align:center; margin-bottom:18px">
                    <div style="font-size:14px; font-weight:700">ACCORDO QUADRO DI TRASPORTO</div>
                    <div style="font-size:9px; margin-top:4px; color:#666">Edizione 2026 — versione {{ versionName() }}</div>
                  </div>
                  <div style="font-size:10px; margin-bottom:14px">
                    Tra <b>BRT S.p.A. — Bartolini</b> (di seguito "Vettore") e <b>YODEYMA S.L.</b> (di seguito "Cliente"), si stipula quanto segue:
                  </div>
                  <h3>Art. 1 — Oggetto</h3>
                  <p style="font-size:10px; margin:0 0 12px">
                    Trasporto pacchi e spedizioni in territorio italiano (CAP
                    <span [class]="hlClass('zones')" (click)="activeField.set('zones')">00100–98168</span>)
                    con servizio <span [class]="hlClass('service')" (click)="activeField.set('service')">Standard ed Express</span>.
                  </p>
                  <h3>Art. 2 — Tariffe</h3>
                  <p style="font-size:10px; margin:0 0 12px">
                    Tariffe in Allegato I, suddivise per zona × fascia di peso × servizio.
                    Volume minimo mensile garantito:
                    <span [class]="hlClass('volume')" (click)="activeField.set('volume')">4.200 spedizioni</span>.
                  </p>
                  <h3>Art. 3 — Pagamento</h3>
                  <p style="font-size:10px; margin:0 0 12px">
                    Pagamento a <span [class]="hlClass('pay')" (click)="activeField.set('pay')">45 giorni data fattura</span>.
                    Penale per ritardo: <span [class]="hlClass('pen')" (click)="activeField.set('pen')">5% del costo spedizione</span>
                    per ritardi superiori a 36 ore.
                  </p>
                  <h3>Art. 4 — Supplementi</h3>
                  <p style="font-size:10px; margin:0 0 12px">
                    Si applicano i seguenti supplementi:
                    <br/>• Carburante: indicizzato mensile (Allegato II)
                    <br/>• <span [class]="hlClass('remote')" (click)="activeField.set('remote')">Zone remote: + 4,80 € · CAP elencati Allegato III</span>
                    <br/>• Bulto sovradimensionato: + 6,20 € · &gt; 100 cm
                  </p>
                  <h3>Art. 5 — Durata</h3>
                  <p style="font-size:10px; margin:0 0 12px">
                    Il presente accordo è valido fino al
                    <span [class]="hlClass('end')" (click)="activeField.set('end')">31/12/2027</span>,
                    con rinnovo tacito di 12 mesi salvo disdetta.
                  </p>
                  <p style="font-size:9px; color:#888; margin-top:24px; text-align:right">
                    Funo, 18/04/2026 — Firmato digitalmente da BRT S.p.A. e YODEYMA S.L.
                  </p>
                </div>
              </div>
            </div>

            <!-- Extracted / diff panel -->
            <div class="body-card" style="padding:0">
              <div style="padding:14px 16px; border-bottom:1px solid var(--color-border)">
                <h2 style="margin:0">{{ showDiff ? 'Cambios respecto al contrato vigente' : 'Condiciones extraídas' }}</h2>
                <p class="muted" style="font-size:12px; margin:4px 0 0">
                  @if (showDiff) {
                    <b class="text-amber">{{ changedCount }}</b> cambios · <b>{{ rows.length - changedCount }}</b> sin cambio
                  } @else {
                    Revisa los valores antes de confirmar. Haz clic en un campo para localizarlo en el PDF.
                  }
                </p>
              </div>

              @if (showDiff) {
                <div class="row gap-1" style="padding:10px 16px; border-bottom:1px solid var(--color-neutral-100)">
                  <span class="filter-chip is-on">Todos · {{ rows.length }}</span>
                  <span class="filter-chip">Cambios · {{ changedCount }}</span>
                  <span class="filter-chip">Sin cambio · {{ rows.length - changedCount }}</span>
                </div>
              }

              <div class="extracted-list">
                @for (r of rows; track r.k) {
                  <div class="extracted-row" [class.is-changed]="r.changed"
                       [style.padding]="'12px 16px'"
                       [style.background]="r.changed ? 'oklch(0.97 0.04 90 / .5)' : 'transparent'"
                       [style.borderLeft]="r.changed ? '3px solid #fcd34d' : '3px solid transparent'">
                    <div style="min-width:0">
                      <div class="extracted-key">{{ r.k }}</div>
                      @if (showDiff) {
                        @if (r.changed) {
                          <div class="row gap-2" style="margin-top:4px; align-items:baseline; flex-wrap:wrap">
                            <span style="font-size:13px; text-decoration:line-through; color:var(--color-muted-foreground)">{{ r.old }}</span>
                            <span class="material-icons" style="font-size:14px; color:var(--color-muted-foreground)">arrow_right_alt</span>
                            <span style="font-size:13px; font-weight:600; color:#92400e">{{ r.now }}</span>
                          </div>
                        } @else {
                          <div class="extracted-val" style="font-weight:400">{{ r.now }}</div>
                        }
                      } @else {
                        <div class="extracted-val">{{ r.now }}</div>
                      }
                    </div>
                    <span [class]="'extracted-conf ' + r.conf">
                      {{ r.conf === 'high' ? '✓ OK' : r.conf === 'med' ? '! Revisar' : '✗ Falta' }}
                    </span>
                  </div>
                }
              </div>
            </div>
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .mode-card {
      flex: 1; min-width: 280px;
      padding: 14px 16px;
      border: 1.5px solid var(--color-border);
      border-radius: var(--radius-lg);
      background: var(--neutral-50);
      text-align: left;
      cursor: pointer;
      font-family: inherit;
      display: flex; gap: 12px; align-items: flex-start;
    }
    .mode-card.active {
      border-color: var(--color-foreground);
      background: #fff;
    }
    .mode-icon {
      width: 36px; height: 36px; border-radius: 8px;
      background: #fff;
      color: var(--color-muted-foreground);
      border: 1px solid var(--color-border);
      display: inline-flex; align-items: center; justify-content: center;
      flex: none;
    }
    .mode-icon.active {
      background: var(--color-foreground);
      color: #fff;
      border-color: var(--color-foreground);
    }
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
export class ContratoNuevoComponent {
  readonly data = inject(DataService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly idSig = toSignal(this.route.paramMap, { requireSync: true });
  readonly c = computed(() => this.data.carrierById(this.idSig().get('id')));

  readonly mode = signal<Mode>('sustituir');
  readonly stage = signal<Stage>('review');
  readonly activeField = signal<string>('total');
  readonly versionName = signal<string>('v2026.2');
  readonly effectiveDate = signal<string>('2026-05-01');
  readonly notify = signal(true);

  ngOnInit() {
    // Adjust defaults based on whether carrier already has a contract
    const hasExisting = this.c().contract !== 'vencido';
    if (!hasExisting) {
      this.mode.set('inicial');
      this.stage.set('upload');
      this.versionName.set('v2026.1');
    }
  }

  hlClass(field: string) {
    return 'pdf-hl' + (this.activeField() === field ? ' is-active' : '');
  }

  modeLabel = computed(() => {
    switch (this.mode()) {
      case 'inicial': return 'Alta de contrato inicial';
      case 'sustituir': return 'Sustitución del contrato vigente';
      default: return 'Adenda al contrato vigente';
    }
  });

  modeLabelShort = computed(() => {
    switch (this.mode()) {
      case 'inicial': return 'Alta inicial';
      case 'sustituir': return 'Sustitución';
      default: return 'Adenda';
    }
  });

  historyTitle = computed(() => {
    switch (this.mode()) {
      case 'sustituir': return 'sustituye al vigente';
      case 'adenda': return 'adenda al vigente';
      default: return 'primer contrato';
    }
  });

  readonly diffRows: DiffRow[] = [
    { k: 'Tipo de tarifa',           old: 'Zonal × peso (Standard)',      now: 'Zonal × peso × servicio (Standard + Express)', changed: true,  conf: 'high' },
    { k: 'Volumen mínimo mensual',   old: '3.500 envíos',                 now: '4.200 envíos',                                  changed: true,  conf: 'high' },
    { k: 'Recargo combustible',      old: 'Indexado mensual · Anexo II',  now: 'Indexado mensual · Anexo II',                   changed: false, conf: 'high' },
    { k: 'Plazo de pago',            old: '60 días fecha factura',        now: '45 días fecha factura',                         changed: true,  conf: 'high' },
    { k: 'Penalización demora',      old: '3 % · > 48 h',                 now: '5 % · > 36 h',                                  changed: true,  conf: 'med' },
    { k: 'Cláusula zonas remotas',   old: 'No documentada',               now: '+ 4,80 € · CAP listados en anexo III',         changed: true,  conf: 'high' },
    { k: 'Cláusula sobredimensión',  old: '+ 6,20 € · > 100 cm',          now: '+ 6,20 € · > 100 cm',                           changed: false, conf: 'high' },
    { k: 'Seguro de valor',          old: '0,35 % · mín. 2,40 €',         now: '0,35 % · mín. 2,40 €',                          changed: false, conf: 'high' },
    { k: 'Vigencia',                 old: 'Hasta 31/12/2026',             now: 'Hasta 31/12/2027',                              changed: true,  conf: 'high' },
    { k: 'IBAN cobro',               old: 'IT60 X054 2811 …234 567',      now: 'IT60 X054 2811 …234 567',                       changed: false, conf: 'high' }
  ];

  readonly extractedRows: DiffRow[] = [
    { k: 'Tipo de tarifa',          now: 'Zonal × tramo de peso (Standard)',  conf: 'high' },
    { k: 'Volumen mínimo mensual',  now: '3.500 envíos',                       conf: 'high' },
    { k: 'Recargo combustible',     now: 'Indexado mensual · Anexo II',        conf: 'high' },
    { k: 'Plazo de pago',           now: '60 días fecha factura',              conf: 'high' },
    { k: 'Penalización demora',     now: '3 % · > 48 h',                       conf: 'med' },
    { k: 'Cláusula zonas remotas',  now: 'No detectada',                       conf: 'low' },
    { k: 'IBAN cobro',              now: 'IT60 X054 2811 …234 567',           conf: 'high' }
  ];

  currentRows = computed(() => {
    const hasExisting = this.c().contract !== 'vencido';
    const showDiff = this.mode() === 'sustituir' && hasExisting;
    return showDiff ? this.diffRows : this.extractedRows;
  });

  rowsChanged = computed(() => this.diffRows.filter(r => r.changed).length);

  go(to: string) { this.router.navigateByUrl(to); }
}
