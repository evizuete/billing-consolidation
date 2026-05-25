import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';
import { ChainsStore } from '../../core/chains.store';
import { PageHeadComponent } from '../../shared/page-head.component';
import { PillComponent } from '../../shared/pill.component';

@Component({
  selector: 'app-catalogo-at',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeadComponent, PillComponent],
  template: `
    <section class="page">
      <app-page-head
        eyebrow="Sistema"
        title="Catálogo de conceptos AT"
        sub="Los <b>{{ store.atConcepts().length }} conceptos AT</b> raíz y sus <b>{{ store.atSubconcepts().length }} sub-conceptos</b> que definen la tarificación y los recargos de los operadores. Cada sub-concepto indica si su coste se puede <i>calcular directamente</i> en Yodeyma o si requiere <i>estimación</i>."/>

      @if (store.isLoading()) {
        <div class="card" style="padding:24px; text-align:center;"><span class="muted">Cargando catálogo…</span></div>
      } @else {
        @let err = store.errorMessage();
        @if (err) {
        <div class="card" style="padding:16px; border-color:var(--rose-300); background:var(--rose-50);">
          <b style="color:var(--rose-700)">{{ err }}</b>
        </div>
      } @else {
        <div class="row gap-2" style="margin: 12px 0 8px;">
          <input class="input input-sm" type="search" placeholder="Buscar concepto o código…"
                 [value]="searchTerm()"
                 (input)="searchTerm.set($any($event.target).value)"
                 style="flex:1; max-width:320px;"/>
          <select class="select select-sm" [value]="filterCalc()"
                  (change)="filterCalc.set($any($event.target).value)">
            <option value="">Todos los cálculos</option>
            <option value="SI">Cálculo directo</option>
            <option value="NO">Cálculo estimado</option>
          </select>
          <span class="muted" style="font-size:12px; margin-left:auto;">
            {{ filtered().length }} de {{ store.atSubconcepts().length }} sub-conceptos
          </span>
        </div>

        <div class="card" style="padding:0;">
          <table class="tbl">
            <thead>
              <tr>
                <th style="width:88px;">Código</th>
                <th>Sub-concepto</th>
                <th>Agrupación</th>
                <th style="width:110px;">Cálculo</th>
                <th style="width:140px;">Param. medida</th>
                <th class="tbl-num" style="width:80px;">Países</th>
              </tr>
            </thead>
            <tbody>
              @for (sc of filtered(); track sc.code) {
                <tr>
                  <td class="mono"><b>{{ sc.code }}</b><br/>
                    @if (sc.general_code) {
                      <span class="muted" style="font-size:10px;">{{ sc.general_code }}</span>
                    }
                  </td>
                  <td>
                    {{ sc.description }}
                    @if (sc.general_concept) {
                      <div class="muted" style="font-size:11px;">{{ sc.general_concept }}</div>
                    }
                  </td>
                  <td><span class="mono" style="font-size:11px;">{{ sc.parent_code }}</span><br/>
                    <span class="muted" style="font-size:11px;">{{ sc.parent_description }}</span>
                  </td>
                  <td>
                    @switch (sc.direct_calculation) {
                      @case ('SI') { <app-pill kind="ok">directo</app-pill> }
                      @case ('NO') { <app-pill kind="warn">estimado</app-pill> }
                      @default {
                        @if (sc.direct_calculation) {
                          <span style="font-size:11px;">{{ sc.direct_calculation }}</span>
                        } @else {
                          <span class="muted">—</span>
                        }
                      }
                    }
                  </td>
                  <td>
                    @if (sc.params && sc.params.length > 0) {
                      <span style="font-size:11px;">{{ sc.params[0].value }}</span>
                    } @else {
                      <span class="muted">—</span>
                    }
                  </td>
                  <td class="tbl-num">
                    <b>{{ sc.countries_applicable.length }}</b>
                    <div class="muted mono" style="font-size:10px;">{{ sc.countries_applicable.slice(0, 5).join(' ') }}{{ sc.countries_applicable.length > 5 ? '…' : '' }}</div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      }
    </section>
  `
})
export class CatalogoAtComponent {
  readonly store = inject(ChainsStore);

  readonly searchTerm = signal('');
  readonly filterCalc = signal('');

  constructor() { this.store.ensureLoaded(); }

  readonly filtered = computed(() => {
    const q = this.searchTerm().toLowerCase().trim();
    const calc = this.filterCalc();
    return this.store.atSubconcepts().filter(sc => {
      if (calc && sc.direct_calculation !== calc) return false;
      if (!q) return true;
      return (
        sc.code.toLowerCase().includes(q) ||
        sc.description.toLowerCase().includes(q) ||
        (sc.parent_description ?? '').toLowerCase().includes(q) ||
        (sc.general_concept ?? '').toLowerCase().includes(q)
      );
    });
  });
}
