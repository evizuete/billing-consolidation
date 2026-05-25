import { Component, ChangeDetectionStrategy, input, computed } from '@angular/core';
import { SemaforoStyle } from '../core/models';

interface Threshold { abs: number; pct: number; }

@Component({
  selector: 'app-delta-cell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (style()) {
      @case ('chip') {
        <span [class]="'pill pill-' + level()">{{ sign() }}{{ fmt() }}</span>
      }
      @case ('arrow') {
        <span [class]="'delta delta-' + level()">
          <span class="material-icons" style="font-size:14px">{{ arrowIcon() }}</span>
          {{ sign() }}{{ fmt() }}
        </span>
      }
      @case ('bar') {
        <span class="bar-wrap">
          <span class="bar-track">
            <span [class]="'bar-fill ' + (value() > 0 ? 'bar-pos' : 'bar-neg')"
                  [style.width.%]="barWidth()"
                  [style.left]="value() > 0 ? '50%' : (50 - barWidth()) + '%'"></span>
            <span style="position:absolute;left:50%;top:-1px;bottom:-1px;width:1px;background:var(--neutral-400);"></span>
          </span>
          <span [class]="level() === 'neutral' ? 'text-muted' : 'delta-' + level()">{{ sign() }}{{ fmt() }}</span>
        </span>
      }
      @default {
        <span [class]="'delta delta-' + level()">
          <span [class]="'dot ' + (level() === 'neutral' ? 'dot-neutral' : 'dot-' + level())"></span>
          {{ sign() }}{{ fmt() }}
        </span>
      }
    }
  `
})
export class DeltaCellComponent {
  readonly value = input.required<number>();
  readonly pct = input<number | undefined>();
  readonly style = input<SemaforoStyle>('dot');
  readonly threshold = input<Threshold>({ abs: 0.50, pct: 5 });

  readonly level = computed<'ok' | 'warn' | 'err' | 'neutral'>(() => {
    const v = this.value();
    const p = this.pct();
    const t = this.threshold();
    if (v === 0) return 'neutral';
    if (v > t.abs || (p != null && p > t.pct)) return 'err';
    if (v > 0) return 'warn';
    return 'ok';
  });

  readonly sign = computed(() => {
    const v = this.value();
    return v > 0 ? '+' : v < 0 ? '−' : '';
  });

  readonly fmt = computed(() => {
    const a = Math.abs(this.value());
    return a.toFixed(2).replace('.', ',') + ' €';
  });

  readonly arrowIcon = computed(() => {
    const v = this.value();
    return v > 0 ? 'trending_up' : v < 0 ? 'trending_down' : 'remove';
  });

  readonly barWidth = computed(() => {
    const max = 5;
    return Math.min(100, (Math.abs(this.value()) / max) * 50);
  });
}
