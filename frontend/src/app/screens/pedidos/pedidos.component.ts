import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/api.service';
import { ChainsStore } from '../../core/chains.store';
import { Shipment, ShipmentImportResult } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';

const CURRENT_USER = 'C. Romero';

@Component({
  selector: 'app-pedidos',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <app-breadcrumb [items]="[
        { label: 'Cadenas', href: '/cadenas' },
        { label: chainId(), href: '/cadenas/' + chainId() },
        { label: 'Pedidos' }
      ]"/>
      <app-page-head
        eyebrow="Período"
        title="Pedidos de la cadena"
        sub="Pedidos reales del operador. Cuando se conecte Axapta/BC, esta tabla los leerá del sistema externo; mientras tanto los importas tú por Excel o CSV.">
        <a class="btn btn-outline btn-sm" [routerLink]="['/cadenas', chainId()]">
          <span class="material-icons" style="font-size:16px">arrow_back</span> Volver
        </a>
      </app-page-head>

      <!-- Filtros de período -->
      <div class="card" style="padding:14px; margin-bottom:12px;">
        <div class="row gap-3" style="align-items:flex-end; flex-wrap:wrap;">
          <div>
            <div style="font-size:11px; color:var(--color-muted-foreground); margin-bottom:2px;">Desde</div>
            <input class="input input-sm" type="date" [value]="start()"
                   (input)="start.set($any($event.target).value); reload()"/>
          </div>
          <div>
            <div style="font-size:11px; color:var(--color-muted-foreground); margin-bottom:2px;">Hasta</div>
            <input class="input input-sm" type="date" [value]="end()"
                   (input)="end.set($any($event.target).value); reload()"/>
          </div>
          <button class="btn btn-outline btn-sm" type="button" (click)="reload()">Refrescar</button>
          <span style="flex:1"></span>
          <label class="row gap-2" style="font-size:12px;">
            <input type="checkbox" [checked]="replaceExisting()" (change)="replaceExisting.set($any($event.target).checked)"/>
            Reemplazar pedidos existentes
          </label>
          <button class="btn btn-primary btn-sm" type="button" (click)="pickFile()">
            <span class="material-icons" style="font-size:16px">upload</span>
            Importar Excel / CSV
          </button>
        </div>
      </div>

      <!-- Resultado de import -->
      @if (importResult(); as r) {
        <div class="card" style="padding:14px; margin-bottom:12px; border-color:var(--emerald-300); background:var(--emerald-50);">
          <b style="color:var(--emerald-700)">Import OK:</b> {{ r.inserted }} insertados, {{ r.skipped }} omitidos.
          @if (r.notes.length > 0) {
            <details style="margin-top:6px;">
              <summary style="cursor:pointer; font-size:12px;">{{ r.notes.length }} notas</summary>
              <ul style="font-size:11px; margin:4px 0 0 16px;">
                @for (n of r.notes; track $index) { <li>{{ n }}</li> }
              </ul>
            </details>
          }
        </div>
      }
      @if (errorMsg(); as e) {
        <div class="card" style="padding:14px; margin-bottom:12px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">Error:</b>&nbsp;{{ e }}
        </div>
      }

      <!-- KPIs -->
      <div class="kpi-grid" style="margin-bottom:12px;">
        <div class="kpi">
          <div class="kpi-eyebrow">Total pedidos</div>
          <div class="kpi-value">{{ shipments().length }}</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Peso total</div>
          <div class="kpi-value">{{ totalWeight().toFixed(1) }} kg</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Peso medio</div>
          <div class="kpi-value">{{ avgWeight().toFixed(2) }} kg</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Servicios distintos</div>
          <div class="kpi-value">{{ uniqueServices() }}</div>
        </div>
      </div>

      <!-- Tabla -->
      @if (shipments().length === 0) {
        <div class="card" style="padding:24px; text-align:center;">
          <span class="material-icons" style="font-size:32px; color:var(--color-muted-foreground)">inbox</span>
          <p class="muted">No hay pedidos en este período. Importa un Excel con columnas: <b>tracking</b>, <b>fecha</b>, <b>peso_kg</b>, <b>cp</b> (y opcionales <b>zona</b>, <b>servicio</b>, <b>tipo_pago</b>, <b>valor</b>).</p>
        </div>
      } @else {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>Tracking</th><th>Fecha</th><th class="tbl-num">Peso (kg)</th>
                <th>CP</th><th>Zona</th><th>Servicio</th><th>Pago</th>
                <th class="tbl-num">Valor</th>
              </tr>
            </thead>
            <tbody>
              @for (sh of shipments(); track sh.id) {
                <tr>
                  <td class="mono" style="font-size:11px;">{{ sh.tracking }}</td>
                  <td>{{ sh.shipped_at }}</td>
                  <td class="tbl-num">{{ sh.weight_kg.toFixed(2) }}</td>
                  <td class="mono" style="font-size:11px;">{{ sh.cp }}</td>
                  <td>{{ sh.zone ?? '—' }}</td>
                  <td>{{ sh.service }}</td>
                  <td>{{ sh.payment_type }}</td>
                  <td class="tbl-num">{{ sh.declared_value.toFixed(2) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `
})
export class PedidosComponent {
  private readonly api = inject(ApiService);
  readonly chainsStore = inject(ChainsStore);
  private readonly route = inject(ActivatedRoute);

  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  readonly chainId = computed(() => this.params().get('id') ?? '');

  readonly start = signal(this.firstOfMonth());
  readonly end = signal(this.todayIso());
  readonly replaceExisting = signal(false);

  readonly shipments = signal<Shipment[]>([]);
  readonly errorMsg = signal<string | null>(null);
  readonly importResult = signal<ShipmentImportResult | null>(null);

  readonly totalWeight = computed(() => this.shipments().reduce((a, s) => a + s.weight_kg, 0));
  readonly avgWeight = computed(() => {
    const n = this.shipments().length;
    return n === 0 ? 0 : this.totalWeight() / n;
  });
  readonly uniqueServices = computed(() => new Set(this.shipments().map(s => s.service)).size);

  constructor() {
    this.chainsStore.ensureLoaded();
    this.reload();
  }

  reload(): void {
    this.errorMsg.set(null);
    this.api.listShipments(this.chainId(), this.start(), this.end()).subscribe({
      next: rows => this.shipments.set(rows),
      error: err => this.errorMsg.set(this.describeError(err)),
    });
  }

  pickFile(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.xlsx,.xls,.csv';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      this.errorMsg.set(null);
      this.importResult.set(null);
      this.api.importShipments(this.chainId(), f, this.replaceExisting()).subscribe({
        next: r => { this.importResult.set(r); this.reload(); },
        error: e => this.errorMsg.set(this.describeError(e)),
      });
    };
    input.click();
  }

  private firstOfMonth(): string {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  }
  private todayIso(): string { return new Date().toISOString().slice(0, 10); }

  private describeError(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
