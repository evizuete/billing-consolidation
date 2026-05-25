import { Component, ChangeDetectionStrategy, input } from '@angular/core';

@Component({
  selector: 'app-page-head',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head">
      <div>
        @if (eyebrow(); as e) { <div class="eyebrow">{{ e }}</div> }
        <h1>{{ title() }}</h1>
        @if (sub(); as s) { <p class="sub" [innerHTML]="s"></p> }
      </div>
      <div class="row gap-2"><ng-content/></div>
    </div>
  `
})
export class PageHeadComponent {
  readonly eyebrow = input<string | undefined>();
  readonly title = input.required<string>();
  readonly sub = input<string | undefined>();
}
