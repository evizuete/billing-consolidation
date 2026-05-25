import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { AuthService, OPERATIONS_MANAGER } from '../../core/auth.service';
import { SystemSettingsView, OperatorPeriodConfig } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

type TabId = 'sistema' | 'operadores';

/** Una lista corta de timezones IANA frecuentes para las cadenas que tenemos.
 *  El backend acepta cualquier IANA válido — si más adelante hace falta una
 *  zona que no está aquí, basta con añadirla. */
const COMMON_TIMEZONES = [
  'Europe/Madrid', 'Europe/Lisbon', 'Europe/Rome', 'Europe/Paris',
  'Europe/Berlin', 'Europe/Amsterdam', 'Europe/Brussels', 'Europe/London',
  'Europe/Bucharest', 'Europe/Athens', 'Europe/Warsaw', 'Europe/Prague',
  'Europe/Vienna', 'Europe/Sofia', 'Europe/Kiev', 'Europe/Moscow',
  'America/New_York', 'America/Chicago', 'America/Los_Angeles',
];

@Component({
  selector: 'app-configuracion',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .tabs { display:flex; gap:6px; padding:4px; background:var(--color-neutral-100); border-radius:8px; width:fit-content; margin: 10px 0 16px; }
    .tabs button { background:transparent; border:none; padding:7px 14px; font-size:13px; font-weight:500; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--color-muted-foreground); display:inline-flex; align-items:center; gap:6px; }
    .tabs button.on { background:#fff; color:var(--color-foreground); box-shadow: 0 1px 2px rgba(0,0,0,0.06); }

    .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 800px) { .form-grid { grid-template-columns: 1fr; } }
    .field { padding: 12px 14px; }
    .field label { display: block; font-size: 11px; text-transform: uppercase; color: var(--color-muted-foreground); margin-bottom: 4px; font-weight: 600; letter-spacing: 0.04em; }
    .field input, .field select { width: 100%; }
    .field .hint { font-size: 11px; color: var(--color-muted-foreground); margin-top: 6px; }

    td input.input-sm, td select.input-sm { padding:3px 6px; font-size:12px; height: 26px; }
    .row-actions { display: flex; gap: 4px; justify-content: flex-end; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Configuración' }]"/>
      <app-page-head
        eyebrow="Ajustes del sistema"
        title="Configuración"
        sub="Tolerancias, heurística de drift, modelo LLM y configuración por operador (timezone + día de inicio del ciclo de facturación)."/>

      <div class="tabs">
        <button [class.on]="tab() === 'sistema'" (click)="tab.set('sistema')">
          <span class="material-icons" style="font-size:16px">tune</span>
          Sistema
        </button>
        <button [class.on]="tab() === 'operadores'" (click)="tab.set('operadores')">
          <span class="material-icons" style="font-size:16px">local_shipping</span>
          Operadores
        </button>
      </div>

      @if (!auth.isOperationsManager()) {
        <div class="card" style="padding:14px; margin-bottom:12px; background:var(--neutral-50);">
          <span class="muted" style="font-size:12px;">
            Estás viendo la configuración en modo lectura. Para editar tienes que estar
            conectada como <b>{{ OPS_MANAGER }}</b>.
          </span>
        </div>
      }

      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; margin-bottom:12px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
          <button class="btn btn-ghost btn-sm" style="float:right;" (click)="errorMsg.set(null)">
            <span class="material-icons" style="font-size:14px">close</span>
          </button>
        </div>
      }

      <!-- ─── Tab Sistema ──────────────────────────────────────── -->
      @if (tab() === 'sistema') {
        @let s = settings();
        @if (s) {
          <div class="form-grid">
            <div class="card field">
              <label>Tolerancia absoluta (€)</label>
              <input class="input" type="number" step="0.01" min="0"
                     [value]="systemDraft()['tolerance_default_abs'] ?? s.tolerance_default_abs"
                     [disabled]="!auth.isOperationsManager() || savingSystem()"
                     (input)="setSysField('tolerance_default_abs', $any($event.target).value)"/>
              <div class="hint">
                Diferencia absoluta admitida entre lo que estima el widget y lo que dice la factura, por línea.
                Por defecto <b>0.50 €</b>. El widget puede sobrescribirla en sus <code>params.tolerance</code>.
              </div>
            </div>

            <div class="card field">
              <label>Tolerancia porcentual (%)</label>
              <input class="input" type="number" step="0.1" min="0"
                     [value]="systemDraft()['tolerance_default_pct'] ?? s.tolerance_default_pct"
                     [disabled]="!auth.isOperationsManager() || savingSystem()"
                     (input)="setSysField('tolerance_default_pct', $any($event.target).value)"/>
              <div class="hint">
                Diferencia porcentual admitida sobre el importe estimado. Una línea está en tolerancia si
                Δ &lt; abs <i>O</i> Δ% &lt; pct (cualquiera de las dos basta).
              </div>
            </div>

            <div class="card field">
              <label>Drift · ratio mínimo (0–1)</label>
              <input class="input" type="number" step="0.01" min="0" max="1"
                     [value]="systemDraft()['drift_min_ratio'] ?? s.drift_min_ratio"
                     [disabled]="!auth.isOperationsManager() || savingSystem()"
                     (input)="setSysField('drift_min_ratio', $any($event.target).value)"/>
              <div class="hint">
                Si en un período el ratio de líneas en tolerancia cae por debajo de este valor,
                se marca <b>drift_alert</b>. Por defecto <b>0.80</b> (80%).
              </div>
            </div>

            <div class="card field">
              <label>Drift · líneas mínimas para evaluar</label>
              <input class="input" type="number" step="1" min="1"
                     [value]="systemDraft()['drift_min_lines'] ?? s.drift_min_lines"
                     [disabled]="!auth.isOperationsManager() || savingSystem()"
                     (input)="setSysField('drift_min_lines', $any($event.target).value)"/>
              <div class="hint">
                Solo se evalúa drift si el período tiene al menos este nº de líneas procesadas.
                Por defecto <b>20</b> — evita falsas alarmas en muestras pequeñas.
              </div>
            </div>

            <div class="card field" style="grid-column: 1 / -1;">
              <label>Modelo LLM (Anthropic)</label>
              <select class="input"
                      [value]="systemDraft()['llm_model'] ?? s.llm_model"
                      [disabled]="!auth.isOperationsManager() || savingSystem()"
                      (change)="setSysField('llm_model', $any($event.target).value)">
                <option value="claude-opus-4-7">Claude Opus 4.7 (más capaz, más caro)</option>
                <option value="claude-opus-4-6">Claude Opus 4.6</option>
                <option value="claude-sonnet-4-6">Claude Sonnet 4.6 (recomendado)</option>
                <option value="claude-haiku-4-5">Claude Haiku 4.5 (rápido, simple)</option>
              </select>
              <div class="hint">
                Usado al generar widgets de transporte desde el contrato. Cambiar de modelo no afecta a
                widgets ya generados — solo a los siguientes.
                <br/>
                @if (s.llm_api_key_present) {
                  <span style="color:var(--emerald-700)">✓ ANTHROPIC_API_KEY configurada en el entorno.</span>
                } @else {
                  <span style="color:var(--rose-700)">⚠ ANTHROPIC_API_KEY no detectada en el entorno — la generación de widgets fallará.</span>
                }
              </div>
            </div>
          </div>

          @if (auth.isOperationsManager() && hasDraftChanges()) {
            <div class="row" style="margin-top: 18px; justify-content:flex-end; gap:8px;">
              <button class="btn btn-ghost btn-sm" (click)="cancelSysEdit()" [disabled]="savingSystem()">
                Descartar
              </button>
              <button class="btn btn-primary btn-sm" (click)="saveSettings()" [disabled]="savingSystem()">
                @if (savingSystem()) { Guardando… }
                @else { Guardar cambios }
              </button>
            </div>
          }
        }
      }

      <!-- ─── Tab Operadores ───────────────────────────────────── -->
      @if (tab() === 'operadores') {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:120px;">Code</th>
                <th>Operador</th>
                <th style="width:200px;">Timezone</th>
                <th style="width:160px;">Inicio de ciclo</th>
                <th style="width:260px;">Período</th>
                <th style="width:90px;"></th>
              </tr>
            </thead>
            <tbody>
              @for (op of operators(); track op.operator_3pl_id) {
                @let editing = editingOpId() === op.operator_3pl_id;
                <tr>
                  <td><span class="mono">{{ op.code }}</span></td>
                  <td><b style="font-size:13px;">{{ op.name }}</b></td>
                  <td>
                    @if (editing) {
                      <select class="input input-sm" [value]="opDraft()['timezone'] ?? op.timezone"
                              (change)="setOpField('timezone', $any($event.target).value)">
                        @for (tz of timezones; track tz) {
                          <option [value]="tz">{{ tz }}</option>
                        }
                      </select>
                    } @else {
                      <span class="mono" style="font-size:11px;">{{ op.timezone }}</span>
                    }
                  </td>
                  <td>
                    @if (editing) {
                      <input class="input input-sm" type="number" min="1" max="28"
                             [value]="opDraft()['fiscal_period_start_day'] ?? op.fiscal_period_start_day"
                             (input)="setOpField('fiscal_period_start_day', $any($event.target).value)"/>
                    } @else {
                      día <b>{{ op.fiscal_period_start_day }}</b>
                    }
                  </td>
                  <td><span class="muted" style="font-size:12px;">{{ op.period_label }}</span></td>
                  <td>
                    <div class="row-actions">
                      @if (editing) {
                        <button class="btn btn-primary btn-sm" type="button"
                                [disabled]="savingOpId() === op.operator_3pl_id"
                                (click)="saveOperator(op)">
                          <span class="material-icons" style="font-size:14px">check</span>
                        </button>
                        <button class="btn btn-ghost btn-sm" type="button" (click)="cancelOpEdit()">
                          <span class="material-icons" style="font-size:14px">close</span>
                        </button>
                      } @else if (auth.isOperationsManager()) {
                        <button class="btn btn-ghost btn-sm" (click)="startEditOp(op)">
                          <span class="material-icons" style="font-size:14px">edit</span>
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          @if (operators().length === 0) {
            <div style="padding:24px; text-align:center;">
              <span class="muted">Cargando…</span>
            </div>
          }
        </div>

        <p class="muted" style="font-size:11px; margin-top:12px;">
          La <b>timezone</b> se usa para interpretar fechas de envíos y facturas. El <b>día de inicio</b> indica
          en qué día del mes empieza el ciclo de facturación de cada operador (1 = mes natural, 15 = del 15 al 14
          del mes siguiente, etc). Estos valores afectan al cálculo de <code>period_yyyymm</code> al subir una factura
          y a qué envíos se incluyen al reconciliar. Limitado a días 1–28 para evitar problemas con febrero.
        </p>
      }
    </section>
  `
})
export class ConfiguracionComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly OPS_MANAGER = OPERATIONS_MANAGER;
  readonly timezones = COMMON_TIMEZONES;

  readonly tab = signal<TabId>('sistema');
  readonly errorMsg = signal<string | null>(null);

  // ── Settings sistema ─────────────────────────────────────────────
  readonly settings = signal<SystemSettingsView | null>(null);
  readonly systemDraft = signal<Record<string, string | number>>({});
  readonly savingSystem = signal(false);

  hasDraftChanges(): boolean {
    return Object.keys(this.systemDraft()).length > 0;
  }
  setSysField(field: string, value: string): void {
    this.systemDraft.update(d => ({ ...d, [field]: value }));
  }
  cancelSysEdit(): void {
    this.systemDraft.set({});
  }
  saveSettings(): void {
    const d = this.systemDraft();
    this.savingSystem.set(true);
    const body: Record<string, unknown> = { actor: this.auth.currentUser() };
    if (d['tolerance_default_abs'] !== undefined) body['tolerance_default_abs'] = Number(d['tolerance_default_abs']);
    if (d['tolerance_default_pct'] !== undefined) body['tolerance_default_pct'] = Number(d['tolerance_default_pct']);
    if (d['drift_min_ratio'] !== undefined) body['drift_min_ratio'] = Number(d['drift_min_ratio']);
    if (d['drift_min_lines'] !== undefined) body['drift_min_lines'] = Number(d['drift_min_lines']);
    if (d['llm_model'] !== undefined) body['llm_model'] = String(d['llm_model']);

    this.api.patchSystemSettings(body).subscribe({
      next: updated => {
        this.savingSystem.set(false);
        this.settings.set(updated);
        this.systemDraft.set({});
      },
      error: err => {
        this.savingSystem.set(false);
        this.errorMsg.set(this.describe(err));
      },
    });
  }

  // ── Operadores ────────────────────────────────────────────────────
  readonly operators = signal<OperatorPeriodConfig[]>([]);
  readonly editingOpId = signal<number | null>(null);
  readonly opDraft = signal<Record<string, string | number>>({});
  readonly savingOpId = signal<number | null>(null);

  startEditOp(op: OperatorPeriodConfig): void {
    this.editingOpId.set(op.operator_3pl_id);
    this.opDraft.set({});
  }
  setOpField(field: string, value: string): void {
    this.opDraft.update(d => ({ ...d, [field]: value }));
  }
  cancelOpEdit(): void {
    this.editingOpId.set(null);
    this.opDraft.set({});
  }
  saveOperator(op: OperatorPeriodConfig): void {
    const d = this.opDraft();
    if (Object.keys(d).length === 0) {
      this.cancelOpEdit();
      return;
    }
    this.savingOpId.set(op.operator_3pl_id);
    const body: Record<string, unknown> = { actor: this.auth.currentUser() };
    if (d['timezone'] !== undefined) body['timezone'] = String(d['timezone']);
    if (d['fiscal_period_start_day'] !== undefined) body['fiscal_period_start_day'] = Number(d['fiscal_period_start_day']);

    this.api.patchOperatorPeriod(op.operator_3pl_id, body).subscribe({
      next: updated => {
        this.savingOpId.set(null);
        this.editingOpId.set(null);
        this.opDraft.set({});
        // Refresh just this row
        this.operators.update(ops => ops.map(o => o.operator_3pl_id === updated.operator_3pl_id ? updated : o));
      },
      error: err => {
        this.savingOpId.set(null);
        this.errorMsg.set(this.describe(err));
      },
    });
  }

  constructor() {
    this.api.getSystemSettings().subscribe({
      next: v => this.settings.set(v),
      error: e => this.errorMsg.set(this.describe(e)),
    });
    this.api.listOperatorPeriods().subscribe({
      next: v => this.operators.set(v),
      error: e => this.errorMsg.set(this.describe(e)),
    });
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
