"""
Hybrid invoice parser.

Strategy:

  1. **Try a saved OperatorInvoiceTemplate first.** If this operator has a
     learned template that matches the file format and column fingerprint,
     use it deterministically (no LLM cost).

  2. **Fall back to Claude API** for first-time formats or PDFs. The LLM
     extracts structured lines (unit/aggregate, tracking, concept, amount).
     On success, the inferred mapping is persisted as a template so the
     *next* invoice from the same operator skips the LLM call entirely.

  3. **CSV/XLSX with explicit column mapping** (the template carries the
     mapping) is parsed locally without any LLM.

Public entry point: `parse_invoice()` returns `ParsedInvoice` containing the
header (total, period, currency) and a list of `ParsedLine`. The router
is responsible for persisting them and updating template usage counts.

Validation: after parsing, the sum of line `amount` must be within 1% of
the header `total_amount`. A mismatch raises `InvoiceParseError` — better
to fail loud than to reconcile against half a factura.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
from dataclasses import dataclass, field
from typing import Any, Optional


@dataclass
class ParsedLine:
    line_kind: str  # "unit" | "aggregate"
    tracking: Optional[str]
    concept_code: Optional[str]  # AT0101 etc. — best-effort from LLM
    concept_text: Optional[str]
    amount: float
    quantity: Optional[float] = None
    raw: dict = field(default_factory=dict)


@dataclass
class ParsedInvoice:
    invoice_number: str
    period_yyyymm: str
    total_amount: float
    currency: str
    lines: list[ParsedLine]
    parsed_by_llm: bool
    template_used_id: Optional[int] = None
    template_to_save: Optional[dict] = None  # if first time, the router persists this
    warnings: list[str] = field(default_factory=list)


class InvoiceParseError(RuntimeError):
    """Parser failed: unsupported format, totals mismatch, or LLM error."""


# ─── Public entry ────────────────────────────────────────────────────
def parse_invoice(
    *,
    raw_bytes: bytes,
    filename: str,
    operator_3pl_name: str,
    currency_hint: str = "EUR",
    templates: list[Any] = (),  # list[OperatorInvoiceTemplate]; loose to avoid import cycle
) -> ParsedInvoice:
    name = filename.lower()
    file_format = _detect_format(name)

    # 1) Try saved templates that match this format.
    for tpl in templates:
        if tpl.file_format == file_format and _template_matches(tpl, raw_bytes, file_format):
            try:
                return _parse_with_template(tpl, raw_bytes, file_format, currency_hint)
            except Exception as exc:  # noqa: BLE001
                # Template failed despite fingerprint match — log and fall through to LLM.
                pass

    # 2) Fall back to LLM (or local deterministic parser if not configured).
    if file_format == "csv":
        # CSV without a template needs explicit mapping anyway — try a basic
        # heuristic; if that fails, raise.
        return _parse_csv_heuristic(raw_bytes, filename, operator_3pl_name, currency_hint)

    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise InvoiceParseError(
            "No saved template matches this invoice format and ANTHROPIC_API_KEY "
            "is not set, so I can't ask the LLM. Either configure the key or "
            "upload a CSV with recognised columns."
        )

    return _parse_with_llm(raw_bytes, filename, file_format, operator_3pl_name, currency_hint)


# ─── Detection helpers ───────────────────────────────────────────────
def _detect_format(name: str) -> str:
    if name.endswith(".pdf"):
        return "pdf"
    if name.endswith(".xlsx") or name.endswith(".xls"):
        return "xlsx"
    if name.endswith(".csv"):
        return "csv"
    raise InvoiceParseError(f"Unsupported file extension: {name!r}")


def _fingerprint_xlsx(raw: bytes) -> str:
    """Hash the first row of the first sheet — proxy for column structure."""
    try:
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        ws = wb.active
        first_row: list[str] = []
        for row in ws.iter_rows(values_only=True, max_row=1):
            first_row = [str(c).strip().lower() if c is not None else "" for c in row]
            break
        wb.close()
        return hashlib.sha1("|".join(first_row).encode()).hexdigest()[:16]
    except Exception:
        return ""


def _fingerprint_csv(raw: bytes) -> str:
    text = raw.decode("utf-8", errors="replace")
    first = text.split("\n", 1)[0].strip().lower()
    return hashlib.sha1(first.encode()).hexdigest()[:16]


def _fingerprint_pdf(raw: bytes) -> str:
    # For PDFs we don't fingerprint by column; we'll just check first page text.
    try:
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(raw))
        text = (r.pages[0].extract_text() or "").strip()
        # take first 200 chars normalized
        normalized = re.sub(r"\s+", " ", text)[:200].lower()
        return hashlib.sha1(normalized.encode()).hexdigest()[:16]
    except Exception:
        return ""


def _template_matches(tpl, raw_bytes: bytes, file_format: str) -> bool:
    if not tpl.fingerprint:
        return False
    if file_format == "xlsx":
        return _fingerprint_xlsx(raw_bytes) == tpl.fingerprint
    if file_format == "csv":
        return _fingerprint_csv(raw_bytes) == tpl.fingerprint
    if file_format == "pdf":
        return _fingerprint_pdf(raw_bytes) == tpl.fingerprint
    return False


# ─── Template-based parsing (CSV / XLSX) ─────────────────────────────
def _parse_with_template(
    tpl, raw_bytes: bytes, file_format: str, currency_hint: str,
) -> ParsedInvoice:
    mapping = tpl.mapping or {}
    if file_format in ("xlsx", "csv"):
        rows = _read_tabular(raw_bytes, file_format)
        return _apply_tabular_mapping(rows, mapping, tpl.id, currency_hint)
    raise InvoiceParseError(f"Template parsing for {file_format!r} not implemented yet")


def _read_tabular(raw_bytes: bytes, file_format: str) -> list[list]:
    if file_format == "csv":
        text = raw_bytes.decode("utf-8", errors="replace")
        return list(csv.reader(io.StringIO(text)))
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
    ws = wb.active
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append(list(row))
    wb.close()
    return rows


def _apply_tabular_mapping(
    rows: list[list],
    mapping: dict,
    template_id: Optional[int],
    currency_hint: str,
) -> ParsedInvoice:
    """`mapping` is expected to be:

        {
          "header_row": 0,
          "columns": {"tracking": 2, "concept_text": 3, "amount": 4, "concept_code": 5},
          "skip_rows": 1,
          "invoice_number_cell": [0, 1] (optional),
          "period_cell": [0, 2] (optional),
          "total_cell": [1, 4] (optional),
        }
    """
    cols = mapping.get("columns", {})
    skip = mapping.get("skip_rows", 1)
    lines: list[ParsedLine] = []
    for row in rows[skip:]:
        amt = _to_float(_cell(row, cols.get("amount")))
        if amt is None or amt == 0:
            continue
        tracking_raw = _cell(row, cols.get("tracking"))
        tracking = str(tracking_raw).strip() if tracking_raw else None
        line_kind = "unit" if tracking else "aggregate"
        lines.append(ParsedLine(
            line_kind=line_kind,
            tracking=tracking,
            concept_text=str(_cell(row, cols.get("concept_text")) or "").strip() or None,
            concept_code=str(_cell(row, cols.get("concept_code")) or "").strip() or None,
            amount=amt,
            quantity=_to_float(_cell(row, cols.get("quantity"))),
            raw={"row": [str(c) if c is not None else "" for c in row]},
        ))

    inv_number = str(_extract_cell(rows, mapping.get("invoice_number_cell")) or "AUTO")
    period = str(_extract_cell(rows, mapping.get("period_cell")) or "")
    total = _to_float(_extract_cell(rows, mapping.get("total_cell"))) or sum(l.amount for l in lines)
    currency = mapping.get("currency", currency_hint)

    _validate_total(lines, total)
    return ParsedInvoice(
        invoice_number=inv_number,
        period_yyyymm=period or _infer_period(lines),
        total_amount=round(total, 2),
        currency=currency,
        lines=lines,
        parsed_by_llm=False,
        template_used_id=template_id,
    )


def _cell(row: list, idx: Optional[int]):
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def _extract_cell(rows: list[list], cell: Optional[Any]):
    if not cell or len(cell) != 2:
        return None
    r, c = cell
    if r < len(rows) and c < len(rows[r]):
        return rows[r][c]
    return None


def _to_float(v: Any) -> Optional[float]:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace("€", "").replace("$", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


# ─── CSV heuristic (no template, no LLM) ─────────────────────────────
CSV_ALIASES: dict[str, list[str]] = {
    "tracking": ["tracking", "tracking_id", "awb", "guia"],
    "concept_text": ["concept", "concepto", "description", "descripcion"],
    "concept_code": ["concept_code", "at_code", "code"],
    "amount": ["amount", "importe", "total", "monto"],
    "quantity": ["qty", "quantity", "cantidad"],
}


def _parse_csv_heuristic(
    raw: bytes, filename: str, operator_3pl_name: str, currency_hint: str,
) -> ParsedInvoice:
    rows = _read_tabular(raw, "csv")
    if not rows:
        raise InvoiceParseError("Empty CSV")
    header = [str(c).strip().lower() if c is not None else "" for c in rows[0]]
    cols: dict[str, int] = {}
    for canon, aliases in CSV_ALIASES.items():
        for a in aliases:
            if a in header:
                cols[canon] = header.index(a)
                break
    if "amount" not in cols:
        raise InvoiceParseError(
            f"Could not find an 'amount' column in CSV header {header!r}. "
            f"Expected one of: {CSV_ALIASES['amount']}"
        )
    mapping = {
        "skip_rows": 1,
        "columns": cols,
        "currency": currency_hint,
    }
    fingerprint = _fingerprint_csv(raw)
    parsed = _apply_tabular_mapping(rows, mapping, None, currency_hint)
    parsed.template_to_save = {
        "name": f"{operator_3pl_name} CSV (auto)",
        "file_format": "csv",
        "fingerprint": fingerprint,
        "mapping": mapping,
    }
    return parsed


# ─── LLM-based parsing ───────────────────────────────────────────────
LLM_SYSTEM = """You read an invoice from a logistics carrier and extract its \
line items into structured JSON. Return ONLY a JSON object, no prose, no \
markdown fences:

{
  "invoice_number": "...",
  "period_yyyymm": "2026-03",
  "currency": "EUR",
  "total_amount": 1234.56,
  "lines": [
    {
      "line_kind": "unit",         // "unit" if the line has a tracking number, else "aggregate"
      "tracking": "1Z999...",      // null for aggregate lines
      "concept_code": "AT0101",    // best-effort map to the AT catalog (or null)
      "concept_text": "Tarifa base",
      "amount": 4.30,
      "quantity": null             // useful for aggregate lines: "45 deliveries"
    }
  ],
  "format_hint": "Free-text describing the structure (helps build a template for future invoices)."
}

CONSTRAINTS:
- Sum of `amount` across all lines MUST equal `total_amount` (within 1 cent).
- Each tracking number, if present, appears in only one line of kind=unit.
- Aggregate lines (totals per concept for the whole month) have tracking=null.
- Use the AT catalog provided below to fill `concept_code`. Leave null if no match.

AT catalog excerpt:
{at_catalog}
"""


def _parse_with_llm(
    raw: bytes, filename: str, file_format: str,
    operator_3pl_name: str, currency_hint: str,
) -> ParsedInvoice:
    import anthropic, base64

    client = anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])

    # Compact AT catalog for the prompt (kept small enough to be cheap).
    at_catalog = "\n".join([
        "  AT0101: Tarifa por kg (RATE)",
        "  AT0201: COD efectivo",
        "  AT0202: COD tarjeta",
        "  AT0301: Recargo combustible (FUEL)",
        "  AT0401: Devolución",
        "  AT0501: Sobrepeso por kg extra",
        "  AT0601: Promocional",
        "  AT0701: Islas",
        "  AT1001: Tarifa contrato sin VAT",
        "  AT1101: Zona remota",
        "  AT1901: Otros",
    ])
    system = LLM_SYSTEM.format(at_catalog=at_catalog)

    media = {
        "pdf": "application/pdf",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }[file_format]

    msg = client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=8000,
        system=system,
        messages=[{
            "role": "user",
            "content": [
                {"type": "document",
                 "source": {"type": "base64", "media_type": media,
                            "data": base64.b64encode(raw).decode("ascii")},
                 "title": filename},
                {"type": "text",
                 "text": f"Operator: {operator_3pl_name}. Default currency: {currency_hint}. "
                         f"Extract the structured invoice JSON now."},
            ],
        }],
    )
    text = "".join(b.text for b in msg.content if getattr(b, "type", None) == "text").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
        text = re.sub(r"\s*```\s*$", "", text)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise InvoiceParseError(f"LLM output not valid JSON: {exc}. Raw: {text[:300]}") from exc

    lines = [
        ParsedLine(
            line_kind=ln.get("line_kind", "unit"),
            tracking=ln.get("tracking"),
            concept_code=ln.get("concept_code"),
            concept_text=ln.get("concept_text"),
            amount=float(ln["amount"]),
            quantity=ln.get("quantity"),
            raw=ln,
        )
        for ln in data.get("lines", [])
    ]
    total = float(data.get("total_amount", 0))
    _validate_total(lines, total)

    # Fingerprint by format so we can detect future invoices of same shape.
    if file_format == "pdf":
        fp = _fingerprint_pdf(raw)
    elif file_format == "xlsx":
        fp = _fingerprint_xlsx(raw)
    else:
        fp = _fingerprint_csv(raw)

    template_to_save = {
        "name": f"{operator_3pl_name} {file_format.upper()} (LLM-learned)",
        "file_format": file_format,
        "fingerprint": fp,
        "mapping": {"strategy": "llm", "format_hint": data.get("format_hint", "")},
        "sample_filename": filename,
    }

    return ParsedInvoice(
        invoice_number=str(data.get("invoice_number", "AUTO")),
        period_yyyymm=str(data.get("period_yyyymm") or _infer_period(lines)),
        total_amount=round(total, 2),
        currency=str(data.get("currency", currency_hint)),
        lines=lines,
        parsed_by_llm=True,
        template_to_save=template_to_save,
    )


# ─── Helpers ─────────────────────────────────────────────────────────
def _validate_total(lines: list[ParsedLine], header_total: float) -> None:
    if not lines:
        return  # template/LLM may have produced 0 lines; let the router decide
    sum_amount = round(sum(l.amount for l in lines), 2)
    if header_total <= 0:
        return
    if abs(sum_amount - header_total) > max(0.01 * header_total, 0.05):
        raise InvoiceParseError(
            f"Invoice totals mismatch: header={header_total:.2f} but sum of lines={sum_amount:.2f}. "
            f"Refusing to reconcile a half-parsed invoice."
        )


def _infer_period(lines: list[ParsedLine]) -> str:
    """Last-resort: scan raw for YYYY-MM pattern."""
    for ln in lines:
        text = json.dumps(ln.raw, ensure_ascii=False)
        m = re.search(r"(20\d\d)[-/.]?(0[1-9]|1[0-2])", text)
        if m:
            return f"{m.group(1)}-{m.group(2)}"
    return ""
