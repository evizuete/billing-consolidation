import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { ChainsStore } from '../../core/chains.store';
import { InvoiceRead, ReconciliationSummary } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent, PillKind } from '../../shared/pill.component';

const CURRENT_USER = 'C. Romero';

const STATUS_PILL: Record<string, { kind: PillKind; label: string }> = {
  uploaded:   { kind: 'neutral', label: 'subida' },
  parsed:     { kind: 'info',    label: 'parseada' },
  reconciled: { kind: 'ok',      label: 'reconciliada' },
  disputed:   { kind: 'warn',    label: 'con disputa' },
  closed:     { kind: 'neutral', label: 'cerrada' },
};

@Component({
  selector: 'app-facturas-cadena',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: chainId(), href: '/cadenas/' + chainId() },
        { label: 'Facturas' }
      ]"/>
      <app-page-head
        eyebrow="Operación"
        title="Facturas de la cadena"
        sub="Cada factura puede tener una reconciliación. Si la cadena ya tiene un widget activo, la subida ofrece reconciliar de inmediato.">
        <a class="btn btn-primary btn-sm" [routerLink]="['/cadenas', chainId(), 'facturas', 'nueva']">
          <span class="material-icons" style="font-size:16px">add</span>
          Subir factura
        </a>
      </app-page-head>

      @if (invoices().length === 0) {
        <div class="card" style="padding:24px; text-align:center;">
          <span class="material-icons" style="font-size:32px; color:var(--color-muted-foreground)">description</span>
          <p class="muted">Aún no hay facturas en esta cadena.</p>
        </div>
      } @else {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>Nº factura</th><th>Período</th><th>Estado</th>
                <th class="tbl-num">Total</th><th class="tbl-num">Líneas</th>
                <th>Parser</th><th>Reconciliación</th><th></th>
              </tr>
            </thead>
            <tbody>
              @for (inv of invoices(); track inv.id) {
                <tr>
                  <td>
                    <b style="font-size:13px;">{{ inv.invoice_number }}</b><br/>
                    <span class="muted" style="font-size:11px;">{{ inv.source_filename }}</span>
                  </td>
                  <td class="mono">{{ inv.period_yyyymm }}</td>
                  <td>
                    @let meta = pillFor(inv.status);
                    <app-pill [kind]="meta.kind">{{ meta.label }}</app-pill>
                  </td>
                  <td class="tbl-num"><b>{{ inv.total_amount.toFixed(2) }}</b> {{ inv.currency }}</td>
                  <td class="tbl-num">{{ inv.line_count }}</td>
                  <td style="font-size:11px;">
                    @if (inv.parsed_by_llm) { <app-pill kind="info">LLM</app-pill> }
                    @else { <app-pill kind="ok">plantilla</app-pill> }
                  </td>
                  <td>
                    @if (inv.reconciliation_id) {
                      <a [routerLink]="['/reconciliaciones', inv.reconciliation_id]"
                         style="color:var(--emerald-700); font-size:12px;">Ver #{{ inv.reconciliation_id }}</a>
                    } @else {
                      <button class="btn btn-outline btn-sm" type="button" (click)="reconcile(inv)">
                        <span class="material-icons" style="font-size:14px">play_arrow</span>
                        Reconciliar
                      </button>
                    }
                  </td>
                  <td><span class="muted mono" style="font-size:11px;">#{{ inv.id }}</span></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; margin-top:12px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
        </div>
      }
    </section>
  `
})
export class FacturasCadenaComponent {
  private readonly api = inject(ApiService);
  readonly chainsStore = inject(ChainsStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly chainId = computed(() => this.params().get('id') ?? '');

  readonly invoices = signal<InvoiceRead[]>([]);
  readonly errorMsg = signal<string | null>(null);

  constructor() {
    this.chainsStore.ensureLoaded();
    this.reload();
  }

  pillFor(status: string) { return STATUS_PILL[status] ?? STATUS_PILL['uploaded']; }

  reload(): void {
    this.api.listInvoices(this.chainId()).subscribe({
      next: rs => this.invoices.set(rs),
      error: e => this.errorMsg.set(this.describeError(e)),
    });
  }

  reconcile(inv: InvoiceRead): void {
    this.api.reconcileInvoice(this.chainId(), inv.id, CURRENT_USER).subscribe({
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
