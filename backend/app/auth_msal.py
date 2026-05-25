"""
Entra ID JWT validation.

Validates the `Authorization: Bearer <token>` header against the tenant's
public JWKS, checks `aud`, `iss`, expiration, and extracts the actor name
and app roles for use by FastAPI route dependencies.

Operates in two modes:
  - **Auth enabled** (settings.auth_enabled == True): real validation.
  - **Dev bypass** (settings.auth_enabled == False): accepts any actor
    sent in the request body via `Depends(actor_from_body_fallback)`.
    This is how the existing test suite keeps working.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Optional

import httpx
from fastapi import Depends, Header, HTTPException, Request
from jose import jwt
from jose.exceptions import JWTError

from app.settings import Settings, get_settings


log = logging.getLogger(__name__)


@dataclass
class AuthContext:
    """Identifies the calling user. Built from a verified token or from a
    body fallback during dev. `roles` may be empty if Entra didn't include
    any app role claim — typical for E2E test scenarios."""
    actor: str            # display name used everywhere in the app (audit logs, etc.)
    upn: Optional[str]    # user principal name (email-like) if available
    oid: Optional[str]    # Azure object id, stable across renames
    roles: list[str]      # app roles assigned to this user
    source: str           # "token" or "dev_body"

    @property
    def is_operations_manager(self) -> bool:
        from app.settings import get_settings
        required = get_settings().required_app_role
        return required in self.roles


# ─── JWKS cache ──────────────────────────────────────────────────────
_JWKS_CACHE: dict = {"fetched_at": 0.0, "jwks": None, "issuer": None}
_JWKS_TTL_SECONDS = 24 * 3600  # rotate daily; Azure rotates keys infrequently


def _fetch_oidc_metadata(s: Settings) -> dict:
    """Pulls openid-configuration to discover JWKS URI + issuer."""
    if not s.oidc_metadata_url:
        raise RuntimeError("OIDC metadata URL not configured")
    resp = httpx.get(s.oidc_metadata_url, timeout=10)
    resp.raise_for_status()
    return resp.json()


def _get_jwks_and_issuer(s: Settings) -> tuple[dict, str]:
    now = time.time()
    if (
        _JWKS_CACHE["jwks"] is not None
        and now - _JWKS_CACHE["fetched_at"] < _JWKS_TTL_SECONDS
    ):
        return _JWKS_CACHE["jwks"], _JWKS_CACHE["issuer"]
    meta = _fetch_oidc_metadata(s)
    jwks_resp = httpx.get(meta["jwks_uri"], timeout=10)
    jwks_resp.raise_for_status()
    _JWKS_CACHE["jwks"] = jwks_resp.json()
    _JWKS_CACHE["issuer"] = meta["issuer"]
    _JWKS_CACHE["fetched_at"] = now
    log.info("Refreshed Azure AD JWKS for issuer %s", meta["issuer"])
    return _JWKS_CACHE["jwks"], _JWKS_CACHE["issuer"]


# ─── Token validation ────────────────────────────────────────────────
def _validate_token(token: str, s: Settings) -> AuthContext:
    """Verify signature, audience, issuer, expiration. Raise 401 if invalid."""
    try:
        unverified_header = jwt.get_unverified_header(token)
    except JWTError as e:
        raise HTTPException(401, f"Token mal formado: {e}")

    kid = unverified_header.get("kid")
    if not kid:
        raise HTTPException(401, "Token sin 'kid' header")

    jwks, issuer = _get_jwks_and_issuer(s)
    key = next((k for k in jwks.get("keys", []) if k.get("kid") == kid), None)
    if not key:
        # JWKS may have rotated since last fetch; force refresh once.
        _JWKS_CACHE["fetched_at"] = 0
        jwks, issuer = _get_jwks_and_issuer(s)
        key = next((k for k in jwks.get("keys", []) if k.get("kid") == kid), None)
        if not key:
            raise HTTPException(401, f"Token firmado por kid desconocido: {kid}")

    try:
        claims = jwt.decode(
            token, key,
            algorithms=[unverified_header.get("alg", "RS256")],
            audience=s.azure_audience,
            issuer=issuer,
        )
    except JWTError as e:
        raise HTTPException(401, f"Token inválido: {e}")

    # Extract identity. Azure puts the human name in 'name' for v2 ID tokens
    # and 'unique_name'/'preferred_username' for v1 access tokens. We try both.
    actor = (
        claims.get("name")
        or claims.get("preferred_username")
        or claims.get("unique_name")
        or claims.get("upn")
        or claims.get("oid")
    )
    if not actor:
        raise HTTPException(401, "Token no contiene identidad del usuario")

    roles = claims.get("roles") or []
    if not isinstance(roles, list):
        roles = []

    return AuthContext(
        actor=actor,
        upn=claims.get("preferred_username") or claims.get("upn") or claims.get("unique_name"),
        oid=claims.get("oid"),
        roles=roles,
        source="token",
    )


# ─── FastAPI dependencies ───────────────────────────────────────────
def get_auth_context(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    s: Settings = Depends(get_settings),
) -> AuthContext:
    """Primary dependency: build AuthContext from token, or from body fallback.

    Endpoints that previously read `actor` from the body should use this
    dependency instead. During the migration, both pathways are supported:
      - Real auth: token in Authorization header → fully validated.
      - Dev bypass: actor pulled from body (assuming `BaseModel.actor`).
    """
    if s.auth_enabled:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(401, "Falta cabecera Authorization: Bearer ...")
        token = authorization.split(" ", 1)[1].strip()
        return _validate_token(token, s)

    # Dev bypass: we'll read actor from body later, in actor_from_body fallback.
    # For now return a sentinel context that downstream code recognises.
    return AuthContext(
        actor="(unknown — will be resolved from body)",
        upn=None, oid=None, roles=[], source="dev_body",
    )


def require_authenticated(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
    """Use this when an endpoint requires any authenticated user."""
    return ctx


def require_operations_manager_dep(
    ctx: AuthContext = Depends(get_auth_context),
) -> AuthContext:
    """Use this on endpoints restricted to Operations Manager. Returns the
    context so the endpoint can audit-log the actor."""
    s = get_settings()
    if not s.auth_enabled:
        # Dev mode: we don't know who the caller is yet — they have to
        # send actor in the body and the endpoint should validate it via
        # the existing `require_operations_manager(actor)` helper.
        return ctx
    if not ctx.is_operations_manager:
        raise HTTPException(
            403,
            f"Esta acción requiere el rol '{s.required_app_role}'. "
            f"Tu usuario tiene: {ctx.roles or '[]'}",
        )
    return ctx


def resolve_actor(ctx: AuthContext, body_actor: Optional[str] = None) -> str:
    """Pick the effective actor for audit logging and authorization.

    - In auth_enabled mode, trust the token: return ctx.actor.
    - In dev_bypass, fall back to whatever the body sent (legacy behaviour).
    """
    s = get_settings()
    if s.auth_enabled:
        if body_actor and body_actor != ctx.actor:
            log.warning(
                "Actor mismatch ignored: token says %r, body says %r",
                ctx.actor, body_actor,
            )
        return ctx.actor
    return body_actor or "(unknown)"


def ensure_operations_manager(ctx: AuthContext, body_actor: Optional[str], action_label: str) -> str:
    """Migration-safe OM check.

    - Auth enabled: verify the JWT has the OperationsManager app role. Ignore body.
    - Dev bypass: use the legacy body-string check (`require_operations_manager`).

    Returns the effective actor name to use in audit logs.
    """
    from app.auth import require_operations_manager
    s = get_settings()
    if s.auth_enabled:
        if not ctx.is_operations_manager:
            raise HTTPException(
                403,
                detail=(
                    f"Esta acción requiere el rol '{s.required_app_role}' "
                    f"para {action_label}. Roles del usuario: {ctx.roles or '[]'}"
                ),
            )
        return ctx.actor
    # Dev bypass — legacy check
    require_operations_manager(body_actor, action_label)
    return body_actor or "(unknown)"
