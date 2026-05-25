import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

interface MeResponse {
  actor: string;
  upn: string | null;
  oid: string | null;
  roles: string[];
  is_operations_manager: boolean;
  auth_mode: 'msal' | 'dev_bypass';
  azure_tenant_id: string | null;
  azure_client_id: string | null;
}

/** Preferencias UI persisted in localStorage. Simple, sin backend.
 *  - density: 'comfortable' | 'compact' — afecta cómo el resto de la app
 *    podría leer la preferencia (hoy solo se almacena, su uso vendrá en
 *    una iteración futura cuando refactoricemos las tablas globales).
 *  - dateFormat: 'es-ES' (default) | 'iso' — ya hoy se podría usar como
 *    locale al formatear fechas. */
type Density = 'comfortable' | 'compact';
type DateFormat = 'es-ES' | 'iso';

const PREF_STORAGE_KEY = 'yodeyma.uiPrefs';

interface UiPrefs {
  density: Density;
  dateFormat: DateFormat;
}

function loadPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(PREF_STORAGE_KEY);
    if (raw) return { ...defaultPrefs, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return defaultPrefs;
}

function savePrefs(p: UiPrefs): void {
  try { localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

const defaultPrefs: UiPrefs = { density: 'comfortable', dateFormat: 'es-ES' };

@Component({
  selector: 'app-perfil',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 800px) { .grid { grid-template-columns: 1fr; } }
    .card-section { padding: 16px; }
    .card-section h3 { margin: 0 0 12px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em; }
    .info-row { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; border-bottom: 1px dashed var(--color-border); }
    .info-row:last-child { border-bottom: none; }
    .info-row .label { color: var(--color-muted-foreground); }
    .info-row .value { font-family: var(--font-mono); }
    .role-list { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    .role-list .role { padding: 2px 8px; background: var(--color-neutral-100); border-radius: 10px; font-size: 11px; font-family: var(--font-mono); }
    .field { margin-bottom: 14px; }
    .field label { display: block; font-size: 11px; text-transform: uppercase; color: var(--color-muted-foreground); margin-bottom: 4px; font-weight: 600; letter-spacing: 0.04em; }
    .field .hint { font-size: 11px; color: var(--color-muted-foreground); margin-top: 4px; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Perfil' }]"/>
      <app-page-head
        eyebrow="Tu cuenta"
        title="Perfil"
        sub="Identidad, rol asignado y preferencias de interfaz."/>

      <div class="grid">
        <!-- ── Identidad ── -->
        <div class="card card-section">
          <h3>Identidad</h3>
          @if (loadingMe()) {
            <div class="muted">Cargando…</div>
          } @else {
            @let m = me();
            @let err = meError();
            @if (m) {
              <div class="info-row">
                <span class="label">Nombre</span>
                <span class="value"><b>{{ m.actor }}</b></span>
              </div>
              @if (m.upn) {
                <div class="info-row">
                  <span class="label">UPN</span>
                  <span class="value">{{ m.upn }}</span>
                </div>
              }
              @if (m.oid) {
                <div class="info-row">
                  <span class="label">Object ID</span>
                  <span class="value" style="font-size:11px;">{{ m.oid }}</span>
                </div>
              }
              <div class="info-row">
                <span class="label">Modo de autenticación</span>
                <span class="value">
                  @if (m.auth_mode === 'msal') {
                    <app-pill kind="ok">Microsoft Entra ID</app-pill>
                  } @else {
                    <app-pill kind="warn">Dev bypass</app-pill>
                  }
                </span>
              </div>
              <div class="info-row">
                <span class="label">Operations Manager</span>
                <span class="value">
                  @if (m.is_operations_manager) {
                    <app-pill kind="ok">Sí</app-pill>
                  } @else {
                    <app-pill kind="neutral">No</app-pill>
                  }
                </span>
              </div>
              @if (m.roles.length > 0) {
                <div style="margin-top:10px;">
                  <div class="muted" style="font-size:11px; text-transform: uppercase;">Roles asignados</div>
                  <div class="role-list">
                    @for (r of m.roles; track r) {
                      <span class="role">{{ r }}</span>
                    }
                  </div>
                </div>
              } @else {
                <div class="muted" style="font-size:11px; margin-top:10px;">Sin roles asignados.</div>
              }
              @if (m.auth_mode === 'msal') {
                <div style="margin-top:14px;">
                  <button class="btn btn-ghost btn-sm" (click)="auth.logout()">
                    <span class="material-icons" style="font-size:14px">logout</span>
                    Cerrar sesión
                  </button>
                </div>
              }
            } @else if (err) {
              <div style="color: var(--rose-700); font-size: 12px;">
                No se pudo cargar /me: {{ err }}
              </div>
            }
          }
        </div>

        <!-- ── Tenant / config ── -->
        <div class="card card-section">
          <h3>Configuración técnica</h3>
          @let m2 = me();
          @if (m2) {
            @if (m2.auth_mode === 'msal') {
              <div class="info-row">
                <span class="label">Tenant ID</span>
                <span class="value" style="font-size:10px;">{{ m2.azure_tenant_id }}</span>
              </div>
              <div class="info-row">
                <span class="label">Client ID</span>
                <span class="value" style="font-size:10px;">{{ m2.azure_client_id }}</span>
              </div>
              <div class="muted" style="font-size:11px; margin-top:8px;">
                Estos valores se leen de las variables de entorno del backend al arrancar
                (<code>AZURE_TENANT_ID</code> / <code>AZURE_CLIENT_ID</code>). Para cambiarlos
                hay que reiniciar el backend.
              </div>
            } @else {
              <p class="muted" style="font-size:13px;">
                La aplicación está en <b>modo desarrollo</b>. No hay tenant Azure configurado;
                el actor se identifica vía el selector en la cabecera (María Esteban o C. Romero).
              </p>
              <p class="muted" style="font-size:12px; margin-top:10px;">
                Para activar autenticación real con Microsoft Entra ID, rellena el bloque
                <code>AZURE_*</code> en <code>backend/.env</code> y reinicia.
              </p>
            }
          }
        </div>

        <!-- ── Preferencias UI ── -->
        <div class="card card-section" style="grid-column: 1 / -1;">
          <h3>Preferencias de interfaz</h3>
          <p class="muted" style="font-size:12px; margin: -6px 0 12px;">
            Estas preferencias se guardan en este navegador. No se sincronizan entre dispositivos.
          </p>

          <div class="field">
            <label>Densidad de las tablas</label>
            <select class="input" [value]="prefs().density"
                    (change)="setDensity($any($event.target).value)">
              <option value="comfortable">Cómoda (más espacio entre filas)</option>
              <option value="compact">Compacta (más filas a la vista)</option>
            </select>
            <div class="hint">
              Aplicable progresivamente — algunas tablas todavía no respetan esta
              preferencia. Vendrá en iteraciones futuras conforme se refactorizan.
            </div>
          </div>

          <div class="field">
            <label>Formato de fecha por defecto</label>
            <select class="input" [value]="prefs().dateFormat"
                    (change)="setDateFormat($any($event.target).value)">
              <option value="es-ES">Castellano (22 may 2026)</option>
              <option value="iso">ISO 8601 (2026-05-22)</option>
            </select>
            <div class="hint">
              Vista previa: <b>{{ datePreview() }}</b>
            </div>
          </div>
        </div>
      </div>
    </section>
  `
})
export class PerfilComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  readonly me = signal<MeResponse | null>(null);
  readonly loadingMe = signal(true);
  readonly meError = signal<string | null>(null);

  readonly prefs = signal<UiPrefs>(loadPrefs());

  readonly datePreview = computed(() => {
    const now = new Date();
    if (this.prefs().dateFormat === 'iso') {
      return now.toISOString().slice(0, 10);
    }
    return now.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  });

  setDensity(d: Density): void {
    const next = { ...this.prefs(), density: d };
    this.prefs.set(next); savePrefs(next);
  }
  setDateFormat(f: DateFormat): void {
    const next = { ...this.prefs(), dateFormat: f };
    this.prefs.set(next); savePrefs(next);
  }

  constructor() {
    this.fetchMe();
  }

  private fetchMe(): void {
    // En MSAL real, el interceptor añade el Bearer token automáticamente.
    // En dev bypass, /me devuelve la identidad de fallback que monta el backend.
    this.api.getMe().subscribe({
      next: data => {
        this.me.set(data as MeResponse);
        this.loadingMe.set(false);
      },
      error: e => {
        this.loadingMe.set(false);
        this.meError.set(this.describe(e));
      },
    });
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    return e?.message ?? 'Error desconocido';
  }
}
