"""
Router /reconciliations — el corazón de Fase 4.

Dado una factura subida y parseada, ejecuta el flujo:

  1. Cargar la cadena, su widget activo, y los shipments del período.
  2. Batch del widget sobre cada shipment → ShipmentEstimate[].
  3. Matching contra InvoiceLine[] → MatchedLine[] (4 estados posibles).
  4. Persistir Reconciliation + ReconciliationLine[].
  5. Actualizar WidgetHealth del período (% aciertos, cobertura AT).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import require_chain_active
from app.auth_msal import AuthContext, get_auth_context, resolve_actor
from app.db import get_session
from app.models import (
    Chain, Dispute, Invoice, InvoiceLine,
    Reconciliation, ReconciliationLine, ReconciliationLineRead,
    ReconciliationSummary, ReconciliationDetail,
    Shipment, Widget, WidgetVersion, WidgetHealth, WidgetTest,
)
from app.reconciliation.batch import batch_widget_over_shipments
from app.reconciliation.matching import (
    DEFAULT_TOLERANCE_ABS, DEFAULT_TOLERANCE_PCT, MatchedLine, reconcile,
)
from app.shipments.repository import LocalShipmentRepository
from app.widgets.sandbox import read_widget_files


router = APIRouter(tags=["reconciliations"])


class ReconcileBody(BaseModel):
    actor: Optional[str] = None


@router.post(
    "/chains/{chain_id}/invoices/{invoice_id}/reconcile",
    response_model=ReconciliationSummary,
)
def reconcile_invoice(
    chain_id: str,
    invoice_id: int,
    body: Optional[ReconcileBody] = None,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ReconciliationSummary:
    actor = resolve_actor(ctx, body.actor if body else None)
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Chain {chain_id} not found")
    require_chain_active(chain, "reconciliar una factura")
    inv = s.get(Invoice, invoice_id)
    if not inv or inv.chain_id != chain_id:
        raise HTTPException(404, f"Invoice {invoice_id} not found in chain {chain_id}")

    # ── Fase B.2 — multi-acuerdo ─────────────────────────────────────
    # Recogemos todos los acuerdos de transporte de la cadena. La filtración
    # por vigencia se hace **por envío** dentro de batch_agreements_over_shipments,
    # no aquí — porque el período facturado puede solapar varios acuerdos.
    all_agreements = s.exec(
        select(Widget).where(Widget.chain_id == chain_id, Widget.kind == "transport")
    ).all()
    agreements_with_version = [w for w in all_agreements if w.active_version_id]
    if not agreements_with_version:
        raise HTTPException(
            409,
            "No hay ningún acuerdo activo en esta cadena. "
            "Genera y promueve al menos uno antes de reconciliar.",
        )

    # Para defaults de tolerancia: tomamos params del primer acuerdo con versión.
    # No es perfecto si varios acuerdos coexisten con tolerancias distintas, pero
    # las tolerancias casi nunca varían entre acuerdos de la misma cadena.
    version_for_tol = s.get(WidgetVersion, agreements_with_version[0].active_version_id)
    _, params_for_tol, _ = read_widget_files(version_for_tol)
    from app.config import get_float
    sys_abs = get_float("tolerance.default_abs")
    sys_pct = get_float("tolerance.default_pct")
    tol = params_for_tol.get("tolerance", {}) if isinstance(params_for_tol.get("tolerance"), dict) else {}
    tol_abs = float(tol.get("abs", sys_abs))
    tol_pct = float(tol.get("pct", sys_pct))

    period_start_dt, period_end_dt = _period_bounds(s, chain, inv.period_yyyymm)
    repo = LocalShipmentRepository(s)
    shipments = repo.list_for_period(chain_id, period_start_dt.date(), period_end_dt.date())

    invoice_lines = s.exec(
        select(InvoiceLine).where(InvoiceLine.invoice_id == invoice_id)
    ).all()

    if not shipments and not invoice_lines:
        raise HTTPException(422, "No shipments in period and no invoice lines — nothing to reconcile")

    # Usa la combinación: cada envío resuelve sus propios acuerdos vigentes.
    from app.reconciliation.batch import batch_agreements_over_shipments
    batch = batch_agreements_over_shipments(agreements_with_version, shipments)
    matched = reconcile(
        shipments=shipments,
        batch=batch,
        invoice_lines=invoice_lines,
        tolerance_abs=tol_abs,
        tolerance_pct=tol_pct,
    )

    counts: dict[str, int] = defaultdict(int)
    sum_est = 0.0
    sum_inv = 0.0
    for m in matched:
        counts[m.status] += 1
        if m.estimated_total is not None:
            sum_est += m.estimated_total
        if m.invoiced_total is not None:
            sum_inv += m.invoiced_total

    delta = round(sum_inv - sum_est, 2)
    delta_pct = round((delta / sum_est * 100), 3) if sum_est else 0.0

    # Reconciliation persiste UNA widget_version_id como referencia "principal"
    # (el primer acuerdo con versión activa). Con multi-acuerdo esta referencia
    # es imperfecta — pero los breakdowns por línea sí incluyen `agreement_name`
    # gracias a combine_breakdowns. En B.3 expondremos esto en la UI.
    widget = agreements_with_version[0]
    version = s.get(WidgetVersion, widget.active_version_id)

    recon = Reconciliation(
        invoice_id=invoice_id,
        widget_version_id=version.id,
        shipments_count=len(shipments),
        matched_count=counts.get("match", 0),
        discrepancy_count=counts.get("discrepancy", 0),
        missing_in_invoice_count=counts.get("missing_in_invoice", 0),
        extra_in_invoice_count=counts.get("extra_in_invoice", 0),
        estimated_total=round(sum_est, 2),
        invoiced_total=round(sum_inv, 2),
        delta_abs=delta,
        delta_pct=delta_pct,
        tolerance_abs=tol_abs,
        tolerance_pct=tol_pct,
        ran_by=actor,
    )
    s.add(recon)
    s.flush()
    assert recon.id is not None

    for m in matched:
        s.add(ReconciliationLine(
            reconciliation_id=recon.id,
            status=m.status,
            match_mode=m.match_mode,
            shipment_id=m.shipment_id,
            tracking=m.tracking,
            invoice_line_ids=m.invoice_line_ids,
            estimated_total=m.estimated_total,
            invoiced_total=m.invoiced_total,
            delta_abs=m.delta_abs,
            delta_pct=m.delta_pct,
            breakdown_estimate=m.breakdown_estimate,
            breakdown_invoice=m.breakdown_invoice,
            note=m.note,
        ))

    inv.status = "reconciled"
    s.add(inv)

    _update_widget_health(s, widget.id, version.id, inv.period_yyyymm, matched)

    s.commit()
    s.refresh(recon)

    # Fase Notify — evento 1: reconciliación creada y lista para revisar.
    # Después de _update_widget_health, esa función deja `health.drift_alert`
    # actualizado: si saltó drift, también notificamos (evento 3).
    from app.notifications import safe_notify
    safe_notify(
        s,
        kind="reconciliation_created",
        title=f"Reconciliación lista en {chain_id}",
        body=(
            f"Factura #{recon.invoice_id} del período {inv.period_yyyymm}.\n"
            f"{recon.matched_count} match · {recon.discrepancy_count} discrepancias · "
            f"{recon.missing_in_invoice_count} no facturados · "
            f"{recon.extra_in_invoice_count} extras.\n"
            f"Δ {recon.delta_abs:+.2f} ({recon.delta_pct:+.2f}%)."
        ),
        link_path=f"/reconciliaciones/{recon.id}",
        chain_id=chain_id,
        reconciliation_id=recon.id,
        payload={
            "invoice_id": recon.invoice_id, "matched": recon.matched_count,
            "discrepancies": recon.discrepancy_count, "delta_abs": recon.delta_abs,
        },
    )
    # Drift check after health update
    drift_health = s.exec(
        select(WidgetHealth).where(
            WidgetHealth.widget_id == widget.id,
            WidgetHealth.period_yyyymm == inv.period_yyyymm,
        )
    ).first()
    if drift_health and drift_health.drift_alert:
        safe_notify(
            s,
            kind="drift_detected",
            title=f"Drift detectado en widget de {chain_id}",
            body=drift_health.drift_reason or "Ratio en tolerancia por debajo del umbral.",
            link_path=f"/widgets/salud/{widget.id}",
            chain_id=chain_id, widget_id=widget.id,
            payload={"period": inv.period_yyyymm,
                     "ratio": drift_health.lines_within_tolerance / drift_health.lines_processed
                     if drift_health.lines_processed else 0.0},
        )
        s.commit()

    return _to_summary(recon, version.version_label)


@router.get("/chains/{chain_id}/reconciliations", response_model=list[ReconciliationSummary])
def list_reconciliations(
    chain_id: str, s: Session = Depends(get_session),
) -> list[ReconciliationSummary]:
    rows = s.exec(
        select(Reconciliation)
        .join(Invoice, Invoice.id == Reconciliation.invoice_id)
        .where(Invoice.chain_id == chain_id)
        .order_by(Reconciliation.ran_at.desc())
    ).all()
    out: list[ReconciliationSummary] = []
    for r in rows:
        v = s.get(WidgetVersion, r.widget_version_id)
        out.append(_to_summary(r, v.version_label if v else None))
    return out


@router.get("/reconciliations/{recon_id}", response_model=ReconciliationDetail)
def get_reconciliation(recon_id: int, s: Session = Depends(get_session)) -> ReconciliationDetail:
    recon = s.get(Reconciliation, recon_id)
    if not recon:
        raise HTTPException(404)
    v = s.get(WidgetVersion, recon.widget_version_id)
    lines = s.exec(
        select(ReconciliationLine).where(ReconciliationLine.reconciliation_id == recon_id)
    ).all()

    ship_ids = [l.shipment_id for l in lines if l.shipment_id is not None]
    ships: dict[int, Shipment] = {}
    if ship_ids:
        ships = {
            sh.id: sh for sh in s.exec(select(Shipment).where(Shipment.id.in_(ship_ids))).all()
        }

    line_reads = [
        ReconciliationLineRead(
            id=l.id or 0,
            status=l.status,
            match_mode=l.match_mode,
            tracking=l.tracking,
            shipment_id=l.shipment_id,
            shipment_weight_kg=ships[l.shipment_id].weight_kg if l.shipment_id in ships else None,
            shipment_cp=ships[l.shipment_id].cp if l.shipment_id in ships else None,
            shipment_zone=ships[l.shipment_id].zone if l.shipment_id in ships else None,
            shipment_service=ships[l.shipment_id].service if l.shipment_id in ships else None,
            shipment_shipped_at=ships[l.shipment_id].shipped_at if l.shipment_id in ships else None,
            estimated_total=l.estimated_total,
            invoiced_total=l.invoiced_total,
            delta_abs=l.delta_abs,
            delta_pct=l.delta_pct,
            breakdown_estimate=l.breakdown_estimate,
            breakdown_invoice=l.breakdown_invoice,
            invoice_line_ids=l.invoice_line_ids or [],
            note=l.note,
        )
        for l in lines
    ]
    return ReconciliationDetail(
        summary=_to_summary(recon, v.version_label if v else None),
        lines=line_reads,
    )


class DisputeBody(BaseModel):
    title: str
    description: str
    actor: Optional[str] = None


@router.post("/reconciliations/{recon_id}/lines/{line_id}/dispute", response_model=Dispute)
def open_dispute(
    recon_id: int, line_id: int, body: DisputeBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> Dispute:
    actor = resolve_actor(ctx, body.actor)
    line = s.get(ReconciliationLine, line_id)
    if not line or line.reconciliation_id != recon_id:
        raise HTTPException(404)
    recon = s.get(Reconciliation, recon_id)
    if not recon:
        raise HTTPException(404)
    inv = s.get(Invoice, recon.invoice_id)
    if not inv:
        raise HTTPException(404)
    amount = abs((line.invoiced_total or 0) - (line.estimated_total or 0))
    dispute = Dispute(
        chain_id=inv.chain_id,
        invoice_id=inv.id,
        reconciliation_line_id=line_id,
        title=body.title,
        description=body.description,
        amount_disputed=round(amount, 2),
        status="draft",
        opened_by=actor,
        assigned_to=actor,  # by default, opener is assignee
    )
    s.add(dispute)
    s.flush()
    # Timeline: created
    from app.models import DisputeEvent
    s.add(DisputeEvent(
        dispute_id=dispute.id, kind="created", actor=actor,
        body=body.description,
        payload={
            "amount_disputed": dispute.amount_disputed,
            "from_reconciliation_line_id": line_id,
            "from_reconciliation_id": recon_id,
        },
    ))
    inv.status = "disputed"
    s.add(inv)
    s.commit()
    s.refresh(dispute)
    return dispute


# ─── Confirm reconciliation (Fase 5) ─────────────────────────────────
class ConfirmReconciliationBody(BaseModel):
    actor: Optional[str] = None  # opcional desde Fase Auth — se prefiere el token
    note: Optional[str] = None


@router.post("/reconciliations/{recon_id}/confirm", response_model=ReconciliationSummary)
def confirm_reconciliation(
    recon_id: int, body: ConfirmReconciliationBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> ReconciliationSummary:
    """Marca la reconciliación como confirmada y dispara la generación de
    tests reales a partir de sus líneas en estado 'match'.

    Cada línea con `status='match'` se convierte en un WidgetTest(kind='real')
    con el shipment como input y el `estimated_total` + `breakdown_estimate`
    como expected. Estos tests quedan asociados al widget (no a la versión)
    para que regresiones de versiones futuras los hereden automáticamente.

    Idempotente: si ya está confirmada, devuelve 409. No regenera tests dos veces.
    """
    recon = s.get(Reconciliation, recon_id)
    if not recon:
        raise HTTPException(404, "Reconciliación no encontrada")
    if recon.confirmed_at is not None:
        raise HTTPException(
            409,
            f"Ya confirmada el {recon.confirmed_at.isoformat()[:19]} por {recon.confirmed_by}",
        )

    version = s.get(WidgetVersion, recon.widget_version_id)
    if not version:
        raise HTTPException(500, "Widget version no encontrado (dangling)")
    widget_id = version.widget_id

    lines = s.exec(
        select(ReconciliationLine).where(
            ReconciliationLine.reconciliation_id == recon_id,
            ReconciliationLine.status == "match",
        )
    ).all()

    generated = 0
    for ln in lines:
        if ln.shipment_id is None or ln.estimated_total is None:
            continue
        sh = s.get(Shipment, ln.shipment_id)
        if not sh:
            continue
        test_input = {
            "tracking": sh.tracking,
            "shipped_at": sh.shipped_at.isoformat() if sh.shipped_at else None,
            "weight_kg": sh.weight_kg,
            "cp": sh.cp,
            "country_iso": sh.country_iso,
            "zone": sh.zone,
            "service": sh.service,
            "payment_type": sh.payment_type,
            "declared_value": sh.declared_value,
        }
        s.add(WidgetTest(
            widget_id=widget_id,
            name=f"real:{sh.tracking}@{recon.id}",
            kind="real",
            input_line=test_input,
            expected_total=ln.estimated_total,
            expected_breakdown=ln.breakdown_estimate,
            tolerance_abs=recon.tolerance_abs,
            tolerance_pct=recon.tolerance_pct,
            invoice_id=str(recon.invoice_id),
            note=(
                f"Auto-generado al confirmar reconciliación #{recon.id}. "
                f"Línea match {ln.match_mode or 'unknown'}."
            ),
        ))
        generated += 1

    actor = resolve_actor(ctx, body.actor)
    recon.confirmed_at = datetime.utcnow()
    recon.confirmed_by = actor
    recon.confirmation_note = body.note
    recon.tests_generated_count = generated
    s.add(recon)
    s.commit()
    s.refresh(recon)
    return _to_summary(recon, version.version_label)


def _update_widget_health(
    s: Session, widget_id: int, version_id: int, period: str, matched: list[MatchedLine],
) -> None:
    health = s.exec(
        select(WidgetHealth).where(
            WidgetHealth.widget_id == widget_id,
            WidgetHealth.period_yyyymm == period,
        )
    ).first()

    total_lines = 0
    matched_lines = 0
    at_codes_seen: set[str] = set()
    for m in matched:
        if m.shipment_id is None:
            continue
        total_lines += 1
        if m.status == "match":
            matched_lines += 1
        if m.breakdown_estimate:
            for b in m.breakdown_estimate:
                if isinstance(b, dict) and b.get("code"):
                    at_codes_seen.add(b["code"])

    if health is None:
        health = WidgetHealth(
            widget_id=widget_id,
            period_yyyymm=period,
            lines_processed=total_lines,
            lines_within_tolerance=matched_lines,
            coverage_at_codes=sorted(at_codes_seen),
            drift_alert=False,
        )
    else:
        health.lines_processed += total_lines
        health.lines_within_tolerance += matched_lines
        current = set(health.coverage_at_codes or [])
        current.update(at_codes_seen)
        health.coverage_at_codes = sorted(current)
        health.updated_at = datetime.utcnow()

    # Drift detection: thresholds desde SystemSetting (Fase Config).
    from app.config import get_float, get_int
    min_lines = get_int("drift.min_lines")
    min_ratio = get_float("drift.min_ratio")
    if health.lines_processed >= min_lines:
        rate = health.lines_within_tolerance / health.lines_processed
        if rate < min_ratio:
            health.drift_alert = True
            health.drift_reason = (
                f"Solo {health.lines_within_tolerance}/{health.lines_processed} "
                f"({rate * 100:.1f}%) pedidos dentro de tolerancia este período "
                f"(umbral {min_ratio * 100:.0f}%, mín {min_lines} líneas)."
            )
        else:
            health.drift_alert = False
            health.drift_reason = None

    s.add(health)


def _to_summary(r: Reconciliation, version_label: Optional[str]) -> ReconciliationSummary:
    return ReconciliationSummary(
        id=r.id or 0,
        invoice_id=r.invoice_id,
        widget_version_id=r.widget_version_id,
        widget_version_label=version_label,
        shipments_count=r.shipments_count,
        matched_count=r.matched_count,
        discrepancy_count=r.discrepancy_count,
        missing_in_invoice_count=r.missing_in_invoice_count,
        extra_in_invoice_count=r.extra_in_invoice_count,
        estimated_total=r.estimated_total,
        invoiced_total=r.invoiced_total,
        delta_abs=r.delta_abs,
        delta_pct=r.delta_pct,
        tolerance_abs=r.tolerance_abs,
        tolerance_pct=r.tolerance_pct,
        ran_at=r.ran_at,
        ran_by=r.ran_by,
        confirmed_at=r.confirmed_at,
        confirmed_by=r.confirmed_by,
        confirmation_note=r.confirmation_note,
        tests_generated_count=r.tests_generated_count,
    )


def _period_bounds(s: Session, chain: Chain, period_yyyymm: str):
    """Período fiscal traducido a datetimes UTC, respetando timezone y day-of-cycle
    del operador 3PL de la cadena. Fallback a mes natural Europe/Madrid."""
    from app.config import fiscal_period_bounds
    from app.models import Operator3PL
    op = s.get(Operator3PL, chain.operator_3pl_id) if chain.operator_3pl_id else None
    tz_name = op.timezone if op else "Europe/Madrid"
    start_day = op.fiscal_period_start_day if op else 1
    return fiscal_period_bounds(period_yyyymm, tz_name, start_day)
