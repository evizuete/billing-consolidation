import {
  Component, ChangeDetectionStrategy, inject, signal, computed, effect,
} from '@angular/core';
import { SlicePipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ChainsStore, ChainATConfigStore } from '../../core/chains.store';
import { ApiService } from '../../core/api.service';
import { AuthService, OPERATIONS_MANAGER } from '../../core/auth.service';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';
import { ToggleComponent } from '../../shared/toggle.component';
import { TabsPillComponent, PillTab } from '../../shared/tabs-pill.component';
import {
  ChainATConfigRow, ChainRead, ChainAuditLogEntry,
  Supervisor, YodeymaEntity,
} from '../../core/api-models';

@Component({
  selector: 'app-cadena-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeadComponent, BreadcrumbComponent, PillComponent,
    ToggleComponent, TabsPillComponent, SlicePipe,
  ],
  template: `
    @let chain = currentChain();
    <section class="page">
      @if (!chain) {
        <div class="card" style="padding:24px;">
          <span class="muted">Cargando cadena…</span>
        </div>
      } @else {
        <app-breadcrumb [items]="[
          { label: 'Cadenas', href: '/cadenas' },
          { label: chain.id }
        ]"/>

        <app-page-head
          [eyebrow]="chain.country_name + ' · ' + chain.currency"
          [title]="chain.operator_3pl_name"
          [sub]="subtitle()">
          <button class="btn btn-outline btn-sm" type="button" (click)="toggleHistory()">
            <span class="material-icons" style="font-size:16px">history</span> Historial
            @if (auditLog().length > 0) {
              <span style="font-size:11px; background:var(--color-neutral-200); padding:1px 6px; border-radius:8px; margin-left:4px;">
                {{ auditLog().length }}
              </span>
            }
          </button>
          <button class="btn btn-ghost btn-sm" type="button"
                  (click)="goAcuerdos()">
            <span class="material-icons" style="font-size:16px">description</span> Acuerdos
          </button>
          <button class="btn btn-primary btn-sm" type="button"
                  (click)="goWidget()">
            <span class="material-icons" style="font-size:16px">auto_awesome</span> Abrir widget
          </button>
        </app-page-head>

        @if (justChangedOperator()) {
          <div style="padding:12px 14px; margin-bottom:12px; background:#fffbeb; border:1px solid var(--amber-300); border-radius:8px; font-size:13px;">
            <b style="color:var(--amber-700)">✓ Cambio de operador completado.</b>
            El widget anterior quedó archivado y las plantillas del operador previo
            están bloqueadas para esta cadena. <b>Genera un widget nuevo</b> antes de
            reconciliar facturas posteriores.
            <button class="btn btn-ghost btn-sm" type="button"
                    style="float:right; padding:2px 6px;"
                    (click)="dismissOperatorChangedBanner()">
              <span class="material-icons" style="font-size:14px">close</span>
            </button>
          </div>
        }

        @if (!chain.is_active) {
          <div style="padding:14px 16px; margin-bottom:12px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:8px; font-size:13px;">
            <div class="row" style="justify-content:space-between; align-items:flex-start; gap:14px;">
              <div style="flex:1;">
                <b style="color:var(--rose-700)">Cadena inactiva</b>
                @if (chain.deactivated_by) {
                  <span class="muted"> · desactivada por {{ chain.deactivated_by }}</span>
                }
                @if (chain.deactivated_at) {
                  <span class="muted"> el {{ formatDate(chain.deactivated_at) }}</span>
                }
                @if (chain.deactivation_reason) {
                  <div style="margin-top:6px; font-style:italic;">"{{ chain.deactivation_reason }}"</div>
                }
                <div class="muted" style="margin-top:8px; font-size:11px;">
                  No admite nuevas facturas, reconciliaciones, edición, ni cambio de operador.
                  Los datos históricos siguen accesibles.
                </div>
              </div>
              @if (isOpManager()) {
                <button class="btn btn-outline btn-sm" type="button"
                        [disabled]="activating()"
                        (click)="reactivate()">
                  @if (activating()) { Reactivando… }
                  @else {
                    <span class="material-icons" style="font-size:16px">restart_alt</span>
                    Reactivar
                  }
                </button>
              }
            </div>
          </div>
        }

        <!-- Modal de confirmación de desactivación -->
        @if (showDeactivateModal()) {
          <div style="position:fixed; inset:0; background:rgba(0,0,0,0.4); z-index:50; display:flex; align-items:center; justify-content:center;"
               (click)="cancelDeactivate()">
            <div class="card" style="max-width:520px; width:90%; padding:22px;"
                 (click)="$event.stopPropagation()">
              <h3 style="margin:0 0 10px;">¿Desactivar la cadena <span class="mono">{{ chain.id }}</span>?</h3>
              <p class="muted" style="font-size:13px;">
                La cadena pasará a inactiva. El widget activo se archiva.
                No se podrán subir facturas, reconciliar ni editar. Reversible.
              </p>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase; margin-top:8px; display:block;">
                Motivo * (mínimo 10 caracteres)
              </label>
              <textarea class="input" rows="3"
                        [value]="deactivateReason()"
                        (input)="deactivateReason.set($any($event.target).value)"
                        placeholder="Ej: Cliente cierra operación en este país a partir de 2026."></textarea>
              <div class="muted" style="font-size:11px; margin-top:4px;">
                {{ deactivateReason().length }}/10
              </div>
              @if (deactivateError(); as e) {
                <div style="margin-top:10px; padding:8px 10px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:6px; font-size:12px;">
                  <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
                </div>
              }
              <div class="row" style="margin-top:18px; justify-content:flex-end; gap:8px;">
                <button class="btn btn-ghost btn-sm" type="button" (click)="cancelDeactivate()">Cancelar</button>
                <button class="btn btn-primary btn-sm" type="button"
                        style="background:var(--rose-600); border-color:var(--rose-700);"
                        [disabled]="deactivateReason().length < 10 || deactivating()"
                        (click)="deactivate()">
                  @if (deactivating()) { Desactivando… }
                  @else { <span class="material-icons" style="font-size:16px">block</span> Confirmar desactivación }
                </button>
              </div>
            </div>
          </div>
        }

        <!-- Drawer: historial -->
        @if (showHistory()) {
          <div class="card" style="padding:14px; margin-bottom:12px; background:var(--neutral-50);">
            <div class="row" style="justify-content:space-between; margin-bottom:8px;">
              <b style="font-size:13px;">Historial de cambios</b>
              <button class="btn btn-ghost btn-sm" type="button" (click)="showHistory.set(false)">
                <span class="material-icons" style="font-size:14px">close</span>
              </button>
            </div>
            @if (auditLog().length === 0) {
              <p class="muted" style="font-size:12px; margin:0;">Sin cambios registrados todavía.</p>
            } @else {
              <table style="width:100%; font-size:11px;">
                <thead>
                  <tr style="text-align:left; color:var(--color-muted-foreground);">
                    <th style="padding:2px 8px;">Cuándo</th>
                    <th style="padding:2px 8px;">Quién</th>
                    <th style="padding:2px 8px;">Acción</th>
                    <th style="padding:2px 8px;">Campo</th>
                    <th style="padding:2px 8px;">Antes → Después</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of auditLog(); track e.id) {
                    <tr>
                      <td style="padding:3px 8px;" class="mono">{{ formatDate(e.at) }}</td>
                      <td style="padding:3px 8px;">{{ e.actor }}</td>
                      <td style="padding:3px 8px;"><app-pill kind="info">{{ e.action }}</app-pill></td>
                      <td style="padding:3px 8px;" class="mono">{{ e.field ?? '—' }}</td>
                      <td style="padding:3px 8px;">
                        <span class="muted">{{ (e.old_value ?? '∅') | slice:0:30 }}</span>
                        →
                        <b>{{ (e.new_value ?? '∅') | slice:0:30 }}</b>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        }

        <!-- Cabecera con todas las claves de la cadena -->
        <div class="card" style="padding:16px; margin-bottom:12px;">
          <div class="prop-grid">
            <div><div class="prop-label">Operador 3PL</div><div class="prop-value">{{ chain.operator_3pl_name }}<br/><span class="muted" style="font-size:12px;">{{ chain.operator_3pl_legal_name }}</span></div></div>
            <div><div class="prop-label">Transportistas última milla</div><div class="prop-value">
              @for (lm of chain.last_mile_carriers; track lm; let last = $last) {
                {{ lm }}@if (!last) {, }
              }
            </div></div>
            <div><div class="prop-label">Empresa Yodeyma (factura)</div><div class="prop-value">
              @if (chain.yodeyma_entity_code) {
                <app-pill kind="info">{{ chain.yodeyma_entity_code }}</app-pill>
                <div class="muted" style="font-size:12px; margin-top:2px;">{{ chain.yodeyma_entity_name }}</div>
              } @else {
                <span class="muted">— no asignada —</span>
              }
            </div></div>
            <div><div class="prop-label">Facturada por</div><div class="prop-value">{{ chain.invoiced_by ?? '—' }}</div></div>
            <div><div class="prop-label">Supervisora</div><div class="prop-value">{{ chain.supervisor_name ?? '—' }}</div></div>
            <div><div class="prop-label">Divisa</div><div class="prop-value mono">{{ chain.currency }}</div></div>
          </div>
        </div>

        <app-tabs-pill [tabs]="tabs" [value]="tab()" (changed)="tab.set($event)"/>

        @switch (tab()) {
          @case ('general') {
            <div class="card" style="padding:18px;">
              @if (!isOpManager()) {
                <p class="muted" style="font-size:13px;">
                  Solo el Operations Manager (<b>{{ OPS_MANAGER }}</b>) puede editar los datos
                  de una cadena. Tú estás conectada como
                  <b>{{ auth.currentUser() }}</b>: vista de solo lectura.
                </p>
              }

              <div class="prop-grid" style="gap:20px 32px;">
                <!-- Supervisora -->
                <div>
                  <div class="prop-label">Supervisora</div>
                  @if (editingGeneral()) {
                    <select class="input input-sm" [value]="edit.supervisor_id() ?? ''"
                            (change)="edit.supervisor_id.set($any($event.target).value === '' ? null : +$any($event.target).value)">
                      <option value="">— sin asignar —</option>
                      @for (sup of supervisors(); track sup.id) {
                        <option [value]="sup.id">{{ sup.name }}</option>
                      }
                    </select>
                  } @else {
                    <div class="prop-value">{{ chain.supervisor_name ?? '—' }}</div>
                  }
                </div>
                <!-- Empresa Yodeyma -->
                <div>
                  <div class="prop-label">Empresa Yodeyma que factura</div>
                  @if (editingGeneral()) {
                    <select class="input input-sm" [value]="edit.yodeyma_entity_code() ?? ''"
                            (change)="edit.yodeyma_entity_code.set($any($event.target).value === '' ? null : $any($event.target).value)">
                      <option value="">— sin asignar —</option>
                      @for (e of yodeymaEntities(); track e.code) {
                        <option [value]="e.code">{{ e.code }} · {{ e.legal_name }}</option>
                      }
                    </select>
                  } @else {
                    <div class="prop-value">{{ chain.yodeyma_entity_code ?? '—' }}
                      @if (chain.yodeyma_entity_name) {
                        <span class="muted" style="font-size:12px;"> · {{ chain.yodeyma_entity_name }}</span>
                      }
                    </div>
                  }
                </div>
                <!-- Notas -->
                <div style="grid-column: 1 / -1;">
                  <div class="prop-label">Notas internas</div>
                  @if (editingGeneral()) {
                    <textarea class="input" rows="3"
                              [value]="edit.notes() ?? ''"
                              (input)="edit.notes.set($any($event.target).value)"
                              placeholder="Anotaciones internas, peculiaridades del contrato, contactos, etc."></textarea>
                  } @else {
                    <div class="prop-value" style="white-space: pre-wrap; font-weight:normal;">
                      {{ chain.notes ?? '—' }}
                    </div>
                  }
                </div>
              </div>

              <!-- Botones -->
              @if (isOpManager()) {
                <div class="row" style="margin-top:16px; justify-content:flex-end; gap:8px;">
                  @if (editingGeneral()) {
                    <button class="btn btn-ghost btn-sm" type="button" (click)="cancelEditGeneral()">Cancelar</button>
                    <button class="btn btn-primary btn-sm" type="button"
                            [disabled]="savingGeneral()"
                            (click)="saveGeneral(chain)">
                      @if (savingGeneral()) { Guardando… }
                      @else { <span class="material-icons" style="font-size:16px">save</span> Guardar cambios }
                    </button>
                  } @else {
                    <button class="btn btn-outline btn-sm" type="button" (click)="startEditGeneral(chain)">
                      <span class="material-icons" style="font-size:16px">edit</span>
                      Editar
                    </button>
                  }
                </div>
              }
              @if (generalError(); as e) {
                <div style="margin-top:12px; padding:10px 12px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:6px; font-size:12px;">
                  <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
                </div>
              }
              @if (generalSaved()) {
                <div style="margin-top:12px; padding:10px 12px; background:var(--emerald-50); border:1px solid var(--emerald-300); border-radius:6px; font-size:12px; color:var(--emerald-700);">
                  Cambios guardados. Quedan registrados en el historial.
                </div>
              }

              <!-- Bloque "operación sensible": cambio de operador 3PL -->
              @if (isOpManager() && chain.is_active) {
                <div style="margin-top:24px; padding-top:18px; border-top:1px dashed var(--color-border);">
                  <div style="font-size:11px; text-transform:uppercase; letter-spacing:.05em; color:var(--color-muted-foreground); margin-bottom:6px;">
                    Operación sensible
                  </div>
                  <div class="row" style="justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap;">
                    <div style="font-size:13px; max-width:540px;">
                      <b>Cambiar operador 3PL.</b>
                      <span class="muted">
                        Archiva el widget activo, bloquea las plantillas del operador anterior
                        para esta cadena, y reemplaza los transportistas. Necesita un motivo escrito.
                      </span>
                    </div>
                    <button class="btn btn-outline btn-sm" type="button"
                            (click)="goCambiarOperador()">
                      <span class="material-icons" style="font-size:16px">swap_horiz</span>
                      Cambiar operador
                    </button>
                  </div>

                  <div class="row" style="justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap; margin-top:18px; padding-top:14px; border-top:1px dashed var(--color-border);">
                    <div style="font-size:13px; max-width:540px;">
                      <b>Desactivar cadena.</b>
                      <span class="muted">
                        La cadena queda en BD pero no admite nuevas facturas, reconciliaciones
                        ni cambios. Los datos históricos siguen accesibles. Reversible desde
                        esta misma pantalla. Si hay widget activo, se archiva.
                      </span>
                    </div>
                    <button class="btn btn-outline btn-sm" type="button"
                            style="color:var(--rose-700); border-color:var(--rose-300);"
                            (click)="showDeactivateModal.set(true)">
                      <span class="material-icons" style="font-size:16px">block</span>
                      Desactivar
                    </button>
                  </div>
                </div>
              }
            </div>
          }
          @case ('at') {
            <div class="row" style="margin: 6px 0 10px; justify-content:space-between; align-items:center;">
              <span class="muted" style="font-size:13px;">
                {{ activeCount() }} de {{ rows().length }} conceptos activos
                — los marcados como <i>default</i> vienen de la matriz país × concepto del catálogo;
                @if (isOpManager()) {
                  los puedes desactivar puntualmente para esta cadena.
                } @else {
                  solo {{ OPS_MANAGER }} puede modificarlos.
                }
              </span>
              @if (atToggleError(); as e) {
                <span style="font-size:11px; color:var(--rose-700);">{{ e }}</span>
              }
            </div>
            @if (configStore.isLoadingFor(chain.id)) {
              <div class="card" style="padding:16px; text-align:center;"><span class="muted">Cargando configuración AT…</span></div>
            } @else if (rows().length === 0) {
              <div class="card" style="padding:16px;">
                <span class="muted">No hay conceptos AT configurados para esta cadena.</span>
              </div>
            } @else {
              <div class="card" style="padding:0;">
                <table class="tbl">
                  <thead>
                    <tr>
                      <th style="width:96px;">Código</th>
                      <th>Concepto</th>
                      <th style="width:96px;">Origen</th>
                      <th style="width:120px;">Cálculo</th>
                      <th style="width:64px;">Activo</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of rows(); track r.subconcept_code) {
                      @let sc = store.atSubconceptByCode().get(r.subconcept_code);
                      <tr>
                        <td class="mono"><b>{{ r.subconcept_code }}</b></td>
                        <td>
                          {{ r.subconcept_description }}
                          @if (sc?.parent_description; as pd) {
                            <div class="muted" style="font-size:11px;">{{ pd }}</div>
                          }
                          @if (r.note) {
                            <div style="font-size:11px; color:var(--rose-700); margin-top:4px;">
                              <span class="material-icons" style="font-size:13px; vertical-align:-2px">edit_note</span>
                              {{ r.note }}
                            </div>
                          }
                        </td>
                        <td>
                          @if (r.is_default_for_country) {
                            <app-pill kind="neutral">default</app-pill>
                          } @else {
                            <app-pill kind="info">custom</app-pill>
                          }
                        </td>
                        <td>
                          @if (sc?.direct_calculation === 'SI') {
                            <app-pill kind="ok">directo</app-pill>
                          } @else if (sc?.direct_calculation === 'NO') {
                            <app-pill kind="warn">estimado</app-pill>
                          } @else {
                            <span class="muted" style="font-size:11px;">{{ sc?.direct_calculation ?? '—' }}</span>
                          }
                        </td>
                        <td>
                          <app-toggle [on]="r.active" [disabled]="!isOpManager()"
                                      (changed)="toggle(r, $event)"/>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
          @case ('integracion') {
            <div class="card" style="padding:16px;">
              <p class="muted">Las capas Label / Tracking / Facturación se cargarán
                desde <span class="mono">/chains/{{ chain.id }}/integration</span>.</p>
              <p class="muted" style="font-size:13px;">Esta sección se completa en una
                iteración posterior con la edición del kanban.</p>
            </div>
          }
          @case ('pedidos') {
            <div class="card" style="padding:24px; text-align:center;">
              <span class="material-icons" style="font-size:36px; color:var(--color-muted-foreground)">inventory_2</span>
              <h3 style="margin:10px 0 4px;">Pedidos del período</h3>
              <p class="muted" style="font-size:13px; max-width:520px; margin:0 auto 18px;">
                Listado e importación de pedidos de la cadena. Mientras no esté conectado
                Axapta/BC, se importan por Excel o CSV.
              </p>
              <button class="btn btn-primary" type="button" (click)="goPedidos()">
                <span class="material-icons" style="font-size:18px">arrow_forward</span>
                Ver pedidos
              </button>
            </div>
          }
          @case ('facturas') {
            <div class="card" style="padding:24px; text-align:center;">
              <span class="material-icons" style="font-size:36px; color:var(--color-emerald-600)">description</span>
              <h3 style="margin:10px 0 4px;">Facturas de transportistas</h3>
              <p class="muted" style="font-size:13px; max-width:520px; margin:0 auto 18px;">
                Sube la factura del operador (PDF, Excel o CSV), el sistema la parseará y
                podrás reconciliarla contra el widget activo de esta cadena.
              </p>
              <button class="btn btn-primary" type="button" (click)="goFacturas()">
                <span class="material-icons" style="font-size:18px">arrow_forward</span>
                Ver facturas
              </button>
            </div>
          }
          @case ('widget') {
            <div class="card" style="padding:24px; text-align:center;">
              <span class="material-icons" style="font-size:36px; color:var(--color-emerald-600)">auto_awesome</span>
              <h3 style="margin:10px 0 4px;">Widget de tarificación</h3>
              <p class="muted" style="font-size:13px; max-width:520px; margin:0 auto 18px;">
                El widget toma el contrato + las tarifas de esta cadena y genera un script de
                cálculo en Python con parámetros editables. Workflow:
                <b>candidato → shadow → activo</b>.
              </p>
              <button class="btn btn-primary" type="button" (click)="goWidget()">
                <span class="material-icons" style="font-size:18px">arrow_forward</span>
                Abrir gestión de widget
              </button>
            </div>
          }
        }
      }
    </section>
  `,
  styles: [`
    .prop-grid { display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:14px 22px; }
    .prop-label { font-size:11px; text-transform:uppercase; letter-spacing:.05em; color:var(--color-muted-foreground); }
    .prop-value { font-size:13px; font-weight:500; margin-top:3px; }
  `]
})
export class CadenaDetailComponent {
  readonly store = inject(ChainsStore);
  readonly configStore = inject(ChainATConfigStore);
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly OPS_MANAGER = OPERATIONS_MANAGER;

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly chainId = computed(() => this.params().get('id') ?? '');

  readonly tab = signal<string>('general');
  readonly tabs: PillTab[] = [
    { id: 'general',     label: 'General' },
    { id: 'at',          label: 'Conceptos AT' },
    { id: 'pedidos',     label: 'Pedidos' },
    { id: 'facturas',    label: 'Facturas' },
    { id: 'integracion', label: 'Integración' },
    { id: 'widget',      label: 'Widget' },
  ];

  readonly currentChain = computed(() => this.store.chainById().get(this.chainId()));
  readonly rows = computed<ChainATConfigRow[]>(() => this.configStore.configFor(this.chainId()));
  readonly activeCount = computed(() => this.rows().filter(r => r.active).length);

  readonly subtitle = computed(() => {
    const c = this.currentChain();
    if (!c) return '';
    return `${c.country_name} · ${c.last_mile_carriers.join(' / ')} · empresa ${c.yodeyma_entity_code ?? '—'}`;
  });

  // ── Lookup data for the form ─────────────────────────────────────
  readonly supervisors = signal<Supervisor[]>([]);
  readonly yodeymaEntities = signal<YodeymaEntity[]>([]);

  // ── Edit state for "General" tab ─────────────────────────────────
  readonly editingGeneral = signal(false);
  readonly savingGeneral = signal(false);
  readonly generalError = signal<string | null>(null);
  readonly generalSaved = signal(false);

  // The edit buffer — set when "Editar" is clicked, reset on cancel/save.
  readonly edit = {
    supervisor_id: signal<number | null>(null),
    yodeyma_entity_code: signal<string | null>(null),
    notes: signal<string | null>(null),
  };

  // ── AT toggle error surfacing ────────────────────────────────────
  readonly atToggleError = signal<string | null>(null);

  // ── Audit log + drawer ───────────────────────────────────────────
  readonly auditLog = signal<ChainAuditLogEntry[]>([]);
  readonly showHistory = signal(false);

  // ── Banner "operador cambiado" (vía queryParam) ──────────────────
  readonly justChangedOperator = signal(false);

  dismissOperatorChangedBanner(): void { this.justChangedOperator.set(false); }

  // ── Fase 4.8: activar / desactivar ───────────────────────────────
  readonly showDeactivateModal = signal(false);
  readonly deactivateReason = signal('');
  readonly deactivating = signal(false);
  readonly deactivateError = signal<string | null>(null);
  readonly activating = signal(false);

  cancelDeactivate(): void {
    this.showDeactivateModal.set(false);
    this.deactivateReason.set('');
    this.deactivateError.set(null);
  }

  deactivate(): void {
    if (this.deactivateReason().length < 10) return;
    this.deactivating.set(true);
    this.deactivateError.set(null);
    this.api.deactivateChain(this.chainId(), this.auth.currentUser(), this.deactivateReason().trim()).subscribe({
      next: updated => {
        this.deactivating.set(false);
        this.showDeactivateModal.set(false);
        this.deactivateReason.set('');
        // Empujar al store para que cabecera y listados reaccionen
        this.store.chains.update(arr => arr.map(c => c.id === updated.id ? updated : c));
        this.reloadAudit();
      },
      error: e => {
        this.deactivating.set(false);
        this.deactivateError.set(this.describeError(e));
      },
    });
  }

  reactivate(): void {
    this.activating.set(true);
    this.api.activateChain(this.chainId(), this.auth.currentUser(), null).subscribe({
      next: updated => {
        this.activating.set(false);
        this.store.chains.update(arr => arr.map(c => c.id === updated.id ? updated : c));
        this.reloadAudit();
      },
      error: e => {
        this.activating.set(false);
        this.generalError.set(this.describeError(e));
      },
    });
  }

  isOpManager(): boolean { return this.auth.isOperationsManager(); }

  constructor() {
    this.store.ensureLoaded();
    // Banner si volvemos del wizard de cambio de operador
    this.route.queryParamMap.subscribe(q => {
      if (q.get('operatorChanged') === '1') this.justChangedOperator.set(true);
    });
    // Look-up tables
    this.api.listSupervisors().subscribe(v => this.supervisors.set(v));
    this.api.listEntities().subscribe(v => this.yodeymaEntities.set(v));

    // Carga config AT cuando entremos al tab "at"
    effect(() => {
      const id = this.chainId();
      if (id && this.tab() === 'at') this.configStore.ensureLoaded(id);
    });

    // Carga audit log cuando cambia la cadena
    effect(() => {
      const id = this.chainId();
      if (id) this.reloadAudit();
    });
  }

  // ── General edit ─────────────────────────────────────────────────
  startEditGeneral(chain: ChainRead): void {
    this.editingGeneral.set(true);
    this.generalSaved.set(false);
    this.generalError.set(null);
    this.edit.supervisor_id.set(chain.supervisor_id ?? null);
    this.edit.yodeyma_entity_code.set(chain.yodeyma_entity_code ?? null);
    this.edit.notes.set(chain.notes ?? null);
  }

  cancelEditGeneral(): void {
    this.editingGeneral.set(false);
    this.generalError.set(null);
  }

  saveGeneral(chain: ChainRead): void {
    this.savingGeneral.set(true);
    this.generalError.set(null);
    this.api.patchChain(chain.id, {
      actor: this.auth.currentUser(),
      supervisor_id: this.edit.supervisor_id(),
      yodeyma_entity_code: this.edit.yodeyma_entity_code(),
      notes: this.edit.notes(),
    }).subscribe({
      next: updated => {
        this.savingGeneral.set(false);
        this.editingGeneral.set(false);
        this.generalSaved.set(true);
        // Empujar la actualización al store para que el header refleje el cambio
        this.store.chains.update(arr => arr.map(c => c.id === updated.id ? updated : c));
        this.reloadAudit();
      },
      error: err => {
        this.savingGeneral.set(false);
        this.generalError.set(this.describeError(err));
      },
    });
  }

  // ── AT toggle ────────────────────────────────────────────────────
  toggle(row: ChainATConfigRow, active: boolean): void {
    if (!this.isOpManager()) {
      this.atToggleError.set(`Solo ${OPERATIONS_MANAGER} puede modificar conceptos AT.`);
      return;
    }
    this.atToggleError.set(null);
    this.configStore.toggle(
      row.chain_id, row.subconcept_code, active, this.auth.currentUser(), row.note,
    ).subscribe({
      next: () => this.reloadAudit(),
      error: err => this.atToggleError.set(this.describeError(err)),
    });
  }

  // ── Audit log ────────────────────────────────────────────────────
  toggleHistory(): void {
    this.showHistory.update(v => !v);
    if (this.showHistory()) this.reloadAudit();
  }

  reloadAudit(): void {
    this.api.getChainAuditLog(this.chainId()).subscribe({
      next: entries => this.auditLog.set(entries),
      error: () => { /* swallow — non-critical */ },
    });
  }

  formatDate(iso: string): string {
    // ISO → "22 May, 11:15"
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) +
      ', ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }

  // ── Navigation ───────────────────────────────────────────────────
  goWidget(): void { this.router.navigateByUrl(`/cadenas/${this.chainId()}/widget`); }
  goAcuerdos(): void { this.router.navigateByUrl(`/cadenas/${this.chainId()}/acuerdos`); }
  goPedidos(): void { this.router.navigateByUrl(`/cadenas/${this.chainId()}/pedidos`); }
  goFacturas(): void { this.router.navigateByUrl(`/cadenas/${this.chainId()}/facturas`); }
  goCambiarOperador(): void {
    this.router.navigateByUrl(`/cadenas/${this.chainId()}/cambiar-operador`);
  }
}
