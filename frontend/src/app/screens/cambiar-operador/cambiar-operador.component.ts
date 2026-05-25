import {
  Component, ChangeDetectionStrategy, inject, signal, computed,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { AuthService, OPERATIONS_MANAGER } from '../../core/auth.service';
import {
  ChangeOperatorImpact, Operator3PL, LastMileCarrier,
} from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

/**
 * Wizard de 3 pasos para cambiar el operador 3PL de una cadena.
 *
 *   1. Diagnóstico — qué se archivará si se confirma
 *   2. Nuevo operador + transportistas
 *   3. Motivo + confirmación con checklist
 *
 * Restringido a Operations Manager (María Esteban).
 */
@Component({
  selector: 'app-cambiar-operador',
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
    .warn-banner { background:#fffbeb; border:1px solid var(--amber-300); padding:12px 14px; border-radius:8px; margin-bottom:12px; font-size:13px; }
    .archive-list { font-size:12px; margin:8px 0 0 16px; }
    .archive-list li { margin-bottom:4px; }
    .carrier-chip { display:inline-flex; align-items:center; gap:4px; padding:3px 10px; background:var(--color-neutral-200); border-radius:14px; font-size:12px; }
    .carrier-chip button { background:transparent; border:none; cursor:pointer; padding:0; color:var(--color-muted-foreground); }
    .checklist { background:var(--neutral-50); padding:14px 16px; border-radius:8px; margin-top:14px; }
    .checklist label { display:flex; align-items:flex-start; gap:8px; font-size:13px; cursor:pointer; }
    .checklist input[type="checkbox"] { margin-top:3px; }
  `],
  template: `
    @let cid = chainId();
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: cid, href: '/cadenas/' + cid },
        { label: 'Cambiar operador' }
      ]"/>

      @if (!auth.isOperationsManager()) {
        <div class="card" style="padding:18px;">
          <p style="margin:0 0 8px;"><b>Acceso restringido.</b></p>
          <p class="muted" style="font-size:13px;">
            Solo {{ OPS_MANAGER }} puede cambiar el operador de una cadena.
            Estás conectada como <b>{{ auth.currentUser() }}</b>.
          </p>
          <a class="btn btn-outline btn-sm" [routerLink]="['/cadenas', cid]">← Volver a la cadena</a>
        </div>
      } @else {
        <app-page-head
          eyebrow="Operación delicada"
          title="Cambiar operador 3PL"
          sub="Cambiar el operador archiva el widget activo, bloquea las plantillas de factura del operador anterior para esta cadena, y reemplaza los transportistas. Todo queda registrado en el histórico y el audit."/>

        <!-- Stepper -->
        <div class="steps">
          @for (s of stepsList; track s.id) {
            <div [class]="'step ' + (step() === s.id ? 'on' : step() > s.id ? 'done' : '')">
              <span class="step-num">{{ s.id }}</span>{{ s.label }}
            </div>
          }
        </div>

        <div class="card" style="padding:20px;">

          <!-- Paso 1: Diagnóstico ───────────────────────────────── -->
          @if (step() === 1) {
            <h3 style="margin:0 0 14px;">1 · Qué se archivará</h3>

            @if (impactLoading()) {
              <p class="muted">Cargando estado actual…</p>
            } @else {
              @let imp = impact();
              @if (imp) {
              <div class="warn-banner">
                <b>Cadena {{ imp.chain_id }}</b> usa actualmente
                <b>{{ imp.current_operator_name }}</b> con transportistas
                <b>{{ imp.current_carrier_names.join(', ') || '—' }}</b>.
                Al cambiar el operador, las siguientes cosas se archivan:
              </div>

              <ul class="archive-list">
                @if (imp.active_widget_version_label) {
                  <li>
                    El widget activo
                    <b>{{ imp.active_widget_version_label }}</b>
                    pasa a <i>archived</i>, con motivo <code>operator_changed</code>.
                    Las reconciliaciones históricas siguen apuntando a esta versión —
                    no se tocan. Pero <b>tendrás que generar uno nuevo</b> antes de reconciliar
                    facturas posteriores al cambio.
                  </li>
                } @else {
                  <li>No hay widget activo: nada que archivar en ese frente.</li>
                }
                @if (imp.templates_to_block.length > 0) {
                  <li>
                    Las siguientes <b>{{ imp.templates_to_block.length }} plantillas</b> de
                    factura aprendidas para el operador actual quedan bloqueadas
                    <i>solo para esta cadena</i> (siguen activas en otras cadenas del mismo operador):
                    <ul style="margin:4px 0 0 14px;">
                      @for (t of imp.templates_to_block; track t.id) {
                        <li>
                          <b>{{ t.name }}</b>
                          <span class="muted">— {{ t.file_format.toUpperCase() }}, usada {{ t.times_used }}x</span>
                        </li>
                      }
                    </ul>
                  </li>
                } @else {
                  <li>No hay plantillas aprendidas: nada que bloquear.</li>
                }
                <li>
                  Los <b>{{ imp.current_carrier_names.length }} transportistas última milla</b>
                  actuales se eliminan de la cadena y se reemplazan por los que elijas
                  en el siguiente paso. (Los transportistas en sí no se borran del
                  catálogo — solo dejan de estar enlazados a esta cadena.)
                </li>
                <li>
                  El registro vigente en <b>ChainOperatorHistory</b> se cierra con
                  <code>effective_to=hoy</code> y se crea uno nuevo. {{ imp.history_rows_to_close }}
                  registro(s) abierto(s) actualmente.
                </li>
              </ul>

              <p class="muted" style="font-size:12px; margin-top:14px;">
                Las reconciliaciones, facturas, y pedidos pasados de esta cadena no se borran.
                Quedan intactos enlazados al operador anterior a través de
                <code>ChainOperatorHistory</code> y los IDs históricos de cada registro.
              </p>
              }
            }
          }

          <!-- Paso 2: Nuevo operador y transportistas ─────────── -->
          @if (step() === 2) {
            <h3 style="margin:0 0 14px;">2 · Nuevo operador y transportistas</h3>

            <div style="margin-bottom:16px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">
                Nuevo operador 3PL *
              </label>
              <select class="input"
                      [value]="form.new_operator_id() ?? ''"
                      (change)="form.new_operator_id.set($any($event.target).value === '' ? null : +$any($event.target).value)">
                <option value="">— elegir —</option>
                @for (op of availableOperators(); track op.id) {
                  <option [value]="op.id">{{ op.name }} ({{ op.code }})</option>
                }
              </select>
              <div class="muted" style="font-size:11px; margin-top:4px;">
                Solo aparecen operadores distintos al actual. Si el que buscas no está,
                créalo primero desde la pantalla de nueva cadena.
              </div>
            </div>

            <div style="margin-bottom:8px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">
                Transportistas última milla * (al menos uno)
              </label>
              <div class="row gap-2" style="flex-wrap:wrap; margin:6px 0;">
                @for (cid of form.new_carrier_ids(); track cid) {
                  @let car = carriersById().get(cid);
                  <span class="carrier-chip">
                    {{ car?.name ?? '?' }}
                    <button type="button" (click)="removeCarrier(cid)">
                      <span class="material-icons" style="font-size:14px">close</span>
                    </button>
                  </span>
                }
                @if (form.new_carrier_ids().length === 0) {
                  <span class="muted" style="font-size:12px;">— ninguno aún —</span>
                }
              </div>
              <div class="row gap-2">
                <select class="input input-sm" #carSel style="flex:1;">
                  <option value="">+ añadir transportista</option>
                  @for (car of availableCarriers(); track car.id) {
                    <option [value]="car.id">{{ car.name }} ({{ car.code }})</option>
                  }
                </select>
                <button class="btn btn-ghost btn-sm" type="button"
                        (click)="addCarrier(+carSel.value); carSel.value=''">
                  Añadir
                </button>
              </div>
            </div>
          }

          <!-- Paso 3: Motivo + checklist ─────────────────────── -->
          @if (step() === 3) {
            <h3 style="margin:0 0 14px;">3 · Motivo y confirmación</h3>

            <div style="margin-bottom:14px;">
              <label style="font-size:11px; color:var(--color-muted-foreground); text-transform:uppercase;">
                Motivo del cambio * (mínimo 10 caracteres)
              </label>
              <textarea class="input" rows="3"
                        [value]="form.change_reason()"
                        (input)="form.change_reason.set($any($event.target).value)"
                        placeholder="Ej: 'Renegociación contractual marzo 2026; mejores tarifas en banda 1-5kg con NoLimit IT.'"></textarea>
              <div class="muted" style="font-size:11px; margin-top:4px;">
                Este texto queda en el histórico para que cualquiera pueda entender
                en el futuro por qué se cambió. {{ form.change_reason().length }}/10 caracteres mínimo.
              </div>
            </div>

            <div class="checklist">
              <label>
                <input type="checkbox" [checked]="confirmed()"
                       (change)="confirmed.set($any($event.target).checked)"/>
                <span>
                  <b>He leído lo que se archiva.</b>
                  Confirmo el cambio sabiendo que el widget activo pasa a
                  <i>archived</i>, las plantillas del operador antiguo dejan de
                  aplicarse a esta cadena, y los transportistas actuales se reemplazan.
                  Tendré que generar un widget nuevo para reconciliar facturas posteriores.
                </span>
              </label>
            </div>

            @if (errorMsg(); as e) {
              <div style="margin-top:12px; padding:10px 12px; background:var(--rose-50); border:1px solid var(--rose-300); border-radius:6px; font-size:12px;">
                <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
              </div>
            }
          }

          <!-- Navegación -->
          <div class="row" style="margin-top:24px; justify-content:space-between;">
            @if (step() > 1) {
              <button class="btn btn-outline btn-sm" type="button" (click)="prev()">← Anterior</button>
            } @else {
              <a class="btn btn-ghost btn-sm" [routerLink]="['/cadenas', cid]">Cancelar</a>
            }
            <div class="row gap-2">
              @if (step() < 3) {
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="!canAdvance()"
                        (click)="next()">
                  Siguiente →
                </button>
              } @else {
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="!canConfirm() || submitting()"
                        (click)="confirmChange()">
                  @if (submitting()) { Aplicando cambio… }
                  @else {
                    <span class="material-icons" style="font-size:16px">swap_horiz</span>
                    Confirmar cambio de operador
                  }
                </button>
              }
            </div>
          </div>
        </div>
      }
    </section>
  `
})
export class CambiarOperadorComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly OPS_MANAGER = OPERATIONS_MANAGER;

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly chainId = computed(() => this.params().get('id') ?? '');

  readonly step = signal<1 | 2 | 3>(1);
  readonly stepsList = [
    { id: 1, label: 'Diagnóstico' },
    { id: 2, label: 'Nuevo operador' },
    { id: 3, label: 'Motivo y confirmación' },
  ];

  // Diagnóstico
  readonly impact = signal<ChangeOperatorImpact | null>(null);
  readonly impactLoading = signal(true);

  // Form
  readonly operators = signal<Operator3PL[]>([]);
  readonly carriers = signal<LastMileCarrier[]>([]);
  readonly form = {
    new_operator_id: signal<number | null>(null),
    new_carrier_ids: signal<number[]>([]),
    change_reason: signal<string>(''),
  };
  readonly confirmed = signal(false);
  readonly submitting = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly carriersById = computed(() => {
    const m = new Map<number, LastMileCarrier>();
    for (const c of this.carriers()) m.set(c.id!, c);
    return m;
  });
  readonly availableOperators = computed(() => {
    const imp = this.impact();
    return imp ? this.operators().filter(o => o.id !== imp.current_operator_id) : this.operators();
  });
  readonly availableCarriers = computed(() => {
    const taken = new Set(this.form.new_carrier_ids());
    return this.carriers().filter(c => !taken.has(c.id!));
  });

  constructor() {
    if (!this.auth.isOperationsManager()) return;
    this.api.getChangeOperatorImpact(this.chainId()).subscribe({
      next: imp => { this.impact.set(imp); this.impactLoading.set(false); },
      error: e => { this.impactLoading.set(false); this.errorMsg.set(this.describeError(e)); },
    });
    this.api.listOperators().subscribe(v => this.operators.set(v));
    this.api.listLastMileCarriers().subscribe(v => this.carriers.set(v));
  }

  canAdvance(): boolean {
    switch (this.step()) {
      case 1: return !!this.impact();
      case 2: return !!this.form.new_operator_id() && this.form.new_carrier_ids().length > 0;
      default: return true;
    }
  }
  canConfirm(): boolean {
    return this.confirmed() && this.form.change_reason().trim().length >= 10;
  }
  next(): void { if (this.canAdvance() && this.step() < 3) this.step.set((this.step() + 1) as 1|2|3); }
  prev(): void { if (this.step() > 1) this.step.set((this.step() - 1) as 1|2|3); }

  addCarrier(id: number): void {
    if (!id) return;
    const cur = this.form.new_carrier_ids();
    if (!cur.includes(id)) this.form.new_carrier_ids.set([...cur, id]);
  }
  removeCarrier(id: number): void {
    this.form.new_carrier_ids.set(this.form.new_carrier_ids().filter(x => x !== id));
  }

  confirmChange(): void {
    if (!this.canConfirm()) return;
    this.submitting.set(true); this.errorMsg.set(null);
    this.api.changeOperator(this.chainId(), {
      actor: this.auth.currentUser(),
      new_operator_3pl_id: this.form.new_operator_id()!,
      new_last_mile_carrier_ids: this.form.new_carrier_ids(),
      change_reason: this.form.change_reason().trim(),
    }).subscribe({
      next: () => {
        this.submitting.set(false);
        // Redirige al detalle de la cadena con un flag para mostrar banner
        this.router.navigate(['/cadenas', this.chainId()], {
          queryParams: { operatorChanged: '1' },
        });
      },
      error: e => { this.submitting.set(false); this.errorMsg.set(this.describeError(e)); },
    });
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
