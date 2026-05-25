import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';

export interface PillTab { id: string; label: string; }

@Component({
  selector: 'app-tabs-pill',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tabs-pill">
      @for (t of tabs(); track t.id) {
        <button [class]="'tab-pill ' + (value() === t.id ? 'is-active' : '')"
                (click)="changed.emit(t.id)" type="button">
          {{ t.label }}
        </button>
      }
    </div>
  `
})
export class TabsPillComponent {
  readonly tabs = input.required<PillTab[]>();
  readonly value = input.required<string>();
  readonly changed = output<string>();
}
