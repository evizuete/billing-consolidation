import { Component, ChangeDetectionStrategy, input } from '@angular/core';

@Component({
  selector: 'app-kpi',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="kpi">
      <div class="kpi-eyebrow">{{ eyebrow() }}</div>
      <div class="kpi-value">
        {{ value() }}
        @if (unit(); as u) { <span class="kpi-unit">{{ u }}</span> }
      </div>
      @if (sub(); as s) {
        <div class="kpi-sub"
             [class.kpi-trend-up]="trend() === 'up'"
             [class.kpi-trend-down]="trend() === 'down'">
          @if (trend() === 'up') { <span class="material-icons" style="font-size:14px">trending_up</span> }
          @if (trend() === 'down') { <span class="material-icons" style="font-size:14px">trending_down</span> }
          {{ s }}
        </div>
      }
    </div>
  `
})
export class KpiComponent {
  readonly eyebrow = input.required<string>();
  readonly value = input.required<string | number>();
  readonly unit = input<string | undefined>();
  readonly sub = input<string | undefined>();
  readonly trend = input<'up' | 'down' | undefined>();
}
