import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface BreadcrumbItem {
  label: string;
  href?: string | (string | number)[];
}

@Component({
  selector: 'app-breadcrumb',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="breadcrumb" style="font-size:12px;">
      @for (it of items(); track $index; let last = $last) {
        @if (!$first) { <span class="sep">/</span> }
        @if (it.href && !last) {
          <a [routerLink]="it.href">{{ it.label }}</a>
        } @else {
          <span class="crumb-active">{{ it.label }}</span>
        }
      }
    </nav>
  `
})
export class BreadcrumbComponent {
  readonly items = input.required<BreadcrumbItem[]>();
}
