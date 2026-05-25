"""
Router /invoices — subida y parseo de facturas del operador.

Flujo:
  1. POST /chains/{id}/invoices/upload (multipart con file)
     - Guarda raw, intenta parsear con template guardada → si no, LLM.
     - Crea Invoice + InvoiceLine[]. Si LLM extrajo plantilla nueva,
       crea OperatorInvoiceTemplate.
  2. GET /chains/{id}/invoices → lista facturas de la cadena.
  3. GET /invoices/{id} → detalle con líneas.
  4. POST /invoices/{id}/reparse → re-parsea (útil tras editar plantilla).
"""
from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import require_chain_active
from app.auth_msal import AuthContext, get_auth_context, resolve_actor
from app.config import fiscal_period_for
from app.db import get_session
from app.models import (
    Chain, Country, Invoice, InvoiceLine, InvoiceRead,
    Operator3PL, OperatorInvoiceTemplate, Reconciliation,
)
from app.invoices.parser import parse_invoice, InvoiceParseError, ParsedInvoice


router = APIRouter(tags=["invoices"])


# ─── Helpers ─────────────────────────────────────────────────────────
INVOICES_DIR = Path(__file__).parent.parent.parent / "data" / "invoices"


def _save_raw(invoice_id: int, filename: str, raw: bytes) -> str:
    d = INVOICES_DIR / f"inv{invoice_id}"
    d.mkdir(parents=True, exist_ok=True)
    p = d / filename
    p.write_bytes(raw)
    return str(p)


def _to_invoice_read(inv: Invoice, s: Session) -> InvoiceRead:
    # Resolve chain context for the header
    chain = s.get(Chain, inv.chain_id)
    country_name: Optional[str] = None
    op_name: Optional[str] = None
    if chain:
        country = s.get(Country, chain.country_iso)
        country_name = country.name_es if country else None
        op = s.get(Operator3PL, chain.operator_3pl_id)
        op_name = op.name if op else None
    # Count lines
    line_count = len(s.exec(
        select(InvoiceLine).where(InvoiceLine.invoice_id == inv.id)
    ).all())
    # Latest reconciliation, if any
    recon = s.exec(
        select(Reconciliation).where(Reconciliation.invoice_id == inv.id)
        .order_by(Reconciliation.ran_at.desc())
    ).first()
    return InvoiceRead(
        id=inv.id or 0, chain_id=inv.chain_id,
        chain_country_name=country_name, chain_operator_name=op_name,
        invoice_number=inv.invoice_number,
        issued_at=inv.issued_at, period_yyyymm=inv.period_yyyymm,
        total_amount=inv.total_amount, currency=inv.currency,
        source_filename=inv.source_filename, source_format=inv.source_format,
        parsed_by_llm=inv.parsed_by_llm,
        status=inv.status, created_at=inv.created_at, created_by=inv.created_by,
        line_count=line_count,
        reconciliation_id=recon.id if recon else None,
    )


# ─── Upload + parse ──────────────────────────────────────────────────
@router.post("/chains/{chain_id}/invoices/upload", response_model=InvoiceRead)
def upload_invoice(
    chain_id: str,
    file: UploadFile = File(...),
    actor: Optional[str] = Form(None),
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> InvoiceRead:
    actor = resolve_actor(ctx, actor)
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Chain {chain_id} not found")
    require_chain_active(chain, "subir una factura")
    op = s.get(Operator3PL, chain.operator_3pl_id)
    country = s.get(Country, chain.country_iso)

    raw = file.file.read()
    filename = file.filename or "invoice.bin"

    # Templates available for this operator, excluding those that have been
    # blocked for this chain (e.g. because the chain previously had this
    # operator but switched to a new one — old templates stay alive globally
    # but should not be auto-applied to this chain anymore).
    from app.models import ChainTemplateBlock  # local import to avoid cycle
    blocked_template_ids = {
        b.template_id for b in s.exec(
            select(ChainTemplateBlock).where(ChainTemplateBlock.chain_id == chain_id)
        ).all()
    }
    all_templates = s.exec(
        select(OperatorInvoiceTemplate).where(
            OperatorInvoiceTemplate.operator_3pl_id == chain.operator_3pl_id
        )
    ).all()
    templates = [t for t in all_templates if t.id not in blocked_template_ids]

    try:
        parsed = parse_invoice(
            raw_bytes=raw,
            filename=filename,
            operator_3pl_name=op.name if op else chain_id,
            currency_hint=country.currency if country else "EUR",
            templates=templates,
        )
    except InvoiceParseError as exc:
        raise HTTPException(422, f"Could not parse invoice: {exc}")

    # Period: si el parseo lo extrajo, lo usamos; si no, lo calculamos
    # respetando el timezone + día de corte del operador 3PL de la cadena.
    if parsed.period_yyyymm:
        effective_period = parsed.period_yyyymm
    else:
        # `op` y `tz_name` se podrían calcular más arriba, pero los dejamos
        # aquí para no añadir trabajo cuando el parseo ya trajo período.
        op_for_period = s.get(Operator3PL, chain.operator_3pl_id) if chain.operator_3pl_id else None
        tz_name = op_for_period.timezone if op_for_period else "Europe/Madrid"
        start_day = op_for_period.fiscal_period_start_day if op_for_period else 1
        effective_period = fiscal_period_for(datetime.utcnow(), tz_name, start_day)

    # Persist Invoice header
    inv = Invoice(
        chain_id=chain_id,
        invoice_number=parsed.invoice_number if parsed.invoice_number != "AUTO" else filename,
        issued_at=date.today(),
        period_yyyymm=effective_period,
        total_amount=parsed.total_amount,
        currency=parsed.currency,
        source_filename=filename,
        source_format=_format_from_name(filename),
        parsed_by_llm=parsed.parsed_by_llm,
        template_id=parsed.template_used_id,
        status="parsed",
        created_by=actor,
    )
    s.add(inv)
    s.flush()
    assert inv.id is not None

    # Save raw file
    _save_raw(inv.id, filename, raw)

    # Persist lines
    for pl in parsed.lines:
        s.add(InvoiceLine(
            invoice_id=inv.id,
            line_kind=pl.line_kind,
            tracking=pl.tracking,
            concept_code=pl.concept_code,
            concept_text=pl.concept_text,
            amount=pl.amount,
            quantity=pl.quantity,
            raw=pl.raw,
        ))

    # Save new template if the parser learned one
    if parsed.template_to_save and not parsed.template_used_id:
        tpl = OperatorInvoiceTemplate(
            operator_3pl_id=chain.operator_3pl_id,
            name=parsed.template_to_save["name"],
            file_format=parsed.template_to_save["file_format"],
            fingerprint=parsed.template_to_save.get("fingerprint"),
            mapping=parsed.template_to_save["mapping"],
            sample_filename=parsed.template_to_save.get("sample_filename"),
            created_by=actor,
            times_used=1,
        )
        s.add(tpl)
        s.flush()
        inv.template_id = tpl.id
        s.add(inv)
    elif parsed.template_used_id:
        tpl = s.get(OperatorInvoiceTemplate, parsed.template_used_id)
        if tpl:
            tpl.times_used += 1
            s.add(tpl)

    s.commit()
    s.refresh(inv)
    return _to_invoice_read(inv, s)


# ─── List + detail ───────────────────────────────────────────────────
@router.get("/chains/{chain_id}/invoices", response_model=list[InvoiceRead])
def list_invoices(chain_id: str, s: Session = Depends(get_session)) -> list[InvoiceRead]:
    rows = s.exec(
        select(Invoice).where(Invoice.chain_id == chain_id)
        .order_by(Invoice.issued_at.desc())
    ).all()
    return [_to_invoice_read(r, s) for r in rows]


@router.get("/invoices/{invoice_id}", response_model=InvoiceRead)
def get_invoice(invoice_id: int, s: Session = Depends(get_session)) -> InvoiceRead:
    inv = s.get(Invoice, invoice_id)
    if not inv:
        raise HTTPException(404)
    return _to_invoice_read(inv, s)


@router.get("/invoices/{invoice_id}/lines", response_model=list[InvoiceLine])
def get_invoice_lines(invoice_id: int, s: Session = Depends(get_session)) -> list[InvoiceLine]:
    return s.exec(
        select(InvoiceLine).where(InvoiceLine.invoice_id == invoice_id)
        .order_by(InvoiceLine.line_kind, InvoiceLine.tracking)
    ).all()


# ─── Templates (list + view + edit) ──────────────────────────────────
@router.get("/operators/{operator_id}/invoice-templates", response_model=list[OperatorInvoiceTemplate])
def list_templates(operator_id: int, s: Session = Depends(get_session)) -> list[OperatorInvoiceTemplate]:
    return s.exec(
        select(OperatorInvoiceTemplate).where(OperatorInvoiceTemplate.operator_3pl_id == operator_id)
    ).all()


class TemplateEdit(BaseModel):
    mapping: dict
    actor: Optional[str] = None


@router.put("/invoice-templates/{template_id}", response_model=OperatorInvoiceTemplate)
def edit_template(
    template_id: int, body: TemplateEdit, s: Session = Depends(get_session),
) -> OperatorInvoiceTemplate:
    tpl = s.get(OperatorInvoiceTemplate, template_id)
    if not tpl:
        raise HTTPException(404)
    tpl.mapping = body.mapping
    s.add(tpl)
    s.commit()
    s.refresh(tpl)
    return tpl


# ─── helpers ─────────────────────────────────────────────────────────
def _format_from_name(name: str) -> str:
    n = name.lower()
    if n.endswith(".pdf"): return "pdf"
    if n.endswith(".xlsx") or n.endswith(".xls"): return "xlsx"
    if n.endswith(".csv"): return "csv"
    return "unknown"


def _today_period() -> str:
    # Kept as fallback for non-API consumers; new code should use
    # app.config.fiscal_period_for which respects operator timezone.
    t = date.today()
    return f"{t.year:04d}-{t.month:02d}"
