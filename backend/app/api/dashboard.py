"""
Router /dashboard — aggregated KPIs for the operations dashboard.

Solo expone lectura; los datos están todos en tablas existentes (Chain,
Reconciliation, Dispute, WidgetHealth, ChainOperatorHistory). El cálculo
es O(N_chains × N_recons), suficiente para los volúmenes esperados.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.db import get_session
from app.models import (
    Chain, ChainOperatorHistory, Country, Dispute, Operator3PL,
    OperationsOverview, ChainsBlock, ReconciliationsBlock, DisputesBlock,
    WidgetsBlock, TopOperatorRow, Reconciliation, Widget, WidgetHealth,
)


router = APIRouter(tags=["dashboard"])

LAST_30D = timedelta(days=30)
TERMINAL_DISPUTE_STATES = {"accepted", "rejected", "closed"}


@router.get("/dashboard/operations-overview", response_model=OperationsOverview)
def operations_overview(s: Session = Depends(get_session)) -> OperationsOverview:
    cutoff = datetime.utcnow() - LAST_30D

    # ── Chains block ─────────────────────────────────────────────
    chains = s.exec(select(Chain)).all()
    active = sum(1 for c in chains if c.is_active)
    chains_block = ChainsBlock(
        total=len(chains), active=active, inactive=len(chains) - active,
    )

    # ── Reconciliations block (last 30 days) ─────────────────────
    recent_recons = s.exec(
        select(Reconciliation).where(Reconciliation.ran_at >= cutoff)
    ).all()
    confirmed = sum(1 for r in recent_recons if r.confirmed_at is not None)
    est_total = sum(r.estimated_total for r in recent_recons)
    inv_total = sum(r.invoiced_total for r in recent_recons)
    delta_abs = sum(r.delta_abs for r in recent_recons)

    # Avg tolerance ratio across recent reconciliations, weighted by lines.
    total_lines = sum(r.shipments_count or 0 for r in recent_recons)
    if total_lines > 0:
        avg_ratio = sum(r.matched_count for r in recent_recons) / total_lines
    else:
        avg_ratio = 0.0

    recons_block = ReconciliationsBlock(
        last_30d_count=len(recent_recons),
        last_30d_confirmed=confirmed,
        last_30d_estimated_total=round(est_total, 2),
        last_30d_invoiced_total=round(inv_total, 2),
        last_30d_delta_abs=round(delta_abs, 2),
        last_30d_avg_tolerance_ratio=round(avg_ratio, 4),
    )

    # ── Disputes block ───────────────────────────────────────────
    disputes = s.exec(select(Dispute)).all()
    open_d = [d for d in disputes if d.status not in TERMINAL_DISPUTE_STATES and d.status != "partial"]
    open_amount = sum(d.amount_disputed for d in open_d)
    recovered = sum(d.amount_resolved or 0 for d in disputes if d.amount_resolved is not None)

    # Top 5 más antiguas abiertas
    oldest = sorted(open_d, key=lambda d: d.opened_at)[:5]
    top_oldest = [
        {
            "id": d.id, "title": d.title, "chain_id": d.chain_id,
            "amount_disputed": d.amount_disputed, "status": d.status,
            "age_days": (datetime.utcnow() - d.opened_at).days,
            "assigned_to": d.assigned_to,
        }
        for d in oldest
    ]
    disputes_block = DisputesBlock(
        open_count=len(open_d),
        open_amount=round(open_amount, 2),
        recovered_amount=round(recovered, 2),
        top_oldest=top_oldest,
    )

    # ── Widgets block ────────────────────────────────────────────
    widgets = s.exec(select(Widget).where(Widget.kind == "transport")).all()
    with_drift = 0
    no_data = 0
    ratio_sum = 0.0
    ratio_n = 0
    for w in widgets:
        latest = s.exec(
            select(WidgetHealth)
            .where(WidgetHealth.widget_id == w.id)
            .order_by(WidgetHealth.period_yyyymm.desc())
        ).first()
        if latest is None:
            no_data += 1
            continue
        if latest.drift_alert:
            with_drift += 1
        if latest.lines_processed:
            ratio_sum += latest.lines_within_tolerance / latest.lines_processed
            ratio_n += 1
    widgets_block = WidgetsBlock(
        total=len(widgets),
        with_drift=with_drift,
        without_data=no_data,
        avg_tolerance_ratio=round(ratio_sum / ratio_n, 4) if ratio_n else 0.0,
    )

    # ── Top operators (last 30d) ─────────────────────────────────
    # Map invoice_id → chain_id para evitar consultas redundantes
    from app.models import Invoice
    recent_invoice_ids = {r.invoice_id for r in recent_recons}
    invoice_chain_map = {}
    for inv_id in recent_invoice_ids:
        inv = s.get(Invoice, inv_id)
        if inv:
            invoice_chain_map[inv_id] = inv.chain_id

    top_rows: list[TopOperatorRow] = []
    for op in s.exec(select(Operator3PL).order_by(Operator3PL.name)).all():
        chains_using = [c for c in chains if c.operator_3pl_id == op.id]
        if not chains_using:
            continue
        chain_ids = {c.id for c in chains_using}
        op_recons = [
            r for r in recent_recons
            if invoice_chain_map.get(r.invoice_id) in chain_ids
        ]
        if not op_recons:
            continue
        op_total = sum(r.invoiced_total for r in op_recons)
        op_lines = sum(r.shipments_count or 0 for r in op_recons)
        op_matched = sum(r.matched_count for r in op_recons)
        ratio = (op_matched / op_lines) if op_lines else 0.0
        top_rows.append(TopOperatorRow(
            operator_3pl_id=op.id or 0,
            operator_3pl_name=op.name,
            chains_count=len(chains_using),
            reconciliations_last_30d=len(op_recons),
            invoiced_total_last_30d=round(op_total, 2),
            avg_tolerance_ratio=round(ratio, 4),
        ))

    # Sort por importe facturado desc, top 5
    top_rows.sort(key=lambda r: -r.invoiced_total_last_30d)
    top_rows = top_rows[:5]

    return OperationsOverview(
        chains=chains_block,
        reconciliations=recons_block,
        disputes=disputes_block,
        widgets=widgets_block,
        top_operators=top_rows,
    )
