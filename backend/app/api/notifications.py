"""
Router /notifications — bell popover endpoints.

Filtros automáticos: cada usuario solo ve las suyas. En MSAL real, "el
usuario" sale del JWT (.name claim). En dev bypass, sale del header
`X-Dev-User` o, si no, del actor del body. La pantalla pasa siempre
el usuario actual.
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Header
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth_msal import AuthContext, get_auth_context
from app.db import get_session
from app.models import Notification, NotificationRead, NotificationSummary
from app.settings import get_settings


router = APIRouter(tags=["notifications"])


def _effective_recipient(
    ctx: AuthContext,
    x_dev_user: Optional[str] = None,
    recipient_q: Optional[str] = None,
) -> str:
    """Decide the 'me' for the current request:
       - MSAL mode → ctx.actor (from JWT)
       - Dev bypass → query param `recipient` if present, else header
         X-Dev-User, else ctx.actor sentinel. The query is the cleanest
         option for the frontend because it bypasses any Unicode-in-headers
         issues."""
    s = get_settings()
    if s.auth_enabled:
        return ctx.actor
    return recipient_q or x_dev_user or ctx.actor


@router.get("/notifications", response_model=NotificationSummary)
def list_notifications(
    limit: int = 20,
    unread_only: bool = False,
    recipient: Optional[str] = None,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
    x_dev_user: Optional[str] = Header(default=None, alias="X-Dev-User"),
) -> NotificationSummary:
    """Devuelve las últimas N notificaciones del usuario + contador total y no leídas."""
    me = _effective_recipient(ctx, x_dev_user, recipient)

    q = select(Notification).where(Notification.recipient == me)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    q = q.order_by(Notification.created_at.desc()).limit(limit)
    items = s.exec(q).all()

    total = len(s.exec(
        select(Notification).where(Notification.recipient == me)
    ).all())
    unread = len(s.exec(
        select(Notification).where(
            Notification.recipient == me,
            Notification.read_at.is_(None),
        )
    ).all())

    return NotificationSummary(
        unread_count=unread, total_count=total,
        items=[NotificationRead(
            id=n.id or 0, recipient=n.recipient, kind=n.kind,
            title=n.title, body=n.body, payload=n.payload, link_path=n.link_path,
            created_at=n.created_at, read_at=n.read_at, email_sent_at=n.email_sent_at,
            source_chain_id=n.source_chain_id, source_dispute_id=n.source_dispute_id,
            source_reconciliation_id=n.source_reconciliation_id,
            source_widget_id=n.source_widget_id,
        ) for n in items],
    )


class MarkBody(BaseModel):
    ids: Optional[list[int]] = None  # None = mark all my unread as read
    recipient: Optional[str] = None  # dev-bypass: opcional, sino del header/ctx


@router.post("/notifications/mark-read", response_model=NotificationSummary)
def mark_read(
    body: MarkBody,
    s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
    x_dev_user: Optional[str] = Header(default=None, alias="X-Dev-User"),
) -> NotificationSummary:
    me = _effective_recipient(ctx, x_dev_user, body.recipient)
    now = datetime.utcnow()

    if body.ids:
        rows = s.exec(
            select(Notification).where(
                Notification.id.in_(body.ids),
                Notification.recipient == me,  # security: only own
                Notification.read_at.is_(None),
            )
        ).all()
    else:
        rows = s.exec(
            select(Notification).where(
                Notification.recipient == me,
                Notification.read_at.is_(None),
            )
        ).all()

    for r in rows:
        r.read_at = now
        s.add(r)
    s.commit()

    return list_notifications(limit=20, recipient=me, s=s, ctx=ctx, x_dev_user=x_dev_user)
