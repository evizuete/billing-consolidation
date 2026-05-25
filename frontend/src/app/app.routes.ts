import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';

/**
 * All authenticated routes share a single guard so we don't have to
 * sprinkle `canActivate: [authGuard]` across 22 entries. In MSAL mode
 * the guard blocks navigation until the user has an active account
 * (triggering login redirect). In dev bypass, the guard always allows.
 *
 * The /perfil route is also under the guard.
 */
export const APP_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'cadenas' },

  {
    path: '',
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      // Fase 2: datos reales del backend
      { path: 'cadenas', loadComponent: () => import('./screens/cadenas-list/cadenas-list.component').then(m => m.CadenasListComponent) },
      { path: 'cadenas/nueva', loadComponent: () => import('./screens/cadena-nueva/cadena-nueva.component').then(m => m.CadenaNuevaComponent) },
      { path: 'cadenas/:id/cambiar-operador', loadComponent: () => import('./screens/cambiar-operador/cambiar-operador.component').then(m => m.CambiarOperadorComponent) },
      { path: 'cadenas/:id', loadComponent: () => import('./screens/cadena-detail/cadena-detail.component').then(m => m.CadenaDetailComponent) },
      { path: 'cadenas/:id/widget', loadComponent: () => import('./screens/widget/widget.component').then(m => m.WidgetScreenComponent) },
      { path: 'cadenas/:id/acuerdos', loadComponent: () => import('./screens/cadena-acuerdos/cadena-acuerdos.component').then(m => m.CadenaAcuerdosComponent) },
      { path: 'cadenas/:id/acuerdos/:agreement_id', loadComponent: () => import('./screens/acuerdo-detail/acuerdo-detail.component').then(m => m.AcuerdoDetailComponent) },
      { path: 'catalogo-at', loadComponent: () => import('./screens/catalogo-at/catalogo-at.component').then(m => m.CatalogoAtComponent) },
      { path: 'widgets/salud', loadComponent: () => import('./screens/widgets-salud/widgets-salud.component').then(m => m.WidgetsSaludComponent) },
      { path: 'widgets/salud/:widget_id', loadComponent: () => import('./screens/widget-timeline/widget-timeline.component').then(m => m.WidgetTimelineComponent) },
      { path: 'catalogos', loadComponent: () => import('./screens/catalogos/catalogos.component').then(m => m.CatalogosComponent) },

      // Fase 4: pedidos + facturas + reconciliación
      { path: 'cadenas/:id/pedidos', loadComponent: () => import('./screens/pedidos/pedidos.component').then(m => m.PedidosComponent) },
      { path: 'cadenas/:id/facturas', loadComponent: () => import('./screens/facturas-list/facturas-cadena.component').then(m => m.FacturasCadenaComponent) },
      { path: 'cadenas/:id/facturas/nueva', loadComponent: () => import('./screens/factura-upload/factura-upload.component').then(m => m.FacturaUploadComponent) },
      { path: 'reconciliaciones/:id', loadComponent: () => import('./screens/reconciliacion-detail/reconciliacion-detail.component').then(m => m.ReconciliacionDetailComponent) },

      // Visibility: dashboard real
      { path: 'operadores', loadComponent: () => import('./screens/operaciones-dashboard/operaciones-dashboard.component').then(m => m.OperacionesDashboardComponent) },
      { path: 'operadores/mock', loadComponent: () => import('./screens/operadores-list/operadores-list.component').then(m => m.OperadoresListComponent) },
      { path: 'operadores/nuevo', loadComponent: () => import('./screens/operador-alta/operador-alta.component').then(m => m.OperadorAltaComponent) },
      { path: 'operadores/:id/contrato/nuevo', loadComponent: () => import('./screens/contrato-nuevo/contrato-nuevo.component').then(m => m.ContratoNuevoComponent) },
      { path: 'operadores/:id', loadComponent: () => import('./screens/operador-detail/operador-detail.component').then(m => m.OperadorDetailComponent) },

      // Disputas reales
      { path: 'disputas', loadComponent: () => import('./screens/disputas/disputas-list.component').then(m => m.DisputasListComponent) },
      { path: 'disputas/:id', loadComponent: () => import('./screens/disputas/disputa-detail.component').then(m => m.DisputaDetailComponent) },

      { path: 'tarificacion', loadComponent: () => import('./screens/tarificacion/tarificacion.component').then(m => m.TarificacionComponent) },

      // Config + Perfil
      { path: 'configuracion', loadComponent: () => import('./screens/configuracion/configuracion.component').then(m => m.ConfiguracionComponent) },
      { path: 'perfil', loadComponent: () => import('./screens/perfil/perfil.component').then(m => m.PerfilComponent) },
    ],
  },

  { path: '**', redirectTo: 'cadenas' }
];
