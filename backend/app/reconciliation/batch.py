"""
Batch execution of a widget over a list of shipments.

Used in two contexts:

  1. Reconciliation: given an invoice's period, batch the active widget
     to produce the expected cost per shipment, then match against the
     invoice lines.

  2. Shadow validation: when a shadow widget exists, run BOTH active
     and shadow in parallel over the same shipments and store the
     deltas for review before promoting.

The batch is intentionally serial — widget executions are subprocess-
based and CPU bound. Parallelising buys little on the order of
hundreds of shipments and complicates failure modes.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from app.models import Shipment
from app.widgets.sandbox import (
    WidgetRuntimeError, WidgetSafetyError, read_widget_files, run_widget,
)


@dataclass
class ShipmentEstimate:
    """Result of running the widget against one shipment."""
    shipment_id: int
    tracking: str
    weight_kg: float
    total: float | None
    currency: str | None
    breakdown: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    error: str | None = None

    @property
    def ok(self) -> bool:
        return self.error is None


@dataclass
class BatchResult:
    estimates: list[ShipmentEstimate]
    failures: int
    total_estimated: float

    def by_tracking(self) -> dict[str, ShipmentEstimate]:
        return {e.tracking: e for e in self.estimates}


def batch_widget_over_shipments(
    widget_version,
    shipments: list[Shipment],
) -> BatchResult:
    """Run the widget on every shipment. Failures are isolated: one bad
    shipment does not stop the batch."""
    script, params, _ = read_widget_files(widget_version)

    estimates: list[ShipmentEstimate] = []
    failures = 0
    total = 0.0

    for sh in shipments:
        line = _shipment_to_line(sh)
        try:
            result = run_widget(script, params, line)
            estimates.append(ShipmentEstimate(
                shipment_id=sh.id or 0,
                tracking=sh.tracking,
                weight_kg=sh.weight_kg,
                total=float(result.get("total", 0)),
                currency=str(result.get("currency", "EUR")),
                breakdown=list(result.get("breakdown", [])),
                warnings=list(result.get("warnings", [])),
            ))
            total += float(result.get("total", 0))
        except (WidgetRuntimeError, WidgetSafetyError) as exc:
            failures += 1
            estimates.append(ShipmentEstimate(
                shipment_id=sh.id or 0,
                tracking=sh.tracking,
                weight_kg=sh.weight_kg,
                total=None, currency=None,
                error=str(exc),
            ))
    return BatchResult(estimates=estimates, failures=failures, total_estimated=round(total, 2))


def _shipment_to_line(sh: Shipment) -> dict[str, Any]:
    """Convert a canonical Shipment row into the dict shape widgets consume."""
    return {
        "tracking": sh.tracking,
        "shipped_at": sh.shipped_at.isoformat(),
        "weight_kg": sh.weight_kg,
        "cp": sh.cp,
        "country": sh.country_iso,
        "zone": sh.zone,
        "service": sh.service,
        "payment_type": sh.payment_type,
        "value": sh.declared_value,
        "order_type": sh.order_type,
    }


def batch_agreements_over_shipments(
    agreements: list,
    shipments: list[Shipment],
) -> BatchResult:
    """Versión multi-acuerdo (Fase B.2): para cada envío, decide qué acuerdos
    aplican según su fecha de envío (`shipped_at`), ejecuta la combinación,
    y produce un único ShipmentEstimate por envío que agrega el breakdown.

    A diferencia de batch_widget_over_shipments, aquí cada envío puede
    activar un set distinto de acuerdos. Por eso pre-cargamos los scripts
    de todos los acuerdos una vez (lectura de disco) y los reutilizamos.
    """
    from app.pricing.combine import combine_breakdowns, pick_applicable_agreements

    # Pre-cargar script + params de cada acuerdo (cache por widget_id)
    scripts_cache: dict[int, tuple[str, dict]] = {}
    for w in agreements:
        if not w.active_version_id:
            continue
        from app.db import engine
        from sqlmodel import Session
        with Session(engine) as ss:
            from app.models import WidgetVersion
            version = ss.get(WidgetVersion, w.active_version_id)
            if not version:
                continue
            script, params, _ = read_widget_files(version)
            scripts_cache[w.id] = (script, params)

    estimates: list[ShipmentEstimate] = []
    failures = 0
    total = 0.0

    for sh in shipments:
        line = _shipment_to_line(sh)
        when = sh.shipped_at  # date
        try:
            applicable = pick_applicable_agreements(agreements, when)
            # Filter out acuerdos without active version
            applicable = [w for w in applicable if w.id in scripts_cache]
            if not applicable:
                raise WidgetRuntimeError(
                    f"No hay acuerdo vigente y ejecutable para envío {sh.tracking} "
                    f"(fecha {when.isoformat()})"
                )
            per_results = []
            for w in applicable:
                script, params = scripts_cache[w.id]
                res = run_widget(script, params, line)
                per_results.append(res)
            total_line, breakdown = combine_breakdowns(applicable, per_results)
            currency = per_results[0].get("currency", "EUR")
            warnings_acc: list[str] = []
            for res in per_results:
                warnings_acc.extend(res.get("warnings", []))
            estimates.append(ShipmentEstimate(
                shipment_id=sh.id or 0,
                tracking=sh.tracking,
                weight_kg=sh.weight_kg,
                total=total_line,
                currency=currency,
                breakdown=breakdown,
                warnings=warnings_acc,
            ))
            total += total_line
        except (WidgetRuntimeError, WidgetSafetyError) as exc:
            failures += 1
            estimates.append(ShipmentEstimate(
                shipment_id=sh.id or 0,
                tracking=sh.tracking,
                weight_kg=sh.weight_kg,
                total=None, currency=None,
                error=str(exc),
            ))
    return BatchResult(estimates=estimates, failures=failures, total_estimated=round(total, 2))
