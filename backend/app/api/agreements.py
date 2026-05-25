"""
Router /agreements — gestión de acuerdos contractuales (Fase B.1).

Conceptualmente un "acuerdo" es lo que la tabla `widget` modela desde
Fase B.1 con campos extendidos (name, valid_from/to, priority, mode,
at_codes_covered). El nombre `Widget` se mantiene en BD por compatibilidad
con datos existentes; los endpoints `/widgets/...` siguen funcionando
como hasta ahora — esto es **aditivo**.

Los endpoints de pricing combinado y el refactor de reconciliación vienen
en B.2. La UI completa en B.3.
"""
from __future__ import annotations

import logging
import os
from datetime import date, datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.auth_msal import AuthContext, get_auth_context, ensure_operations_manager, resolve_actor
from app.db import get_session
from app.models import (
    AgreementDocument, AgreementDocumentRead, AgreementDetail, AgreementRead,
    Chain, Widget, WidgetAuditLog, WidgetVersion,
)


log = logging.getLogger(__name__)
router = APIRouter(tags=["agreements"])


# Documents are stored on disk under data/agreements/{widget_id}/.
_DATA_ROOT = Path(__file__).parent.parent.parent / "data" / "agreements"


def _to_agreement_read(s: Session, w: Widget) -> AgreementRead:
    docs_count = len(s.exec(
        select(AgreementDocument).where(AgreementDocument.widget_id == w.id)
    ).all())
    active_label = None
    if w.active_version_id:
        v = s.get(WidgetVersion, w.active_version_id)
        if v:
            active_label = v.version_label
    today = date.today()
    vigente = True
    if w.valid_from and w.valid_from > today:
        vigente = False
    if w.valid_to and w.valid_to < today:
        vigente = False
    return AgreementRead(
        id=w.id or 0,
        chain_id=w.chain_id,
        kind=w.kind,
        name=w.name,
        valid_from=w.valid_from,
        valid_to=w.valid_to,
        priority=w.priority or 3,
        mode=w.mode or "additive",
        at_codes_covered=w.at_codes_covered or [],
        active_version_id=w.active_version_id,
        active_version_label=active_label,
        documents_count=docs_count,
        is_vigente_today=vigente,
        created_at=w.created_at,
    )


# ─── List & detail ───────────────────────────────────────────────────
@router.get("/chains/{chain_id}/agreements", response_model=list[AgreementRead])
def list_agreements(chain_id: str, s: Session = Depends(get_session)) -> list[AgreementRead]:
    """Listado de acuerdos de una cadena. Sin filtro de vigencia — el frontend
    decide qué mostrar."""
    if not s.get(Chain, chain_id):
        raise HTTPException(404, f"Cadena {chain_id} no encontrada")
    rows = s.exec(
        select(Widget)
        .where(Widget.chain_id == chain_id)
        .order_by(Widget.created_at.desc())
    ).all()
    return [_to_agreement_read(s, w) for w in rows]


@router.get("/agreements/{agreement_id}", response_model=AgreementDetail)
def get_agreement(agreement_id: int, s: Session = Depends(get_session)) -> AgreementDetail:
    w = s.get(Widget, agreement_id)
    if not w:
        raise HTTPException(404)
    docs = s.exec(
        select(AgreementDocument)
        .where(AgreementDocument.widget_id == w.id)
        .order_by(AgreementDocument.uploaded_at)
    ).all()
    return AgreementDetail(
        agreement=_to_agreement_read(s, w),
        documents=[
            AgreementDocumentRead(
                id=d.id or 0, filename=d.filename, content_type=d.content_type,
                size_bytes=d.size_bytes, role=d.role,
                uploaded_by=d.uploaded_by, uploaded_at=d.uploaded_at, notes=d.notes,
            )
            for d in docs
        ],
    )


# ─── Patch metadata ──────────────────────────────────────────────────
class AgreementPatch(BaseModel):
    """Edición parcial de la metadata del acuerdo. El script en sí se cambia
    via /widgets/versions/.../params (legacy, sin tocar en B.1)."""
    actor: Optional[str] = None
    name: Optional[str] = Field(default=None, max_length=120)
    valid_from: Optional[date] = None
    valid_to: Optional[date] = None
    priority: Optional[int] = Field(default=None, ge=1, le=5)
    mode: Optional[str] = Field(default=None, pattern="^(additive|override)$")
    at_codes_covered: Optional[list[str]] = None


@router.patch("/agreements/{agreement_id}", response_model=AgreementRead)
def patch_agreement(
    agreement_id: int, body: AgreementPatch,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> AgreementRead:
    """Editar metadata del acuerdo. Cambios se loguean en WidgetAuditLog."""
    actor = ensure_operations_manager(ctx, body.actor, "editar un acuerdo")
    w = s.get(Widget, agreement_id)
    if not w:
        raise HTTPException(404)

    changes: list[tuple[str, str, str]] = []

    if body.name is not None and body.name != w.name:
        changes.append(("name", w.name or "", body.name))
        w.name = body.name
    if body.valid_from is not None and body.valid_from != w.valid_from:
        changes.append(("valid_from", str(w.valid_from), str(body.valid_from)))
        w.valid_from = body.valid_from
    if body.valid_to is not None and body.valid_to != w.valid_to:
        changes.append(("valid_to", str(w.valid_to), str(body.valid_to)))
        w.valid_to = body.valid_to
    if body.priority is not None and body.priority != w.priority:
        changes.append(("priority", str(w.priority), str(body.priority)))
        w.priority = body.priority
    if body.mode is not None and body.mode != w.mode:
        changes.append(("mode", w.mode, body.mode))
        w.mode = body.mode
    if body.at_codes_covered is not None and body.at_codes_covered != w.at_codes_covered:
        changes.append((
            "at_codes_covered",
            ",".join(w.at_codes_covered or []),
            ",".join(body.at_codes_covered),
        ))
        w.at_codes_covered = body.at_codes_covered

    if not changes:
        return _to_agreement_read(s, w)

    s.add(w)
    for field, old, new in changes:
        s.add(WidgetAuditLog(
            widget_id=w.id, action="edit_agreement", actor=actor,
            details={"field": field, "old": old, "new": new},
        ))
    s.commit()
    s.refresh(w)
    return _to_agreement_read(s, w)


# ─── Documents ───────────────────────────────────────────────────────
@router.post("/agreements/{agreement_id}/documents", response_model=AgreementDocumentRead, status_code=201)
def upload_document(
    agreement_id: int,
    file: UploadFile = File(...),
    role: str = Form("contract"),
    notes: Optional[str] = Form(None),
    actor: Optional[str] = Form(None),
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> AgreementDocumentRead:
    """Subir un documento adjunto a un acuerdo existente. Cualquier
    autenticado puede subir; no requiere OM porque la transformación
    a script (que sí requiere revisión) viene en B.3."""
    actor = resolve_actor(ctx, actor)
    if role not in ("contract", "tariffs", "addendum", "other"):
        raise HTTPException(422, f"Role inválido: {role!r}")
    w = s.get(Widget, agreement_id)
    if not w:
        raise HTTPException(404)

    raw = file.file.read()
    filename = file.filename or "document.bin"

    folder = _DATA_ROOT / str(agreement_id)
    folder.mkdir(parents=True, exist_ok=True)
    # Avoid clobbering: prefix with timestamp
    safe_name = filename.replace("/", "_").replace("\\", "_")
    target = folder / f"{datetime.utcnow().strftime('%Y%m%d-%H%M%S')}-{safe_name}"
    target.write_bytes(raw)

    doc = AgreementDocument(
        widget_id=agreement_id,
        filename=filename,
        file_path=str(target),
        content_type=file.content_type,
        size_bytes=len(raw),
        role=role,
        uploaded_by=actor,
        notes=notes,
    )
    s.add(doc)
    s.add(WidgetAuditLog(
        widget_id=agreement_id, action="add_document", actor=actor,
        details={"filename": filename, "role": role, "size_bytes": len(raw)},
    ))
    s.commit()
    s.refresh(doc)

    return AgreementDocumentRead(
        id=doc.id or 0, filename=doc.filename, content_type=doc.content_type,
        size_bytes=doc.size_bytes, role=doc.role,
        uploaded_by=doc.uploaded_by, uploaded_at=doc.uploaded_at, notes=doc.notes,
    )


@router.delete("/agreements/{agreement_id}/documents/{doc_id}", status_code=204)
def delete_document(
    agreement_id: int, doc_id: int,
    actor: Optional[str] = None,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> None:
    actor = ensure_operations_manager(ctx, actor, "borrar un documento de un acuerdo")
    doc = s.get(AgreementDocument, doc_id)
    if not doc or doc.widget_id != agreement_id:
        raise HTTPException(404)
    try:
        os.remove(doc.file_path)
    except OSError as e:
        log.warning("Could not remove document file %s: %s", doc.file_path, e)
    s.add(WidgetAuditLog(
        widget_id=agreement_id, action="delete_document", actor=actor,
        details={"filename": doc.filename, "doc_id": doc_id},
    ))
    s.delete(doc)
    s.commit()


# ─── Pricing / quote (Fase B.2) ──────────────────────────────────────
from datetime import date as _date
from app.models import PriceLineRequest
from app.pricing.combine import (
    AppliedAgreement, NoApplicableAgreementError, QuoteResult,
    combine_breakdowns, pick_applicable_agreements,
)
from app.widgets.sandbox import (
    WidgetRuntimeError, WidgetSafetyError, read_widget_files, run_widget,
)


class QuoteRequest(BaseModel):
    """Cotizar un envío en una fecha dada. La fecha es importante porque
    decide qué acuerdos están vigentes. Si no se pasa, se usa hoy."""
    line: dict  # mismo shape que PriceLineRequest.line (peso, cp, servicio…)
    when: Optional[_date] = None


class QuoteAppliedAgreement(BaseModel):
    widget_id: int
    name: Optional[str] = None
    mode: str
    priority: int
    valid_from: Optional[_date] = None
    valid_to: Optional[_date] = None
    version_id: int
    version_label: Optional[str] = None


class QuoteDiscardedAgreement(BaseModel):
    widget_id: int
    name: Optional[str] = None
    reason: str  # 'out_of_validity' | 'overridden_by_higher_priority' | 'no_active_version'


class QuoteResponse(BaseModel):
    total: float
    currency: str
    breakdown: list[dict]
    applied_agreements: list[QuoteAppliedAgreement]
    discarded_agreements: list[QuoteDiscardedAgreement]
    warnings: list[str] = []
    when: _date


@router.post("/chains/{chain_id}/quote", response_model=QuoteResponse)
def quote_shipment(
    chain_id: str, body: QuoteRequest,
    s: Session = Depends(get_session),
) -> QuoteResponse:
    """Cotiza un envío combinando todos los acuerdos vigentes en la fecha dada.

    Reglas (Fase B.2):
      1. Filtra acuerdos por `valid_from/valid_to`.
      2. Si hay overrides vigentes → solo el de mayor priority (desempate
         por valid_from más reciente) entra al cálculo, el resto se descartan.
      3. Si no hay overrides → todos los additive entran y se suman.
      4. Si NO hay acuerdos vigentes → 422 (no cotizamos a ciegas).
    """
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Cadena {chain_id} no encontrada")

    when = body.when or _date.today()

    all_agreements = s.exec(
        select(Widget).where(Widget.chain_id == chain_id, Widget.kind == "transport")
    ).all()
    if not all_agreements:
        raise HTTPException(422, f"La cadena {chain_id} no tiene acuerdos de transporte.")

    applicable = pick_applicable_agreements(all_agreements, when)
    if not applicable:
        # Mensaje útil: cuántos acuerdos hay y por qué ninguno aplica
        raise HTTPException(
            422,
            f"No hay acuerdo vigente para {chain_id} en {when.isoformat()}. "
            f"Tiene {len(all_agreements)} acuerdo(s) pero ninguno cubre esa fecha. "
            f"Sube un acuerdo nuevo o amplía la validez de uno existente.",
        )

    # Ejecutar cada acuerdo aplicable contra el envío
    per_results: list[dict] = []
    applied_models: list[QuoteAppliedAgreement] = []
    warnings: list[str] = []
    currency = "EUR"

    for w in applicable:
        if not w.active_version_id:
            warnings.append(
                f"Acuerdo {w.name or w.id!r} aplicable pero sin versión activa — se ignora."
            )
            continue
        version = s.get(WidgetVersion, w.active_version_id)
        if not version:
            warnings.append(f"Acuerdo {w.name or w.id!r}: active_version_id dangling — se ignora.")
            continue
        try:
            script, params, _schema = read_widget_files(version)
            res = run_widget(script, params, body.line)
        except WidgetSafetyError as e:
            raise HTTPException(500, f"Acuerdo {w.id} script unsafe: {e}")
        except WidgetRuntimeError as e:
            raise HTTPException(422, f"Acuerdo {w.id}: error de ejecución: {e}")
        per_results.append(res)
        currency = res.get("currency", currency) or currency
        applied_models.append(QuoteAppliedAgreement(
            widget_id=w.id or 0, name=w.name,
            mode=w.mode or "additive", priority=w.priority or 3,
            valid_from=w.valid_from, valid_to=w.valid_to,
            version_id=version.id or 0, version_label=version.version_label,
        ))

    if not per_results:
        raise HTTPException(
            422,
            "Hay acuerdos aplicables pero ninguno tiene versión activa para ejecutar.",
        )

    # Combinar y producir respuesta
    total, breakdown = combine_breakdowns(
        [a for a in applicable if a.active_version_id], per_results,
    )

    # Discarded agreements: los que están fuera de validez o perdieron el override
    applicable_ids = {w.id for w in applicable}
    discarded: list[QuoteDiscardedAgreement] = []
    for w in all_agreements:
        if w.id in applicable_ids:
            continue
        # ¿Por qué?
        if not _is_valid_at_widget(w, when):
            reason = "out_of_validity"
        elif (w.mode or "additive") == "additive" and any(
            (a.mode or "additive") == "override" for a in applicable
        ):
            reason = "shadowed_by_override"
        elif (w.mode or "additive") == "override":
            reason = "overridden_by_higher_priority"
        else:
            reason = "unknown"
        discarded.append(QuoteDiscardedAgreement(
            widget_id=w.id or 0, name=w.name, reason=reason,
        ))

    return QuoteResponse(
        total=total, currency=currency, breakdown=breakdown,
        applied_agreements=applied_models,
        discarded_agreements=discarded,
        warnings=warnings, when=when,
    )


def _is_valid_at_widget(w: Widget, when: _date) -> bool:
    """Local copy to avoid coupling api/ → pricing/ in the import direction.
    Mismo criterio que pick_applicable_agreements internamente."""
    if w.valid_from and when < w.valid_from:
        return False
    if w.valid_to and when > w.valid_to:
        return False
    return True
