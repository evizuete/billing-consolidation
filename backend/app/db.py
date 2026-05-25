"""SQLite engine + dev-only schema autopatch.

In production we'd use Alembic for migrations. In this single-developer dev
setup we instead detect columns that are present in the SQLModel definition
but missing from the running SQLite file, and add them with `ALTER TABLE`.
This is enough to avoid having to drop and re-seed the database every time
we add a field to a model — which we do often during the prototype phase.

The autopatch only ADDS columns. It never drops them, renames them, or
transforms data. If you remove a field from a model, the SQLite column
sticks around until you drop the database.
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Iterable

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, create_engine


DB_PATH = Path(__file__).parent.parent / "data" / "yodeyma.db"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

engine = create_engine(
    f"sqlite:///{DB_PATH}",
    echo=False,
    connect_args={"check_same_thread": False},
)

log = logging.getLogger(__name__)


# ── Schema autopatch ─────────────────────────────────────────────────
def _sqlite_column_type(col) -> str:
    """Best-effort mapping from SQLAlchemy column type to a SQLite affinity
    string suitable for use in ALTER TABLE. SQLite is permissive with types,
    so we err on the simple side."""
    name = col.type.__class__.__name__.upper()
    if "INT" in name or name == "BIGINTEGER":
        return "INTEGER"
    if "BOOL" in name:
        return "INTEGER"   # SQLite stores booleans as integers
    if "FLOAT" in name or "NUMERIC" in name or "REAL" in name:
        return "REAL"
    if name in {"JSON", "JSONB"}:
        return "TEXT"      # SQLAlchemy serializes JSON columns to text
    if "DATE" in name or "TIME" in name:
        return "TEXT"      # ISO format
    return "TEXT"


def _autopatch_schema(eng: Engine) -> None:
    """For every SQLModel table, add columns that are in the model but
    missing from the database. Log every patch — silence is suspicious."""
    inspector = inspect(eng)
    existing_tables = set(inspector.get_table_names())

    for table in SQLModel.metadata.sorted_tables:
        if table.name not in existing_tables:
            # create_all() (called right after) will handle this; nothing to do here.
            continue
        existing_cols = {c["name"] for c in inspector.get_columns(table.name)}
        for col in table.columns:
            if col.name in existing_cols:
                continue
            # Build the ALTER TABLE clause. SQLite requires NOT NULL columns to
            # have a default; we relax NOT NULL on auto-added columns to avoid
            # rejecting rows that existed before the column was added.
            sqltype = _sqlite_column_type(col)
            default_clause = ""
            if col.default is not None and hasattr(col.default, "arg"):
                default = col.default.arg
                if isinstance(default, (int, float, bool)):
                    default_clause = f" DEFAULT {int(default) if isinstance(default, bool) else default}"
                elif isinstance(default, str):
                    safe = default.replace("'", "''")
                    default_clause = f" DEFAULT '{safe}'"
            ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {sqltype}{default_clause}'
            log.warning("[db autopatch] %s", ddl)
            with eng.begin() as conn:
                conn.execute(text(ddl))


def init_db() -> None:
    """Create missing tables, then patch missing columns in existing ones."""
    # Import here so all SQLModel tables get registered before create_all.
    from app import models  # noqa: F401
    SQLModel.metadata.create_all(engine)
    try:
        _autopatch_schema(engine)
    except Exception as exc:   # noqa: BLE001
        log.exception("Schema autopatch failed: %s", exc)
        # We don't raise: better to start up degraded than to refuse boot.
        # If the schema really is incompatible, the first query will surface it.


def get_session() -> Session:
    """FastAPI dependency."""
    with Session(engine) as session:
        yield session
