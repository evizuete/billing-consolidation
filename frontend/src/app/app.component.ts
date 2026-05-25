import { Component, ChangeDetectionStrategy, signal, inject } from '@angular/core';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { HeaderComponent } from './shared/header.component';
import { AsideComponent } from './shared/aside.component';
import { TweaksPanelComponent } from './shared/tweaks-panel.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, HeaderComponent, AsideComponent, TweaksPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app">
      <app-header (menu)="drawer.set(true)"/>
      <app-aside [open]="drawer()" [route]="route()" (closed)="drawer.set(false)"/>
      <router-outlet/>
      <app-tweaks-panel/>
    </div>
  `
})
export class AppComponent {
  readonly drawer = signal(false);
  readonly route = signal<string>('/operadores');

  constructor() {
    const router = inject(Router);
    router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd)
    ).subscribe(e => {
      this.route.set(e.urlAfterRedirects || e.url);
    });
  }
}
