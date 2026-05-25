# Yodeyma · Facturas de Transportistas — Backend

API REST en Python/FastAPI.

**Estado: Fase 4.** Sobre los widgets de tarificación (Fase 3), Fase 4 añade el ciclo completo de la factura del operador: **subida + parseo + reconciliación**.

## Fase 4 en una frase

> Subes la factura del operador → el sistema la parsea (LLM la primera vez, plantilla guardada las siguientes) → ejecuta el widget activo sobre los pedidos del período → cruza estimado contra facturado → produce una reconciliación con líneas clasificadas (OK / discrepancia / no facturado / extra) → permite abrir disputas → alimenta `WidgetHealth` para detectar drift.

## Arrancar

```bash
pip install -r requirements.txt
export ANTHROPIC_API_KEY=sk-ant-...      # API key
python -m app.seed.load                  # cadenas + catálogo AT
python -m app.seed.shipments_demo        # pedidos demo (opcional)
uvicorn app.main:app --reload            # http://localhost:8000
```

Swagger UI: <http://localhost:8000/docs>

> `ANTHROPIC_API_KEY` solo es necesaria para (a) generar widgets nuevos
> (Fase 3) y (b) parsear facturas en PDF/Excel sin plantilla guardada.
> El parser de CSV no la necesita.

## Endpoints clave de Fase 4

### Pedidos
- `GET  /chains/{id}/shipments?start=&end=` listar
- `GET  /chains/{id}/shipments/count?start=&end=` resumen
- `POST /chains/{id}/shipments/import` (multipart XLSX/CSV)

### Facturas
- `POST /chains/{id}/invoices/upload` (multipart PDF/XLSX/CSV) — parsea, guarda + plantilla si es nueva
- `GET  /chains/{id}/invoices` listar
- `GET  /invoices/{id}` cabecera
- `GET  /invoices/{id}/lines` líneas
- `GET  /operators/{operator_id}/invoice-templates` plantillas aprendidas
- `PUT  /invoice-templates/{id}` editar manualmente

### Reconciliación
- `POST /chains/{id}/invoices/{id}/reconcile` — el core: ejecuta el widget activo, cruza, persiste, actualiza `WidgetHealth`
- `GET  /chains/{id}/reconciliations` listar
- `GET  /reconciliations/{id}` detalle con todas las líneas
- `POST /reconciliations/{id}/lines/{line_id}/dispute` abrir disputa a partir de una línea

## Repositorio de pedidos: integración con Axapta/BC

`app/shipments/repository.py` define la interfaz:

```python
class ShipmentRepository(ABC):
    def list_for_period(self, chain_id: str, start: date, end: date) -> list[Shipment]: ...
    def find_by_tracking(self, chain_id: str, tracking: str) -> Shipment | None: ...
```

Hoy solo está `LocalShipmentRepository` (lee de la tabla local).
**Para conectar Axapta:** crear `AxaptaShipmentRepository(ShipmentRepository)` que traduce las filas reales al DTO canónico `Shipment` (campos `weight_kg`, `cp`, `zone`, `service`, `payment_type`, `country_iso`...). Punto único de cambio: `get_shipment_repository()`. El resto del sistema (widget, matching, UI) no se entera.

Igual para Business Central (US-MANIFEST).

## Parser híbrido de facturas

`app/invoices/parser.py`. Estrategia:

1. **Plantilla guardada primero.** Si este operador tiene `OperatorInvoiceTemplate` con un fingerprint que coincide con el archivo, se aplica deterministamente.
2. **LLM como fallback.** Si no hay plantilla aplicable (formato nuevo o sin huella conocida), se llama a Claude API con el documento y un esquema JSON estricto. Lo que el LLM extrae se valida contra el total de la factura (±1%).
3. **CSV heurístico.** Para CSV sin plantilla se intentan alias de columnas (`tracking`, `amount`, `concept`, ...) sin necesidad de LLM.

**Cada factura parseada por LLM genera automáticamente una plantilla** (con fingerprint del PDF/XLSX). La siguiente factura del mismo operador en el mismo formato ya no llama al LLM — coste fijo amortizado.

## Algoritmo de matching

`app/reconciliation/matching.py`. Cuatro fases:

1. **Por tracking** (unitarias): se cruzan 1:1 con `Shipment.tracking`.
2. **Agregadas prorrateadas por peso**: las líneas sin tracking (ej. "Recargo combustible marzo 105 €") se reparten entre los pedidos del período proporcionalmente al peso de cada uno.
3. **Faltantes**: pedido con estimado > 0 sin línea en factura → `missing_in_invoice`.
4. **Extras**: tracking en factura que no existe en pedidos → `extra_in_invoice`.

La tolerancia (`abs`, `pct`) vive en `params.json` del widget activo. Por defecto: 0,50 € y 2 %. Una discrepancia se considera "match" si está por debajo de alguno de los dos umbrales.

## WidgetHealth

Cada reconciliación actualiza la salud del widget para el período:

- `lines_processed`, `lines_within_tolerance`
- `coverage_at_codes` (qué AT-codes se activaron en este lote)
- `drift_alert = true` si < 80 % entran en tolerancia (con > 20 pedidos)

Esto es la entrada de **Fase 5** (drift detection + auto-generación de tests reales).

## Tabla resumen Fase 4

| Concepto              | Dónde vive                                 |
|-----------------------|---------------------------------------------|
| Shipment              | `app/models.py: Shipment`                  |
| Invoice + InvoiceLine | `app/models.py: Invoice, InvoiceLine`      |
| OperatorInvoiceTemplate | `app/models.py: OperatorInvoiceTemplate` |
| Reconciliation + RL   | `app/models.py: Reconciliation, ReconciliationLine` |
| Dispute               | `app/models.py: Dispute`                   |
| Parser híbrido        | `app/invoices/parser.py`                   |
| Repo de pedidos       | `app/shipments/repository.py`              |
| Batch del widget      | `app/reconciliation/batch.py`              |
| Motor de matching     | `app/reconciliation/matching.py`           |
| Endpoints             | `app/api/{shipments,invoices,reconciliations}.py` |

## Workflow de widget (Fase 3, sin cambios)

```
candidate ──publish-shadow──▶ shadow ──promote-active──▶ active
                                                            │
                                                            ▼
                                                       archived
```

Solo el Operations Manager (`María Esteban`) puede promover a `active`.

## Pruebas E2E

```bash
# Backend completo + reconciliación
python -m app.seed.load
python -m app.seed.shipments_demo
uvicorn app.main:app --reload &
# Sigue los pasos en frontend o llama directo a /chains/it-bartolini/invoices/upload + /reconcile
```
