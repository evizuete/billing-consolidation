"""
Router /shipments — listado por cadena/período + import por Excel.
"""
from __future__ import annotations

import io
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import require_chain_active
from app.db import get_session
from app.models import Chain, Shipment
from app.shipments.repository import LocalShipmentRepository

router = APIRouter(tags=["shipments"])


# ─── Listado ────────────────────────────────────────────────────────
@router.get("/chains/{chain_id}/shipments", response_model=list[Shipment])
def list_shipments(
    chain_id: str,
    start: date,
    end: date,
    s: Session = Depends(get_session),
) -> list[Shipment]:
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Chain {chain_id} not found")
    repo = LocalShipmentRepository(s)
    return repo.list_for_period(chain_id, start, end)


@router.get("/chains/{chain_id}/shipments/count")
def count_shipments(
    chain_id: str,
    start: date,
    end: date,
    s: Session = Depends(get_session),
) -> dict:
    repo = LocalShipmentRepository(s)
    rows = repo.list_for_period(chain_id, start, end)
    return {
        "chain_id": chain_id,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "count": len(rows),
        "total_weight_kg": round(sum(r.weight_kg for r in rows), 2),
    }


# ─── Import por Excel ───────────────────────────────────────────────
class ImportResult(BaseModel):
    inserted: int
    skipped: int
    chain_id: str
    notes: list[str]


# Columnas reconocidas en el Excel (insensible a mayúsculas y orden libre).
# El usuario puede usar cualquiera de estos alias.
COLUMN_ALIASES: dict[str, list[str]] = {
    "tracking":       ["tracking", "tracking_id", "tracking_number", "awb", "guia"],
    "shipped_at":     ["shipped_at", "fecha", "fecha_envio", "ship_date", "date"],
    "weight_kg":      ["weight_kg", "peso", "peso_kg", "weight"],
    "cp":             ["cp", "postal_code", "zip", "codigo_postal"],
    "country_iso":    ["country_iso", "country", "pais"],
    "zone":           ["zone", "zona"],
    "service":        ["service", "servicio"],
    "payment_type":   ["payment_type", "payment", "tipo_pago"],
    "declared_value": ["declared_value", "value", "valor"],
    "order_type":     ["order_type", "tipo_pedido", "order_kind"],
    "order_ref":      ["order_ref", "reference", "ref", "pedido"],
}


def _resolve_columns(header: list[str]) -> dict[str, int]:
    """Map canonical field name → column index in the Excel."""
    norm = [str(h).strip().lower() for h in header]
    out: dict[str, int] = {}
    for canon, aliases in COLUMN_ALIASES.items():
        for a in aliases:
            if a in norm:
                out[canon] = norm.index(a)
                break
    return out


@router.post("/chains/{chain_id}/shipments/import", response_model=ImportResult)
def import_shipments(
    chain_id: str,
    file: UploadFile = File(...),
    replace_existing: bool = Form(False),
    s: Session = Depends(get_session),
) -> ImportResult:
    """Importa pedidos desde Excel/CSV. Espera columnas con cualquiera de los
    alias documentados en `COLUMN_ALIASES`. Mínimas: tracking, shipped_at,
    weight_kg, cp."""
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Chain {chain_id} not found")
    require_chain_active(chain, "importar pedidos")

    raw = file.file.read()
    name = (file.filename or "").lower()

    rows: list[list] = []
    notes: list[str] = []
    header: list[str] = []

    if name.endswith(".csv"):
        import csv
        text = raw.decode("utf-8", errors="replace")
        reader = csv.reader(io.StringIO(text))
        for i, row in enumerate(reader):
            if i == 0:
                header = row
            else:
                rows.append(row)
    elif name.endswith(".xlsx") or name.endswith(".xls"):
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise HTTPException(500, "openpyxl no instalado en el backend")
        wb = load_workbook(io.BytesIO(raw), data_only=True)
        ws = wb.active
        for i, row in enumerate(ws.iter_rows(values_only=True)):
            if i == 0:
                header = [str(c) if c is not None else "" for c in row]
            else:
                rows.append(list(row))
    else:
        raise HTTPException(415, f"Formato no soportado: {file.filename!r}. Usa .xlsx, .xls o .csv")

    cols = _resolve_columns(header)
    for required in ("tracking", "shipped_at", "weight_kg", "cp"):
        if required not in cols:
            raise HTTPException(
                400,
                f"Falta columna obligatoria '{required}'. Cabeceras detectadas: {header!r}. "
                f"Alias aceptados: {COLUMN_ALIASES[required]}"
            )

    if replace_existing:
        existing = s.exec(select(Shipment).where(Shipment.chain_id == chain_id)).all()
        for sh in existing:
            s.delete(sh)
        s.flush()
        notes.append(f"Borrados {len(existing)} pedidos previos")

    inserted = 0
    skipped = 0
    seen_trackings: set[str] = set()

    for line_no, row in enumerate(rows, start=2):
        try:
            tracking = _cell(row, cols, "tracking")
            if not tracking or tracking in seen_trackings:
                skipped += 1
                continue
            seen_trackings.add(tracking)

            shipped_at = _parse_date(_cell(row, cols, "shipped_at"))
            weight = float(_cell(row, cols, "weight_kg") or 0)
            cp = str(_cell(row, cols, "cp") or "")
            country_iso = str(_cell(row, cols, "country_iso") or chain.country_iso)

            sh = Shipment(
                chain_id=chain_id,
                tracking=str(tracking),
                shipped_at=shipped_at,
                weight_kg=weight,
                cp=cp,
                country_iso=country_iso,
                zone=_strornone(_cell(row, cols, "zone")),
                service=_cell(row, cols, "service") or "Standard",
                payment_type=_cell(row, cols, "payment_type") or "prepaid",
                declared_value=float(_cell(row, cols, "declared_value") or 0),
                order_type=_strornone(_cell(row, cols, "order_type")),
                order_ref=_strornone(_cell(row, cols, "order_ref")),
            )
            s.add(sh)
            inserted += 1
        except Exception as exc:  # noqa: BLE001
            notes.append(f"Línea {line_no}: {exc}")
            skipped += 1
    s.commit()
    return ImportResult(
        inserted=inserted, skipped=skipped, chain_id=chain_id, notes=notes,
    )


def _cell(row: list, cols: dict[str, int], key: str):
    idx = cols.get(key)
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def _strornone(v) -> Optional[str]:
    s = str(v) if v is not None else ""
    return s.strip() or None


def _parse_date(v) -> date:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if isinstance(v, str):
        # try a few common formats
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
            try:
                return datetime.strptime(v.strip(), fmt).date()
            except ValueError:
                continue
    raise ValueError(f"fecha no parseable: {v!r}")
