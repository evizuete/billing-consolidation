"""
Router /widgets — generate, list, detail, edit params, tests, publish, promote.

Workflow:
   candidate ──publish-shadow──▶ shadow ──promote──▶ active
"""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth_msal import AuthContext, get_auth_context, ensure_operations_manager
from app.db import get_session
from app.models import (
    ATSubconcept, Chain, Country, Operator3PL, Widget, WidgetAuditLog, WidgetDetail,
    WidgetHealth, WidgetHealthOverview, WidgetHealthRow,
    WidgetSummary, WidgetTest, WidgetTestResult, WidgetVersion,
    WidgetVersionRead, ChainATConfig, TestRunResult, TestsRunSummary,
    PriceLineRequest, WidgetTimeline, WidgetTimelinePoint, WidgetTestRow,
)
from app.widgets.generator import generate_widget
from app.widgets.sandbox import (
    WidgetRuntimeError, WidgetSafetyError, audit_script, read_widget_files,
    run_widget, write_widget_files,
)


# Legacy constant kept for one body-only check in promote_active that's been
# migrated to ensure_operations_manager — left as a fallback only.
OPERATIONS_MANAGER_NAME = "María Esteban"


router = APIRouter(tags=["widgets"])


# ─── Helpers ─────────────────────────────────────────────────────────
def _to_version_read(v: WidgetVersion) -> WidgetVersionRead:
    return WidgetVersionRead(
        id=v.id or 0,
        widget_id=v.widget_id,
        version_label=v.version_label,
        status=v.status,
        effective_from=v.effective_from,
        contract_filename=v.contract_filename,
        tariffs_filename=v.tariffs_filename,
        llm_model=v.llm_model,
        detected_at_codes=v.detected_at_codes,
        created_at=v.created_at,
        created_by=v.created_by,
        published_by=v.published_by,
        published_at=v.published_at,
    )


def _get_widget(s: Session, widget_id: int) -> Widget:
    w = s.get(Widget, widget_id)
    if not w:
        raise HTTPException(404, f"Widget {widget_id} not found")
    return w


def _get_version(s: Session, version_id: int) -> WidgetVersion:
    v = s.get(WidgetVersion, version_id)
    if not v:
        raise HTTPException(404, f"WidgetVersion {version_id} not found")
    return v


def _next_version_label(s: Session, widget_id: int) -> str:
    n = len(s.exec(select(WidgetVersion).where(WidgetVersion.widget_id == widget_id)).all())
    return f"v{n + 1}"


def _audit(
    s: Session, *, widget_id: int, version_id: Optional[int],
    action: str, actor: Optional[str], details: Optional[dict] = None,
) -> None:
    s.add(WidgetAuditLog(
        widget_id=widget_id, version_id=version_id, action=action,
        actor=actor, details=details or {},
    ))


# ─── Generate (LLM) ──────────────────────────────────────────────────
@router.post("/chains/{chain_id}/widgets/generate", response_model=WidgetVersionRead)
def generate(
    chain_id: str,
    kind: str = Form("transport"),
    contract: Optional[UploadFile] = File(None),
    tariffs: Optional[UploadFile] = File(None),
    extra_hints: Optional[str] = Form(None),
    actor: Optional[str] = Form(None),
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> WidgetVersionRead:
    """Take a contract + tariffs file, hit Claude API, persist candidate version.

    El actor se lee del JWT (MSAL) o del form `actor` (dev bypass). No exigimos
    OM aquí — generar es accesible a cualquier autenticado; el gate de OM está
    en promote-active."""
    from app.auth_msal import resolve_actor
    actor = resolve_actor(ctx, actor)
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, f"Chain {chain_id} not found")

    country = s.get(Country, chain.country_iso)
    currency = country.currency if country else "EUR"

    # Active AT codes for this chain
    active_codes = [
        c.subconcept_code for c in s.exec(
            select(ChainATConfig).where(
                ChainATConfig.chain_id == chain_id,
                ChainATConfig.active == True,  # noqa: E712
            )
        ).all()
    ]

    # AT subconcepts catalog (small enough to pass in full)
    at_subs = s.exec(select(ATSubconcept)).all()
    catalog = [
        {"code": sc.code, "description": sc.description}
        for sc in at_subs
    ]

    contract_bytes = contract.file.read() if contract else None
    tariffs_bytes = tariffs.file.read() if tariffs else None

    try:
        parsed = generate_widget(
            chain_id=chain_id,
            currency=currency,
            active_at_codes=active_codes,
            at_subconcepts=catalog,
            contract_bytes=contract_bytes,
            contract_filename=contract.filename if contract else None,
            tariffs_bytes=tariffs_bytes,
            tariffs_filename=tariffs.filename if tariffs else None,
            extra_hints=extra_hints,
        )
    except WidgetSafetyError as exc:
        raise HTTPException(422, f"LLM produced an unsafe script: {exc}")
    except RuntimeError as exc:
        raise HTTPException(502, f"LLM call failed: {exc}")

    # Find or create the Widget row
    widget = s.exec(
        select(Widget).where(Widget.chain_id == chain_id, Widget.kind == kind)
    ).first()
    if not widget:
        widget = Widget(chain_id=chain_id, kind=kind)
        s.add(widget)
        s.flush()
        assert widget.id is not None

    # Create version row
    version = WidgetVersion(
        widget_id=widget.id,  # type: ignore[arg-type]
        version_label=_next_version_label(s, widget.id),  # type: ignore[arg-type]
        status="candidate",
        contract_filename=contract.filename if contract else None,
        tariffs_filename=tariffs.filename if tariffs else None,
        llm_model=parsed.get("_llm_model"),
        detected_at_codes=parsed.get("detected_at_codes", []),
        generation_log=parsed.get("notes_for_operations", ""),
        created_by=actor,
        script_path="", params_path="", schema_path="",  # filled in next step
    )
    s.add(version)
    s.flush()
    assert version.id is not None

    script_path, params_path, schema_path = write_widget_files(
        widget.id, version.id,  # type: ignore[arg-type]
        script=parsed["script"],
        params=parsed["params"],
        schema=parsed["schema"],
        contract_bytes=contract_bytes,
        contract_filename=contract.filename if contract else None,
        tariffs_bytes=tariffs_bytes,
        tariffs_filename=tariffs.filename if tariffs else None,
    )
    version.script_path = script_path
    version.params_path = params_path
    version.schema_path = schema_path
    s.add(version)

    # Persist synthetic tests
    for t in parsed.get("synthetic_tests", []):
        s.add(WidgetTest(
            widget_id=widget.id,  # type: ignore[arg-type]
            name=t.get("name", "synthetic"),
            kind="synthetic",
            input_line=t["input_line"],
            expected_total=float(t["expected_total"]),
            expected_breakdown=t.get("expected_breakdown"),
            note=t.get("note"),
        ))

    _audit(s, widget_id=widget.id, version_id=version.id,  # type: ignore[arg-type]
           action="generate", actor=actor,
           details={
               "llm_model": parsed.get("_llm_model"),
               "usage": parsed.get("_llm_usage"),
               "detected_at_codes": parsed.get("detected_at_codes", []),
               "synthetic_tests_count": len(parsed.get("synthetic_tests", [])),
           })
    s.commit()
    s.refresh(version)
    return _to_version_read(version)


# ─── List + detail ───────────────────────────────────────────────────
@router.get("/chains/{chain_id}/widgets", response_model=list[WidgetSummary])
def list_widgets(chain_id: str, s: Session = Depends(get_session)) -> list[WidgetSummary]:
    widgets = s.exec(select(Widget).where(Widget.chain_id == chain_id)).all()
    out: list[WidgetSummary] = []
    for w in widgets:
        versions = s.exec(
            select(WidgetVersion)
            .where(WidgetVersion.widget_id == w.id)
            .order_by(WidgetVersion.created_at.desc())
        ).all()
        active = next((v for v in versions if v.status == "active"), None)
        shadow = next((v for v in versions if v.status == "shadow"), None)
        candidates = [v for v in versions if v.status == "candidate"]
        out.append(WidgetSummary(
            id=w.id or 0,
            chain_id=w.chain_id,
            kind=w.kind,
            active_version=_to_version_read(active) if active else None,
            shadow_version=_to_version_read(shadow) if shadow else None,
            candidate_versions=[_to_version_read(v) for v in candidates],
        ))
    return out


@router.get("/widgets/versions/{version_id}", response_model=WidgetDetail)
def get_version_detail(version_id: int, s: Session = Depends(get_session)) -> WidgetDetail:
    v = _get_version(s, version_id)
    script, params, schema = read_widget_files(v)
    return WidgetDetail(
        version=_to_version_read(v),
        script=script,
        params=params,
        json_schema=schema,
    )


# ─── Edit params ─────────────────────────────────────────────────────
class ParamsUpdate(BaseModel):
    params: dict
    actor: Optional[str] = None


@router.put("/widgets/versions/{version_id}/params", response_model=WidgetVersionRead)
def update_params(
    version_id: int, body: ParamsUpdate,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> WidgetVersionRead:
    actor = ensure_operations_manager(ctx, body.actor, "editar parámetros de un widget")
    v = _get_version(s, version_id)
    if v.status in ("active", "archived"):
        # active params can be edited but require a fresh audit entry; archived is read-only.
        if v.status == "archived":
            raise HTTPException(409, "Cannot edit params of an archived version")
    Path(v.params_path).write_text(json.dumps(body.params, indent=2, ensure_ascii=False), encoding="utf-8")
    _audit(s, widget_id=v.widget_id, version_id=v.id, action="edit_params",
           actor=actor, details={"keys_changed": list(body.params.keys())})
    s.commit()
    return _to_version_read(v)


# ─── Tests ───────────────────────────────────────────────────────────
@router.get("/widgets/{widget_id}/tests", response_model=list[WidgetTest])
def list_tests(widget_id: int, s: Session = Depends(get_session)) -> list[WidgetTest]:
    return s.exec(select(WidgetTest).where(WidgetTest.widget_id == widget_id)).all()


class TestCreate(BaseModel):
    name: str
    input_line: dict
    expected_total: float
    expected_breakdown: Optional[list[dict]] = None
    tolerance_abs: float = 0.01
    tolerance_pct: float = 0.5
    note: Optional[str] = None
    kind: str = "manual"


@router.post("/widgets/{widget_id}/tests", response_model=WidgetTest)
def add_test(widget_id: int, body: TestCreate, s: Session = Depends(get_session)) -> WidgetTest:
    _get_widget(s, widget_id)
    test = WidgetTest(widget_id=widget_id, **body.model_dump())
    s.add(test)
    s.commit()
    s.refresh(test)
    return test


@router.delete("/widgets/tests/{test_id}")
def delete_test(test_id: int, s: Session = Depends(get_session)) -> dict:
    t = s.get(WidgetTest, test_id)
    if not t:
        raise HTTPException(404)
    s.delete(t)
    s.commit()
    return {"ok": True}


@router.post("/widgets/versions/{version_id}/run-tests", response_model=TestsRunSummary)
def run_tests(version_id: int, s: Session = Depends(get_session)) -> TestsRunSummary:
    v = _get_version(s, version_id)
    script, params, _ = read_widget_files(v)
    tests = s.exec(select(WidgetTest).where(WidgetTest.widget_id == v.widget_id)).all()
    results: list[TestRunResult] = []
    passed = 0
    for t in tests:
        actual: Optional[float] = None
        delta_abs: Optional[float] = None
        delta_pct: Optional[float] = None
        passed_one = False
        err: Optional[str] = None
        try:
            result = run_widget(script, params, t.input_line)
            actual = float(result.get("total", 0))
            delta_abs = abs(actual - t.expected_total)
            delta_pct = (delta_abs / t.expected_total * 100) if t.expected_total else 0.0
            passed_one = (delta_abs <= t.tolerance_abs) or (delta_pct <= t.tolerance_pct)
        except (WidgetRuntimeError, WidgetSafetyError) as exc:
            err = str(exc)
        s.add(WidgetTestResult(
            test_id=t.id or 0, version_id=v.id or 0, passed=passed_one,
            actual_total=actual, delta_abs=delta_abs, delta_pct=delta_pct,
            error_message=err,
        ))
        if passed_one:
            passed += 1
        results.append(TestRunResult(
            test_id=t.id or 0, test_name=t.name, test_kind=t.kind,
            passed=passed_one, expected_total=t.expected_total,
            actual_total=actual, delta_abs=delta_abs, delta_pct=delta_pct,
            error_message=err,
        ))
    _audit(s, widget_id=v.widget_id, version_id=v.id, action="run_tests",
           actor=None, details={"total": len(tests), "passed": passed})
    s.commit()
    return TestsRunSummary(
        version_id=v.id or 0,
        total=len(tests), passed=passed, failed=len(tests) - passed,
        results=results,
    )


# ─── Playground ──────────────────────────────────────────────────────
@router.post("/widgets/versions/{version_id}/price")
def price_one(
    version_id: int, body: PriceLineRequest, s: Session = Depends(get_session)
) -> dict:
    v = _get_version(s, version_id)
    script, params, _ = read_widget_files(v)
    try:
        return run_widget(script, params, body.line)
    except (WidgetRuntimeError, WidgetSafetyError) as exc:
        raise HTTPException(422, f"Widget execution failed: {exc}")


# ─── State transitions ───────────────────────────────────────────────
class TransitionBody(BaseModel):
    actor: Optional[str] = None  # opcional desde Fase Auth — se prefiere el JWT


@router.post("/widgets/versions/{version_id}/publish-shadow", response_model=WidgetVersionRead)
def publish_shadow(
    version_id: int, body: TransitionBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> WidgetVersionRead:
    """candidate → shadow. Archives any existing shadow."""
    # publish-shadow lo puede hacer cualquier autenticado; el gate de OM
    # está en promote-active.
    from app.auth_msal import resolve_actor
    actor = resolve_actor(ctx, body.actor)
    v = _get_version(s, version_id)
    if v.status != "candidate":
        raise HTTPException(409, f"Only candidates can move to shadow (current: {v.status})")
    w = _get_widget(s, v.widget_id)
    if w.shadow_version_id:
        prev = s.get(WidgetVersion, w.shadow_version_id)
        if prev:
            prev.status = "archived"
            s.add(prev)
            _audit(s, widget_id=w.id or 0, version_id=prev.id, action="archive",
                   actor=actor, details={"reason": "replaced by new shadow"})
    v.status = "shadow"
    v.published_by = actor
    v.published_at = datetime.utcnow()
    w.shadow_version_id = v.id
    s.add(v); s.add(w)
    _audit(s, widget_id=w.id or 0, version_id=v.id, action="publish_shadow", actor=actor)
    s.commit()
    s.refresh(v)
    return _to_version_read(v)


@router.post("/widgets/versions/{version_id}/promote-active", response_model=WidgetVersionRead)
def promote_active(
    version_id: int, body: TransitionBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> WidgetVersionRead:
    """shadow → active. Requires OperationsManager role."""
    actor = ensure_operations_manager(ctx, body.actor, "promover un widget a activo")
    v = _get_version(s, version_id)
    if v.status != "shadow":
        raise HTTPException(409, f"Only shadow versions can be promoted (current: {v.status})")
    w = _get_widget(s, v.widget_id)
    if w.active_version_id:
        prev = s.get(WidgetVersion, w.active_version_id)
        if prev:
            prev.status = "archived"
            s.add(prev)
            _audit(s, widget_id=w.id or 0, version_id=prev.id, action="archive",
                   actor=actor, details={"reason": "replaced by promoted shadow"})
    v.status = "active"
    v.effective_from = date.today()
    w.active_version_id = v.id
    w.shadow_version_id = None
    s.add(v); s.add(w)
    _audit(s, widget_id=w.id or 0, version_id=v.id, action="promote_active", actor=actor)
    s.commit()
    s.refresh(v)
    return _to_version_read(v)


@router.get("/widgets/{widget_id}/audit-log", response_model=list[WidgetAuditLog])
def audit_log(widget_id: int, s: Session = Depends(get_session)) -> list[WidgetAuditLog]:
    return s.exec(
        select(WidgetAuditLog)
        .where(WidgetAuditLog.widget_id == widget_id)
        .order_by(WidgetAuditLog.at.desc())
    ).all()


@router.get("/widgets/{widget_id}/health", response_model=list[WidgetHealth])
def widget_health(widget_id: int, s: Session = Depends(get_session)) -> list[WidgetHealth]:
    return s.exec(
        select(WidgetHealth)
        .where(WidgetHealth.widget_id == widget_id)
        .order_by(WidgetHealth.period_yyyymm.desc())
    ).all()


# ─── Health overview (Fase 5) ────────────────────────────────────────
@router.get("/widgets/health-overview", response_model=WidgetHealthOverview)
def health_overview(s: Session = Depends(get_session)) -> WidgetHealthOverview:
    """Agregado de salud de todos los widgets para la pantalla /widgets/salud.

    Para cada Widget devuelve su último período de health, cadena resuelta,
    versión activa, ratio dentro tolerancia, cobertura AT, y conteo de tests
    reales acumulados. Las cadenas inactivas se incluyen pero se marcan.
    """
    widgets = s.exec(select(Widget).where(Widget.kind == "transport")).all()

    rows: list[WidgetHealthRow] = []
    drift = 0
    no_data = 0
    total_tests = 0
    ratio_sum = 0.0
    ratio_n = 0

    for w in widgets:
        # Último health (más reciente por period)
        latest = s.exec(
            select(WidgetHealth)
            .where(WidgetHealth.widget_id == w.id)
            .order_by(WidgetHealth.period_yyyymm.desc())
        ).first()

        # Cadena + país + operador
        chain = s.get(Chain, w.chain_id)
        country = s.get(Country, chain.country_iso) if chain else None
        op = s.get(Operator3PL, chain.operator_3pl_id) if chain else None

        # Versión activa
        active_version_label = None
        if w.active_version_id:
            v = s.get(WidgetVersion, w.active_version_id)
            if v:
                active_version_label = v.version_label

        # Tests reales acumulados
        real_count = len(s.exec(
            select(WidgetTest).where(
                WidgetTest.widget_id == w.id,
                WidgetTest.kind == "real",
            )
        ).all())
        total_tests += real_count

        if latest is None:
            no_data += 1
            rows.append(WidgetHealthRow(
                widget_id=w.id or 0,
                chain_id=w.chain_id,
                chain_country_name=country.name_es if country else None,
                chain_operator_name=op.name if op else None,
                chain_is_active=chain.is_active if chain else True,
                active_version_id=w.active_version_id,
                active_version_label=active_version_label,
                latest_period=None,
                lines_processed=0,
                lines_within_tolerance=0,
                tolerance_ratio=0.0,
                coverage_at_codes=[],
                drift_alert=False,
                drift_reason=None,
                real_tests_count=real_count,
                last_updated=None,
            ))
            continue

        ratio = (latest.lines_within_tolerance / latest.lines_processed
                 if latest.lines_processed else 0.0)
        if latest.drift_alert:
            drift += 1
        ratio_sum += ratio
        ratio_n += 1

        rows.append(WidgetHealthRow(
            widget_id=w.id or 0,
            chain_id=w.chain_id,
            chain_country_name=country.name_es if country else None,
            chain_operator_name=op.name if op else None,
            chain_is_active=chain.is_active if chain else True,
            active_version_id=w.active_version_id,
            active_version_label=active_version_label,
            latest_period=latest.period_yyyymm,
            lines_processed=latest.lines_processed,
            lines_within_tolerance=latest.lines_within_tolerance,
            tolerance_ratio=ratio,
            coverage_at_codes=latest.coverage_at_codes or [],
            drift_alert=latest.drift_alert,
            drift_reason=latest.drift_reason,
            real_tests_count=real_count,
            last_updated=latest.updated_at,
        ))

    # Sort: drift_alert primero, luego ratio asc (peor primero), luego widget_id
    rows.sort(key=lambda r: (
        0 if r.drift_alert else (2 if r.latest_period is None else 1),
        r.tolerance_ratio,
        r.widget_id,
    ))

    return WidgetHealthOverview(
        rows=rows,
        total_widgets=len(rows),
        widgets_with_drift=drift,
        widgets_without_data=no_data,
        total_real_tests=total_tests,
        avg_tolerance_ratio=(ratio_sum / ratio_n) if ratio_n else 0.0,
    )


# ─── Widget timeline (Fase Visibility) ───────────────────────────────
@router.get("/widgets/{widget_id}/timeline", response_model=WidgetTimeline)
def widget_timeline(widget_id: int, s: Session = Depends(get_session)) -> WidgetTimeline:
    """Drill-down de salud + tests reales acumulados para un widget concreto.

    Combina WidgetHealth (histórico mes-a-mes) con la lista completa de
    WidgetTest kind='real' generados al confirmar reconciliaciones."""
    w = s.get(Widget, widget_id)
    if not w:
        from fastapi import HTTPException
        raise HTTPException(404, f"Widget {widget_id} no encontrado")

    chain = s.get(Chain, w.chain_id)
    country = s.get(Country, chain.country_iso) if chain else None
    op = s.get(Operator3PL, chain.operator_3pl_id) if chain else None

    active_label = None
    if w.active_version_id:
        v = s.get(WidgetVersion, w.active_version_id)
        if v:
            active_label = v.version_label

    healths = s.exec(
        select(WidgetHealth)
        .where(WidgetHealth.widget_id == widget_id)
        .order_by(WidgetHealth.period_yyyymm.asc())
    ).all()
    timeline_points = [
        WidgetTimelinePoint(
            period_yyyymm=h.period_yyyymm,
            lines_processed=h.lines_processed,
            lines_within_tolerance=h.lines_within_tolerance,
            tolerance_ratio=(
                h.lines_within_tolerance / h.lines_processed
                if h.lines_processed else 0.0
            ),
            drift_alert=h.drift_alert,
            drift_reason=h.drift_reason,
            coverage_at_codes=h.coverage_at_codes or [],
            updated_at=h.updated_at,
        )
        for h in healths
    ]

    real_tests = s.exec(
        select(WidgetTest)
        .where(WidgetTest.widget_id == widget_id, WidgetTest.kind == "real")
        .order_by(WidgetTest.created_at.desc())
    ).all()
    test_rows = [
        WidgetTestRow(
            id=t.id or 0, name=t.name, kind=t.kind,
            input_line=t.input_line, expected_total=t.expected_total,
            tolerance_abs=t.tolerance_abs, tolerance_pct=t.tolerance_pct,
            invoice_id=t.invoice_id, note=t.note, created_at=t.created_at,
        )
        for t in real_tests
    ]

    return WidgetTimeline(
        widget_id=widget_id,
        chain_id=w.chain_id,
        chain_country_name=country.name_es if country else None,
        chain_operator_name=op.name if op else None,
        active_version_label=active_label,
        timeline=timeline_points,
        real_tests=test_rows,
        real_tests_count=len(test_rows),
    )
