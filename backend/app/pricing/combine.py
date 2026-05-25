"""
Combinación de acuerdos contractuales en una cotización (Fase B.2).

Política decidida (ver README de Fase B.1):
  - Acuerdo `additive`: aporta su breakdown a la suma final.
  - Acuerdo `override`: si está vigente y aplica, **anula completamente**
    a todos los `additive` que estuvieran activos. Solo gana uno.
  - Empate de varios overrides vigentes → por `priority` (alto gana).
    Si empata priority → el de `valid_from` más reciente gana.
  - Si no hay ningún acuerdo vigente para la fecha → error (no se cotiza
    a ciegas; el usuario tiene que ampliar validez o subir un acuerdo nuevo).
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Optional

from app.models import Widget, WidgetVersion


log = logging.getLogger(__name__)


class NoApplicableAgreementError(Exception):
    """Raised cuando una fecha cae fuera de la validez de todos los acuerdos.

    El llamador (reconcile, /quote) puede traducirlo a HTTP 422 con un mensaje
    útil. No lo silenciamos a "0€" para no dejar pasar facturas con cálculo
    falsamente cero.
    """
    def __init__(self, chain_id: str, when: date, found_count: int) -> None:
        super().__init__(
            f"No hay acuerdo vigente para {chain_id} en fecha {when.isoformat()}. "
            f"({found_count} acuerdos existen, ninguno cubre esta fecha.)"
        )
        self.chain_id = chain_id
        self.when = when
        self.found_count = found_count


@dataclass
class AppliedAgreement:
    """Acuerdo que efectivamente contribuye al breakdown final."""
    widget_id: int
    name: str
    mode: str
    priority: int
    valid_from: Optional[date]
    valid_to: Optional[date]
    version_id: int
    version_label: Optional[str] = None


@dataclass
class QuoteResult:
    """Resultado de cotizar un envío en una fecha concreta.

    `breakdown` es una lista de líneas con AT code, concepto, importe.
    `applied_agreements` lista los acuerdos que efectivamente contribuyeron
    (los additive que sumaron, o el único override que ganó).
    `discarded_agreements` lista los descartados — útil para trazabilidad
    en la UI ("¿por qué este acuerdo no se aplicó?").
    `warnings` recoge cualquier alerta no fatal.
    """
    total: float
    currency: str
    breakdown: list[dict[str, Any]] = field(default_factory=list)
    applied_agreements: list[AppliedAgreement] = field(default_factory=list)
    discarded_agreements: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _is_valid_at(w: Widget, when: date) -> bool:
    """Returns True if widget `w` is valid on `when`, i.e. when falls within
    [valid_from, valid_to]. Open-ended on either side is fine."""
    if w.valid_from and when < w.valid_from:
        return False
    if w.valid_to and when > w.valid_to:
        return False
    return True


def pick_applicable_agreements(
    agreements: list[Widget], when: date,
) -> list[Widget]:
    """Filtra acuerdos por vigencia y aplica la regla de override total.

    Devuelve la lista final de acuerdos cuyos scripts deben ejecutarse.
    NO ejecuta nada — sólo decide quién entra al cálculo.
    """
    vigentes = [w for w in agreements if _is_valid_at(w, when)]
    overrides = [w for w in vigentes if (w.mode or "additive") == "override"]

    if overrides:
        # Solo gana uno. Priority alto gana; empate → valid_from más reciente.
        # Si no tienen valid_from (heredados), van al final (los considera más antiguos).
        def _rank(w: Widget) -> tuple[int, date]:
            vf = w.valid_from or date(1900, 1, 1)
            return (-(w.priority or 3), -vf.toordinal())
        winner = sorted(overrides, key=_rank)[0]
        return [winner]
    # No hay overrides → todos los additive entran
    return [w for w in vigentes if (w.mode or "additive") == "additive"]


def combine_breakdowns(
    applicable: list[Widget],
    per_agreement_results: list[dict[str, Any]],
) -> tuple[float, list[dict[str, Any]]]:
    """Suma los breakdowns de los acuerdos aplicables.

    `per_agreement_results` debe estar alineado con `applicable`: el resultado
    del acuerdo `applicable[i]` está en `per_agreement_results[i]`. Cada
    resultado tiene la forma {"total": float, "currency": str, "breakdown": [...]}.

    Si hay un solo acuerdo (caso típico de override), devuelve su breakdown
    directamente. Si hay varios (additive coexistiendo), suma por AT code +
    concepto: si dos acuerdos aportan al mismo AT code con el mismo concepto,
    se suman; si difieren en concepto, se mantienen separados.
    """
    if not applicable:
        return 0.0, []

    if len(applicable) == 1:
        # Caso simple: un solo acuerdo. No hay nada que combinar.
        res = per_agreement_results[0]
        total = float(res.get("total", 0.0))
        breakdown = list(res.get("breakdown", []))
        for line in breakdown:
            line.setdefault("agreement_widget_id", applicable[0].id)
            line.setdefault("agreement_name", applicable[0].name or f"#{applicable[0].id}")
        return round(total, 2), breakdown

    # Varios additive coexistiendo. Mantenemos cada línea por separado pero
    # anotando de qué acuerdo viene; el total es la suma de los totales.
    total = 0.0
    breakdown: list[dict[str, Any]] = []
    for w, res in zip(applicable, per_agreement_results):
        total += float(res.get("total", 0.0))
        for line in res.get("breakdown", []):
            ll = dict(line)
            ll.setdefault("agreement_widget_id", w.id)
            ll.setdefault("agreement_name", w.name or f"#{w.id}")
            breakdown.append(ll)

    return round(total, 2), breakdown
