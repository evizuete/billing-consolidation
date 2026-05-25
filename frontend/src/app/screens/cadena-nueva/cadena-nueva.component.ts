import {
  Component, ChangeDetectionStrategy, inject, signal, computed,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService, OPERATIONS_MANAGER } from '../../core/auth.service';
import { ChainsStore } from '../../core/chains.store';
import {
  Country, Operator3PL, LastMileCarrier, YodeymaEntity, Supervisor,
} from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

/**
 * Wizard de 4 pasos para crear una cadena nueva.
 *
 *  1. Identidad        — país + operador 3PL (con opción "crear nuevo")
 *  2. Transportistas + factura — N transportistas (con creación inline)
 *                                + empresa Yodeyma (con creación inline)
 *                                + supervisora
 *  3. Notas + ID       — slug auto-generado, editable; notas internas
 *  4. Revisión         — vista previa de todo lo que se va a crear
 *
 * Restricción: solo el Operations Manager puede acceder. Para otros
 * usuarios la pantalla muestra un aviso y un enlace de vuelta a /cadenas.
 */
@Component({
  selector: 'app-cadena-nueva',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .steps { display:flex; gap:0; margin-bottom:18px; }
    .step { flex:1; padding:10px 14px; border-bottom:3px solid var(--color-border); font-size:12px; color:var(--color-muted-foreground); }
    .step.on { color:var(--color-foreground); border-bottom-color:var(--color-foreground); font-weight:600; }
    .step.done { color:var(--emerald-700); border-bottom-color:var(--emerald-500); }
    .step-num { display:inline-block; width:18px; height:18px; line-height:18px; text-align:center; border-radius:50%; background:var(--color-neutral-200); margin-right:6px; font-size:10px; font-weight:600; }
    .step.on .step-num { background:var(--color-foreground); color:white; }
    .step.done .step-num { background:var(--emerald-500); color:white; }
    .inline-create { background:var(--neutral-50); padding:12px 14px; border:1px dashed var(--color-border); border-radius:8px; margin-top:8px; }
    .carrier-chip { display:inline-flex; align-items:center; gap:4px; padding:3px 10px; background:var(--color-neutral-200); border-radius:14px; font-size:12px; }
    .carrier-chip button { background:transparent; border:none; cursor:pointer; padding:0; color:var(--color-muted-foreground); }
    .review-grid { display:grid; grid-template-columns: 160px 1fr; gap:8px 16px; font-size:13px; }
    .review-grid .lbl { color:var(--color-muted-foreground); }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: 'Nueva cadena' }
      ]"/>

      @if (!auth.isOperationsManager()) {
        <div class="card" style="padding:18px;">
          <p style="margin:0 0 8px;"><b>Acceso restringido.</b></p>
          <p class="muted" style="font-size:13px; margin:0 0 14px;">
            Solo {{ OPS_MANAGER }} puede crear cadenas nuevas. Tú estás conectada como
            <b>{{ auth.currentUser() }}</b>.
          </p>
          <a class="btn btn-outline btn-sm" routerLink="/cadenas">← Volver al listado</a>
        </div>
      } @else {
        <app-page-head
          eyebrow="Operaciones"
          title="Crear cadena logística"
          sub="País × Operador 3PL × Transportistas última milla × Empresa Yodeyma. El sistema genera el ID, pre-pobla los conceptos AT del país, y graba auditoría."/>

        <!-- Stepper -->
        <div class="steps">
          @for (s of stepsList; track s.id) {
            <div [class]="'step ' + (step() === s.id ? 'on' : step() > s.id ? 'done' : '')">
              <span class="step-num">{{ s.id }}</span>{{ s.label }}
            </div>
          }
        </div>

        <div class="card" style="padding:20px;">
          <!-- Paso 1: Identidad ─────────────────────────────────── -->
          @if (step() === 1) {
            <h3 style="margin:0 0 14px;">1 · Identidad</h3>

            <div style="margin-bottom:16px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">País *</label>
              <select class="input" [value]="form.country_iso() ?? ''"
                      (change)="form.country_iso.set($any($event.target).value || null)">
                <option value="">— elegir —</option>
                @for (c of countries(); track c.iso) {
                  <option [value]="c.iso">{{ c.name_es }} ({{ c.iso }}, {{ c.currency }})</option>
                }
              </select>
            </div>

            <div style="margin-bottom:8px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Operador 3PL *</label>
              <select class="input" [value]="form.operator_3pl_id() ?? ''"
                      (change)="form.operator_3pl_id.set($any($event.target).value === '' ? null : +$any($event.target).value)">
                <option value="">— elegir —</option>
                @for (op of operators(); track op.id) {
                  <option [value]="op.id">{{ op.name }} ({{ op.code }})</option>
                }
              </select>
              <button class="btn btn-ghost btn-sm" type="button" style="margin-top:6px;"
                      (click)="creatingOperator.set(!creatingOperator())">
                <span class="material-icons" style="font-size:14px">
                  {{ creatingOperator() ? 'close' : 'add' }}
                </span>
                {{ creatingOperator() ? 'Cancelar' : 'Crear operador 3PL nuevo' }}
              </button>
            </div>

            @if (creatingOperator()) {
              <div class="inline-create">
                <div style="font-size:12px; color:var(--color-muted-foreground); margin-bottom:8px;">
                  Crear operador 3PL inline. El código es interno (ej. <b>BOXNET</b>); el nombre es el que verás en pantallas.
                </div>
                <div class="row gap-2">
                  <input class="input input-sm" placeholder="Código (ej. BOXNET)" style="width:140px;"
                         [value]="newOperator.code()" (input)="newOperator.code.set($any($event.target).value.toUpperCase())"/>
                  <input class="input input-sm" placeholder="Nombre (ej. BoxNet Logistics)" style="flex:1.5;"
                         [value]="newOperator.name()" (input)="newOperator.name.set($any($event.target).value)"/>
                  <input class="input input-sm" placeholder="Razón social (opcional)" style="flex:1.5;"
                         [value]="newOperator.legal_name()" (input)="newOperator.legal_name.set($any($event.target).value)"/>
                  <button class="btn btn-primary btn-sm" type="button"
                          [disabled]="!newOperator.code() || !newOperator.name() || savingInline()"
                          (click)="createOperatorInline()">
                    @if (savingInline()) { Creando… } @else { Crear }
                  </button>
                </div>
                @if (inlineError(); as e) {
                  <div style="font-size:11px; color:var(--rose-700); margin-top:6px;">{{ e }}</div>
                }
              </div>
            }
          }

          <!-- Paso 2: Transportistas + factura ─────────────────── -->
          @if (step() === 2) {
            <h3 style="margin:0 0 14px;">2 · Transportistas y facturación</h3>

            <div style="margin-bottom:16px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">
                Transportistas última milla * (al menos uno)
              </label>
              <div class="row gap-2" style="flex-wrap:wrap; margin-top:6px;">
                @for (cid of form.last_mile_carrier_ids(); track cid) {
                  @let car = carriersById().get(cid);
                  <span class="carrier-chip">
                    {{ car?.name ?? '?' }}
                    <button type="button" (click)="removeCarrier(cid)"><span class="material-icons" style="font-size:14px">close</span></button>
                  </span>
                }
                @if (form.last_mile_carrier_ids().length === 0) {
                  <span class="muted" style="font-size:12px;">— ninguno aún —</span>
                }
              </div>
              <div class="row gap-2" style="margin-top:8px;">
                <select class="input input-sm" #addSel style="flex:1;">
                  <option value="">+ añadir transportista existente</option>
                  @for (car of availableCarriers(); track car.id) {
                    <option [value]="car.id">{{ car.name }} ({{ car.code }})</option>
                  }
                </select>
                <button class="btn btn-ghost btn-sm" type="button" (click)="addCarrier(+addSel.value); addSel.value=''">
                  Añadir
                </button>
                <button class="btn btn-ghost btn-sm" type="button" (click)="creatingCarrier.set(!creatingCarrier())">
                  <span class="material-icons" style="font-size:14px">{{ creatingCarrier() ? 'close' : 'add' }}</span>
                  Crear nuevo
                </button>
              </div>

              @if (creatingCarrier()) {
                <div class="inline-create">
                  <div class="row gap-2">
                    <input class="input input-sm" placeholder="Código" style="width:140px;"
                           [value]="newCarrier.code()" (input)="newCarrier.code.set($any($event.target).value.toUpperCase())"/>
                    <input class="input input-sm" placeholder="Nombre" style="flex:1;"
                           [value]="newCarrier.name()" (input)="newCarrier.name.set($any($event.target).value)"/>
                    <button class="btn btn-primary btn-sm" type="button"
                            [disabled]="!newCarrier.code() || !newCarrier.name() || savingInline()"
                            (click)="createCarrierInline()">
                      @if (savingInline()) { Creando… } @else { Crear y añadir }
                    </button>
                  </div>
                </div>
              }
            </div>

            <div style="margin-bottom:8px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Empresa Yodeyma que factura</label>
              <select class="input" [value]="form.yodeyma_entity_code() ?? ''"
                      (change)="form.yodeyma_entity_code.set($any($event.target).value || null)">
                <option value="">— sin asignar —</option>
                @for (e of entities(); track e.code) {
                  <option [value]="e.code">{{ e.code }} · {{ e.legal_name }}</option>
                }
              </select>
              <button class="btn btn-ghost btn-sm" type="button" style="margin-top:6px;"
                      (click)="creatingEntity.set(!creatingEntity())">
                <span class="material-icons" style="font-size:14px">{{ creatingEntity() ? 'close' : 'add' }}</span>
                {{ creatingEntity() ? 'Cancelar' : 'Crear empresa Yodeyma nueva' }}
              </button>
            </div>

            @if (creatingEntity()) {
              <div class="inline-create">
                <div class="row gap-2">
                  <input class="input input-sm" placeholder="Código (ej. YIT2)" style="width:120px;"
                         [value]="newEntity.code()" (input)="newEntity.code.set($any($event.target).value.toUpperCase())"/>
                  <input class="input input-sm" placeholder="Razón social" style="flex:2;"
                         [value]="newEntity.legal_name()" (input)="newEntity.legal_name.set($any($event.target).value)"/>
                  <input class="input input-sm" placeholder="VAT (opcional)" style="flex:1;"
                         [value]="newEntity.vat_number()" (input)="newEntity.vat_number.set($any($event.target).value)"/>
                  <button class="btn btn-primary btn-sm" type="button"
                          [disabled]="!newEntity.code() || !newEntity.legal_name() || savingInline()"
                          (click)="createEntityInline()">
                    @if (savingInline()) { Creando… } @else { Crear }
                  </button>
                </div>
              </div>
            }

            <div style="margin-top:14px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Supervisora</label>
              <select class="input" [value]="form.supervisor_id() ?? ''"
                      (change)="form.supervisor_id.set($any($event.target).value === '' ? null : +$any($event.target).value)">
                <option value="">— sin asignar —</option>
                @for (sup of supervisors(); track sup.id) {
                  <option [value]="sup.id">{{ sup.name }}</option>
                }
              </select>
            </div>

            @if (inlineError(); as e) {
              <div style="font-size:11px; color:var(--rose-700); margin-top:8px;">{{ e }}</div>
            }
          }

          <!-- Paso 3: Notas + ID ────────────────────────────────── -->
          @if (step() === 3) {
            <h3 style="margin:0 0 14px;">3 · Identificador y notas</h3>

            <div style="margin-bottom:16px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">ID de la cadena (slug)</label>
              <input class="input mono" [value]="suggestedSlug()" (input)="form.requested_id.set($any($event.target).value)"/>
              <div class="muted" style="font-size:11px; margin-top:4px;">
                Auto-generado del país + operador. Puedes editarlo si lo necesitas.
                Si el slug ya existe, el backend devolverá un error.
              </div>
            </div>

            <div>
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">Notas internas</label>
              <textarea class="input" rows="4"
                        [value]="form.notes() ?? ''"
                        (input)="form.notes.set($any($event.target).value)"
                        placeholder="Anotaciones internas: peculiaridades del contrato, contactos, históricos, etc."></textarea>
            </div>
          }

          <!-- Paso 4: Revisión ──────────────────────────────────── -->
          @if (step() === 4) {
            <h3 style="margin:0 0 14px;">4 · Revisión y creación</h3>

            <div class="review-grid">
              <span class="lbl">ID de la cadena</span>
              <span><b class="mono">{{ suggestedSlug() }}</b></span>

              <span class="lbl">País</span>
              <span>{{ selectedCountry()?.name_es }} ({{ form.country_iso() }})</span>

              <span class="lbl">Operador 3PL</span>
              <span>{{ selectedOperator()?.name }} <span class="muted">({{ selectedOperator()?.code }})</span></span>

              <span class="lbl">Transportistas</span>
              <span>{{ selectedCarrierNames() || '— ninguno —' }}</span>

              <span class="lbl">Empresa Yodeyma</span>
              <span>
                @if (selectedEntity(); as e) {
                  {{ e.code }} · {{ e.legal_name }}
                } @else { <span class="muted">— sin asignar —</span> }
              </span>

              <span class="lbl">Supervisora</span>
              <span>{{ selectedSupervisor()?.name ?? '—' }}</span>

              <span class="lbl">Notas</span>
              <span style="white-space:pre-wrap;">{{ form.notes() || '—' }}</span>
            </div>

            <div style="margin-top:18px; padding:12px 14px; background:var(--neutral-50); border-radius:8px; font-size:12px;">
              <b>Al confirmar, el sistema:</b>
              <ul style="margin:6px 0 0 18px; padding:0;">
                <li>Crea la cadena con el ID anterior.</li>
                <li>Pre-pobla los conceptos AT activos según la matriz del país (los podrás afinar después).</li>
                <li>Inicializa las 3 capas de integración (Label / Tracking / Facturación) en estado <i>pending</i>.</li>
                <li>Graba en el audit log que tú creaste esta cadena.</li>
              </ul>
            </div>

            @if (createError(); as e) {
              <div style="margin-top:12px; padding:10px 12px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:6px; font-size:12px;">
                <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
              </div>
            }
          }

          <!-- Footer / Navegación -->
          <div class="row" style="margin-top:24px; justify-content:space-between; align-items:center;">
            @if (step() > 1) {
              <button class="btn btn-outline btn-sm" type="button" (click)="prev()">← Anterior</button>
            } @else {
              <a class="btn btn-ghost btn-sm" routerLink="/cadenas">Cancelar</a>
            }
            <div class="row gap-2">
              @if (step() < 4) {
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="!canAdvance()"
                        (click)="next()">
                  Siguiente →
                </button>
              } @else {
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="creating()"
                        (click)="create()">
                  @if (creating()) { Creando… }
                  @else { <span class="material-icons" style="font-size:16px">check</span> Crear cadena }
                </button>
              }
            </div>
          </div>
        </div>
      }
    </section>
  `
})
export class CadenaNuevaComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly store = inject(ChainsStore);
  private readonly router = inject(Router);

  readonly OPS_MANAGER = OPERATIONS_MANAGER;

  // ── Lookup data ────────────────────────────────────────────────
  readonly countries = signal<Country[]>([]);
  readonly operators = signal<Operator3PL[]>([]);
  readonly carriers = signal<LastMileCarrier[]>([]);
  readonly entities = signal<YodeymaEntity[]>([]);
  readonly supervisors = signal<Supervisor[]>([]);

  readonly carriersById = computed(() => {
    const m = new Map<number, LastMileCarrier>();
    for (const c of this.carriers()) m.set(c.id!, c);
    return m;
  });

  readonly availableCarriers = computed(() => {
    const taken = new Set(this.form.last_mile_carrier_ids());
    return this.carriers().filter(c => !taken.has(c.id!));
  });

  // ── Wizard state ───────────────────────────────────────────────
  readonly step = signal<1 | 2 | 3 | 4>(1);
  readonly stepsList = [
    { id: 1, label: 'Identidad' },
    { id: 2, label: 'Transportistas y factura' },
    { id: 3, label: 'ID y notas' },
    { id: 4, label: 'Revisión' },
  ];

  readonly form = {
    country_iso: signal<string | null>(null),
    operator_3pl_id: signal<number | null>(null),
    last_mile_carrier_ids: signal<number[]>([]),
    yodeyma_entity_code: signal<string | null>(null),
    supervisor_id: signal<number | null>(null),
    notes: signal<string | null>(null),
    requested_id: signal<string | null>(null),
  };

  // ── Inline-create buffers ──────────────────────────────────────
  readonly creatingOperator = signal(false);
  readonly creatingCarrier  = signal(false);
  readonly creatingEntity   = signal(false);
  readonly savingInline     = signal(false);
  readonly inlineError      = signal<string | null>(null);

  readonly newOperator = {
    code: signal(''), name: signal(''), legal_name: signal(''),
  };
  readonly newCarrier = {
    code: signal(''), name: signal(''),
  };
  readonly newEntity = {
    code: signal(''), legal_name: signal(''), vat_number: signal(''),
  };

  // ── Create state ───────────────────────────────────────────────
  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);

  // ── Derived for review screen ──────────────────────────────────
  readonly selectedCountry = computed(() =>
    this.countries().find(c => c.iso === this.form.country_iso()) ?? null);
  readonly selectedOperator = computed(() =>
    this.operators().find(o => o.id === this.form.operator_3pl_id()) ?? null);
  readonly selectedEntity = computed(() =>
    this.entities().find(e => e.code === this.form.yodeyma_entity_code()) ?? null);
  readonly selectedSupervisor = computed(() =>
    this.supervisors().find(s => s.id === this.form.supervisor_id()) ?? null);
  readonly selectedCarrierNames = computed(() =>
    this.form.last_mile_carrier_ids()
      .map(id => this.carriersById().get(id)?.name)
      .filter(Boolean)
      .join(', '));

  /** Slug auto-generated from country + operator. Editable. */
  readonly suggestedSlug = computed(() => {
    const explicit = this.form.requested_id();
    if (explicit) return explicit;
    const iso = this.form.country_iso();
    const op  = this.selectedOperator();
    if (!iso || !op) return '';
    return `${iso.toLowerCase()}-${this.slugify(op.name)}`;
  });

  constructor() {
    if (!this.auth.isOperationsManager()) return;
    this.api.listCountries().subscribe(v => this.countries.set(v));
    this.api.listOperators().subscribe(v => this.operators.set(v));
    this.api.listLastMileCarriers().subscribe(v => this.carriers.set(v));
    this.api.listEntities().subscribe(v => this.entities.set(v));
    this.api.listSupervisors().subscribe(v => this.supervisors.set(v));
  }

  // ── Navigation ─────────────────────────────────────────────────
  canAdvance(): boolean {
    switch (this.step()) {
      case 1: return !!this.form.country_iso() && !!this.form.operator_3pl_id();
      case 2: return this.form.last_mile_carrier_ids().length > 0;
      case 3: return !!this.suggestedSlug();
      default: return true;
    }
  }
  next(): void {
    if (!this.canAdvance()) return;
    const s = this.step();
    if (s < 4) this.step.set((s + 1) as 1|2|3|4);
  }
  prev(): void {
    const s = this.step();
    if (s > 1) this.step.set((s - 1) as 1|2|3|4);
  }

  // ── Carrier chip manipulation ──────────────────────────────────
  addCarrier(id: number): void {
    if (!id) return;
    const cur = this.form.last_mile_carrier_ids();
    if (!cur.includes(id)) this.form.last_mile_carrier_ids.set([...cur, id]);
  }
  removeCarrier(id: number): void {
    this.form.last_mile_carrier_ids.set(this.form.last_mile_carrier_ids().filter(x => x !== id));
  }

  // ── Inline creates ─────────────────────────────────────────────
  createOperatorInline(): void {
    this.savingInline.set(true); this.inlineError.set(null);
    this.api.createOperator({
      actor: this.auth.currentUser(),
      code: this.newOperator.code(),
      name: this.newOperator.name(),
      legal_name: this.newOperator.legal_name() || null,
    }).subscribe({
      next: op => {
        this.savingInline.set(false);
        this.operators.update(arr => [...arr, op]);
        this.form.operator_3pl_id.set(op.id!);
        this.creatingOperator.set(false);
        this.newOperator.code.set(''); this.newOperator.name.set(''); this.newOperator.legal_name.set('');
      },
      error: e => { this.savingInline.set(false); this.inlineError.set(this.describeError(e)); },
    });
  }

  createCarrierInline(): void {
    this.savingInline.set(true); this.inlineError.set(null);
    this.api.createCarrier({
      actor: this.auth.currentUser(),
      code: this.newCarrier.code(),
      name: this.newCarrier.name(),
    }).subscribe({
      next: car => {
        this.savingInline.set(false);
        this.carriers.update(arr => [...arr, car]);
        this.addCarrier(car.id!);
        this.creatingCarrier.set(false);
        this.newCarrier.code.set(''); this.newCarrier.name.set('');
      },
      error: e => { this.savingInline.set(false); this.inlineError.set(this.describeError(e)); },
    });
  }

  createEntityInline(): void {
    this.savingInline.set(true); this.inlineError.set(null);
    this.api.createEntity({
      actor: this.auth.currentUser(),
      code: this.newEntity.code(),
      legal_name: this.newEntity.legal_name(),
      country_iso: this.form.country_iso(),
      vat_number: this.newEntity.vat_number() || null,
    }).subscribe({
      next: ye => {
        this.savingInline.set(false);
        this.entities.update(arr => [...arr, ye]);
        this.form.yodeyma_entity_code.set(ye.code);
        this.creatingEntity.set(false);
        this.newEntity.code.set(''); this.newEntity.legal_name.set(''); this.newEntity.vat_number.set('');
      },
      error: e => { this.savingInline.set(false); this.inlineError.set(this.describeError(e)); },
    });
  }

  // ── Final create ───────────────────────────────────────────────
  create(): void {
    this.creating.set(true); this.createError.set(null);
    this.api.createChain({
      actor: this.auth.currentUser(),
      country_iso: this.form.country_iso()!,
      operator_3pl_id: this.form.operator_3pl_id()!,
      last_mile_carrier_ids: this.form.last_mile_carrier_ids(),
      yodeyma_entity_code: this.form.yodeyma_entity_code(),
      supervisor_id: this.form.supervisor_id(),
      notes: this.form.notes(),
      requested_id: this.form.requested_id(),
    }).subscribe({
      next: result => {
        this.creating.set(false);
        // Empujar la nueva cadena al store global
        this.store.chains.update(arr => [...arr, result.chain]);
        this.router.navigateByUrl(`/cadenas/${result.chain.id}`);
      },
      error: e => { this.creating.set(false); this.createError.set(this.describeError(e)); },
    });
  }

  // ── Helpers ────────────────────────────────────────────────────
  private slugify(s: string): string {
    return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
