import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { Carrier } from '../core/models';

@Component({
  selector: 'app-carrier-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (carrier(); as c) {
      <span [class]="size() === 'sm' ? 'carrier-mark carrier-mark-sm' : 'carrier-mark'"
            [style.background]="c.color"
            [style.color]="c.textDark ? '#1a1a1a' : '#fff'"
            [title]="c.name">
        {{ c.tag }}
      </span>
    }
  `
})
export class CarrierMarkComponent {
  readonly carrier = input<Carrier | undefined>();
  readonly size = input<'sm' | 'md'>('md');
}
