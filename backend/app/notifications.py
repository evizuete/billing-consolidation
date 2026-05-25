"""
Notifications service.

Two channels:
  1. **In-app** (always): persists a `Notification` row in DB. The frontend
     polls /notifications to display them in the bell popover.
  2. **Email** (best-effort): if SMTP is configured (env vars), tries to
     deliver the notification by email. Failures are logged to
     `Notification.email_error` and never propagated — the calling
     transaction always succeeds even if SMTP is down.

Resolution of recipients is centralized in `notify()`:
  - The Operations Manager always receives every event (configurable via
    NOTIFICATIONS_OM_NAME, defaults to "María Esteban").
  - For events tied to a chain, the supervisor of that chain also gets
    a copy (if assigned and with email).
  - Duplicates (same recipient name) are deduplicated.

Email transport uses stdlib `smtplib` with explicit TLS. No external deps.
If SMTP_HOST is unset, email is silently skipped (in-app still works).

Configuration via env:
  SMTP_HOST=smtp.office365.com
  SMTP_PORT=587
  SMTP_USER=noreply@yodeyma.com
  SMTP_PASSWORD=********
  SMTP_FROM=noreply@yodeyma.com
  SMTP_USE_TLS=1
  NOTIFICATIONS_OM_NAME=María Esteban       # nombre del Operations Manager
  NOTIFICATIONS_OM_EMAIL=mesteban@yodeyma.com
  YODEYMA_APP_URL=https://facturas.yodeyma.com   # for email links
"""
from __future__ import annotations

import logging
import os
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage
from typing import Optional

from sqlmodel import Session, select

from app.models import Chain, Notification, Supervisor


log = logging.getLogger(__name__)


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default) or default


def _smtp_configured() -> bool:
    return bool(_env("SMTP_HOST"))


def _om_name() -> str:
    return _env("NOTIFICATIONS_OM_NAME", "María Esteban")


def _om_email() -> Optional[str]:
    return _env("NOTIFICATIONS_OM_EMAIL") or None


def _app_url() -> str:
    return _env("YODEYMA_APP_URL", "http://localhost:4200")


# ─── Email transport ────────────────────────────────────────────────
def _send_email(to: str, subject: str, body: str, link_path: Optional[str]) -> Optional[str]:
    """Synchronous SMTP send. Returns None on success, error string on
    failure. The caller stores the error in Notification.email_error.

    The body is plain text. We append a link to the app at the end so
    recipients can jump straight to the relevant page.
    """
    if not _smtp_configured():
        return "SMTP_HOST not configured"
    host = _env("SMTP_HOST")
    port = int(_env("SMTP_PORT", "587"))
    user = _env("SMTP_USER")
    pwd = _env("SMTP_PASSWORD")
    sender = _env("SMTP_FROM", user)
    use_tls = _env("SMTP_USE_TLS", "1") == "1"

    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = to
    msg["Subject"] = subject
    full_body = body
    if link_path:
        full_body += f"\n\nAcceder: {_app_url().rstrip('/')}/#{link_path}"
    full_body += "\n\n--\nYodeyma Facturas (notificación automática)"
    msg.set_content(full_body)

    try:
        with smtplib.SMTP(host, port, timeout=10) as smtp:
            if use_tls:
                smtp.starttls(context=ssl.create_default_context())
            if user and pwd:
                smtp.login(user, pwd)
            smtp.send_message(msg)
        return None
    except Exception as e:
        log.warning("SMTP failed sending to %s: %s", to, e)
        return f"{type(e).__name__}: {e}"


# ─── Recipient resolution ───────────────────────────────────────────
def _supervisor_for_chain(s: Session, chain_id: Optional[str]) -> Optional[Supervisor]:
    if not chain_id:
        return None
    chain = s.get(Chain, chain_id)
    if not chain or not chain.supervisor_id:
        return None
    return s.get(Supervisor, chain.supervisor_id)


def _resolve_recipients(s: Session, chain_id: Optional[str]) -> list[tuple[str, Optional[str]]]:
    """Return [(name, email_or_None)] de-duplicated. OM always first."""
    out: list[tuple[str, Optional[str]]] = [(_om_name(), _om_email())]
    sup = _supervisor_for_chain(s, chain_id)
    if sup and sup.name and sup.name != _om_name():
        out.append((sup.name, sup.email))
    return out


# ─── Public API ─────────────────────────────────────────────────────
def notify(
    s: Session,
    *,
    kind: str,
    title: str,
    body: str,
    link_path: Optional[str] = None,
    payload: Optional[dict] = None,
    chain_id: Optional[str] = None,
    dispute_id: Optional[int] = None,
    reconciliation_id: Optional[int] = None,
    widget_id: Optional[int] = None,
    send_email: bool = True,
) -> list[Notification]:
    """Persist Notification(s) for the relevant recipients. Best-effort
    email delivery if SMTP is configured. Returns the persisted rows.

    Designed to be wrapped in try/except by the caller; never raises on
    SMTP failures (they go to Notification.email_error). May raise on
    DB errors — those should bubble up to the transaction.
    """
    created: list[Notification] = []
    for name, email in _resolve_recipients(s, chain_id):
        n = Notification(
            recipient=name,
            kind=kind, title=title, body=body, link_path=link_path,
            payload=payload, source_chain_id=chain_id,
            source_dispute_id=dispute_id,
            source_reconciliation_id=reconciliation_id,
            source_widget_id=widget_id,
        )
        s.add(n)
        s.flush()
        created.append(n)

        # Email best-effort. Only if recipient has email AND SMTP is configured.
        if send_email and email and _smtp_configured():
            err = _send_email(email, subject=title, body=body, link_path=link_path)
            if err:
                n.email_error = err
            else:
                n.email_sent_at = datetime.utcnow()
            s.add(n)
            s.flush()

    return created


def safe_notify(s: Session, **kwargs) -> None:
    """Wrapper to call from inside business endpoints: catches and logs
    any exception so a notification failure never breaks the main flow.

    Use this everywhere except where you specifically want notification
    errors to surface (e.g. an explicit /notifications/test endpoint).
    """
    try:
        notify(s, **kwargs)
    except Exception as e:
        log.exception("notify failed: %s", e)
        # Don't re-raise: business txn keeps going.
