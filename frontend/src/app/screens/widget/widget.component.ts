import {
  Component, ChangeDetectionStrategy, inject, signal, computed,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { ChainsStore } from '../../core/chains.store';
import {
  PriceResult, TestRunResult, TestsRunSummary, WidgetAuditEntry, WidgetDetail,
  WidgetSummary, WidgetTest, WidgetVersionRead,
} from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent, PillKind } from '../../shared/pill.component';
import { DropzoneComponent } from '../../shared/dropzone.component';

/** Quién está logueado (mock por ahora; al integrar SSO esto sale del usuario). */
const CURRENT_USER: string = 'C. Romero';
const OPERATIONS_MANAGER: string = 'María Esteban';

type Section = 'detail' | 'tests' | 'playground' | 'audit';

interface StatusMeta { kind: PillKind; label: string; }

const STATUS_META: Record<string, StatusMeta> = {
  candidate: { kind: 'warn',    label: 'Candidato' },
  shadow:    { kind: 'info',    label: 'Shadow' },
  active:    { kind: 'ok',      label: 'Activo' },
  archived:  { kind: 'neutral', label: 'Archivado' },
};

@Component({
  selector: 'app-widget-screen',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageHeadComponent, BreadcrumbComponent, PillComponent, DropzoneComponent,
    RouterLink,
  ],
  styles: [`
    .panel { background:#fff; border:1px solid var(--color-border); border-radius:var(--radius-lg); padding:14px; }
    .panel + .panel { margin-top:12px; }
    .panel-h { display:flex; align-items:center; justify-content:space-between; margin:-2px 0 10px; }
    .panel-h h3 { font-size:13px; font-weight:600; margin:0; }
    .three-col { display:grid; grid-template-columns: 1.4fr 1fr 1fr; gap:12px; align-items:start; }
    @media (max-width: 1100px) { .three-col { grid-template-columns: 1fr; } }
    .code-pre {
      font-family: ui-monospace, Menlo, monospace; font-size:11.5px; line-height:1.55;
      background:#0f172a; color:#e2e8f0; padding:10px 12px; border-radius:var(--radius-md);
      overflow:auto; max-height:520px; white-space:pre;
    }
    .params-tbl { width:100%; }
    .params-tbl td { padding:6px 0; vertical-align:top; }
    .params-tbl td.k { font-weight:500; font-size:12px; color:var(--color-foreground); width:40%; word-break:break-word; }
    .params-tbl td.v { padding-left:8px; }
    .params-tbl input { width:100%; padding:4px 6px; font-size:12px; font-family:ui-monospace,monospace;
                       border:1px solid var(--color-border); border-radius:4px; }
    .test-row { padding:10px 12px; border-bottom:1px solid var(--color-neutral-100); }
    .test-row:last-child { border-bottom:none; }
    .icon-dot { width:8px; height:8px; border-radius:50%; display:inline-block; }
    .secnav { display:flex; gap:4px; padding:4px; background:var(--color-neutral-100); border-radius:8px; margin: 8px 0 12px; width:fit-content; }
    .secnav button { background:transparent; border:none; padding:6px 12px; font-size:12px; font-weight:500; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--color-muted-foreground); }
    .secnav button.on { background:#fff; color:var(--color-foreground); box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
    .stripe { padding:10px 14px; border-radius:var(--radius-md); margin-bottom:12px; display:flex; align-items:center; gap:10px; font-size:13px; }
    .stripe-candidate { background:#fef3c7; border:1px solid #fcd34d; color:#92400e; }
    .stripe-shadow    { background:#dbeafe; border:1px solid #93c5fd; color:#1e40af; }
    .stripe-active    { background:#d1fae5; border:1px solid #6ee7b7; color:#065f46; }
    .stripe-archived  { background:var(--color-neutral-100); border:1px solid var(--color-border); color:var(--color-muted-foreground); }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: chainId(), href: '/cadenas/' + chainId() },
        { label: 'Widget' }
      ]"/>

      <app-page-head
        eyebrow="Motor de tarificación"
        title="Widget de cadena"
        [sub]="subtitle()">
        <a class="btn btn-outline btn-sm" [routerLink]="['/cadenas', chainId()]">
          <span class="material-icons" style="font-size:16px">arrow_back</span> Volver a cadena
        </a>
      </app-page-head>

      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; border-color:var(--rose-300); background:var(--rose-50); margin-bottom:12px;">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
        </div>
      }

      <!-- Estado actual del widget de esta cadena -->
      @let summary = widgetSummary();
      @if (summary) {
        <div class="panel">
          <div class="row" style="justify-content:space-between; flex-wrap:wrap;">
            <div>
              <div style="font-size:12px; color:var(--color-muted-foreground); text-transform:uppercase; letter-spacing:.05em;">Versión activa</div>
              <div style="margin-top:4px; display:flex; align-items:center; gap:8px;">
                @if (summary.active_version; as v) {
                  <app-pill kind="ok">Activo</app-pill>
                  <b>{{ v.version_label }}</b>
                  <span class="muted" style="font-size:12px;">desde {{ v.effective_from }} — por {{ v.published_by }}</span>
                  <button class="btn btn-ghost btn-sm" type="button" (click)="loadVersion(v.id)">Abrir</button>
                } @else {
                  <span class="muted">— sin versión activa todavía —</span>
                }
              </div>
            </div>
            <div>
              <div style="font-size:12px; color:var(--color-muted-foreground); text-transform:uppercase; letter-spacing:.05em;">En shadow</div>
              <div style="margin-top:4px;">
                @if (summary.shadow_version; as v) {
                  <app-pill kind="info">Shadow</app-pill>
                  <b style="margin-left:8px;">{{ v.version_label }}</b>
                  <button class="btn btn-ghost btn-sm" type="button" (click)="loadVersion(v.id)">Abrir</button>
                } @else {
                  <span class="muted">— sin shadow —</span>
                }
              </div>
            </div>
            <div>
              <div style="font-size:12px; color:var(--color-muted-foreground); text-transform:uppercase; letter-spacing:.05em;">Candidatos</div>
              <div style="margin-top:4px;">
                @if (summary.candidate_versions.length > 0) {
                  @for (v of summary.candidate_versions; track v.id) {
                    <button class="btn btn-ghost btn-sm" type="button" (click)="loadVersion(v.id)">
                      <app-pill kind="warn">candidato</app-pill> {{ v.version_label }}
                    </button>
                  }
                } @else {
                  <span class="muted">— ninguno —</span>
                }
              </div>
            </div>
          </div>
        </div>
      }

      <!-- Generar nuevo candidato -->
      <div class="panel">
        <div class="panel-h">
          <h3>Generar nuevo candidato a partir de contrato + tarifas</h3>
          <span class="muted" style="font-size:11px;">LLM: Claude (Anthropic API)</span>
        </div>
        <div class="row gap-3" style="align-items:stretch;">
          <div style="flex:1;">
            <div style="font-size:11px; color:var(--color-muted-foreground); margin-bottom:4px;">Contrato (PDF)</div>
            <app-dropzone [filename]="contractFile()?.name ?? null"
                          hint="Subir contrato del operador"
                          (upload)="pickFile('contract')"
                          (replace)="pickFile('contract')"/>
          </div>
          <div style="flex:1;">
            <div style="font-size:11px; color:var(--color-muted-foreground); margin-bottom:4px;">Tabla de tarifas (Excel)</div>
            <app-dropzone [filename]="tariffFile()?.name ?? null"
                          hint="Subir Excel de tarifas (opcional)"
                          (upload)="pickFile('tariff')"
                          (replace)="pickFile('tariff')"/>
          </div>
        </div>
        <textarea [value]="extraHints()" (input)="extraHints.set($any($event.target).value)"
                  placeholder="Pistas adicionales para el LLM (opcional): convenciones de zona, casos límite, columnas a ignorar…"
                  style="margin-top:10px; width:100%; min-height:60px; padding:8px; font-family:inherit; font-size:12.5px; border:1px solid var(--color-border); border-radius:var(--radius-md); resize:vertical;"></textarea>
        <div class="row" style="margin-top:10px; justify-content:flex-end;">
          <button class="btn btn-primary btn-sm" type="button"
                  [disabled]="!contractFile() || generating()"
                  (click)="generate()">
            @if (generating()) {
              <span class="material-icons" style="font-size:16px; animation:spin 1s linear infinite">refresh</span>
              Generando candidato…
            } @else {
              <span class="material-icons" style="font-size:16px">auto_awesome</span>
              Generar candidato con LLM
            }
          </button>
        </div>
      </div>

      <!-- Vista detallada de la versión seleccionada -->
      @let det = detail();
      @if (det) {
        @let st = det.version.status;
        <div [class]="'stripe stripe-' + st">
          <span class="material-icons">{{ statusIcon(st) }}</span>
          <b>{{ statusMeta(st).label }}</b>
          <span>· versión {{ det.version.version_label }}</span>
          @if (det.version.contract_filename) {
            <span class="muted" style="font-size:12px;">· {{ det.version.contract_filename }}</span>
          }
          <span style="flex:1"></span>
          <!-- transiciones -->
          @if (st === 'candidate') {
            <button class="btn btn-default btn-sm" type="button" (click)="publishShadow(det.version.id)">
              <span class="material-icons" style="font-size:16px">visibility</span>
              Publicar en shadow
            </button>
          }
          @if (st === 'shadow') {
            <button class="btn btn-primary btn-sm" type="button"
                    (click)="promote(det.version.id)"
                    [title]="canPromote() ? 'Promover a activo' : 'Solo ' + OM + ' puede promover'">
              <span class="material-icons" style="font-size:16px">verified</span>
              Promover a activo
            </button>
          }
        </div>

        <!-- Sub-navegación: detail / tests / playground / audit -->
        <div class="secnav">
          <button [class.on]="section() === 'detail'"    (click)="section.set('detail')">Script &amp; params</button>
          <button [class.on]="section() === 'tests'"     (click)="section.set('tests')">Tests ({{ tests().length }})</button>
          <button [class.on]="section() === 'playground'" (click)="section.set('playground')">Playground</button>
          <button [class.on]="section() === 'audit'"      (click)="section.set('audit')">Historial</button>
        </div>

        @switch (section()) {

          @case ('detail') {
            <div class="three-col">
              <div class="panel">
                <div class="panel-h">
                  <h3>Script Python (read-only)</h3>
                  <span class="muted" style="font-size:11px;">{{ det.script.length }} chars</span>
                </div>
                <pre class="code-pre">{{ det.script }}</pre>
              </div>
              <div class="panel">
                <div class="panel-h">
                  <h3>Parámetros (editables)</h3>
                  <button class="btn btn-outline btn-sm" type="button"
                          [disabled]="!paramsDirty() || saving()"
                          (click)="saveParams()">
                    @if (saving()) { Guardando… } @else { Guardar }
                  </button>
                </div>
                <table class="params-tbl">
                  @for (entry of paramsEntries(); track entry.key) {
                    <tr>
                      <td class="k">{{ entry.key }}</td>
                      <td class="v">
                        @if (entry.scalar) {
                          <input [value]="entry.display"
                                 (input)="setScalarParam(entry.key, $any($event.target).value)"/>
                        } @else {
                          <pre style="font-size:11px; margin:0; max-height:120px; overflow:auto; white-space:pre-wrap; color:var(--color-muted-foreground);">{{ entry.display }}</pre>
                        }
                      </td>
                    </tr>
                  }
                </table>
              </div>
              <div class="panel">
                <div class="panel-h">
                  <h3>AT detectados</h3>
                </div>
                @if (det.version.detected_at_codes; as codes) {
                  <div style="display:flex; flex-wrap:wrap; gap:4px;">
                    @for (c of codes; track c) {
                      <span class="pill pill-info" style="font-size:11px;">{{ c }}</span>
                    }
                  </div>
                } @else {
                  <span class="muted">—</span>
                }
                <div style="margin-top:12px; font-size:12px; color:var(--color-muted-foreground);">
                  Generado por <b>{{ det.version.llm_model ?? '—' }}</b>
                  el {{ shortDate(det.version.created_at) }}
                  por {{ det.version.created_by ?? '—' }}.
                </div>
              </div>
            </div>
          }

          @case ('tests') {
            <div class="panel">
              <div class="panel-h">
                <h3>Banco de tests</h3>
                <button class="btn btn-primary btn-sm" type="button"
                        [disabled]="runningTests() || tests().length === 0"
                        (click)="runAllTests()">
                  @if (runningTests()) { Ejecutando… } @else { Ejecutar todos }
                </button>
              </div>
              @if (tests().length === 0) {
                <p class="muted">No hay tests todavía. Los sintéticos los aporta el LLM cuando detecta ejemplos en el contrato.</p>
              } @else {
                @if (lastTestRun(); as run) {
                  <div style="margin-bottom:10px; font-size:13px;">
                    Última ejecución: <b>{{ run.passed }}</b> de <b>{{ run.total }}</b> tests pasados.
                  </div>
                }
                @for (t of tests(); track t.id) {
                  @let last = resultFor(t.id);
                  <div class="test-row">
                    <div class="row" style="justify-content:space-between;">
                      <div>
                        <span class="icon-dot" [style.background]="last ? (last.passed ? 'var(--emerald-500)' : 'var(--rose-500)') : 'var(--color-neutral-300)'"></span>
                        <b style="margin-left:8px;">{{ t.name }}</b>
                        <span class="pill" [class]="'pill pill-' + (t.kind === 'synthetic' ? 'info' : t.kind === 'real' ? 'ok' : 'neutral')" style="margin-left:8px; font-size:10px;">{{ t.kind }}</span>
                      </div>
                      <div class="muted" style="font-size:12px;">esperado: <b>{{ t.expected_total.toFixed(2) }}</b></div>
                    </div>
                    <div class="muted" style="font-size:11px; margin-top:4px; font-family:ui-monospace,monospace;">
                      {{ stringify(t.input_line) }}
                    </div>
                    @if (last) {
                      @if (last.passed) {
                        <div style="font-size:12px; margin-top:4px; color:var(--emerald-700);">
                          ✓ resultado {{ last.actual_total }} (Δ {{ last.delta_abs?.toFixed(2) }})
                        </div>
                      } @else if (last.error_message) {
                        <div style="font-size:12px; margin-top:4px; color:var(--rose-700);">
                          ✗ {{ last.error_message }}
                        </div>
                      } @else {
                        <div style="font-size:12px; margin-top:4px; color:var(--rose-700);">
                          ✗ obtenido {{ last.actual_total }} — Δ abs {{ last.delta_abs?.toFixed(2) }}, Δ pct {{ last.delta_pct?.toFixed(2) }}%
                        </div>
                      }
                    }
                  </div>
                }
              }
            </div>
          }

          @case ('playground') {
            <div class="three-col">
              <div class="panel" style="grid-column: span 2;">
                <div class="panel-h"><h3>Línea de prueba</h3></div>
                <textarea [value]="playgroundInput()"
                          (input)="playgroundInput.set($any($event.target).value)"
                          style="width:100%; min-height:120px; font-family:ui-monospace,monospace; font-size:12px; padding:8px; border:1px solid var(--color-border); border-radius:var(--radius-md);"></textarea>
                <div class="row" style="margin-top:8px; justify-content:flex-end;">
                  <button class="btn btn-primary btn-sm" type="button" (click)="runPlayground()">Calcular</button>
                </div>
              </div>
              <div class="panel">
                <div class="panel-h"><h3>Resultado</h3></div>
                @let pe = playgroundError();
                @let pr = playgroundResult();
                @if (pe) {
                  <div style="color:var(--rose-700); font-size:12.5px;">{{ pe }}</div>
                } @else if (pr) {
                  <div style="font-size:22px; font-weight:600;">{{ pr.total.toFixed(2) }} {{ pr.currency }}</div>
                  <div class="muted" style="font-size:11px; margin-top:2px;">desglose por concepto AT</div>
                  <table style="width:100%; margin-top:8px; font-size:12px;">
                    @for (b of pr.breakdown; track $index) {
                      <tr><td><span class="mono">{{ b.code }}</span> {{ b.concept }}</td>
                          <td class="tbl-num mono">{{ b.amount.toFixed(2) }}</td></tr>
                    }
                  </table>
                  @if (pr.warnings.length > 0) {
                    <div style="margin-top:8px;">
                      @for (w of pr.warnings; track $index) {
                        <div style="font-size:11px; color:var(--amber-700);">⚠ {{ w }}</div>
                      }
                    </div>
                  }
                } @else {
                  <span class="muted" style="font-size:12.5px;">Edita el JSON de la izquierda y haz clic en Calcular.</span>
                }
              </div>
            </div>
          }

          @case ('audit') {
            <div class="panel" style="padding:0;">
              <table class="tbl">
                <thead><tr><th>Fecha</th><th>Acción</th><th>Actor</th><th>Versión</th><th>Detalles</th></tr></thead>
                <tbody>
                  @for (entry of audit(); track entry.id) {
                    <tr>
                      <td class="mono" style="font-size:11px;">{{ shortDateTime(entry.at) }}</td>
                      <td><b>{{ entry.action }}</b></td>
                      <td>{{ entry.actor ?? '—' }}</td>
                      <td>{{ entry.version_id ?? '—' }}</td>
                      <td style="font-size:11px;"><pre style="margin:0; white-space:pre-wrap;">{{ stringify(entry.details) }}</pre></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      }
    </section>
  `
})
export class WidgetScreenComponent {
  protected readonly OM = OPERATIONS_MANAGER;
  protected readonly chainsStore = inject(ChainsStore);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly chainId = computed(() => this.params().get('id') ?? '');

  readonly section = signal<Section>('detail');

  // Files
  readonly contractFile = signal<File | null>(null);
  readonly tariffFile = signal<File | null>(null);
  readonly extraHints = signal('');

  readonly generating = signal(false);
  readonly saving = signal(false);
  readonly runningTests = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly widgetSummary = signal<WidgetSummary | null>(null);
  readonly detail = signal<WidgetDetail | null>(null);
  readonly tests = signal<WidgetTest[]>([]);
  readonly lastTestRun = signal<TestsRunSummary | null>(null);
  readonly audit = signal<WidgetAuditEntry[]>([]);

  readonly playgroundInput = signal(JSON.stringify({
    weight_kg: 2.4, zone: 'IT-Norte', cp: '20121', service: 'Standard',
  }, null, 2));
  readonly playgroundResult = signal<PriceResult | null>(null);
  readonly playgroundError = signal<string | null>(null);

  // Local edits to params — held separately so we can detect dirty
  readonly paramsLocal = signal<Record<string, unknown>>({});
  readonly paramsDirty = signal(false);

  constructor() {
    this.chainsStore.ensureLoaded();
    this.reloadSummary();
  }

  readonly subtitle = computed(() => {
    const c = this.chainsStore.chainById().get(this.chainId());
    if (!c) return '';
    return `${c.country_name} · ${c.operator_3pl_name} · ${c.currency}`;
  });

  // ── helpers expuestos en plantilla ────────────────────────────
  statusMeta(s: string): StatusMeta { return STATUS_META[s] ?? STATUS_META['archived']; }
  statusIcon(s: string): string {
    return s === 'active' ? 'verified' : s === 'shadow' ? 'visibility' : s === 'candidate' ? 'science' : 'inventory_2';
  }
  canPromote(): boolean { return CURRENT_USER === OPERATIONS_MANAGER; }
  stringify(o: unknown): string { return JSON.stringify(o ?? null, null, 2); }
  shortDate(s: string | null): string { return (s ?? '').slice(0, 10); }
  shortDateTime(s: string | null): string { return (s ?? '').slice(0, 19); }

  readonly paramsEntries = computed(() => {
    const params = this.paramsLocal();
    return Object.keys(params).map(k => {
      const v = params[k];
      const scalar = typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean';
      return {
        key: k, scalar,
        display: scalar ? String(v) : JSON.stringify(v, null, 2),
      };
    });
  });

  setScalarParam(key: string, raw: string): void {
    const next = { ...this.paramsLocal() };
    const current = next[key];
    let parsed: unknown = raw;
    if (typeof current === 'number') {
      const n = Number(raw.replace(',', '.'));
      parsed = Number.isFinite(n) ? n : current;
    } else if (typeof current === 'boolean') {
      parsed = raw === 'true';
    }
    next[key] = parsed;
    this.paramsLocal.set(next);
    this.paramsDirty.set(true);
  }

  // ── data loaders ──────────────────────────────────────────────
  reloadSummary(): void {
    this.api.listWidgets(this.chainId()).subscribe({
      next: (list) => {
        const transp = list.find(w => w.kind === 'transport') ?? null;
        this.widgetSummary.set(transp);
        // Auto-load active else shadow else first candidate
        if (transp && !this.detail()) {
          const v = transp.active_version ?? transp.shadow_version ?? transp.candidate_versions[0];
          if (v) this.loadVersion(v.id);
        }
      },
      error: (err) => this.errorMsg.set(this.describeError(err)),
    });
  }

  loadVersion(versionId: number): void {
    this.errorMsg.set(null);
    this.api.getWidgetVersion(versionId).subscribe({
      next: d => {
        this.detail.set(d);
        this.paramsLocal.set({ ...(d.params as Record<string, unknown>) });
        this.paramsDirty.set(false);
        this.loadTests(d.version.widget_id);
        this.loadAudit(d.version.widget_id);
      },
      error: err => this.errorMsg.set(this.describeError(err)),
    });
  }

  loadTests(widgetId: number): void {
    this.api.listTests(widgetId).subscribe(t => this.tests.set(t));
  }
  loadAudit(widgetId: number): void {
    this.api.auditLog(widgetId).subscribe(a => this.audit.set(a));
  }

  // ── file picking (real `input[type=file]` because Dropzone is decorative) ─
  pickFile(kind: 'contract' | 'tariff'): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kind === 'contract' ? '.pdf' : '.xlsx,.xls,.csv';
    input.onchange = () => {
      const f = input.files?.[0] ?? null;
      if (kind === 'contract') this.contractFile.set(f);
      else this.tariffFile.set(f);
    };
    input.click();
  }

  // ── actions ───────────────────────────────────────────────────
  generate(): void {
    if (!this.contractFile()) return;
    this.generating.set(true);
    this.errorMsg.set(null);
    this.api.generateWidget(
      this.chainId(), 'transport',
      this.contractFile(), this.tariffFile(),
      this.extraHints(), CURRENT_USER,
    ).subscribe({
      next: (v) => {
        this.generating.set(false);
        this.contractFile.set(null);
        this.tariffFile.set(null);
        this.reloadSummary();
        this.loadVersion(v.id);
      },
      error: (err) => {
        this.generating.set(false);
        this.errorMsg.set(this.describeError(err));
      }
    });
  }

  saveParams(): void {
    const d = this.detail();
    if (!d) return;
    this.saving.set(true);
    this.api.updateParams(d.version.id, this.paramsLocal(), CURRENT_USER).subscribe({
      next: () => { this.saving.set(false); this.paramsDirty.set(false); this.loadVersion(d.version.id); },
      error: (err) => { this.saving.set(false); this.errorMsg.set(this.describeError(err)); },
    });
  }

  runAllTests(): void {
    const d = this.detail(); if (!d) return;
    this.runningTests.set(true);
    this.api.runTests(d.version.id).subscribe({
      next: r => { this.runningTests.set(false); this.lastTestRun.set(r); },
      error: err => { this.runningTests.set(false); this.errorMsg.set(this.describeError(err)); },
    });
  }

  resultFor(testId: number): TestRunResult | null {
    return this.lastTestRun()?.results.find(r => r.test_id === testId) ?? null;
  }

  runPlayground(): void {
    const d = this.detail(); if (!d) return;
    let line: Record<string, unknown>;
    try { line = JSON.parse(this.playgroundInput()); }
    catch (e) {
      this.playgroundError.set(`JSON inválido: ${(e as Error).message}`);
      this.playgroundResult.set(null);
      return;
    }
    this.api.pricePlayground(d.version.id, line).subscribe({
      next: r => { this.playgroundError.set(null); this.playgroundResult.set(r); },
      error: err => { this.playgroundResult.set(null); this.playgroundError.set(this.describeError(err)); },
    });
  }

  publishShadow(versionId: number): void {
    this.api.publishShadow(versionId, CURRENT_USER).subscribe({
      next: () => { this.reloadSummary(); this.loadVersion(versionId); },
      error: err => this.errorMsg.set(this.describeError(err)),
    });
  }

  promote(versionId: number): void {
    const actor = this.canPromote() ? CURRENT_USER : OPERATIONS_MANAGER;
    this.api.promoteActive(versionId, actor).subscribe({
      next: () => { this.reloadSummary(); this.loadVersion(versionId); },
      error: err => this.errorMsg.set(this.describeError(err)),
    });
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible en http://127.0.0.1:8000';
    return e?.message ?? 'Error desconocido';
  }
}
