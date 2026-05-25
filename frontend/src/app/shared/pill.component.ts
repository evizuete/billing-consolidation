import { Component, ChangeDetectionStrategy, input } from '@angular/core';

export type PillKind = 'ok' | 'warn' | 'err' | 'info' | 'neutral';

@Component({
  selector: 'app-pill',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="pill pill-{{ kind() }}">
      @if (icon(); as i) { <span class="material-icons">{{ i }}</span> }
      <ng-content/>
    </span>
  `
})
export class PillComponent {
  readonly kind = input<PillKind>('neutral');
  readonly icon = input<string | undefined>();
}
