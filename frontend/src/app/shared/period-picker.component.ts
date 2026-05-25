import { Component, ChangeDetectionStrategy, input, output, signal, ElementRef, inject, HostListener } from '@angular/core';
import { Period } from '../core/models';
import { MONTHS_SHORT, MONTHS_LONG } from '../core/mock-data';

@Component({
  selector: 'app-period-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div style="display:inline-flex; align-items:stretch; position:relative;">
      <div style="display:inline-flex; align-items:stretch; background:#fff; border:1px solid var(--color-border); border-radius:9999px; overflow:hidden;"
           [style.height.px]="h()">
        <button class="btn btn-chrome btn-icon btn-sm" type="button" (click)="shift(-1)"
                [style.width.px]="h()" [style.height.px]="h()" style="border-radius:0;" aria-label="Mes anterior">
          <span class="material-icons">chevron_left</span>
        </button>
        <button (click)="open.set(!open())" type="button"
                style="display:inline-flex; align-items:center; gap:8px; padding:0 14px; border:none; background:transparent; cursor:pointer; font-family:inherit; font-size:13px; font-weight:500; border-left:1px solid var(--color-border); border-right:1px solid var(--color-border);"
                [style.height.px]="h()">
          <span class="material-icons" style="font-size:16px; color:var(--color-muted-foreground)">calendar_today</span>
          <span>{{ monthsLong[value().month] }} {{ value().year }}</span>
          @if (isCurrent()) {
            <span class="pill pill-ok" style="padding:1px 6px; font-size:10px">Actual</span>
          }
          <span class="material-icons" style="font-size:16px; color:var(--color-muted-foreground)">expand_more</span>
        </button>
        <button class="btn btn-chrome btn-icon btn-sm" type="button" (click)="shift(1)"
                [style.width.px]="h()" [style.height.px]="h()" style="border-radius:0;" aria-label="Mes siguiente">
          <span class="material-icons">chevron_right</span>
        </button>
      </div>

      @if (open()) {
        <div style="position:absolute; top:calc(100% + 6px); left:0; z-index:20; background:#fff; border:1px solid var(--color-border); border-radius:var(--radius-lg); box-shadow:var(--shadow-xl); padding:12px; min-width:280px;">
          <div class="row" style="justify-content:space-between; margin-bottom:10px;">
            <button class="btn btn-chrome btn-icon btn-sm" type="button" (click)="shiftYear(-1)">
              <span class="material-icons">chevron_left</span>
            </button>
            <b style="font-size:14px">{{ value().year }}</b>
            <button class="btn btn-chrome btn-icon btn-sm" type="button" (click)="shiftYear(1)">
              <span class="material-icons">chevron_right</span>
            </button>
          </div>
          <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:4px;">
            @for (m of monthsShort; track $index) {
              <button type="button" (click)="pick($index)"
                      [style.height.px]="36"
                      [style.border]="'1px solid'"
                      [style.borderColor]="$index === value().month ? 'var(--color-foreground)' : 'transparent'"
                      [style.background]="$index === value().month ? 'var(--color-foreground)' : 'transparent'"
                      [style.color]="$index === value().month ? '#fff' : 'var(--color-foreground)'"
                      style="font-family:inherit; font-size:13px; font-weight:500; border-radius:var(--radius-md); cursor:pointer; position:relative;">
                {{ m }}
                @if ($index === 2 && value().year === 2026 && value().month !== 2) {
                  <span class="dot dot-ok" style="position:absolute; top:4px; right:4px;"></span>
                }
              </button>
            }
          </div>
          <hr style="border:none; border-top:1px solid var(--color-neutral-100); margin:12px 0;">
          <div class="row" style="justify-content:space-between">
            <button class="btn btn-ghost btn-sm" type="button" (click)="pickCurrent()">Período actual</button>
            <button class="btn btn-outline btn-sm" type="button" (click)="open.set(false)">Cerrar</button>
          </div>
        </div>
      }
    </div>
  `
})
export class PeriodPickerComponent {
  readonly value = input.required<Period>();
  readonly size = input<'sm' | 'md'>('md');
  readonly changed = output<Period>();

  readonly monthsShort = MONTHS_SHORT;
  readonly monthsLong = MONTHS_LONG;
  readonly open = signal(false);
  private readonly host = inject(ElementRef);

  h() { return this.size() === 'sm' ? 30 : 36; }
  isCurrent() { return this.value().month === 2 && this.value().year === 2026; }

  @HostListener('document:mousedown', ['$event'])
  onDocClick(ev: MouseEvent) {
    if (!this.open()) return;
    if (!this.host.nativeElement.contains(ev.target)) this.open.set(false);
  }

  shift(d: number) {
    const v = this.value();
    let m = v.month + d, y = v.year;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    this.changed.emit({ month: m, year: y });
  }
  shiftYear(d: number) {
    this.changed.emit({ ...this.value(), year: this.value().year + d });
  }
  pick(month: number) {
    this.changed.emit({ ...this.value(), month });
    this.open.set(false);
  }
  pickCurrent() {
    this.changed.emit({ month: 2, year: 2026 });
    this.open.set(false);
  }
}
