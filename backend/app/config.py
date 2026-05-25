"""
Lectura cacheable de SystemSetting + helpers de período fiscal y timezone.

Las settings se cargan en memoria al primer acceso y se invalidan cuando
algún endpoint cambia una. Cambios desde otros procesos no se ven hasta
reiniciar, pero como este sistema corre como un único worker FastAPI,
no es un problema.
"""
from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, date, timedelta, timezone as dt_timezone
from typing import Optional

try:
    from zoneinfo import ZoneInfo  # Python 3.9+
except ImportError:
    from backports.zoneinfo import ZoneInfo  # type: ignore

from sqlmodel import Session, select

from app.db import engine
from app.models import SystemSetting


log = logging.getLogger(__name__)


# ─── Defaults ───────────────────────────────────────────────────────
DEFAULTS = {
    "tolerance.default_abs":  "0.50",
    "tolerance.default_pct":  "2.0",
    "drift.min_ratio":        "0.80",
    "drift.min_lines":        "20",
    "llm.model":              "claude-sonnet-4-6",
}

_cache: dict[str, str] = {}
_cache_lock = threading.Lock()
_cache_loaded = False


def _ensure_loaded() -> None:
    global _cache_loaded
    if _cache_loaded:
        return
    with _cache_lock:
        if _cache_loaded:
            return
        with Session(engine) as s:
            rows = s.exec(select(SystemSetting)).all()
            for r in rows:
                _cache[r.key] = r.value
            # Backfill defaults that don't exist yet
            for k, v in DEFAULTS.items():
                if k not in _cache:
                    s.add(SystemSetting(key=k, value=v, description=_DESCRIPTIONS.get(k)))
                    _cache[k] = v
            s.commit()
        _cache_loaded = True


_DESCRIPTIONS = {
    "tolerance.default_abs":  "Tolerancia absoluta por defecto al reconciliar líneas (€)",
    "tolerance.default_pct":  "Tolerancia porcentual por defecto al reconciliar líneas (%)",
    "drift.min_ratio":        "Ratio mínimo en tolerancia por debajo del cual se marca drift_alert (0..1)",
    "drift.min_lines":        "Líneas procesadas mínimas para considerar drift detectable",
    "llm.model":              "Modelo Anthropic usado al generar widgets",
}


def get(key: str) -> str:
    _ensure_loaded()
    return _cache.get(key, DEFAULTS.get(key, ""))


def get_float(key: str) -> float:
    try:
        return float(get(key))
    except ValueError:
        return float(DEFAULTS.get(key, "0"))


def get_int(key: str) -> int:
    try:
        return int(float(get(key)))
    except ValueError:
        return int(float(DEFAULTS.get(key, "0")))


def set_value(key: str, value: str, actor: Optional[str] = None) -> None:
    """Persist + invalidate cache. Audits via updated_by/updated_at."""
    _ensure_loaded()
    with Session(engine) as s:
        existing = s.get(SystemSetting, key)
        if existing:
            existing.value = value
            existing.updated_at = datetime.utcnow()
            existing.updated_by = actor
            s.add(existing)
        else:
            s.add(SystemSetting(
                key=key, value=value, description=_DESCRIPTIONS.get(key),
                updated_by=actor,
            ))
        s.commit()
    with _cache_lock:
        _cache[key] = value


def all_settings() -> dict[str, str]:
    _ensure_loaded()
    return dict(_cache)


def llm_api_key_present() -> bool:
    """Whether ANTHROPIC_API_KEY is configured in env (we never expose value)."""
    key = os.getenv("ANTHROPIC_API_KEY")
    return bool(key and key.strip())


# ─── Fiscal period + timezone helpers ───────────────────────────────
def operator_tz(tz_name: str) -> ZoneInfo:
    """Resolve a timezone string, falling back to Europe/Madrid on bad input."""
    try:
        return ZoneInfo(tz_name)
    except Exception:
        log.warning("Invalid timezone %r, falling back to Europe/Madrid", tz_name)
        return ZoneInfo("Europe/Madrid")


def to_operator_tz(dt: datetime, tz_name: str) -> datetime:
    """Convert any datetime to the operator's timezone.

    - If naive, treat it as UTC first (database convention).
    - If aware, just convert.
    """
    tz = operator_tz(tz_name)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=dt_timezone.utc)
    return dt.astimezone(tz)


def fiscal_period_for(
    moment: datetime, tz_name: str, start_day: int,
) -> str:
    """Return the YYYY-MM label for the fiscal period that contains `moment`,
    given the operator's timezone and the day-of-month when the cycle starts.

    Examples:
      - start_day=1 (calendar month), moment 2026-04-15 12:00 in Madrid → "2026-04"
      - start_day=15, moment 2026-04-20 → "2026-04" (cycle 15 abr → 14 may)
      - start_day=15, moment 2026-04-10 → "2026-03" (cycle 15 mar → 14 abr)
    """
    if start_day < 1 or start_day > 28:
        start_day = 1
    local = to_operator_tz(moment, tz_name)
    if local.day >= start_day:
        return f"{local.year}-{local.month:02d}"
    # Belongs to the previous calendar month's cycle
    if local.month == 1:
        return f"{local.year - 1}-12"
    return f"{local.year}-{local.month - 1:02d}"


def fiscal_period_bounds(
    period_yyyymm: str, tz_name: str, start_day: int,
) -> tuple[datetime, datetime]:
    """Return (start_inclusive, end_exclusive) for a given YYYY-MM label,
    in UTC, considering the operator's timezone and start_day.

    For start_day=1, "2026-04" → [2026-04-01 00:00 Madrid, 2026-05-01 00:00 Madrid).
    For start_day=15, "2026-04" → [2026-04-15 00:00 Madrid, 2026-05-15 00:00 Madrid).
    """
    if start_day < 1 or start_day > 28:
        start_day = 1
    tz = operator_tz(tz_name)
    year, month = period_yyyymm.split("-")
    y, m = int(year), int(month)
    start_local = datetime(y, m, start_day, 0, 0, tzinfo=tz)
    if m == 12:
        end_local = datetime(y + 1, 1, start_day, 0, 0, tzinfo=tz)
    else:
        end_local = datetime(y, m + 1, start_day, 0, 0, tzinfo=tz)
    return start_local.astimezone(dt_timezone.utc), end_local.astimezone(dt_timezone.utc)
