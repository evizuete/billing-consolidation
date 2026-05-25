import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import {
  ATConcept, ATSubconcept, ChainATConfigRow, ChainRead, Country,
} from './api-models';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Cache global de cadenas + catálogo AT. Carga lazy (la primera vez que se
 * consume) y expone signals para que las pantallas lean reactivamente.
 *
 * Por simplicidad de Fase 2 esto es read-mostly: la única mutación es la
 * config AT por cadena (que escribe la API y refresca local).
 */
@Injectable({ providedIn: 'root' })
export class ChainsStore {
  private readonly api = inject(ApiService);

  // ── Estado ──────────────────────────────────────────────────────
  readonly chains = signal<ChainRead[]>([]);
  readonly countries = signal<Country[]>([]);
  readonly atConcepts = signal<ATConcept[]>([]);
  readonly atSubconcepts = signal<ATSubconcept[]>([]);

  private readonly state = signal<LoadState>('idle');
  readonly isLoading = computed(() => this.state() === 'loading');
  readonly isReady = computed(() => this.state() === 'ready');
  readonly errorMessage = signal<string | null>(null);

  // Index helpers
  readonly chainById = computed(() => {
    const m = new Map<string, ChainRead>();
    for (const c of this.chains()) m.set(c.id, c);
    return m;
  });

  readonly atSubconceptByCode = computed(() => {
    const m = new Map<string, ATSubconcept>();
    for (const sc of this.atSubconcepts()) m.set(sc.code, sc);
    return m;
  });

  // ── Carga ───────────────────────────────────────────────────────
  /** Idempotente. Llamar al arrancar pantallas que necesiten estos datos. */
  ensureLoaded(): void {
    if (this.state() === 'ready' || this.state() === 'loading') return;
    this.state.set('loading');
    this.errorMessage.set(null);

    let pending = 4;
    const done = () => { if (--pending === 0) this.state.set('ready'); };
    const fail = (err: unknown) => {
      this.state.set('error');
      this.errorMessage.set(this.describeError(err));
    };

    this.api.listChains().subscribe({ next: v => { this.chains.set(v); done(); }, error: fail });
    this.api.listCountries().subscribe({ next: v => { this.countries.set(v); done(); }, error: fail });
    this.api.listATConcepts().subscribe({ next: v => { this.atConcepts.set(v); done(); }, error: fail });
    this.api.listATSubconcepts().subscribe({ next: v => { this.atSubconcepts.set(v); done(); }, error: fail });
  }

  refresh(): void {
    this.state.set('idle');
    this.ensureLoaded();
  }

  private describeError(err: unknown): string {
    const e = err as { status?: number; message?: string; statusText?: string };
    if (e?.status === 0) {
      return 'No se puede contactar con el backend en http://127.0.0.1:8000. ¿Está arrancado?';
    }
    if (e?.status) {
      return `Error ${e.status} ${e.statusText ?? ''}`.trim();
    }
    return e?.message ?? 'Error desconocido al cargar datos';
  }
}

/**
 * Per-chain state: AT config. Lazy por id; expone signals que se actualizan
 * al togglear conceptos.
 */
@Injectable({ providedIn: 'root' })
export class ChainATConfigStore {
  private readonly api = inject(ApiService);

  private readonly _byChain = signal<Record<string, ChainATConfigRow[]>>({});
  private readonly _loadingFor = signal<Set<string>>(new Set());

  configFor(chainId: string): ChainATConfigRow[] {
    return this._byChain()[chainId] ?? [];
  }

  isLoadingFor(chainId: string): boolean {
    return this._loadingFor().has(chainId);
  }

  ensureLoaded(chainId: string): void {
    if (this._byChain()[chainId] !== undefined) return;
    if (this._loadingFor().has(chainId)) return;
    const next = new Set(this._loadingFor());
    next.add(chainId);
    this._loadingFor.set(next);
    this.api.listChainATConfig(chainId).subscribe({
      next: rows => {
        this._byChain.update(m => ({ ...m, [chainId]: rows }));
        const s = new Set(this._loadingFor()); s.delete(chainId);
        this._loadingFor.set(s);
      },
      error: () => {
        const s = new Set(this._loadingFor()); s.delete(chainId);
        this._loadingFor.set(s);
      }
    });
  }

  /** Result of attempting a toggle: 'ok' or the error message to surface. */
  toggle(
    chainId: string, subconceptCode: string, active: boolean, actor: string,
    note: string | null = null,
  ): Observable<ChainATConfigRow> {
    const stream = this.api.upsertChainATConfig(chainId, {
      actor, subconcept_code: subconceptCode, active, note,
    });
    stream.subscribe({
      next: row => {
        const current = this._byChain()[chainId] ?? [];
        const next = current.some(r => r.subconcept_code === subconceptCode)
          ? current.map(r => r.subconcept_code === subconceptCode ? row : r)
          : [...current, row];
        this._byChain.update(m => ({ ...m, [chainId]: next }));
      },
      error: () => { /* the screen consumes the error via the returned Observable */ },
    });
    return stream;
  }
}
