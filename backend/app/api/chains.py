"""
Router /chains — listado, detalle compuesto, y edición con audit (Fase 4.5).

Editable por María Esteban (Operations Manager):
- supervisor_id
- yodeyma_entity_code
- notes
- ChainATConfig (toggle + nota por subconcepto)

Cada cambio genera una entrada en ChainAuditLog. El log es solo lectura.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.auth import require_operations_manager, require_chain_active
from app.auth_msal import AuthContext, ensure_operations_manager, get_auth_context, resolve_actor
from app.chains.slug import generate_chain_id, slugify_operator
from app.db import get_session
from app.models import (
    ATCountryApplicability, ATSubconcept, Chain, ChainAuditLog, ChainATConfig,
    ChainCarrierLink, ChainIntegrationStatus, ChainOperatorHistory, ChainRead,
    ChainTemplateBlock, Country, LastMileCarrier, Operator3PL,
    OperatorInvoiceTemplate, Supervisor, Widget, WidgetVersion, YodeymaEntity,
)

router = APIRouter(prefix="/chains", tags=["chains"])


# ─── Read helpers ────────────────────────────────────────────────────
def _to_read(chain: Chain, s: Session) -> ChainRead:
    country = s.get(Country, chain.country_iso)
    op = s.get(Operator3PL, chain.operator_3pl_id)
    ye = s.get(YodeymaEntity, chain.yodeyma_entity_code) if chain.yodeyma_entity_code else None
    sup = s.get(Supervisor, chain.supervisor_id) if chain.supervisor_id else None
    links = s.exec(select(ChainCarrierLink).where(ChainCarrierLink.chain_id == chain.id)).all()
    carrier_names: list[str] = []
    for link in links:
        car = s.get(LastMileCarrier, link.carrier_id)
        if car:
            carrier_names.append(car.name)
    assert country is not None
    assert op is not None
    return ChainRead(
        id=chain.id,
        country_iso=chain.country_iso,
        country_name=country.name_es,
        currency=country.currency,
        operator_3pl_name=op.name,
        operator_3pl_code=op.code,
        operator_3pl_legal_name=op.legal_name,
        last_mile_carriers=carrier_names,
        invoiced_by=chain.invoiced_by,
        yodeyma_entity_code=chain.yodeyma_entity_code,
        yodeyma_entity_name=ye.legal_name if ye else None,
        supervisor_id=chain.supervisor_id,
        supervisor_name=sup.name if sup else None,
        notes=chain.notes,
        is_active=chain.is_active,
        deactivated_at=chain.deactivated_at,
        deactivated_by=chain.deactivated_by,
        deactivation_reason=chain.deactivation_reason,
    )


# ─── Reads ───────────────────────────────────────────────────────────
@router.get("", response_model=list[ChainRead])
def list_chains(s: Session = Depends(get_session)) -> list[ChainRead]:
    chains = s.exec(select(Chain)).all()
    return [_to_read(c, s) for c in chains]


# ─── Create (Fase 4.6) ───────────────────────────────────────────────
class ChainCreate(BaseModel):
    """Cuerpo de creación. El backend deriva el `id` (slug) del país +
    operador. Si se especifica `requested_id`, lo respeta si está disponible."""
    actor: Optional[str] = None  # opcional desde Fase Auth — se prefiere JWT
    country_iso: str = Field(min_length=2, max_length=2)
    operator_3pl_id: int
    last_mile_carrier_ids: list[int] = Field(min_length=1)
    yodeyma_entity_code: Optional[str] = None
    supervisor_id: Optional[int] = None
    invoiced_by: Optional[str] = None
    notes: Optional[str] = None
    requested_id: Optional[str] = None  # opcional, permite override


class ChainCreateResult(BaseModel):
    chain: ChainRead
    at_concepts_seeded: int
    integration_layers_seeded: int


@router.post("", response_model=ChainCreateResult, status_code=201)
def create_chain(
    body: ChainCreate,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ChainCreateResult:
    """Crea una cadena nueva en una sola transacción."""
    actor = ensure_operations_manager(ctx, body.actor, "crear una cadena")

    # ── 1. Validaciones de existencia ─────────────────────────────
    country = s.get(Country, body.country_iso)
    if not country:
        raise HTTPException(422, f"País {body.country_iso!r} no existe")
    op = s.get(Operator3PL, body.operator_3pl_id)
    if not op:
        raise HTTPException(422, f"Operador 3PL #{body.operator_3pl_id} no existe")

    carriers: list[LastMileCarrier] = []
    for cid in body.last_mile_carrier_ids:
        car = s.get(LastMileCarrier, cid)
        if not car:
            raise HTTPException(422, f"Transportista #{cid} no existe")
        carriers.append(car)

    if body.yodeyma_entity_code:
        if not s.get(YodeymaEntity, body.yodeyma_entity_code):
            raise HTTPException(422, f"Empresa Yodeyma {body.yodeyma_entity_code!r} no existe")
    if body.supervisor_id is not None:
        if not s.get(Supervisor, body.supervisor_id):
            raise HTTPException(422, f"Supervisor #{body.supervisor_id} no existe")

    # ── 2. Slug ──────────────────────────────────────────────────
    if body.requested_id:
        if s.get(Chain, body.requested_id):
            raise HTTPException(409, f"La cadena {body.requested_id!r} ya existe")
        chain_id = body.requested_id
    else:
        chain_id = generate_chain_id(
            country_iso=body.country_iso, operator_name=op.name, session=s,
        )

    # ── 3. Chain + carrier links ─────────────────────────────────
    chain = Chain(
        id=chain_id,
        country_iso=body.country_iso,
        operator_3pl_id=body.operator_3pl_id,
        yodeyma_entity_code=body.yodeyma_entity_code,
        supervisor_id=body.supervisor_id,
        invoiced_by=body.invoiced_by or _default_invoiced_by(op, carriers),
        notes=body.notes,
    )
    s.add(chain)
    s.flush()

    for car in carriers:
        s.add(ChainCarrierLink(chain_id=chain_id, carrier_id=car.id))

    # ── 4. Pre-popular ChainATConfig desde la matriz país ─────────
    at_seeded = _seed_at_config_for_country(s, chain_id, body.country_iso)

    # ── 5. Estado de integración inicial ─────────────────────────
    for layer in ("label", "tracking", "invoicing"):
        s.add(ChainIntegrationStatus(
            chain_id=chain_id, layer=layer, status="pending",
        ))

    # ── 6. Audit ─────────────────────────────────────────────────
    s.add(ChainAuditLog(
        chain_id=chain_id,
        action="create_chain",
        field=None,
        old_value=None,
        new_value=chain_id,
        actor=actor,
        details={
            "country_iso": body.country_iso,
            "operator_3pl_id": body.operator_3pl_id,
            "operator_3pl_name": op.name,
            "last_mile_carrier_ids": body.last_mile_carrier_ids,
            "yodeyma_entity_code": body.yodeyma_entity_code,
            "at_concepts_seeded": at_seeded,
        },
    ))

    s.commit()
    s.refresh(chain)

    return ChainCreateResult(
        chain=_to_read(chain, s),
        at_concepts_seeded=at_seeded,
        integration_layers_seeded=3,
    )


def _default_invoiced_by(op: Operator3PL, carriers: list[LastMileCarrier]) -> str:
    """Compose a sensible default for the free-text 'invoiced_by' column."""
    if not carriers:
        return op.name
    car_names = " / ".join(c.name for c in carriers)
    return f"{op.name} / {car_names}"


def _seed_at_config_for_country(s: Session, chain_id: str, country_iso: str) -> int:
    """Activate the AT subconcepts that apply to this country, per the
    country×subconcept applicability matrix from the seed."""
    rows = s.exec(
        select(ATCountryApplicability).where(
            ATCountryApplicability.country_iso == country_iso
        )
    ).all()
    seen: set[str] = set()
    count = 0
    for row in rows:
        if row.subconcept_code in seen:
            continue
        seen.add(row.subconcept_code)
        # Verify the subconcept still exists in the catalog
        if not s.get(ATSubconcept, row.subconcept_code):
            continue
        s.add(ChainATConfig(
            chain_id=chain_id,
            subconcept_code=row.subconcept_code,
            active=True,
            note=None,
        ))
        count += 1
    return count


@router.get("/{chain_id}", response_model=ChainRead)
def get_chain(chain_id: str, s: Session = Depends(get_session)) -> ChainRead:
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, detail=f"Cadena {chain_id} no encontrada")
    return _to_read(chain, s)


@router.get("/{chain_id}/integration")
def get_integration(chain_id: str, s: Session = Depends(get_session)) -> list[ChainIntegrationStatus]:
    return s.exec(
        select(ChainIntegrationStatus).where(ChainIntegrationStatus.chain_id == chain_id)
    ).all()


# ─── Edit (Fase 4.5) ─────────────────────────────────────────────────
class ChainGeneralEdit(BaseModel):
    """Cambios sobre los campos simples de la cadena. Solo los presentes
    se aplican (PATCH semántico). `actor` es opcional desde Fase Auth
    (se prefiere el JWT)."""
    supervisor_id: Optional[int] = None
    yodeyma_entity_code: Optional[str] = None
    notes: Optional[str] = None
    actor: Optional[str] = None


@router.patch("/{chain_id}", response_model=ChainRead)
def patch_chain(
    chain_id: str,
    body: ChainGeneralEdit,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ChainRead:
    """Editar campos generales de la cadena. Solo Operations Manager."""
    actor = ensure_operations_manager(ctx, body.actor, "editar una cadena")

    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, detail=f"Cadena {chain_id} no encontrada")
    require_chain_active(chain, "editar la cadena")

    changed: list[tuple[str, Optional[str], Optional[str]]] = []

    # Note that Pydantic gives us the values even when not sent in the JSON
    # body (they default to None), so we use model_fields_set to check
    # which were actually provided.
    sent = body.model_fields_set

    if "supervisor_id" in sent and body.supervisor_id != chain.supervisor_id:
        # Verify the supervisor exists if not None
        if body.supervisor_id is not None and not s.get(Supervisor, body.supervisor_id):
            raise HTTPException(422, f"Supervisor {body.supervisor_id} not found")
        changed.append(("supervisor_id", str(chain.supervisor_id), str(body.supervisor_id)))
        chain.supervisor_id = body.supervisor_id

    if "yodeyma_entity_code" in sent and body.yodeyma_entity_code != chain.yodeyma_entity_code:
        if body.yodeyma_entity_code and not s.get(YodeymaEntity, body.yodeyma_entity_code):
            raise HTTPException(422, f"YodeymaEntity {body.yodeyma_entity_code} not found")
        changed.append((
            "yodeyma_entity_code",
            chain.yodeyma_entity_code, body.yodeyma_entity_code,
        ))
        chain.yodeyma_entity_code = body.yodeyma_entity_code

    if "notes" in sent and body.notes != chain.notes:
        changed.append(("notes", chain.notes, body.notes))
        chain.notes = body.notes

    if not changed:
        # No-op patch — return the chain without writing to audit.
        return _to_read(chain, s)

    s.add(chain)
    # One audit row per field changed: makes the history readable.
    for field, old_v, new_v in changed:
        s.add(ChainAuditLog(
            chain_id=chain.id,
            action="edit_general",
            field=field,
            old_value=old_v,
            new_value=new_v,
            actor=actor,
        ))
    s.commit()
    s.refresh(chain)
    return _to_read(chain, s)


# ─── AT config edit (Fase 4.5) ───────────────────────────────────────
class ChainATConfigUpdate(BaseModel):
    subconcept_code: str
    active: bool
    note: Optional[str] = None
    actor: Optional[str] = None


@router.put("/{chain_id}/at-config", response_model=ChainATConfig)
def upsert_at_config(
    chain_id: str,
    body: ChainATConfigUpdate,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ChainATConfig:
    """Activar/desactivar un subconcepto AT en esta cadena, o cambiar la nota.
    Crea la fila si no existía. Solo Operations Manager."""
    actor = ensure_operations_manager(ctx, body.actor, "editar la configuración AT")

    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, detail=f"Cadena {chain_id} no encontrada")
    require_chain_active(chain, "editar la configuración AT")

    row = s.exec(
        select(ChainATConfig).where(
            ChainATConfig.chain_id == chain_id,
            ChainATConfig.subconcept_code == body.subconcept_code,
        )
    ).first()

    if row is None:
        row = ChainATConfig(
            chain_id=chain_id,
            subconcept_code=body.subconcept_code,
            active=body.active,
            note=body.note,
        )
        s.add(row)
        s.flush()
        s.add(ChainAuditLog(
            chain_id=chain_id,
            action="toggle_at",
            field=body.subconcept_code,
            old_value=None,
            new_value=f"active={body.active}",
            actor=actor,
            details={"note": body.note},
        ))
    else:
        old_active = row.active
        old_note = row.note
        changed_any = False
        if old_active != body.active:
            row.active = body.active
            s.add(ChainAuditLog(
                chain_id=chain_id,
                action="toggle_at",
                field=body.subconcept_code,
                old_value=f"active={old_active}",
                new_value=f"active={body.active}",
                actor=actor,
            ))
            changed_any = True
        if old_note != body.note:
            row.note = body.note
            s.add(ChainAuditLog(
                chain_id=chain_id,
                action="edit_at_note",
                field=body.subconcept_code,
                old_value=old_note,
                new_value=body.note,
                actor=actor,
            ))
            changed_any = True
        if changed_any:
            s.add(row)

    s.commit()
    s.refresh(row)
    return row


# ─── Change operator (Fase 4.7) ──────────────────────────────────────
from datetime import date as _date


class ChangeOperatorImpactPreview(BaseModel):
    """Lo que se archivará si el cambio se confirma. Usado por la UI para
    enseñar el efecto antes de tocar nada."""
    chain_id: str
    current_operator_name: str
    current_operator_id: int
    current_carrier_names: list[str]
    active_widget_version_label: Optional[str] = None
    active_widget_id: Optional[int] = None
    templates_to_block: list[dict]  # [{id, name, file_format, times_used}]
    history_rows_to_close: int


@router.get(
    "/{chain_id}/change-operator/impact",
    response_model=ChangeOperatorImpactPreview,
)
def preview_change_operator_impact(
    chain_id: str, s: Session = Depends(get_session),
) -> ChangeOperatorImpactPreview:
    """Diagnóstico previo: qué se archivará si se confirma el cambio."""
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Cadena {chain_id} no encontrada")
    op = s.get(Operator3PL, chain.operator_3pl_id)
    # Carriers actuales
    links = s.exec(select(ChainCarrierLink).where(ChainCarrierLink.chain_id == chain_id)).all()
    car_names: list[str] = []
    for link in links:
        car = s.get(LastMileCarrier, link.carrier_id)
        if car:
            car_names.append(car.name)
    # Widget activo
    widget = s.exec(
        select(Widget).where(Widget.chain_id == chain_id, Widget.kind == "transport")
    ).first()
    widget_version_label: Optional[str] = None
    widget_id: Optional[int] = None
    if widget and widget.active_version_id:
        v = s.get(WidgetVersion, widget.active_version_id)
        if v:
            widget_version_label = v.version_label
            widget_id = widget.id
    # Plantillas del operador actual que no estén ya bloqueadas para esta cadena
    blocked_ids = {
        b.template_id for b in s.exec(
            select(ChainTemplateBlock).where(ChainTemplateBlock.chain_id == chain_id)
        ).all()
    }
    templates = s.exec(
        select(OperatorInvoiceTemplate).where(
            OperatorInvoiceTemplate.operator_3pl_id == chain.operator_3pl_id
        )
    ).all()
    templates_to_block = [
        {"id": t.id, "name": t.name, "file_format": t.file_format, "times_used": t.times_used}
        for t in templates if t.id not in blocked_ids
    ]
    # History rows abiertas
    open_history = s.exec(
        select(ChainOperatorHistory).where(
            ChainOperatorHistory.chain_id == chain_id,
            ChainOperatorHistory.effective_to.is_(None),
        )
    ).all()
    return ChangeOperatorImpactPreview(
        chain_id=chain_id,
        current_operator_name=op.name if op else "?",
        current_operator_id=chain.operator_3pl_id,
        current_carrier_names=car_names,
        active_widget_version_label=widget_version_label,
        active_widget_id=widget_id,
        templates_to_block=templates_to_block,
        history_rows_to_close=len(open_history),
    )


class ChangeOperatorBody(BaseModel):
    actor: Optional[str] = None  # opcional desde Fase Auth
    new_operator_3pl_id: int
    new_last_mile_carrier_ids: list[int] = Field(min_length=1)
    change_reason: str = Field(min_length=10, description="Texto libre que el usuario debe escribir; queda en el histórico.")
    effective_from: Optional[_date] = None  # default = today


class ChangeOperatorResult(BaseModel):
    chain: ChainRead
    history_id: int
    archived_widget_version_id: Optional[int] = None
    blocked_template_ids: list[int] = []
    carriers_replaced: int


@router.post(
    "/{chain_id}/change-operator",
    response_model=ChangeOperatorResult,
)
def change_operator(
    chain_id: str,
    body: ChangeOperatorBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ChangeOperatorResult:
    """Cambia el operador 3PL de una cadena, en una transacción atómica."""
    actor = ensure_operations_manager(ctx, body.actor, "cambiar el operador de una cadena")
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Cadena {chain_id} no encontrada")
    require_chain_active(chain, "cambiar el operador")
    new_op = s.get(Operator3PL, body.new_operator_3pl_id)
    if not new_op:
        raise HTTPException(422, f"Operador #{body.new_operator_3pl_id} no existe")
    if body.new_operator_3pl_id == chain.operator_3pl_id:
        raise HTTPException(422, "El operador nuevo es el mismo que el actual")
    new_carriers: list[LastMileCarrier] = []
    for cid in body.new_last_mile_carrier_ids:
        car = s.get(LastMileCarrier, cid)
        if not car:
            raise HTTPException(422, f"Transportista #{cid} no existe")
        new_carriers.append(car)

    effective_from = body.effective_from or _date.today()
    old_op = s.get(Operator3PL, chain.operator_3pl_id)
    old_op_name = old_op.name if old_op else "?"
    old_op_id = chain.operator_3pl_id

    # ── 2. Cerrar history rows abiertas ──────────────────────────
    open_rows = s.exec(
        select(ChainOperatorHistory).where(
            ChainOperatorHistory.chain_id == chain_id,
            ChainOperatorHistory.effective_to.is_(None),
        )
    ).all()
    for r in open_rows:
        # Cerrar en effective_from - 1 día (o mismo día si es seed)
        r.effective_to = effective_from
        s.add(r)

    # ── 3. Archivar widget activo ────────────────────────────────
    archived_version_id: Optional[int] = None
    widget = s.exec(
        select(Widget).where(Widget.chain_id == chain_id, Widget.kind == "transport")
    ).first()
    if widget and widget.active_version_id:
        v = s.get(WidgetVersion, widget.active_version_id)
        if v:
            v.status = "archived"
            v.archived_at = _dt_now()
            v.archived_reason = f"operator_changed: {old_op_name} → {new_op.name}"
            s.add(v)
            archived_version_id = v.id
        widget.active_version_id = None
        s.add(widget)

    # ── 4. Bloquear plantillas del operador antiguo ──────────────
    already_blocked = {
        b.template_id for b in s.exec(
            select(ChainTemplateBlock).where(ChainTemplateBlock.chain_id == chain_id)
        ).all()
    }
    old_templates = s.exec(
        select(OperatorInvoiceTemplate).where(
            OperatorInvoiceTemplate.operator_3pl_id == old_op_id
        )
    ).all()
    blocked_ids: list[int] = []
    for t in old_templates:
        if t.id in already_blocked:
            continue
        s.add(ChainTemplateBlock(
            chain_id=chain_id,
            template_id=t.id,
            blocked_by=actor,
            reason="operator_changed",
        ))
        blocked_ids.append(t.id)

    # ── 5. Reemplazar carriers ───────────────────────────────────
    old_links = s.exec(
        select(ChainCarrierLink).where(ChainCarrierLink.chain_id == chain_id)
    ).all()
    for link in old_links:
        s.delete(link)
    s.flush()
    for car in new_carriers:
        s.add(ChainCarrierLink(chain_id=chain_id, carrier_id=car.id))

    # ── 6. Update chain ──────────────────────────────────────────
    chain.operator_3pl_id = body.new_operator_3pl_id
    s.add(chain)

    # ── 7. Nueva history row ─────────────────────────────────────
    new_history = ChainOperatorHistory(
        chain_id=chain_id,
        operator_3pl_id=body.new_operator_3pl_id,
        operator_3pl_name_snapshot=new_op.name,
        last_mile_carrier_ids=[c.id for c in new_carriers],
        last_mile_carrier_names_snapshot=[c.name for c in new_carriers],
        effective_from=effective_from,
        effective_to=None,
        changed_by=actor,
        change_reason=body.change_reason,
        archived_widget_version_id=archived_version_id,
        blocked_template_ids=blocked_ids,
    )
    s.add(new_history)
    s.flush()

    # ── 8. Audit ─────────────────────────────────────────────────
    s.add(ChainAuditLog(
        chain_id=chain_id,
        action="change_operator",
        field="operator_3pl_id",
        old_value=f"{old_op_id} ({old_op_name})",
        new_value=f"{body.new_operator_3pl_id} ({new_op.name})",
        actor=actor,
        details={
            "change_reason": body.change_reason,
            "effective_from": effective_from.isoformat(),
            "archived_widget_version_id": archived_version_id,
            "blocked_template_ids": blocked_ids,
            "new_carrier_ids": [c.id for c in new_carriers],
            "new_carrier_names": [c.name for c in new_carriers],
            "old_carrier_count": len(old_links),
            "history_id": new_history.id,
        },
    ))

    s.commit()
    s.refresh(chain)

    # Fase Notify — evento 4: cambio de operador
    from app.notifications import safe_notify
    safe_notify(
        s,
        kind="operator_changed",
        title=f"Cambio de operador en {chain_id}",
        body=(
            f"De {old_op_name} a {new_op.name}.\n"
            f"Motivo: {body.change_reason}\n"
            f"Widget activo archivado: {'sí' if archived_version_id else 'no había'}. "
            f"Plantillas bloqueadas: {len(blocked_ids)}. "
            f"Transportistas reemplazados: {len(old_links)}."
        ),
        link_path=f"/cadenas/{chain_id}",
        chain_id=chain_id,
        payload={
            "from_operator": old_op_name, "to_operator": new_op.name,
            "archived_widget_version_id": archived_version_id,
            "blocked_templates": len(blocked_ids),
        },
    )
    s.commit()

    return ChangeOperatorResult(
        chain=_to_read(chain, s),
        history_id=new_history.id or 0,
        archived_widget_version_id=archived_version_id,
        blocked_template_ids=blocked_ids,
        carriers_replaced=len(old_links),
    )


@router.get(
    "/{chain_id}/operator-history",
    response_model=list[ChainOperatorHistory],
)
def get_operator_history(
    chain_id: str, s: Session = Depends(get_session),
) -> list[ChainOperatorHistory]:
    """Histórico de operadores asignados a esta cadena. Más reciente primero."""
    return s.exec(
        select(ChainOperatorHistory)
        .where(ChainOperatorHistory.chain_id == chain_id)
        .order_by(ChainOperatorHistory.effective_from.desc())
    ).all()


def _dt_now():
    from datetime import datetime as _dt
    return _dt.utcnow()


# ─── Activate / deactivate (Fase 4.8) ────────────────────────────────
class DeactivateChainBody(BaseModel):
    actor: Optional[str] = None
    reason: str = Field(min_length=10, description="Motivo de la baja, queda en audit y en Chain.deactivation_reason")


@router.post("/{chain_id}/deactivate", response_model=ChainRead)
def deactivate_chain(
    chain_id: str, body: DeactivateChainBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ChainRead:
    """Marca la cadena como inactiva. No borra nada. Archiva el widget
    activo si existe (con motivo 'chain_deactivated'). Las reconciliaciones,
    facturas, pedidos y disputas pasados quedan intactos."""
    actor = ensure_operations_manager(ctx, body.actor, "desactivar una cadena")
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Cadena {chain_id} no encontrada")
    if not chain.is_active:
        raise HTTPException(409, "La cadena ya está inactiva")

    # Archivar widget activo si lo hay
    archived_version_id: Optional[int] = None
    widget = s.exec(
        select(Widget).where(Widget.chain_id == chain_id, Widget.kind == "transport")
    ).first()
    if widget and widget.active_version_id:
        v = s.get(WidgetVersion, widget.active_version_id)
        if v:
            v.status = "archived"
            v.archived_at = _dt_now()
            v.archived_reason = f"chain_deactivated: {body.reason[:80]}"
            s.add(v)
            archived_version_id = v.id
        widget.active_version_id = None
        s.add(widget)

    chain.is_active = False
    chain.deactivated_at = _dt_now()
    chain.deactivated_by = actor
    chain.deactivation_reason = body.reason
    s.add(chain)

    s.add(ChainAuditLog(
        chain_id=chain_id,
        action="deactivate_chain",
        field="is_active",
        old_value="True",
        new_value="False",
        actor=actor,
        details={
            "reason": body.reason,
            "archived_widget_version_id": archived_version_id,
        },
    ))
    s.commit()
    s.refresh(chain)
    return _to_read(chain, s)


class ActivateChainBody(BaseModel):
    actor: Optional[str] = None
    note: Optional[str] = None  # opcional al reactivar


@router.post("/{chain_id}/activate", response_model=ChainRead)
def activate_chain(
    chain_id: str, body: ActivateChainBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ChainRead:
    """Reactiva una cadena previamente desactivada. No restaura el widget
    archivado (hay que generar uno nuevo si se necesita)."""
    actor = ensure_operations_manager(ctx, body.actor, "reactivar una cadena")
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Cadena {chain_id} no encontrada")
    if chain.is_active:
        raise HTTPException(409, "La cadena ya está activa")

    chain.is_active = True
    chain.deactivated_at = None
    chain.deactivated_by = None
    chain.deactivation_reason = None
    s.add(chain)

    s.add(ChainAuditLog(
        chain_id=chain_id,
        action="activate_chain",
        field="is_active",
        old_value="False",
        new_value="True",
        actor=actor,
        details={"note": body.note} if body.note else None,
    ))
    s.commit()
    s.refresh(chain)
    return _to_read(chain, s)


# ─── Audit history (Fase 4.5) ────────────────────────────────────────
@router.get("/{chain_id}/audit-log", response_model=list[ChainAuditLog])
def get_audit_log(
    chain_id: str,
    limit: int = 50,
    s: Session = Depends(get_session),
) -> list[ChainAuditLog]:
    """Últimas N entradas del audit log, más recientes primero."""
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, detail=f"Cadena {chain_id} no encontrada")
    return s.exec(
        select(ChainAuditLog)
        .where(ChainAuditLog.chain_id == chain_id)
        .order_by(ChainAuditLog.at.desc())
        .limit(limit)
    ).all()
