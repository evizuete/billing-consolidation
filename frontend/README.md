# Yodeyma · Facturas de Transportistas — Frontend

App Angular 18 standalone (signals + control flow nuevo).

**Estado actual: Fase 2.** Las pantallas nuevas (`/cadenas`, `/cadenas/:id`, `/catalogo-at`) consumen el backend FastAPI con los datos reales del proyecto (27 cadenas, 25 conceptos AT, 34 sub-conceptos, matriz país × concepto). Las pantallas antiguas (`/operadores`, `/facturas`, `/disputas`, `/configuracion`) siguen vivas como demo con mock data hasta que se integren con el widget de la Fase 3.

## Cómo arrancar

```bash
# 1. Arranca el backend en otra terminal
cd ../yodeyma-backend
pip install -r requirements.txt
python -m app.seed.load
uvicorn app.main:app --reload  # http://127.0.0.1:8000

# 2. Arranca el frontend
npm install
npm start
```

Se abre en http://localhost:4200/ — verás las cadenas reales si el backend está arrancado, o un panel de error explicativo si no.

## Rutas

### Datos reales (Fase 2)
| Ruta | Pantalla |
|---|---|
| `/cadenas` | Listado de las 27 cadenas con filtros por país/divisa/supervisora |
| `/cadenas/:id` | Detalle con tabs: General · Conceptos AT (toggle activo/inactivo con persistencia en backend) · Integración · Widget |
| `/catalogo-at` | Catálogo formal de los 25 AT y sus 34 sub-conceptos con filtros |

### Demo legacy (Fase 0)
Operadores, Tarificación, Facturas, Disputas, Configuración — mock data, sin backend.

## Arquitectura

- **Standalone components** en todas las pantallas y piezas reutilizables (no se usan NgModules).
- **Signals** (`signal`, `computed`) para todo el estado local de pantallas: filtros, tabs, selecciones, wizard, etc.
- **Control flow nuevo** (`@if`, `@for`, `@switch`, `@let`) en todas las plantillas.
- **Router** con `provideRouter`, rutas hijas y parámetros (`/operadores/:id`, `/facturas/:id`, `/disputas/:id`, `/operadores/:id/contrato/nuevo`).
- **Estilos globales**: los tres CSS originales (`colors-and-type.css`, `kit.css`, `app.css`) más un pequeño `global.css` con tweaks de aplicación. Carga de tipografía Figtree + Material Icons en `index.html`.
- **Mock data** en `src/app/core/mock-data.ts` — equivalente exacto al `data.js` original.
- **Servicio de tweaks** (`TweaksService`) con signals para el panel flotante (estilo del Δ, densidad de tablas).
- **`@HostListener`** y `effect()` para sincronizar la clase `density-*` en `<body>`.

## Estructura

```
src/
├── index.html
├── main.ts
├── styles/
│   ├── colors-and-type.css   # tokens, paleta, tipos
│   ├── kit.css               # botones, badges, cards, tabs, inputs
│   ├── app.css               # page, KPI, tabla, semáforo, wizard, pdf-preview
│   └── global.css            # body density, app layout
├── favicon.svg
└── app/
    ├── app.component.ts
    ├── app.routes.ts
    ├── core/
    │   ├── mock-data.ts        # APP_DATA equivalente
    │   ├── models.ts           # interfaces de dominio
    │   ├── data.service.ts     # acceso a mock data
    │   └── tweaks.service.ts   # estado del panel de tweaks
    ├── shared/                 # componentes compartidos
    │   ├── header.component.ts
    │   ├── aside.component.ts
    │   ├── breadcrumb.component.ts
    │   ├── page-head.component.ts
    │   ├── kpi.component.ts
    │   ├── pill.component.ts
    │   ├── delta-cell.component.ts
    │   ├── dropzone.component.ts
    │   ├── toggle.component.ts
    │   ├── tabs-pill.component.ts
    │   ├── period-picker.component.ts
    │   ├── pending-actions.component.ts
    │   ├── carrier-mark.component.ts
    │   ├── yodeyma-mark.component.ts
    │   ├── tweaks-panel.component.ts
    │   ├── notifications-popover.component.ts
    │   └── profile-popover.component.ts
    └── screens/
        ├── operadores-list/
        ├── operador-detail/
        ├── operador-alta/
        ├── contrato-nuevo/
        ├── tarificacion/
        ├── facturas-list/
        ├── factura-nueva/
        ├── factura-comparacion/
        ├── disputas-list/
        ├── disputa-detail/
        └── configuracion/
```

## Rutas

| Ruta                                      | Pantalla                               |
|-------------------------------------------|----------------------------------------|
| `/`                                       | redirige a `/operadores`               |
| `/operadores`                             | Lista de operadores + dashboard        |
| `/operadores/nuevo`                       | Wizard de alta (5 pasos)               |
| `/operadores/:id`                         | Detalle con 6 tabs                     |
| `/operadores/:id/contrato/nuevo`          | Subir contrato/adenda + extracción     |
| `/tarificacion`                           | Motor de cálculo                       |
| `/facturas`                               | Lista de facturas del período          |
| `/facturas/nueva`                         | Subir factura + extracción asistida    |
| `/facturas/:id`                           | Comparación factura vs estimado        |
| `/disputas`                               | Lista de disputas                      |
| `/disputas/:id`                           | Detalle disputa + aprobación interna   |
| `/configuracion`                          | Config global (4 secciones)            |

## Panel de tweaks

Flotante en la esquina inferior derecha (igual que el diseño). Permite cambiar:
- Estilo del Δ en tablas (dot / chip / arrow / bar)
- Densidad de tablas (compact / comfy / cozy)
- Saltos rápidos a cada pantalla del prototipo
