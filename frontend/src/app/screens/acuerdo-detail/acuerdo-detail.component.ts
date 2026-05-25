import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AgreementDetail, AgreementDocumentRead, AgreementPatch } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent } from '../../shared/pill.component';

/**
 * Detalle de un acuerdo: metadata editable + lista de documentos.
 *
 * Pieza 2 de B.3. Mantiene el contrato simple:
 *  - Bloque "metadata" con campos editables (name, validez, priority, mode, AT codes).
 *  - Bloque "documentos" con la lista actual + botón de subir + borrar.
 *  - Bloque "versión activa" con info breve y link a la pantalla legacy
 *    `/cadenas/:id/widget` para editar el script (el wizard inteligente vendrá
 *    en sesión dedicada).
 *
 * Los AT codes se editan como string CSV (separados por coma) para no inflar
 * la UI con un multi-select. Es suficiente para B.3 mini.
 */
@Component({
  selector: 'app-acuerdo-detail',
  standalone: true,
  imports: [RouterLink, DatePipe, DecimalPipe, PageHeadComponent, BreadcrumbComponent, PillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }

    .card-section { padding: 16px; }
    .card-section h3 { margin: 0 0 12px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em; }

    .field { margin-bottom: 12px; }
    .field label { display: block; font-size: 11px; text-transform: uppercase; color: var(--color-muted-foreground); margin-bottom: 4px; font-weight: 600; letter-spacing: 0.04em; }
    .field .hint { font-size: 11px; color: var(--color-muted-foreground); margin-top: 4px; }
    .field-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

    .docs-list { padding: 0; }
    .docs-list .row { display: grid; grid-template-columns: 28px 1fr 100px 90px 40px; gap: 10px; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--color-border); font-size: 12px; }
    .docs-list .row:last-child { border-bottom: none; }
    .docs-list .row .filename { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
    .docs-list .row .meta     { font-size: 10px; color: var(--color-muted-foreground); }
    .docs-list .empty { padding: 30px; text-align: center; color: var(--color-muted-foreground); }

    .upload-card { padding: 14px; background: var(--color-neutral-50); border: 1px dashed var(--color-border); border-radius: 8px; }
    .upload-card .field-grid { grid-template-columns: 2fr 1fr; }
  `],
  template: `
    <section class="page">
      @let d = detail();
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: d?.agreement?.chain_id || '', href: '/cadenas/' + (d?.agreement?.chain_id || '') },
        { label: 'Acuerdos', href: '/cadenas/' + (d?.agreement?.chain_id || '') + '/acuerdos' },
        { label: d?.agreement?.name || ('#' + (d?.agreement?.id || '')) }
      ]"/>

      @if (loading()) {
        <div class="card" style="padding: 30px; text-align: center;">
          <span class="muted">Cargando…</span>
        </div>
      } @else {
        @let err = errorMsg();
        @if (err) {
          <div class="card" style="padding: 14px; color: #be123c; background: #ffe4e6;">
            <b>Error:</b> {{ err }}
          </div>
        } @else if (d) {
        <app-page-head
          [eyebrow]="'Cadena ' + d.agreement.chain_id"
          [title]="d.agreement.name || ('Acuerdo #' + d.agreement.id)"
          [sub]="'Acuerdo contractual. Tipo: ' + d.agreement.kind"/>

        @let saved = saveOk();
        @if (saved) {
          <div class="card" style="padding: 10px 14px; background: #d1fae5; color: #065f46; margin-bottom: 12px;">
            ✓ Cambios guardados.
          </div>
        }

        <div class="grid">
          <!-- ─ Metadata ─ -->
          <div class="card card-section">
            <h3>Metadata</h3>

            <div class="field">
              <label>Nombre</label>
              <input class="input" type="text"
                     [value]="draft()['name'] ?? (d.agreement.name || '')"
                     [disabled]="!auth.isOperationsManager() || saving()"
                     (input)="setField('name', $any($event.target).value)"
                     placeholder="Ej. Contrato base 2026"/>
            </div>

            <div class="field-grid">
              <div class="field">
                <label>Valid from</label>
                <input class="input" type="date"
                       [value]="draft()['valid_from'] ?? (d.agreement.valid_from || '')"
                       [disabled]="!auth.isOperationsManager() || saving()"
                       (input)="setField('valid_from', $any($event.target).value)"/>
              </div>
              <div class="field">
                <label>Valid to</label>
                <input class="input" type="date"
                       [value]="draft()['valid_to'] ?? (d.agreement.valid_to || '')"
                       [disabled]="!auth.isOperationsManager() || saving()"
                       (input)="setField('valid_to', $any($event.target).value)"/>
                <div class="hint">Vacío = sin fecha de fin (vigente indefinidamente)</div>
              </div>
            </div>

            <div class="field-grid">
              <div class="field">
                <label>Mode</label>
                <select class="input"
                        [value]="draft()['mode'] ?? d.agreement.mode"
                        [disabled]="!auth.isOperationsManager() || saving()"
                        (change)="setField('mode', $any($event.target).value)">
                  <option value="additive">additive (se suma)</option>
                  <option value="override">override (anula otros)</option>
                </select>
              </div>
              <div class="field">
                <label>Priority (1-5)</label>
                <input class="input" type="number" min="1" max="5"
                       [value]="draft()['priority'] ?? d.agreement.priority"
                       [disabled]="!auth.isOperationsManager() || saving()"
                       (input)="setField('priority', +$any($event.target).value)"/>
                <div class="hint">Mayor = más prioritario al desempatar overrides</div>
              </div>
            </div>

            <div class="field">
              <label>AT codes cubiertos</label>
              <input class="input" type="text"
                     [value]="draft()['at_codes_str'] ?? d.agreement.at_codes_covered.join(', ')"
                     [disabled]="!auth.isOperationsManager() || saving()"
                     (input)="setField('at_codes_str', $any($event.target).value)"
                     placeholder="AT0101, AT0301, AT0501"/>
              <div class="hint">Separados por coma. Detectados por el LLM al generar; revisables aquí.</div>
            </div>

            @if (hasChanges() && auth.isOperationsManager()) {
              <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px;">
                <button class="btn btn-ghost btn-sm" type="button" (click)="discard()" [disabled]="saving()">
                  Descartar
                </button>
                <button class="btn btn-primary btn-sm" type="button" (click)="save()" [disabled]="saving()">
                  @if (saving()) { Guardando… }
                  @else { Guardar }
                </button>
              </div>
            }

            @if (!auth.isOperationsManager()) {
              <p class="muted" style="font-size: 11px; margin-top: 12px;">
                Solo el Operations Manager puede editar acuerdos.
              </p>
            }
          </div>

          <!-- ─ Resumen y versión activa ─ -->
          <div class="card card-section">
            <h3>Versión activa</h3>
            @if (d.agreement.active_version_id) {
              <div style="font-size: 13px; margin-bottom: 8px;">
                <b>{{ d.agreement.active_version_label || ('v' + d.agreement.active_version_id) }}</b>
              </div>
              <a class="btn btn-ghost btn-sm" [routerLink]="['/cadenas', d.agreement.chain_id, 'widget']">
                <span class="material-icons" style="font-size: 14px;">code</span>
                Ver / editar script
              </a>
              <p class="muted" style="font-size: 11px; margin-top: 12px;">
                El editor del script vive en la pantalla de widget legacy. Un wizard
                que genera el script desde N documentos vendrá en sesión dedicada.
              </p>
            } @else {
              <p class="muted" style="font-size: 13px;">
                Este acuerdo no tiene versión activa todavía. Genérala desde el wizard
                de widgets para empezar a usarla en cotizaciones y reconciliaciones.
              </p>
            }

            <h3 style="margin-top: 20px;">Estado</h3>
            <div style="display: flex; gap: 8px; align-items: center;">
              @if (d.agreement.is_vigente_today) {
                <app-pill kind="ok">Vigente hoy</app-pill>
              } @else {
                <app-pill kind="neutral">Fuera de vigencia hoy</app-pill>
              }
              <app-pill [kind]="d.agreement.mode === 'override' ? 'warn' : 'ok'">{{ d.agreement.mode }}</app-pill>
              <span class="muted" style="font-size: 12px;">priority {{ d.agreement.priority }}</span>
            </div>
          </div>
        </div>

        <!-- ─ Documentos ─ -->
        <h3 style="margin: 24px 0 10px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground); letter-spacing: 0.04em;">
          Documentos ({{ d.documents.length }})
        </h3>

        <div class="card docs-list">
          @if (d.documents.length === 0) {
            <div class="empty">
              <span class="material-icons" style="font-size: 36px; color: var(--color-neutral-300);">description</span>
              <div style="margin-top: 8px; font-size: 13px;">Sin documentos adjuntos.</div>
            </div>
          } @else {
            @for (doc of d.documents; track doc.id) {
              <div class="row">
                <span class="material-icons" style="color: var(--color-muted-foreground);">
                  {{ docIcon(doc.role) }}
                </span>
                <div>
                  <div class="filename">{{ doc.filename }}</div>
                  <div class="meta">
                    {{ doc.uploaded_by || '—' }} · {{ doc.uploaded_at | date: 'short' }}
                    @if (doc.notes) { · {{ doc.notes }} }
                  </div>
                </div>
                <span class="meta">{{ doc.role }}</span>
                <span class="meta">{{ formatBytes(doc.size_bytes) }}</span>
                <button class="btn btn-ghost btn-sm" type="button"
                        title="Borrar"
                        [disabled]="!auth.isOperationsManager() || deletingDocId() === doc.id"
                        (click)="deleteDoc(doc)">
                  <span class="material-icons" style="font-size: 14px;">delete</span>
                </button>
              </div>
            }
          }
        </div>

        <!-- ─ Subir nuevo documento ─ -->
        @if (auth.isOperationsManager()) {
          <div class="upload-card" style="margin-top: 16px;">
            <h3 style="margin: 0 0 10px; font-size: 12px; text-transform: uppercase; color: var(--color-muted-foreground);">Adjuntar nuevo documento</h3>
            <div class="field-grid">
              <div class="field">
                <label>Archivo</label>
                <input class="input" type="file" (change)="onFileChange($any($event.target).files)"/>
              </div>
              <div class="field">
                <label>Rol</label>
                <select class="input" [value]="uploadRole()" (change)="uploadRole.set($any($event.target).value)">
                  <option value="contract">Contrato</option>
                  <option value="tariffs">Tarifas</option>
                  <option value="addendum">Adenda</option>
                  <option value="other">Otro</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label>Notas (opcional)</label>
              <input class="input" type="text" [value]="uploadNotes()" (input)="uploadNotes.set($any($event.target).value)"
                     placeholder="Ej. Versión firmada 12 abril"/>
            </div>
            <button class="btn btn-primary btn-sm" type="button" (click)="upload()"
                    [disabled]="!selectedFile() || uploading()">
              @if (uploading()) {
                <span class="material-icons spin" style="font-size: 14px;">refresh</span>
                Subiendo…
              } @else {
                <span class="material-icons" style="font-size: 14px;">upload_file</span>
                Subir
              }
            </button>
            @if (uploadError(); as err) {
              <div style="color: #be123c; font-size: 12px; margin-top: 8px;">{{ err }}</div>
            }
          </div>
        }
      }
      }
    </section>
  `
})
export class AcuerdoDetailComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly agreementId = signal<number>(0);
  readonly detail = signal<AgreementDetail | null>(null);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);

  readonly draft = signal<Record<string, string | number>>({});
  readonly saving = signal(false);
  readonly saveOk = signal(false);

  // Upload
  readonly selectedFile = signal<File | null>(null);
  readonly uploadRole = signal<string>('contract');
  readonly uploadNotes = signal<string>('');
  readonly uploading = signal(false);
  readonly uploadError = signal<string | null>(null);

  readonly deletingDocId = signal<number | null>(null);

  hasChanges(): boolean {
    return Object.keys(this.draft()).length > 0;
  }

  setField(name: string, value: string | number): void {
    this.draft.update(d => ({ ...d, [name]: value }));
  }

  discard(): void {
    this.draft.set({});
  }

  save(): void {
    const d = this.draft();
    const body: AgreementPatch = { actor: this.auth.currentUser() };
    if (d['name'] !== undefined) body.name = String(d['name']);
    if (d['valid_from'] !== undefined) body.valid_from = (d['valid_from'] as string) || null;
    if (d['valid_to'] !== undefined) body.valid_to = (d['valid_to'] as string) || null;
    if (d['mode'] !== undefined) body.mode = d['mode'] as 'additive' | 'override';
    if (d['priority'] !== undefined) body.priority = Number(d['priority']);
    if (d['at_codes_str'] !== undefined) {
      body.at_codes_covered = String(d['at_codes_str'])
        .split(',').map(s => s.trim()).filter(Boolean);
    }

    this.saving.set(true);
    this.saveOk.set(false);
    this.api.patchAgreement(this.agreementId(), body).subscribe({
      next: () => {
        this.saving.set(false);
        this.saveOk.set(true);
        this.draft.set({});
        this.reload();
        setTimeout(() => this.saveOk.set(false), 3000);
      },
      error: e => {
        this.saving.set(false);
        this.errorMsg.set(this.describe(e));
      },
    });
  }

  onFileChange(files: FileList | null): void {
    this.selectedFile.set(files && files.length > 0 ? files[0] : null);
    this.uploadError.set(null);
  }

  upload(): void {
    const f = this.selectedFile();
    if (!f) return;
    this.uploading.set(true);
    this.uploadError.set(null);
    this.api.uploadAgreementDocument(
      this.agreementId(), f, this.uploadRole(),
      this.uploadNotes() || undefined, this.auth.currentUser(),
    ).subscribe({
      next: () => {
        this.uploading.set(false);
        this.selectedFile.set(null);
        this.uploadNotes.set('');
        this.reload();
      },
      error: e => {
        this.uploading.set(false);
        this.uploadError.set(this.describe(e));
      },
    });
  }

  deleteDoc(doc: AgreementDocumentRead): void {
    if (!confirm(`¿Borrar el documento "${doc.filename}"?`)) return;
    this.deletingDocId.set(doc.id);
    this.api.deleteAgreementDocument(this.agreementId(), doc.id, this.auth.currentUser()).subscribe({
      next: () => {
        this.deletingDocId.set(null);
        this.reload();
      },
      error: e => {
        this.deletingDocId.set(null);
        this.errorMsg.set(this.describe(e));
      },
    });
  }

  docIcon(role: string): string {
    switch (role) {
      case 'contract':  return 'description';
      case 'tariffs':   return 'price_change';
      case 'addendum':  return 'note_add';
      default:          return 'attach_file';
    }
  }

  formatBytes(b: number): string {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1024 / 1024).toFixed(1)} MB`;
  }

  constructor() {
    const id = +(this.route.snapshot.paramMap.get('agreement_id') || '0');
    this.agreementId.set(id);
    this.reload();
  }

  private reload(): void {
    this.loading.set(true);
    this.api.getAgreement(this.agreementId()).subscribe({
      next: d => { this.detail.set(d); this.loading.set(false); },
      error: e => { this.errorMsg.set(this.describe(e)); this.loading.set(false); },
    });
  }

  private describe(err: unknown): string {
    const e = err as { error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    return e?.message ?? 'Error desconocido';
  }
}
