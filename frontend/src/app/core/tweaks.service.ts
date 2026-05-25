import { Injectable, signal, effect, computed } from '@angular/core';
import { Tweaks, SemaforoStyle, DensityStyle } from './models';

@Injectable({ providedIn: 'root' })
export class TweaksService {
  private readonly _semaforo = signal<SemaforoStyle>('chip');
  private readonly _density = signal<DensityStyle>('comfy');

  readonly semaforo = this._semaforo.asReadonly();
  readonly density = this._density.asReadonly();

  readonly value = computed<Tweaks>(() => ({
    semaforo: this._semaforo(),
    density: this._density()
  }));

  constructor() {
    // Sync density class on body
    effect(() => {
      const d = this._density();
      document.body.classList.remove('density-compact', 'density-comfy', 'density-cozy');
      document.body.classList.add(`density-${d}`);
    });
  }

  setSemaforo(v: SemaforoStyle) { this._semaforo.set(v); }
  setDensity(v: DensityStyle) { this._density.set(v); }
}
