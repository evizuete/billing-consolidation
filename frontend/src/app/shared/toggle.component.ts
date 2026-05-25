import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';

@Component({
  selector: 'app-toggle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button [class]="'toggle ' + (on() ? 'is-on' : '') + (disabled() ? ' is-disabled' : '')"
            (click)="onClick()"
            [disabled]="disabled()"
            [attr.aria-pressed]="on()"
            [attr.aria-disabled]="disabled()"
            type="button"></button>
  `,
  styles: [`
    .toggle.is-disabled { opacity: 0.45; cursor: not-allowed; }
  `]
})
export class ToggleComponent {
  readonly on = input.required<boolean>();
  readonly disabled = input<boolean>(false);
  readonly changed = output<boolean>();
  onClick(): void {
    if (!this.disabled()) this.changed.emit(!this.on());
  }
}
