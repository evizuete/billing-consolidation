"""
Auth introspection endpoint. The frontend calls /me after login to retrieve
the authenticated user identity and their roles. In dev-bypass mode it
returns a sentinel.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.auth_msal import AuthContext, get_auth_context
from app.settings import Settings, get_settings


router = APIRouter(tags=["auth"])


class MeResponse(BaseModel):
    actor: str
    upn: str | None = None
    oid: str | None = None
    roles: list[str] = []
    is_operations_manager: bool = False
    auth_mode: str            # "msal" | "dev_bypass"
    azure_tenant_id: str | None = None
    azure_client_id: str | None = None


@router.get("/me", response_model=MeResponse)
def me(
    ctx: AuthContext = Depends(get_auth_context),
    s: Settings = Depends(get_settings),
) -> MeResponse:
    if not s.auth_enabled:
        return MeResponse(
            actor="(dev bypass)", roles=[], is_operations_manager=False,
            auth_mode="dev_bypass", azure_tenant_id=s.azure_tenant_id,
            azure_client_id=s.azure_client_id,
        )
    return MeResponse(
        actor=ctx.actor, upn=ctx.upn, oid=ctx.oid, roles=ctx.roles,
        is_operations_manager=ctx.is_operations_manager,
        auth_mode="msal",
        azure_tenant_id=s.azure_tenant_id,
        azure_client_id=s.azure_client_id,
    )


@router.get("/auth-config", response_model=dict)
def auth_config(s: Settings = Depends(get_settings)) -> dict:
    """Public endpoint (NO auth required) so the frontend can read tenant/
    client IDs at boot without hardcoding them. Safe to expose."""
    return {
        "auth_enabled": s.auth_enabled,
        "azure_tenant_id": s.azure_tenant_id,
        "azure_client_id": s.azure_client_id,
        "azure_audience": s.azure_audience,
    }
