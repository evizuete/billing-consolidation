import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { ChainsStore } from '../../core/chains.store';
import { InvoiceRead } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { DropzoneComponent } from '../../shared/dropzone.component';
import { PillComponent } from '../../shared/pill.component';

const CURRENT_USER = 'C. Romero';

@Component({
  selector: 'app-factura-upload',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, DropzoneComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: chainId(), href: '/cadenas/' + chainId() },
        { label: 'Facturas', href: '/cadenas/' + chainId() + '/facturas' },
        { label: 'Nueva' }
      ]"/>
      <app-page-head
        eyebrow="Factura del operador"
        title="Subir factura"
        sub="PDF, Excel o CSV del operador. El sistema intentará usar la plantilla aprendida; si es la primera vez con este formato, pasará por el LLM y guardará la plantilla para las siguientes."/>

      <div class="card" style="padding:18px;">
        <app-dropzone [filename]="file()?.name ?? null"
                      hint="Suelta el PDF / Excel / CSV de factura"
                      (upload)="pick()"
                      (replace)="pick()"/>

        <div class="row" style="margin-top:18px; justify-content:flex-end;">
          <button class="btn btn-primary" type="button"
                  [disabled]="!file() || uploading()"
                  (click)="upload()">
            @if (uploading()) { Subiendo y parseando… }
            @else { <span class="material-icons" style="font-size:18px">cloud_upload</span> Subir factura }
          </button>
        </div>
      </div>

      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; margin-top:12px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
        </div>
      }

      @if (result(); as inv) {
        <div class="card" style="padding:18px; margin-top:12px;">
          <div class="row" style="margin-bottom:8px;">
            <span class="material-icons" style="color:var(--emerald-600)">check_circle</span>
            <b>Factura parseada y guardada</b>
            @if (inv.parsed_by_llm) { <app-pill kind="info">LLM</app-pill> }
            @else { <app-pill kind="ok">plantilla guardada</app-pill> }
          </div>
          <table style="font-size:13px;">
            <tr><td class="muted" style="padding-right:14px">Nº factura</td><td><b>{{ inv.invoice_number }}</b></td></tr>
            <tr><td class="muted">Período</td><td>{{ inv.period_yyyymm }}</td></tr>
            <tr><td class="muted">Total</td><td><b>{{ inv.total_amount.toFixed(2) }} {{ inv.currency }}</b></td></tr>
            <tr><td class="muted">Líneas</td><td>{{ inv.line_count }}</td></tr>
          </table>
          <div class="row" style="margin-top:14px;">
            <a class="btn btn-default btn-sm" [routerLink]="['/cadenas', chainId(), 'facturas']">Ver facturas</a>
            <button class="btn btn-primary btn-sm" type="button" (click)="reconcile(inv.id)">
              <span class="material-icons" style="font-size:16px">play_arrow</span>
              Reconciliar ahora
            </button>
          </div>
        </div>
      }
    </section>
  `
})
export class FacturaUploadComponent {
  private readonly api = inject(ApiService);
  readonly chainsStore = inject(ChainsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly chainId = computed(() => this.params().get('id') ?? '');

  readonly file = signal<File | null>(null);
  readonly uploading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly result = signal<InvoiceRead | null>(null);

  constructor() { this.chainsStore.ensureLoaded(); }

  pick(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.xlsx,.xls,.csv';
    input.onchange = () => { this.file.set(input.files?.[0] ?? null); };
    input.click();
  }

  upload(): void {
    if (!this.file()) return;
    this.errorMsg.set(null); this.uploading.set(true);
    this.api.uploadInvoice(this.chainId(), this.file()!, CURRENT_USER).subscribe({
      next: r => { this.uploading.set(false); this.result.set(r); this.file.set(null); },
      error: e => { this.uploading.set(false); this.errorMsg.set(this.describeError(e)); },
    });
  }

  reconcile(invoiceId: number): void {
    this.api.reconcileInvoice(this.chainId(), invoiceId, CURRENT_USER).subscribe({
      next: rec => this.router.navigateByUrl(`/reconciliaciones/${rec.id}`),
      error: e => this.errorMsg.set(this.describeError(e)),
    });
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
