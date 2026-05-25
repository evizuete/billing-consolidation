import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DisputeRead, DisputeStatus } from '../../core/api-models';
import { PageHeadComponent } from '../../shared/page-head.component';
import { BreadcrumbComponent } from '../../shared/breadcrumb.component';
import { PillComponent, PillKind } from '../../shared/pill.component';

const STATUS_META: Record<string, { kind: PillKind; label: string }> = {
  draft:    { kind: 'neutral', label: 'borrador' },
  sent:     { kind: 'info',    label: 'enviada' },
  partial:  { kind: 'warn',    label: 'parcial' },
  accepted: { kind: 'ok',      label: 'aceptada' },
  rejected: { kind: 'err',     label: 'rechazada' },
  closed:   { kind: 'neutral', label: 'cerrada' },
};

@Component({
  selector: 'app-disputas-list',
  standalone: true,
  imports: [PageHeadComponent, BreadcrumbComponent, PillComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .filter-pills { display:flex; gap:6px; padding:4px; background:var(--color-neutral-100); border-radius:8px; width:fit-content; margin: 10px 0; flex-wrap:wrap; }
    .filter-pills button { background:transparent; border:none; padding:5px 12px; font-size:12px; font-weight:500; border-radius:6px; cursor:pointer; font-family:inherit; color:var(--color-muted-foreground); }
    .filter-pills button.on { background:#fff; color:var(--color-foreground); box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
    tr.clickable { cursor:pointer; }
    tr.clickable:hover { background: var(--color-neutral-50); }
    .age-fresh { color: var(--color-muted-foreground); }
    .age-old   { color: var(--amber-700); font-weight:500; }
    .age-stale { color: var(--rose-700); font-weight:600; }
  `],
  template: `
    <section class="page">
      <app-breadcrumb [items]="[{ label: 'Disputas' }]"/>
      <app-page-head
        eyebrow="Gestión"
        title="Disputas con operadores"
        sub="Reclamaciones por discrepancia entre lo estimado por el widget y lo facturado por el operador. Se abren desde el detalle de una reconciliación; aquí se gestionan."/>

      <!-- KPIs -->
      <div class="kpi-grid" style="margin-bottom:12px;">
        <div class="kpi">
          <div class="kpi-eyebrow">Abiertas</div>
          <div class="kpi-value">{{ openCount() }}</div>
          <div class="kpi-sub">{{ openAmount().toFixed(2) }} {{ defaultCurrency() }} en disputa</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Aceptadas</div>
          <div class="kpi-value" style="color:var(--emerald-700)">{{ count('accepted') }}</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Parciales</div>
          <div class="kpi-value" style="color:var(--amber-700)">{{ count('partial') }}</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Rechazadas</div>
          <div class="kpi-value" style="color:var(--rose-700)">{{ count('rejected') }}</div>
        </div>
        <div class="kpi">
          <div class="kpi-eyebrow">Recuperado</div>
          <div class="kpi-value" style="color:var(--emerald-700)">{{ recoveredAmount().toFixed(2) }}</div>
          <div class="kpi-sub">{{ defaultCurrency() }} sobre cerradas</div>
        </div>
      </div>

      <!-- Filtros -->
      <div class="filter-pills">
        @for (f of statusFilters; track f.id) {
          <button [class.on]="statusFilter() === f.id" (click)="statusFilter.set(f.id)">
            {{ f.label }} ({{ countFor(f.id) }})
          </button>
        }
      </div>

      <div class="row gap-2" style="margin-bottom:10px;">
        <input class="input input-sm" type="search" placeholder="Buscar título, cadena, operador…"
               [value]="searchTerm()"
               (input)="searchTerm.set($any($event.target).value)"
               style="flex:1; max-width:360px;"/>
        <label class="row gap-2" style="font-size:12px;">
          <input type="checkbox" [checked]="onlyMine()"
                 (change)="onlyMine.set($any($event.target).checked)"/>
          Solo asignadas a mí ({{ auth.currentUser() }})
        </label>
        <span style="margin-left:auto;" class="muted">
          {{ filtered().length }} de {{ disputes().length }} disputas
        </span>
      </div>

      <!-- Tabla -->
      @if (loading()) {
        <div class="card" style="padding:24px; text-align:center;"><span class="muted">Cargando…</span></div>
      } @else if (filtered().length === 0) {
        <div class="card" style="padding:24px; text-align:center;">
          <span class="material-icons" style="font-size:36px; color:var(--color-muted-foreground)">gavel</span>
          <p class="muted">No hay disputas con estos filtros.</p>
        </div>
      } @else {
        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>Estado</th>
                <th>Título</th>
                <th>Cadena · operador</th>
                <th>Factura · período</th>
                <th class="tbl-num">Disputado</th>
                <th class="tbl-num">Resuelto</th>
                <th>Asignada a</th>
                <th class="tbl-num">Edad</th>
              </tr>
            </thead>
            <tbody>
              @for (d of filtered(); track d.id) {
                <tr class="clickable" [routerLink]="['/disputas', d.id]">
                  <td class="mono">{{ d.id }}</td>
                  <td>
                    @let meta = pill(d.status);
                    <app-pill [kind]="meta.kind">{{ meta.label }}</app-pill>
                  </td>
                  <td><b style="font-size:13px;">{{ d.title }}</b></td>
                  <td style="font-size:12px;">
                    <span class="mono" style="font-size:11px;">{{ d.chain_id }}</span><br/>
                    <span class="muted">{{ d.chain_operator_name }}</span>
                  </td>
                  <td style="font-size:12px;">
                    {{ d.invoice_number ?? '#' + d.invoice_id }}<br/>
                    <span class="muted">{{ d.invoice_period }}</span>
                  </td>
                  <td class="tbl-num">
                    <b>{{ d.amount_disputed.toFixed(2) }}</b>
                    <div class="muted" style="font-size:11px;">{{ d.currency }}</div>
                  </td>
                  <td class="tbl-num">
                    @if (d.amount_resolved !== null) {
                      <b style="color:var(--emerald-700)">{{ d.amount_resolved.toFixed(2) }}</b>
                    } @else { <span class="muted">—</span> }
                  </td>
                  <td style="font-size:12px;">{{ d.assigned_to ?? '—' }}</td>
                  <td class="tbl-num">
                    <span [class]="ageClass(d.age_days)">{{ d.age_days }}d</span>
                  </td>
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
export class DisputasListComponent {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly disputes = signal<DisputeRead[]>([]);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);

  readonly statusFilter = signal<string>('all');
  readonly statusFilters = [
    { id: 'all',      label: 'Todas' },
    { id: 'open',     label: 'Abiertas' },
    { id: 'draft',    label: 'Borrador' },
    { id: 'sent',     label: 'Enviadas' },
    { id: 'partial',  label: 'Parciales' },
    { id: 'accepted', label: 'Aceptadas' },
    { id: 'rejected', label: 'Rechazadas' },
    { id: 'closed',   label: 'Cerradas' },
  ];

  readonly searchTerm = signal('');
  readonly onlyMine = signal(false);

  readonly filtered = computed<DisputeRead[]>(() => {
    const f = this.statusFilter();
    const q = this.searchTerm().toLowerCase().trim();
    const mineUser = this.onlyMine() ? this.auth.currentUser() : null;
    return this.disputes().filter(d => {
      if (f === 'open') {
        if (d.status === 'accepted' || d.status === 'rejected' || d.status === 'closed') return false;
      } else if (f !== 'all' && d.status !== f) return false;
      if (mineUser && d.assigned_to !== mineUser) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.chain_id.toLowerCase().includes(q) ||
        (d.chain_operator_name ?? '').toLowerCase().includes(q)
      );
    });
  });

  readonly defaultCurrency = computed(() => {
    const ds = this.disputes();
    return ds.length > 0 ? (ds[0].currency ?? 'EUR') : 'EUR';
  });

  readonly openCount = computed(() =>
    this.disputes().filter(d => !['accepted', 'rejected', 'closed'].includes(d.status)).length);
  readonly openAmount = computed(() =>
    this.disputes()
      .filter(d => !['accepted', 'rejected', 'closed'].includes(d.status))
      .reduce((a, d) => a + d.amount_disputed, 0));
  readonly recoveredAmount = computed(() =>
    this.disputes()
      .filter(d => d.amount_resolved !== null)
      .reduce((a, d) => a + (d.amount_resolved ?? 0), 0));

  constructor() { this.reload(); }

  reload(): void {
    this.loading.set(true);
    this.api.listDisputes().subscribe({
      next: rs => { this.disputes.set(rs); this.loading.set(false); },
      error: e => { this.loading.set(false); this.errorMsg.set(this.describe(e)); },
    });
  }

  pill(s: string) { return STATUS_META[s] ?? STATUS_META['draft']; }

  count(status: string): number { return this.disputes().filter(d => d.status === status).length; }
  countFor(filterId: string): number {
    if (filterId === 'all') return this.disputes().length;
    if (filterId === 'open') return this.openCount();
    return this.count(filterId);
  }

  ageClass(days: number): string {
    if (days < 7) return 'age-fresh';
    if (days < 30) return 'age-old';
    return 'age-stale';
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { detail?: string }; message?: string };
    if (e?.error?.detail) return e.error.detail;
    if (e?.status === 0) return 'Backend no disponible';
    return e?.message ?? 'Error desconocido';
  }
}
