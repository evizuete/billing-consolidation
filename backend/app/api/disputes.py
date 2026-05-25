"""
Router /disputes — gestión de disputas (Fase B).

Decisiones:
  - Estado libre: cualquier transición se permite mecánicamente.
  - Transiciones terminales (accepted/rejected/partial/closed) requieren
    Operations Manager. Cualquier usuario puede mover a draft/sent.
  - Timeline unificado: cada acción genera un DisputeEvent.
  - El POST de creación ya existe en reconciliations.py
    (`POST /reconciliations/{id}/lines/{line_id}/dispute`).
    Aquí mantenemos el ciclo de vida posterior.
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.auth import require_operations_manager
from app.auth_msal import AuthContext, get_auth_context, ensure_operations_manager, resolve_actor
from app.db import get_session
from app.models import (
    Chain, Country, Dispute, DisputeDetail, DisputeEvent, DisputeRead,
    Invoice, Operator3PL, Reconciliation, ReconciliationLine,
    ReconciliationLineRead, Shipment,
)


router = APIRouter(prefix="/disputes", tags=["disputes"])


TERMINAL_STATES = {"accepted", "rejected", "partial", "closed"}
VALID_STATES = {"draft", "sent", "accepted", "rejected", "partial", "closed"}


# ─── Helpers ─────────────────────────────────────────────────────────
def _to_read(d: Dispute, s: Session) -> DisputeRead:
    chain = s.get(Chain, d.chain_id)
    country = s.get(Country, chain.country_iso) if chain else None
    op = s.get(Operator3PL, chain.operator_3pl_id) if chain else None
    inv = s.get(Invoice, d.invoice_id)

    recon_id: Optional[int] = None
    if d.reconciliation_line_id:
        rl = s.get(ReconciliationLine, d.reconciliation_line_id)
        if rl:
            recon_id = rl.reconciliation_id

    event_count = len(s.exec(
        select(DisputeEvent).where(DisputeEvent.dispute_id == d.id)
    ).all())

    now = datetime.utcnow()
    age = (now - d.opened_at).days

    return DisputeRead(
        id=d.id or 0,
        chain_id=d.chain_id,
        chain_country_name=country.name_es if country else None,
        chain_operator_name=op.name if op else None,
        invoice_id=d.invoice_id,
        invoice_number=inv.invoice_number if inv else None,
        invoice_period=inv.period_yyyymm if inv else None,
        reconciliation_line_id=d.reconciliation_line_id,
        reconciliation_id=recon_id,
        title=d.title,
        description=d.description,
        amount_disputed=d.amount_disputed,
        amount_resolved=d.amount_resolved,
        currency=inv.currency if inv else None,
        status=d.status,
        assigned_to=d.assigned_to,
        opened_at=d.opened_at,
        opened_by=d.opened_by,
        closed_at=d.closed_at,
        closed_by=d.closed_by,
        resolution_note=d.resolution_note,
        event_count=event_count,
        age_days=age,
    )


def _line_context(d: Dispute, s: Session) -> Optional[ReconciliationLineRead]:
    """Recupera la línea de reconciliación origen (si existe) con shipment data."""
    if not d.reconciliation_line_id:
        return None
    l = s.get(ReconciliationLine, d.reconciliation_line_id)
    if not l:
        return None
    sh = s.get(Shipment, l.shipment_id) if l.shipment_id else None
    return ReconciliationLineRead(
        id=l.id or 0,
        status=l.status, match_mode=l.match_mode, tracking=l.tracking,
        shipment_id=l.shipment_id,
        shipment_weight_kg=sh.weight_kg if sh else None,
        shipment_cp=sh.cp if sh else None,
        shipment_zone=sh.zone if sh else None,
        shipment_service=sh.service if sh else None,
        shipment_shipped_at=sh.shipped_at if sh else None,
        estimated_total=l.estimated_total, invoiced_total=l.invoiced_total,
        delta_abs=l.delta_abs, delta_pct=l.delta_pct,
        breakdown_estimate=l.breakdown_estimate,
        breakdown_invoice=l.breakdown_invoice,
        invoice_line_ids=l.invoice_line_ids or [], note=l.note,
    )


# ─── Read ────────────────────────────────────────────────────────────
@router.get("", response_model=list[DisputeRead])
def list_disputes(
    status: Optional[str] = None,
    chain_id: Optional[str] = None,
    assigned_to: Optional[str] = None,
    s: Session = Depends(get_session),
) -> list[DisputeRead]:
    """Listado global con filtros opcionales."""
    q = select(Dispute)
    if status:
        q = q.where(Dispute.status == status)
    if chain_id:
        q = q.where(Dispute.chain_id == chain_id)
    if assigned_to:
        q = q.where(Dispute.assigned_to == assigned_to)
    q = q.order_by(Dispute.opened_at.desc())
    return [_to_read(d, s) for d in s.exec(q).all()]


@router.get("/{dispute_id}", response_model=DisputeDetail)
def get_dispute(dispute_id: int, s: Session = Depends(get_session)) -> DisputeDetail:
    d = s.get(Dispute, dispute_id)
    if not d:
        raise HTTPException(404, f"Dispute {dispute_id} not found")
    events = s.exec(
        select(DisputeEvent).where(DisputeEvent.dispute_id == dispute_id)
        .order_by(DisputeEvent.at.asc())
    ).all()
    return DisputeDetail(
        dispute=_to_read(d, s),
        events=events,
        context_line=_line_context(d, s),
    )


# ─── Actions ────────────────────────────────────────────────────────
class ChangeStateBody(BaseModel):
    actor: Optional[str] = None
    to: str = Field(description="new status: draft|sent|accepted|rejected|partial|closed")
    note: Optional[str] = None
    amount_resolved: Optional[float] = None


@router.post("/{dispute_id}/state", response_model=DisputeDetail)
def change_state(
    dispute_id: int, body: ChangeStateBody, s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> DisputeDetail:
    """Cambiar el estado de una disputa. Estado libre, pero las transiciones
    a estados terminales (accepted/rejected/partial/closed) requieren OM."""
    if body.to not in VALID_STATES:
        raise HTTPException(422, f"Estado inválido: {body.to!r}. Permitidos: {sorted(VALID_STATES)}")

    d = s.get(Dispute, dispute_id)
    if not d:
        raise HTTPException(404)

    if body.to in TERMINAL_STATES:
        actor = ensure_operations_manager(ctx, body.actor, f"cerrar disputa como '{body.to}'")
    else:
        actor = resolve_actor(ctx, body.actor)

    old = d.status
    if old == body.to:
        raise HTTPException(409, f"La disputa ya está en estado '{body.to}'")

    d.status = body.to

    if body.to in TERMINAL_STATES:
        d.closed_at = datetime.utcnow()
        d.closed_by = actor
        if body.amount_resolved is not None:
            d.amount_resolved = body.amount_resolved
        elif body.to == "accepted":
            d.amount_resolved = d.amount_disputed
        elif body.to == "rejected":
            d.amount_resolved = 0.0
    else:
        d.closed_at = None
        d.closed_by = None

    if body.note:
        d.resolution_note = body.note

    s.add(d)
    s.add(DisputeEvent(
        dispute_id=dispute_id, kind="state_changed",
        actor=actor, body=body.note,
        payload={"from": old, "to": body.to, "amount_resolved": d.amount_resolved},
    ))
    s.commit()
    s.refresh(d)

    # Fase Notify — evento 2: cambio de estado de disputa
    from app.notifications import safe_notify
    safe_notify(
        s,
        kind="dispute_state_changed",
        title=f"Disputa #{d.id} → {body.to}",
        body=(
            f"\"{d.title}\" (cadena {d.chain_id}) pasó de {old} a {body.to}.\n"
            f"Importe en disputa: {d.amount_disputed:.2f}"
            + (f" · resuelto: {d.amount_resolved:.2f}" if d.amount_resolved is not None else "")
            + (f"\nNota: {body.note}" if body.note else "")
        ),
        link_path=f"/disputas/{d.id}",
        chain_id=d.chain_id, dispute_id=d.id,
        payload={"from": old, "to": body.to,
                 "amount_disputed": d.amount_disputed,
                 "amount_resolved": d.amount_resolved},
    )
    s.commit()
    return get_dispute(dispute_id, s)


class CommentBody(BaseModel):
    actor: Optional[str] = None
    body: str = Field(min_length=1)
    internal: bool = False  # true → internal_note kind, else comment


@router.post("/{dispute_id}/comment", response_model=DisputeDetail)
def add_comment(
    dispute_id: int, body: CommentBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> DisputeDetail:
    actor = resolve_actor(ctx, body.actor)
    if not s.get(Dispute, dispute_id):
        raise HTTPException(404)
    s.add(DisputeEvent(
        dispute_id=dispute_id,
        kind="internal_note" if body.internal else "comment",
        actor=actor, body=body.body,
    ))
    s.commit()
    return get_dispute(dispute_id, s)


class AmountProposedBody(BaseModel):
    actor: Optional[str] = None
    amount: float
    note: Optional[str] = None


@router.post("/{dispute_id}/amount-proposed", response_model=DisputeDetail)
def propose_amount(
    dispute_id: int, body: AmountProposedBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> DisputeDetail:
    """Registrar una propuesta de importe (del operador o nuestra). No cambia
    el estado por sí solo — solo deja constancia en el timeline."""
    actor = resolve_actor(ctx, body.actor)
    if not s.get(Dispute, dispute_id):
        raise HTTPException(404)
    s.add(DisputeEvent(
        dispute_id=dispute_id, kind="amount_proposed",
        actor=actor, body=body.note,
        payload={"amount": body.amount},
    ))
    s.commit()
    return get_dispute(dispute_id, s)


class AssignBody(BaseModel):
    actor: Optional[str] = None
    to: Optional[str] = None  # None to unassign


@router.post("/{dispute_id}/assign", response_model=DisputeDetail)
def assign(
    dispute_id: int, body: AssignBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> DisputeDetail:
    actor = resolve_actor(ctx, body.actor)
    d = s.get(Dispute, dispute_id)
    if not d:
        raise HTTPException(404)
    old = d.assigned_to
    if old == body.to:
        raise HTTPException(409, f"Ya estaba asignada a {old!r}")
    d.assigned_to = body.to
    s.add(d)
    s.add(DisputeEvent(
        dispute_id=dispute_id, kind="assigned",
        actor=actor,
        payload={"from": old, "to": body.to},
    ))
    s.commit()
    return get_dispute(dispute_id, s)
