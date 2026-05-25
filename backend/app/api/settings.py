"""
Router /settings — configuración del sistema y campos extendidos de operadores.

Lectura: cualquier usuario.
Escritura: Operations Manager.

Settings expuestos hoy:
  - tolerance.default_abs   → float
  - tolerance.default_pct   → float
  - drift.min_ratio         → float (0..1)
  - drift.min_lines         → int
  - llm.model               → string

Los campos timezone y fiscal_period_start_day de cada operador 3PL se
gestionan vía PATCH /operators-3pl/{id} (ya existente en catalogs.py) o
el nuevo PATCH /settings/operators/{id}/period que es un shortcut.
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.auth import require_operations_manager
from app.auth_msal import AuthContext, get_auth_context, ensure_operations_manager
from app.config import all_settings, llm_api_key_present, set_value, _DESCRIPTIONS
from app.db import get_session
from app.models import Operator3PL, SystemSetting, SystemSettingsView


router = APIRouter(tags=["settings"])


# ─── System settings (cluster-wide config) ──────────────────────────
@router.get("/settings", response_model=SystemSettingsView)
def get_settings(s: Session = Depends(get_session)) -> SystemSettingsView:
    settings = all_settings()
    return SystemSettingsView(
        tolerance_default_abs=float(settings.get("tolerance.default_abs", 0.50)),
        tolerance_default_pct=float(settings.get("tolerance.default_pct", 2.0)),
        drift_min_ratio=float(settings.get("drift.min_ratio", 0.80)),
        drift_min_lines=int(float(settings.get("drift.min_lines", 20))),
        llm_model=settings.get("llm.model", "claude-sonnet-4-6"),
        llm_api_key_present=llm_api_key_present(),
    )


class SystemSettingsPatch(BaseModel):
    """PATCH parcial. Solo se aplican los campos presentes. Validación de
    rangos en el backend para evitar valores absurdos (drift_min_ratio
    fuera de 0..1, días/líneas negativos, etc.)."""
    actor: Optional[str] = None
    tolerance_default_abs: Optional[float] = Field(default=None, ge=0, le=100)
    tolerance_default_pct: Optional[float] = Field(default=None, ge=0, le=100)
    drift_min_ratio: Optional[float] = Field(default=None, ge=0, le=1)
    drift_min_lines: Optional[int] = Field(default=None, ge=1, le=10000)
    llm_model: Optional[str] = None


@router.patch("/settings", response_model=SystemSettingsView)
def patch_settings(
    body: SystemSettingsPatch,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> SystemSettingsView:
    actor = ensure_operations_manager(ctx, body.actor, "editar la configuración del sistema")
    if body.tolerance_default_abs is not None:
        set_value("tolerance.default_abs", str(body.tolerance_default_abs), actor)
    if body.tolerance_default_pct is not None:
        set_value("tolerance.default_pct", str(body.tolerance_default_pct), actor)
    if body.drift_min_ratio is not None:
        set_value("drift.min_ratio", str(body.drift_min_ratio), actor)
    if body.drift_min_lines is not None:
        set_value("drift.min_lines", str(body.drift_min_lines), actor)
    if body.llm_model is not None and body.llm_model.strip():
        set_value("llm.model", body.llm_model.strip(), actor)

    return get_settings(s)


# ─── Operator timezone + fiscal period helpers ─────────────────────
class OperatorPeriodConfig(BaseModel):
    operator_3pl_id: int
    code: str
    name: str
    timezone: str
    fiscal_period_start_day: int
    period_label: str  # human-readable: "mes natural" | "del 15 al 14 del mes siguiente"


@router.get("/settings/operators", response_model=list[OperatorPeriodConfig])
def list_operator_period_configs(s: Session = Depends(get_session)) -> list[OperatorPeriodConfig]:
    """Listado de operadores 3PL con sus campos de timezone + período fiscal.
    Es lo que necesita la pantalla /configuracion tab Operadores."""
    out = []
    for op in s.exec(select(Operator3PL).order_by(Operator3PL.name)).all():
        start_day = op.fiscal_period_start_day or 1
        if start_day == 1:
            label = "Mes natural (1 a fin de mes)"
        else:
            label = f"Del {start_day} al {start_day - 1} del mes siguiente"
        out.append(OperatorPeriodConfig(
            operator_3pl_id=op.id or 0,
            code=op.code,
            name=op.name,
            timezone=op.timezone or "Europe/Madrid",
            fiscal_period_start_day=start_day,
            period_label=label,
        ))
    return out


class OperatorPeriodPatch(BaseModel):
    actor: Optional[str] = None
    timezone: Optional[str] = Field(default=None, max_length=64)
    fiscal_period_start_day: Optional[int] = Field(default=None, ge=1, le=28)


@router.patch("/settings/operators/{op_id}/period", response_model=OperatorPeriodConfig)
def patch_operator_period(
    op_id: int, body: OperatorPeriodPatch,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> OperatorPeriodConfig:
    actor = ensure_operations_manager(ctx, body.actor, "editar timezone/período de un operador")
    op = s.get(Operator3PL, op_id)
    if not op:
        raise HTTPException(404, "Operador no encontrado")

    if body.timezone is not None and body.timezone != op.timezone:
        # Validate IANA timezone
        try:
            from zoneinfo import ZoneInfo
            ZoneInfo(body.timezone)
        except Exception as e:
            raise HTTPException(422, f"Timezone IANA inválido: {body.timezone!r} ({e})")
        # Audit
        from app.models import CatalogAuditLog
        s.add(CatalogAuditLog(
            entity_type="operator_3pl", entity_id=str(op_id), action="update",
            field="timezone", old_value=op.timezone, new_value=body.timezone,
            actor=actor,
        ))
        op.timezone = body.timezone

    if body.fiscal_period_start_day is not None and body.fiscal_period_start_day != op.fiscal_period_start_day:
        from app.models import CatalogAuditLog
        s.add(CatalogAuditLog(
            entity_type="operator_3pl", entity_id=str(op_id), action="update",
            field="fiscal_period_start_day",
            old_value=str(op.fiscal_period_start_day),
            new_value=str(body.fiscal_period_start_day),
            actor=actor,
        ))
        op.fiscal_period_start_day = body.fiscal_period_start_day

    s.add(op)
    s.commit()
    s.refresh(op)

    start_day = op.fiscal_period_start_day or 1
    label = "Mes natural (1 a fin de mes)" if start_day == 1 else f"Del {start_day} al {start_day - 1} del mes siguiente"
    return OperatorPeriodConfig(
        operator_3pl_id=op.id or 0,
        code=op.code, name=op.name,
        timezone=op.timezone or "Europe/Madrid",
        fiscal_period_start_day=start_day,
        period_label=label,
    )
