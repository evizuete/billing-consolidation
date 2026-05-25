"""
Matching engine: cross widget estimates against operator invoice lines.

Strategy (mixto: tracking-first, then aggregate):

  1. **Unit lines** (the invoice has `tracking` filled) are matched 1:1 to
     the shipment with that tracking. The invoice may have several unit
     lines per tracking (e.g. base rate + COD line) — they are summed.

  2. **Aggregate lines** (no tracking, e.g. "Fuel surcharge for March:
     105.40 €", "Remote area deliveries × 12: 57.60 €") are prorated
     across shipments by **estimated weight share** by default. Prorating
     happens per `concept_code` if the line has one mapped, otherwise
     globally over all shipments.

  3. **Tracking with no shipment** → `extra_in_invoice`.
  4. **Shipment with no invoice line** → `missing_in_invoice` (only flagged
     when the widget estimated > 0).

Tolerance comes from the active widget's `params["tolerance"]` block
({abs, pct}) with a global default of (0.50, 2.0).

Output: ReconciliationLine[] with status ∈ {match, discrepancy,
missing_in_invoice, extra_in_invoice}.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from app.models import InvoiceLine, ReconciliationLine, Shipment
from app.reconciliation.batch import BatchResult, ShipmentEstimate


DEFAULT_TOLERANCE_ABS = 0.50
DEFAULT_TOLERANCE_PCT = 2.0


@dataclass
class MatchedLine:
    """Internal struct mirroring ReconciliationLine without DB ids."""
    status: str
    match_mode: str | None
    shipment_id: int | None
    tracking: str | None
    invoice_line_ids: list[int]
    estimated_total: float | None
    invoiced_total: float | None
    breakdown_estimate: list[dict] | None
    breakdown_invoice: list[dict] | None
    note: str | None = None

    @property
    def delta_abs(self) -> float | None:
        if self.estimated_total is None or self.invoiced_total is None:
            return None
        return round(self.invoiced_total - self.estimated_total, 4)

    @property
    def delta_pct(self) -> float | None:
        if not self.estimated_total or self.invoiced_total is None:
            return None
        return round((self.invoiced_total - self.estimated_total) / self.estimated_total * 100, 3)


def reconcile(
    *,
    shipments: list[Shipment],
    batch: BatchResult,
    invoice_lines: list[InvoiceLine],
    tolerance_abs: float = DEFAULT_TOLERANCE_ABS,
    tolerance_pct: float = DEFAULT_TOLERANCE_PCT,
) -> list[MatchedLine]:
    """Produce one MatchedLine per (shipment | extra_invoice) entity."""

    estimates_by_tracking = batch.by_tracking()
    shipments_by_tracking = {sh.tracking: sh for sh in shipments}

    # ── Phase 1: unit lines grouped by tracking ────────────────────
    unit_by_tracking: dict[str, list[InvoiceLine]] = defaultdict(list)
    aggregate_lines: list[InvoiceLine] = []
    for ln in invoice_lines:
        if ln.line_kind == "unit" and ln.tracking:
            unit_by_tracking[ln.tracking].append(ln)
        else:
            aggregate_lines.append(ln)

    # ── Phase 2: prorate aggregate lines across shipments by weight ──
    # The proration credits a portion of each aggregate line to each
    # shipment, proportional to that shipment's weight (default) so
    # heavier shipments absorb more of the surcharge pool.
    total_weight = sum(sh.weight_kg for sh in shipments) or 1.0
    aggregate_per_tracking: dict[str, float] = defaultdict(float)
    aggregate_breakdown_per_tracking: dict[str, list[dict]] = defaultdict(list)
    aggregate_line_ids_per_tracking: dict[str, list[int]] = defaultdict(list)
    aggregate_unmatched: list[InvoiceLine] = []

    for agg in aggregate_lines:
        if not shipments:
            aggregate_unmatched.append(agg)
            continue
        for sh in shipments:
            share = sh.weight_kg / total_weight
            credited = round(agg.amount * share, 4)
            aggregate_per_tracking[sh.tracking] += credited
            aggregate_breakdown_per_tracking[sh.tracking].append({
                "code": agg.concept_code or "?",
                "concept": agg.concept_text or "Línea agregada",
                "amount": credited,
                "from_aggregate_line": agg.id,
                "weight_share": round(share, 4),
            })
            aggregate_line_ids_per_tracking[sh.tracking].append(agg.id or 0)

    # ── Phase 3: build matched lines from the shipment side ────────
    matched: list[MatchedLine] = []
    used_unit_line_ids: set[int] = set()

    for sh in shipments:
        est = estimates_by_tracking.get(sh.tracking)
        unit_lines = unit_by_tracking.get(sh.tracking, [])
        agg_amount = aggregate_per_tracking.get(sh.tracking, 0.0)
        agg_breakdown = aggregate_breakdown_per_tracking.get(sh.tracking, [])
        agg_line_ids = aggregate_line_ids_per_tracking.get(sh.tracking, [])

        unit_sum = sum(ln.amount for ln in unit_lines)
        unit_breakdown = [
            {
                "code": ln.concept_code or "?",
                "concept": ln.concept_text or "Línea unitaria",
                "amount": ln.amount,
                "from_invoice_line": ln.id,
            }
            for ln in unit_lines
        ]

        invoiced = round(unit_sum + agg_amount, 4)
        estimated = est.total if est and est.ok else None

        for ln in unit_lines:
            if ln.id is not None:
                used_unit_line_ids.add(ln.id)

        if unit_lines or agg_amount > 0:
            mode = "tracking" if unit_lines and not agg_breakdown else (
                "aggregate_prorated_by_weight" if agg_breakdown and not unit_lines else "mixed"
            )
            status = _classify(estimated, invoiced, tolerance_abs, tolerance_pct)
            matched.append(MatchedLine(
                status=status,
                match_mode=mode,
                shipment_id=sh.id,
                tracking=sh.tracking,
                invoice_line_ids=[ln.id for ln in unit_lines if ln.id is not None] + agg_line_ids,
                estimated_total=estimated,
                invoiced_total=invoiced,
                breakdown_estimate=est.breakdown if est and est.ok else None,
                breakdown_invoice=unit_breakdown + agg_breakdown,
                note=est.error if est and not est.ok else None,
            ))
        else:
            # shipment exists, widget estimated cost, but invoice has nothing for it
            if estimated and estimated > 0:
                matched.append(MatchedLine(
                    status="missing_in_invoice",
                    match_mode="tracking",
                    shipment_id=sh.id, tracking=sh.tracking,
                    invoice_line_ids=[],
                    estimated_total=estimated,
                    invoiced_total=0.0,
                    breakdown_estimate=est.breakdown if est else None,
                    breakdown_invoice=None,
                ))

    # ── Phase 4: unmatched invoice lines = extras ──────────────────
    for ln in invoice_lines:
        if ln.id is None or ln.id in used_unit_line_ids:
            continue
        if ln.line_kind == "aggregate":
            continue  # aggregates were already prorated; if unmatched here, no shipments existed
        if ln.tracking and ln.tracking not in shipments_by_tracking:
            matched.append(MatchedLine(
                status="extra_in_invoice",
                match_mode="tracking",
                shipment_id=None, tracking=ln.tracking,
                invoice_line_ids=[ln.id],
                estimated_total=None,
                invoiced_total=ln.amount,
                breakdown_estimate=None,
                breakdown_invoice=[{
                    "code": ln.concept_code or "?",
                    "concept": ln.concept_text or "Línea unitaria",
                    "amount": ln.amount,
                    "from_invoice_line": ln.id,
                }],
                note=f"Tracking {ln.tracking!r} no encontrado en pedidos del período",
            ))

    for agg in aggregate_unmatched:
        if agg.id is None:
            continue
        matched.append(MatchedLine(
            status="extra_in_invoice",
            match_mode="aggregate_prorated_by_weight",
            shipment_id=None, tracking=None,
            invoice_line_ids=[agg.id],
            estimated_total=None,
            invoiced_total=agg.amount,
            breakdown_estimate=None,
            breakdown_invoice=[{
                "code": agg.concept_code or "?",
                "concept": agg.concept_text or "Agregada",
                "amount": agg.amount,
                "from_invoice_line": agg.id,
            }],
            note="No hay pedidos en el período para prorratear esta línea",
        ))

    return matched


def _classify(
    estimated: float | None,
    invoiced: float,
    tol_abs: float,
    tol_pct: float,
) -> str:
    if estimated is None:
        return "discrepancy"
    delta_abs = abs(invoiced - estimated)
    if estimated == 0:
        return "match" if invoiced == 0 else "discrepancy"
    delta_pct = delta_abs / estimated * 100
    if delta_abs <= tol_abs or delta_pct <= tol_pct:
        return "match"
    return "discrepancy"
