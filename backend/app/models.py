"""
Domain models for Yodeyma · Facturas de Transportistas backend.

We use SQLModel so the same class is both the SQLAlchemy table and the
Pydantic schema returned by FastAPI. Where the API shape differs from the
table shape we add explicit *Read / *Create variants.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Optional, List
from sqlmodel import Field, Relationship, SQLModel, Column, JSON


# ─────────────────────────────────────────────────────────────────────
# Catálogos
# ─────────────────────────────────────────────────────────────────────
class Country(SQLModel, table=True):
    """ISO country plus default currency and the Yodeyma local entity that
    invoices its operations."""
    iso: str = Field(primary_key=True, max_length=2)
    name_es: str
    currency: str = Field(max_length=3)
    yodeyma_entity_code: Optional[str] = Field(default=None, max_length=20)


class YodeymaEntity(SQLModel, table=True):
    """Razón social local de Yodeyma a la que se facturan las operaciones de
    los 3PL/transportistas (YIT, YBEL, YGBR, YPL, YRU, YUSA, …)."""
    code: str = Field(primary_key=True, max_length=20)
    legal_name: str
    country_iso: Optional[str] = Field(default=None, foreign_key="country.iso")
    vat_number: Optional[str] = None


class Supervisor(SQLModel, table=True):
    """Persona interna de Yodeyma responsable operativa de una o varias
    cadenas. Sale del Esquema de Flujo."""
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    email: Optional[str] = None


class Operator3PL(SQLModel, table=True):
    """Operador logístico (warehouse + fulfillment). Ej: Distrimedia, BRT
    Logistics, Pick&Pack, NoLimit, Manifest…

    Fase Config:
      - `timezone` (IANA, ej. 'Europe/Rome') se usa para convertir las fechas
        de envíos y facturas a la zona del operador antes de asignarlas a un
        período. Por defecto 'Europe/Madrid'.
      - `fiscal_period_start_day` (1..28) es el día del mes en que empieza
        el ciclo de facturación. 1 = mes natural. 15 = del 15 al 14 del mes
        siguiente. Limitamos a 28 para evitar líos con febrero.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(max_length=40, unique=True)
    name: str
    legal_name: Optional[str] = None
    timezone: str = Field(default="Europe/Madrid", max_length=64)
    fiscal_period_start_day: int = Field(default=1, ge=1, le=28)


class LastMileCarrier(SQLModel, table=True):
    """Transportista de última milla. Ej: DPD, PostNL, UPS-COD, SPS, PPL,
    GLS, SEUR, BRT Corriere, Vanipack, Meest, Express One…"""
    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(max_length=40, unique=True)
    name: str


# ─────────────────────────────────────────────────────────────────────
# Catálogo de conceptos AT (Adicional Transporte)
# ─────────────────────────────────────────────────────────────────────
class ATConcept(SQLModel, table=True):
    """Concepto AT raíz (AT01..AT25). Catálogo maestro."""
    code: str = Field(primary_key=True, max_length=10)
    description: str
    notes: Optional[str] = None
    validated_by_luigi: bool = False


class ATSubconcept(SQLModel, table=True):
    """Sub-concepto (AT0101, AT0102, …). Cada AT raíz tiene 1..N subconceptos.
    Incluye metadatos para que el LLM sepa qué pedirle al contrato."""
    code: str = Field(primary_key=True, max_length=10)
    parent_code: str = Field(foreign_key="atconcept.code", max_length=10)
    description: str
    # Capturado de las hojas Configuracion AT*:
    general_code: Optional[str] = Field(default=None, max_length=10, description="TT01, CD01, FL01, RT01…")
    general_concept: Optional[str] = None
    params: Optional[List[dict]] = Field(default=None, sa_column=Column(JSON))
    info_available: Optional[str] = None
    direct_calculation: Optional[str] = None  # "SI" / "NO" / "Se podria"
    estimated_calculation: Optional[str] = None


class ATCountryApplicability(SQLModel, table=True):
    """Marca X en la matriz Resumen Operadores TRNSP. Indica que un sub-
    concepto se aplica en un país (o columna del Excel — pueden ser
    agrupaciones como 'Paises Báticos')."""
    id: Optional[int] = Field(default=None, primary_key=True)
    subconcept_code: str = Field(foreign_key="atsubconcept.code")
    country_label: str  # tal cual aparece en el Excel
    country_iso: Optional[str] = Field(default=None, foreign_key="country.iso", index=True)


# ─────────────────────────────────────────────────────────────────────
# Cadenas: la entidad central del nuevo modelo
# ─────────────────────────────────────────────────────────────────────
class Chain(SQLModel, table=True):
    """País × Operador Logístico × N transportistas de última milla ×
    Empresa Yodeyma local que recibe la factura.

    Ej: it-bartolini → Italia × BRT Logistics × BRT Corriere → YIT.
    """
    id: str = Field(primary_key=True, max_length=50)
    country_iso: str = Field(foreign_key="country.iso")
    operator_3pl_id: int = Field(foreign_key="operator3pl.id")
    yodeyma_entity_code: Optional[str] = Field(default=None, foreign_key="yodeymaentity.code")
    supervisor_id: Optional[int] = Field(default=None, foreign_key="supervisor.id")
    invoiced_by: Optional[str] = None  # texto libre del Excel: "BRT Logistics/BRT Corriere"
    notes: Optional[str] = None
    # Soft-delete: cuando is_active=False la cadena queda en BD pero deja de
    # aparecer en listados, no admite nuevas facturas ni reconciliaciones,
    # y su widget activo (si lo había) se archiva. Los datos históricos
    # (reconciliaciones pasadas, pedidos, disputas) siguen intactos.
    is_active: bool = True
    deactivated_at: Optional[datetime] = None
    deactivated_by: Optional[str] = None
    deactivation_reason: Optional[str] = None


class ChainCarrierLink(SQLModel, table=True):
    """N transportistas por cadena (1 cadena puede tener varios — Distrimedia
    usa DPD + UPS-COD; NoLimit-AT usa Express One + ATPost…)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id")
    carrier_id: int = Field(foreign_key="lastmilecarrier.id")


class ChainATConfig(SQLModel, table=True):
    """Conceptos AT activos para una cadena concreta. Permite override
    respecto a la matriz país por defecto."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    subconcept_code: str = Field(foreign_key="atsubconcept.code")
    active: bool = True
    note: Optional[str] = None


class ChainIntegrationStatus(SQLModel, table=True):
    """Kanban implícito del Esquema de Flujo: Label / Tracking / Facturación."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    layer: str  # "label" / "tracking" / "invoicing"
    status: str  # "ok" / "pending" / "not_applicable"
    channel: Optional[str] = None  # "FTP Yodeyma" / "FTP cliente" / "API" / "Email"
    note: Optional[str] = None


# ─────────────────────────────────────────────────────────────────────
# Widgets (motores de tarificación generados por LLM)
#
# Estados:
#   - candidate: recién generado por el LLM, no productivo
#   - shadow:    calcula estimados en paralelo, NO oficiales
#   - active:    el productivo (uno por chain × kind)
#   - archived:  versión histórica
#
# Invariante: a lo sumo 1 shadow + 1 active simultáneos por widget.
# ─────────────────────────────────────────────────────────────────────
class Widget(SQLModel, table=True):
    """Un acuerdo contractual por cadena × tipo (transport / warehouse).

    Nota: la tabla se llama 'widget' por compatibilidad con datos existentes,
    pero conceptualmente desde Fase B representa un **Acuerdo** (Agreement)
    con período de validez, prioridad y modo de combinación. La UI lo expone
    como "acuerdo"; el código interno mantiene el nombre 'Widget' temporalmente.

    Campos de acuerdo (Fase B.1):
      - `name`: nombre legible del acuerdo (ej. "Contrato base 2026")
      - `valid_from`, `valid_to`: rango de validez. valid_to=None → sin fin.
      - `priority` (1..5): desempata cuando hay varios overrides vigentes.
      - `mode`: 'additive' | 'override'. Política de combinación con otros.
      - `at_codes_covered`: lista de AT codes que cubre, detectada por LLM
        al generar y revisable por el usuario.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    kind: str  # "transport" / "warehouse"
    active_version_id: Optional[int] = None  # FK lazy a la versión activa
    shadow_version_id: Optional[int] = None  # FK lazy a la versión en shadow
    created_at: datetime = Field(default_factory=datetime.utcnow)
    # Fase B.1 — campos de acuerdo
    name: Optional[str] = Field(default=None, max_length=120)
    valid_from: Optional[date] = None
    valid_to: Optional[date] = None
    priority: int = Field(default=3, ge=1, le=5)
    mode: str = Field(default="additive")  # additive | override
    at_codes_covered: Optional[List[str]] = Field(default=None, sa_column=Column(JSON))


class WidgetVersion(SQLModel, table=True):
    """Cada generación (regeneración) produce una nueva versión. Conserva el
    script Python, los parámetros JSON, el schema de los parámetros, y los
    metadatos del contrato origen."""
    id: Optional[int] = Field(default=None, primary_key=True)
    widget_id: int = Field(foreign_key="widget.id", index=True)
    version_label: str  # "v2026.1"
    status: str = "candidate"  # candidate | shadow | active | archived
    effective_from: Optional[date] = None
    script_path: str  # ruta al .py en disco
    params_path: str  # ruta al .json
    schema_path: str  # ruta al schema.json (para generar formulario)
    contract_filename: Optional[str] = None
    tariffs_filename: Optional[str] = None
    generation_log: Optional[str] = None
    llm_model: Optional[str] = None  # claude-sonnet-4-x, etc.
    detected_at_codes: Optional[List[str]] = Field(default=None, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=datetime.utcnow)
    created_by: Optional[str] = None
    published_by: Optional[str] = None
    published_at: Optional[datetime] = None
    archived_at: Optional[datetime] = None
    archived_reason: Optional[str] = None


class WidgetTest(SQLModel, table=True):
    """Caso de prueba por widget:
       - kind='synthetic' → extraído del contrato por el LLM, validable de inmediato
       - kind='real'      → autogenerado al procesar una factura real (línea + total
                            ya conocido). No editable manualmente.
       - kind='manual'    → añadido a mano por operaciones."""
    id: Optional[int] = Field(default=None, primary_key=True)
    widget_id: int = Field(foreign_key="widget.id", index=True)
    name: str
    kind: str = "manual"  # synthetic | real | manual
    input_line: dict = Field(sa_column=Column(JSON))
    expected_total: float
    expected_breakdown: Optional[List[dict]] = Field(default=None, sa_column=Column(JSON))
    tolerance_abs: float = 0.01
    tolerance_pct: float = 0.5
    invoice_id: Optional[str] = None  # si kind='real', referencia a la factura origen
    note: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)


class WidgetTestResult(SQLModel, table=True):
    """Resultado de la última ejecución de un test sobre una versión concreta."""
    id: Optional[int] = Field(default=None, primary_key=True)
    test_id: int = Field(foreign_key="widgettest.id", index=True)
    version_id: int = Field(foreign_key="widgetversion.id", index=True)
    passed: bool
    actual_total: Optional[float] = None
    delta_abs: Optional[float] = None
    delta_pct: Optional[float] = None
    error_message: Optional[str] = None
    breakdown: Optional[List[dict]] = Field(default=None, sa_column=Column(JSON))
    ran_at: datetime = Field(default_factory=datetime.utcnow)


class WidgetHealth(SQLModel, table=True):
    """Métricas agregadas del widget para un período mensual concreto.
    Se actualiza al procesar cada factura real."""
    id: Optional[int] = Field(default=None, primary_key=True)
    widget_id: int = Field(foreign_key="widget.id", index=True)
    period_yyyymm: str  # "2026-03"
    lines_processed: int = 0
    lines_within_tolerance: int = 0
    coverage_at_codes: Optional[List[str]] = Field(default=None, sa_column=Column(JSON))
    drift_alert: bool = False
    drift_reason: Optional[str] = None
    updated_at: datetime = Field(default_factory=datetime.utcnow)


class WidgetAuditLog(SQLModel, table=True):
    """Registro inmutable de operaciones críticas sobre un widget."""
    id: Optional[int] = Field(default=None, primary_key=True)
    widget_id: int = Field(foreign_key="widget.id", index=True)
    version_id: Optional[int] = Field(default=None, foreign_key="widgetversion.id")
    action: str  # generate | publish_shadow | promote_active | archive | edit_params | run_tests
    actor: Optional[str] = None
    details: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    at: datetime = Field(default_factory=datetime.utcnow)


class CatalogAuditLog(SQLModel, table=True):
    """Registro inmutable de cambios en los catálogos de referencia
    (operadores 3PL, transportistas última milla, empresas Yodeyma,
    supervisoras). Una entrada por campo modificado, igual que
    ChainAuditLog. También cubre create/delete.

    `entity_type` es el discriminador: 'operator_3pl' | 'last_mile_carrier'
    | 'yodeyma_entity' | 'supervisor'. `entity_id` es string para soportar
    los códigos no-numéricos (YIT, YES…) de las empresas Yodeyma.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    entity_type: str = Field(index=True)
    entity_id: str = Field(index=True)
    action: str  # create | update | delete
    field: Optional[str] = None
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    actor: Optional[str] = None
    at: datetime = Field(default_factory=datetime.utcnow)
    details: Optional[dict] = Field(default=None, sa_column=Column(JSON))


class ChainAuditLog(SQLModel, table=True):
    """Registro inmutable de cambios sobre una cadena. Una entrada por campo
    modificado (o por bloque cuando el cambio es de múltiples campos en una
    sola operación atómica)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    action: str  # edit_general | toggle_at | edit_at_note | ...
    field: Optional[str] = None  # "supervisor_id" | "notes" | "AT0101" | ...
    old_value: Optional[str] = None  # serializado a string para uniformidad
    new_value: Optional[str] = None
    actor: Optional[str] = None
    details: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    at: datetime = Field(default_factory=datetime.utcnow)


# ─────────────────────────────────────────────────────────────────────
# Entidades de ecosistema (lectura, no críticas para esta fase)
# ─────────────────────────────────────────────────────────────────────
class System(SQLModel, table=True):
    """Aplicación o BBDD del ecosistema (Axapta, Business Central…)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    modules: Optional[str] = None
    engine: Optional[str] = None
    deployment: Optional[str] = None
    scope: Optional[str] = None
    notes: Optional[str] = None


# ─────────────────────────────────────────────────────────────────────
# Shipments (pedidos): DTO canónico que come el widget.
#
# IMPORTANTE: estos campos son los que use el widget, no los que tenga
# Axapta. Habrá un adapter Axapta → Shipment cuando llegue el momento.
# Aquí mantenemos una tabla local con shape canónico que se puede
# poblar manualmente vía Excel o por adapter futuro.
# ─────────────────────────────────────────────────────────────────────
class Shipment(SQLModel, table=True):
    """Una expedición real de Yodeyma. Identifica por tracking + cadena.
    Esto es lo que el widget come como `line`."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    tracking: str = Field(index=True)
    shipped_at: date = Field(index=True)
    weight_kg: float
    cp: str  # código postal destino
    country_iso: str
    zone: Optional[str] = None  # zona logística del operador (Norte/Centro/Sur/...)
    service: str = "Standard"   # Standard / Express / Premium
    payment_type: str = "prepaid"  # prepaid / cod_cash / cod_card
    declared_value: float = 0.0
    order_type: Optional[str] = None  # B2C / B2B / retorno / muestra
    order_ref: Optional[str] = None   # referencia interna del pedido en Axapta
    raw_data: Optional[dict] = Field(default=None, sa_column=Column(JSON))


# ─────────────────────────────────────────────────────────────────────
# Facturas del operador y reconciliación
# ─────────────────────────────────────────────────────────────────────
class Invoice(SQLModel, table=True):
    """Factura del operador 3PL (cabecera)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    invoice_number: str
    issued_at: date
    period_yyyymm: str  # "2026-03" — período al que aplica
    total_amount: float
    currency: str = "EUR"
    source_filename: Optional[str] = None
    source_format: Optional[str] = None  # pdf / xlsx / csv / json
    parsed_by_llm: bool = False
    template_id: Optional[int] = Field(default=None, foreign_key="operatorinvoicetemplate.id")
    status: str = "uploaded"  # uploaded | parsed | reconciled | disputed | closed
    created_at: datetime = Field(default_factory=datetime.utcnow)
    created_by: Optional[str] = None


class InvoiceLine(SQLModel, table=True):
    """Línea individual de la factura. Puede ser por tracking (línea unitaria)
    o agregada por concepto (línea mensual)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    invoice_id: int = Field(foreign_key="invoice.id", index=True)
    line_kind: str = "unit"  # unit | aggregate
    tracking: Optional[str] = Field(default=None, index=True)
    concept_code: Optional[str] = None  # AT0101, AT0301, ... mapeado por el LLM
    concept_text: Optional[str] = None  # texto original del operador
    amount: float
    quantity: Optional[float] = None  # útil para agregadas: "45 envíos"
    raw: Optional[dict] = Field(default=None, sa_column=Column(JSON))


class OperatorInvoiceTemplate(SQLModel, table=True):
    """Plantilla aprendida para parsear facturas de un operador.

    Se guarda la primera vez que el LLM extrae bien una factura, y se
    reusa para las siguientes del mismo operador (sin LLM) si la
    estructura coincide. Operaciones puede editar el JSON manualmente.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    operator_3pl_id: int = Field(foreign_key="operator3pl.id", index=True)
    name: str  # "Distrimedia 2026 v1"
    file_format: str  # pdf | xlsx | csv
    fingerprint: Optional[str] = None  # hash de columnas/patrones para detección
    mapping: dict = Field(sa_column=Column(JSON))  # estructura libre por formato
    sample_filename: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    created_by: Optional[str] = None
    times_used: int = 0


class ChainTemplateBlock(SQLModel, table=True):
    """Marca una plantilla como inaplicable para una cadena concreta. La
    plantilla sigue disponible para otras cadenas del mismo operador.

    Se rellena cuando una cadena cambia de operador 3PL: las plantillas del
    operador anterior quedan bloqueadas *para esta cadena* (no a nivel global)
    para que no se intenten aplicar al subir facturas del operador nuevo.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    template_id: int = Field(foreign_key="operatorinvoicetemplate.id", index=True)
    blocked_at: datetime = Field(default_factory=datetime.utcnow)
    blocked_by: Optional[str] = None
    reason: Optional[str] = None  # "operator_changed", "manual", ...


class ChainOperatorHistory(SQLModel, table=True):
    """Histórico inmutable del operador 3PL asignado a una cadena.

    Cada cambio de operador cierra el registro vigente (effective_to = today)
    y crea uno nuevo (effective_from = today, effective_to = NULL).
    También guarda los transportistas última milla que estaban activos en
    ese momento (snapshot, no FK live), porque cambian con el operador y
    el histórico debe quedar congelado.

    En el seed inicial, todas las cadenas existentes obtienen una fila
    con effective_from=fecha del seed para que el sistema sepa desde
    cuándo aplica el operador actual.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    operator_3pl_id: int = Field(foreign_key="operator3pl.id")
    operator_3pl_name_snapshot: str  # para que el histórico no se rompa si renombran al operador
    last_mile_carrier_ids: List[int] = Field(sa_column=Column(JSON))
    last_mile_carrier_names_snapshot: List[str] = Field(sa_column=Column(JSON))
    effective_from: date
    effective_to: Optional[date] = None  # None = vigente
    changed_by: Optional[str] = None
    change_reason: Optional[str] = None
    archived_widget_version_id: Optional[int] = Field(default=None, foreign_key="widgetversion.id")
    blocked_template_ids: List[int] = Field(default_factory=list, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=datetime.utcnow)


class Reconciliation(SQLModel, table=True):
    """Cabecera de la reconciliación de una factura: une la factura con el
    widget version que se usó para producir los estimados."""
    id: Optional[int] = Field(default=None, primary_key=True)
    invoice_id: int = Field(foreign_key="invoice.id", index=True)
    widget_version_id: int = Field(foreign_key="widgetversion.id")
    shipments_count: int
    matched_count: int = 0
    discrepancy_count: int = 0
    missing_in_invoice_count: int = 0
    extra_in_invoice_count: int = 0
    estimated_total: float = 0.0
    invoiced_total: float = 0.0
    delta_abs: float = 0.0
    delta_pct: float = 0.0
    tolerance_abs: float = 0.50
    tolerance_pct: float = 2.0
    ran_at: datetime = Field(default_factory=datetime.utcnow)
    ran_by: Optional[str] = None
    # Fase 5: confirmación explícita que dispara la generación de tests reales.
    # Hasta que esté confirmada, ninguna línea se convierte en WidgetTest.
    confirmed_at: Optional[datetime] = None
    confirmed_by: Optional[str] = None
    confirmation_note: Optional[str] = None
    tests_generated_count: int = 0


class ReconciliationLine(SQLModel, table=True):
    """Una entrada de la reconciliación. Puede tener:
       - shipment + estimate + invoice line(s) → comparación 1:1 o 1:N por agregación
       - solo invoice line (extra_in_invoice)
       - solo shipment (missing_in_invoice)"""
    id: Optional[int] = Field(default=None, primary_key=True)
    reconciliation_id: int = Field(foreign_key="reconciliation.id", index=True)
    status: str  # match | discrepancy | missing_in_invoice | extra_in_invoice
    shipment_id: Optional[int] = Field(default=None, foreign_key="shipment.id")
    tracking: Optional[str] = Field(default=None, index=True)
    invoice_line_ids: Optional[List[int]] = Field(default=None, sa_column=Column(JSON))
    estimated_total: Optional[float] = None
    invoiced_total: Optional[float] = None
    delta_abs: Optional[float] = None
    delta_pct: Optional[float] = None
    breakdown_estimate: Optional[List[dict]] = Field(default=None, sa_column=Column(JSON))
    breakdown_invoice: Optional[List[dict]] = Field(default=None, sa_column=Column(JSON))
    match_mode: Optional[str] = None  # tracking | aggregate_prorated_by_weight
    note: Optional[str] = None


class Dispute(SQLModel, table=True):
    """Disputa abierta a partir de una o más discrepancias."""
    id: Optional[int] = Field(default=None, primary_key=True)
    chain_id: str = Field(foreign_key="chain.id", index=True)
    invoice_id: int = Field(foreign_key="invoice.id", index=True)
    reconciliation_line_id: Optional[int] = Field(default=None, foreign_key="reconciliationline.id")
    title: str
    description: str
    amount_disputed: float
    # amount_resolved is the amount we end up accepting from the operator
    # after negotiation. NULL until a terminal resolution. For accepted=full,
    # equals amount_disputed; for partial, a fraction; for rejected, 0.
    amount_resolved: Optional[float] = None
    status: str = "draft"  # draft | sent | accepted | rejected | partial | closed
    assigned_to: Optional[str] = None   # actor name, defaults to opened_by
    opened_at: datetime = Field(default_factory=datetime.utcnow)
    opened_by: Optional[str] = None
    closed_at: Optional[datetime] = None
    closed_by: Optional[str] = None
    resolution_note: Optional[str] = None


class DisputeEvent(SQLModel, table=True):
    """Línea de timeline de una disputa. Inmutable.

    `kind` distingue:
      - "created"         → la disputa se abrió (uno por disputa)
      - "state_changed"   → cambio de estado (payload: {from, to})
      - "comment"         → comentario visible para todos
      - "internal_note"   → nota interna de Yodeyma (no se mandaría al operador)
      - "amount_proposed" → contraprupuesta de importe (payload: {amount})
      - "assigned"        → cambio de responsable (payload: {from, to})
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    dispute_id: int = Field(foreign_key="dispute.id", index=True)
    kind: str
    actor: Optional[str] = None
    body: Optional[str] = None
    payload: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    at: datetime = Field(default_factory=datetime.utcnow)


# ─────────────────────────────────────────────────────────────────────
# Read-only DTOs para la API (compuestos)
# ─────────────────────────────────────────────────────────────────────
class ChainRead(SQLModel):
    """Vista compuesta de una cadena: une nombres y trae los transportistas
    como lista — para la pantalla de Detalle."""
    id: str
    country_iso: str
    country_name: str
    currency: str
    operator_3pl_name: str
    operator_3pl_code: str
    operator_3pl_legal_name: Optional[str]
    last_mile_carriers: List[str]
    invoiced_by: Optional[str]
    yodeyma_entity_code: Optional[str]
    yodeyma_entity_name: Optional[str]
    supervisor_id: Optional[int]
    supervisor_name: Optional[str]
    notes: Optional[str]
    is_active: bool = True
    deactivated_at: Optional[datetime] = None
    deactivated_by: Optional[str] = None
    deactivation_reason: Optional[str] = None


class ATSubconceptRead(SQLModel):
    code: str
    parent_code: str
    parent_description: str
    description: str
    general_code: Optional[str]
    general_concept: Optional[str]
    direct_calculation: Optional[str]
    params: Optional[List[dict]]
    countries_applicable: List[str]  # ISO list


class ChainATConfigRead(SQLModel):
    chain_id: str
    subconcept_code: str
    subconcept_description: str
    active: bool
    is_default_for_country: bool  # vino de la matriz o lo añadió el usuario
    note: Optional[str]


# ─── Widget DTOs ─────────────────────────────────────────────────────
class WidgetVersionRead(SQLModel):
    """Detalle de versión sin los blobs (script/params) — esos se piden aparte."""
    id: int
    widget_id: int
    version_label: str
    status: str
    effective_from: Optional[date]
    contract_filename: Optional[str]
    tariffs_filename: Optional[str]
    llm_model: Optional[str]
    detected_at_codes: Optional[List[str]]
    created_at: datetime
    created_by: Optional[str]
    published_by: Optional[str]
    published_at: Optional[datetime]


class WidgetSummary(SQLModel):
    """Vista de un Widget para el frontend: incluye chain + nombres + las 2 versiones vivas."""
    id: int
    chain_id: str
    kind: str
    active_version: Optional[WidgetVersionRead]
    shadow_version: Optional[WidgetVersionRead]
    candidate_versions: List[WidgetVersionRead]


class WidgetDetail(SQLModel):
    """Detalle completo: la versión con sus contenidos (script/params/schema)."""
    version: WidgetVersionRead
    script: str
    params: dict
    json_schema: dict  # JSON Schema para la UI


class PriceLineRequest(SQLModel):
    line: dict


class TestRunResult(SQLModel):
    test_id: int
    test_name: str
    test_kind: str
    passed: bool
    expected_total: float
    actual_total: Optional[float]
    delta_abs: Optional[float]
    delta_pct: Optional[float]
    error_message: Optional[str]


class TestsRunSummary(SQLModel):
    version_id: int
    total: int
    passed: int
    failed: int
    results: List[TestRunResult]


# ─── Reconciliación DTOs ────────────────────────────────────────────
class ReconciliationLineRead(SQLModel):
    """Vista enriquecida de una línea de reconciliación, con campos del
    shipment plegados arriba para la UI."""
    id: int
    status: str
    match_mode: Optional[str]
    tracking: Optional[str]
    shipment_id: Optional[int]
    shipment_weight_kg: Optional[float]
    shipment_cp: Optional[str]
    shipment_zone: Optional[str]
    shipment_service: Optional[str]
    shipment_shipped_at: Optional[date]
    estimated_total: Optional[float]
    invoiced_total: Optional[float]
    delta_abs: Optional[float]
    delta_pct: Optional[float]
    breakdown_estimate: Optional[List[dict]]
    breakdown_invoice: Optional[List[dict]]
    invoice_line_ids: Optional[List[int]]
    note: Optional[str]


class ReconciliationSummary(SQLModel):
    """Resumen para listados y headers de pantalla."""
    id: int
    invoice_id: int
    widget_version_id: int
    widget_version_label: Optional[str]
    shipments_count: int
    matched_count: int
    discrepancy_count: int
    missing_in_invoice_count: int
    extra_in_invoice_count: int
    estimated_total: float
    invoiced_total: float
    delta_abs: float
    delta_pct: float
    tolerance_abs: float
    tolerance_pct: float
    ran_at: datetime
    ran_by: Optional[str]
    # Fase 5: confirmación
    confirmed_at: Optional[datetime] = None
    confirmed_by: Optional[str] = None
    confirmation_note: Optional[str] = None
    tests_generated_count: int = 0


class ReconciliationDetail(SQLModel):
    summary: ReconciliationSummary
    lines: List[ReconciliationLineRead]


class InvoiceRead(SQLModel):
    """Cabecera de factura con cadena resolved."""
    id: int
    chain_id: str
    chain_country_name: Optional[str]
    chain_operator_name: Optional[str]
    invoice_number: str
    issued_at: date
    period_yyyymm: str
    total_amount: float
    currency: str
    source_filename: Optional[str]
    source_format: Optional[str]
    parsed_by_llm: bool
    status: str
    created_at: datetime
    created_by: Optional[str]
    line_count: int
    reconciliation_id: Optional[int]


# ─── Dispute DTOs (Fase B) ──────────────────────────────────────────
class DisputeRead(SQLModel):
    """Resumen para listado e index de disputas."""
    id: int
    chain_id: str
    chain_country_name: Optional[str] = None
    chain_operator_name: Optional[str] = None
    invoice_id: int
    invoice_number: Optional[str] = None
    invoice_period: Optional[str] = None
    reconciliation_line_id: Optional[int] = None
    reconciliation_id: Optional[int] = None
    title: str
    description: str
    amount_disputed: float
    amount_resolved: Optional[float] = None
    currency: Optional[str] = None
    status: str
    assigned_to: Optional[str] = None
    opened_at: datetime
    opened_by: Optional[str] = None
    closed_at: Optional[datetime] = None
    closed_by: Optional[str] = None
    resolution_note: Optional[str] = None
    event_count: int = 0
    age_days: int = 0


class DisputeDetail(SQLModel):
    """Cabecera + timeline + contexto técnico (línea de reconciliación)."""
    dispute: DisputeRead
    events: List[DisputeEvent]
    context_line: Optional[ReconciliationLineRead] = None


# ─── Widget health overview DTO (Fase 5) ───────────────────────────
class WidgetHealthRow(SQLModel):
    """Fila para la pantalla /widgets/salud: un widget con su último health."""
    widget_id: int
    chain_id: str
    chain_country_name: Optional[str] = None
    chain_operator_name: Optional[str] = None
    chain_is_active: bool = True
    active_version_id: Optional[int] = None
    active_version_label: Optional[str] = None
    latest_period: Optional[str] = None
    lines_processed: int = 0
    lines_within_tolerance: int = 0
    tolerance_ratio: float = 0.0  # 0..1
    coverage_at_codes: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    drift_alert: bool = False
    drift_reason: Optional[str] = None
    real_tests_count: int = 0
    last_updated: Optional[datetime] = None


class WidgetHealthOverview(SQLModel):
    """Top-level del endpoint /widgets/health-overview."""
    rows: List[WidgetHealthRow]
    total_widgets: int
    widgets_with_drift: int
    widgets_without_data: int
    total_real_tests: int
    avg_tolerance_ratio: float


# ─── Catalog read DTOs (Fase D) ────────────────────────────────────
class Operator3PLRead(SQLModel):
    id: int
    code: str
    name: str
    legal_name: Optional[str] = None
    usage_count: int = 0  # cuántas cadenas activas + históricas lo usan
    chain_ids_using: List[str] = Field(default_factory=list, sa_column=Column(JSON))


class LastMileCarrierRead(SQLModel):
    id: int
    code: str
    name: str
    usage_count: int = 0
    chain_ids_using: List[str] = Field(default_factory=list, sa_column=Column(JSON))


class YodeymaEntityRead(SQLModel):
    code: str
    legal_name: str
    country_iso: Optional[str] = None
    vat_number: Optional[str] = None
    usage_count: int = 0
    chain_ids_using: List[str] = Field(default_factory=list, sa_column=Column(JSON))


class SupervisorRead(SQLModel):
    id: int
    name: str
    email: Optional[str] = None
    usage_count: int = 0
    chain_ids_using: List[str] = Field(default_factory=list, sa_column=Column(JSON))


# ─── Dashboard / Operations overview DTOs (Fase Visibility) ─────────
class ChainsBlock(SQLModel):
    total: int
    active: int
    inactive: int


class ReconciliationsBlock(SQLModel):
    last_30d_count: int
    last_30d_confirmed: int
    last_30d_estimated_total: float
    last_30d_invoiced_total: float
    last_30d_delta_abs: float
    last_30d_avg_tolerance_ratio: float  # 0..1, line-weighted


class DisputesBlock(SQLModel):
    open_count: int
    open_amount: float
    recovered_amount: float
    top_oldest: List[dict] = Field(default_factory=list, sa_column=Column(JSON))


class WidgetsBlock(SQLModel):
    total: int
    with_drift: int
    without_data: int
    avg_tolerance_ratio: float


class TopOperatorRow(SQLModel):
    operator_3pl_id: int
    operator_3pl_name: str
    chains_count: int
    reconciliations_last_30d: int
    invoiced_total_last_30d: float
    avg_tolerance_ratio: float


class OperationsOverview(SQLModel):
    chains: ChainsBlock
    reconciliations: ReconciliationsBlock
    disputes: DisputesBlock
    widgets: WidgetsBlock
    top_operators: List[TopOperatorRow]


# ─── Widget timeline (drill-down de /widgets/salud) ─────────────────
class WidgetTimelinePoint(SQLModel):
    """Un punto del histórico mes-a-mes de un widget."""
    period_yyyymm: str
    lines_processed: int
    lines_within_tolerance: int
    tolerance_ratio: float
    drift_alert: bool
    drift_reason: Optional[str] = None
    coverage_at_codes: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    updated_at: datetime


class WidgetTestRow(SQLModel):
    """Test real (o synthetic/manual) acumulado para regresión."""
    id: int
    name: str
    kind: str
    input_line: dict = Field(default_factory=dict, sa_column=Column(JSON))
    expected_total: float
    tolerance_abs: float
    tolerance_pct: float
    invoice_id: Optional[str] = None
    note: Optional[str] = None
    created_at: Optional[datetime] = None


class WidgetTimeline(SQLModel):
    widget_id: int
    chain_id: str
    chain_country_name: Optional[str] = None
    chain_operator_name: Optional[str] = None
    active_version_label: Optional[str] = None
    timeline: List[WidgetTimelinePoint]
    real_tests: List[WidgetTestRow]
    real_tests_count: int


# ─── System settings (Fase Config) ──────────────────────────────────
class SystemSetting(SQLModel, table=True):
    """Configuración clave-valor del sistema. Una fila por setting, value
    siempre string serializable; el código que lee la setting hace cast.

    Claves esperadas en este momento:
      - tolerance.default_abs        → "0.50"
      - tolerance.default_pct        → "2.0"
      - drift.min_ratio              → "0.80"
      - drift.min_lines              → "20"
      - llm.model                    → "claude-sonnet-4-6"
      - llm.api_key_visible          → "yes" | "no" (no guardamos la key, solo si la mostramos)

    El acceso se hace vía app.config.get_system_setting() que cachea durante
    la vida del proceso. Cambios requieren reinicio O forzar refresh.
    """
    key: str = Field(primary_key=True, max_length=80)
    value: str
    description: Optional[str] = None
    updated_at: datetime = Field(default_factory=datetime.utcnow)
    updated_by: Optional[str] = None


class SystemSettingsView(SQLModel):
    """Vista agregada de todas las settings para la pantalla de config."""
    tolerance_default_abs: float
    tolerance_default_pct: float
    drift_min_ratio: float
    drift_min_lines: int
    llm_model: str
    llm_api_key_present: bool   # True si la env var está, no exponemos el valor


# ─── Notifications (Fase Notify) ─────────────────────────────────────
class Notification(SQLModel, table=True):
    """Notificación generada por un evento del sistema.

    `recipient` es el actor (string) — en MSAL real será el .name del JWT,
    en dev bypass es 'María Esteban' o el nombre de la supervisora.
    `kind` discrimina el tipo de evento; `payload` lleva info contextual
    (chain_id, dispute_id, reconciliation_id…) para que el frontend pueda
    enlazar al detalle.

    Email se trackea con `email_sent_at` y `email_error` para reintentos.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    recipient: str = Field(index=True)
    kind: str = Field(index=True)
    title: str
    body: Optional[str] = None
    payload: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    link_path: Optional[str] = None  # ruta Angular para link directo
    created_at: datetime = Field(default_factory=datetime.utcnow, index=True)
    read_at: Optional[datetime] = None
    email_sent_at: Optional[datetime] = None
    email_error: Optional[str] = None
    # Source — útil para auditoría y filtros
    source_chain_id: Optional[str] = Field(default=None, index=True)
    source_dispute_id: Optional[int] = None
    source_reconciliation_id: Optional[int] = None
    source_widget_id: Optional[int] = None


class NotificationRead(SQLModel):
    """DTO de salida — sin email_error que es operacional, no de usuario."""
    id: int
    recipient: str
    kind: str
    title: str
    body: Optional[str] = None
    payload: Optional[dict] = None
    link_path: Optional[str] = None
    created_at: datetime
    read_at: Optional[datetime] = None
    email_sent_at: Optional[datetime] = None
    source_chain_id: Optional[str] = None
    source_dispute_id: Optional[int] = None
    source_reconciliation_id: Optional[int] = None
    source_widget_id: Optional[int] = None


class NotificationSummary(SQLModel):
    """Bloque para el popover en cabecera: contador + últimas N."""
    unread_count: int
    total_count: int
    items: List[NotificationRead]


# ─── Agreement documents (Fase B.1) ──────────────────────────────────
class AgreementDocument(SQLModel, table=True):
    """Documento fuente adjunto a un acuerdo. Un acuerdo puede tener varios
    documentos (contrato base + adendas + tarifas específicas). Todos se
    suben juntos cuando se genera el acuerdo, y el LLM los lee como conjunto.

    Los bytes se almacenan en disco bajo /data/agreements/{widget_id}/.
    Esta tabla solo guarda metadata.
    """
    id: Optional[int] = Field(default=None, primary_key=True)
    widget_id: int = Field(foreign_key="widget.id", index=True)
    filename: str
    file_path: str  # ruta absoluta
    content_type: Optional[str] = None
    size_bytes: int = 0
    role: str = Field(default="contract")  # contract | tariffs | addendum | other
    uploaded_by: Optional[str] = None
    uploaded_at: datetime = Field(default_factory=datetime.utcnow)
    notes: Optional[str] = None


# ─── DTOs for Agreement listing (Fase B.1) ──────────────────────────
class AgreementDocumentRead(SQLModel):
    id: int
    filename: str
    content_type: Optional[str] = None
    size_bytes: int
    role: str
    uploaded_by: Optional[str] = None
    uploaded_at: datetime
    notes: Optional[str] = None


class AgreementRead(SQLModel):
    """Vista de acuerdo para listas y detalle."""
    id: int
    chain_id: str
    kind: str
    name: Optional[str] = None
    valid_from: Optional[date] = None
    valid_to: Optional[date] = None
    priority: int = 3
    mode: str = "additive"
    at_codes_covered: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    active_version_id: Optional[int] = None
    active_version_label: Optional[str] = None
    documents_count: int = 0
    is_vigente_today: bool = True   # convenience flag
    created_at: datetime


class AgreementDetail(SQLModel):
    agreement: AgreementRead
    documents: List[AgreementDocumentRead]
