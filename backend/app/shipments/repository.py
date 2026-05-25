"""
Repositorio de pedidos (shipments).

Diseño: contrato Python `ShipmentRepository` que la capa de matching
y batch consume. La implementación actual lee de la tabla local
`Shipment`. Cuando se conecte Axapta/Business Central, se hace una
nueva clase que implementa la misma interfaz y se cambia en
`get_shipment_repository()` — el resto del sistema no se entera.

Adaptador esperado para Axapta (no incluido aquí):

    class AxaptaShipmentRepository(ShipmentRepository):
        def __init__(self, conn): self.conn = conn
        def list_for_period(self, chain_id, start, end):
            rows = self.conn.execute('''
                SELECT TrackingId AS tracking, ShippedDate AS shipped_at, ...
                FROM   SalesShipments WHERE ChainId = %s AND ShippedDate BETWEEN %s AND %s
            ''', (chain_id, start, end))
            return [Shipment(**self._axapta_to_canonical(r)) for r in rows]
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import date
from typing import Iterable

from sqlmodel import Session, select

from app.models import Shipment


class ShipmentRepository(ABC):
    """Contract for whichever source provides Yodeyma's outbound shipments."""

    @abstractmethod
    def list_for_period(
        self, chain_id: str, start: date, end: date,
    ) -> list[Shipment]:
        """All shipments dispatched in [start, end] for `chain_id`."""

    @abstractmethod
    def find_by_tracking(self, chain_id: str, tracking: str) -> Shipment | None:
        """Resolve a single shipment by tracking id, scoped to a chain."""


class LocalShipmentRepository(ShipmentRepository):
    """Reads from the local `shipment` table. This is what we use for
    development and what the Excel-import endpoint feeds into."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def list_for_period(
        self, chain_id: str, start: date, end: date,
    ) -> list[Shipment]:
        """Lista envíos con shipped_at en [start, end). El llamador decide
        si end es inclusive o exclusive según convenga. Hoy se llama desde
        reconciliations con bounds calculados a partir del período fiscal
        del operador (timezone + day-of-cycle), donde end es exclusive."""
        return self.session.exec(
            select(Shipment).where(
                Shipment.chain_id == chain_id,
                Shipment.shipped_at >= start,
                Shipment.shipped_at < end,
            ).order_by(Shipment.shipped_at, Shipment.tracking)
        ).all()

    def find_by_tracking(self, chain_id: str, tracking: str) -> Shipment | None:
        return self.session.exec(
            select(Shipment).where(
                Shipment.chain_id == chain_id,
                Shipment.tracking == tracking,
            )
        ).first()


def get_shipment_repository(session: Session) -> ShipmentRepository:
    """Single seam: change this when Axapta/BC is hooked up."""
    return LocalShipmentRepository(session)
