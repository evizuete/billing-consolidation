"""
Common authorization helpers — bridge between legacy (body actor) and new
(MSAL token) auth modes.

In **dev bypass** mode (no Entra ID configured, or YODEYMA_AUTH_DEV_BYPASS=1):
  - `require_operations_manager(body.actor, action_label)` still works:
    checks that the string in body matches the hardcoded OM name.

In **auth enabled** mode:
  - The `auth_msal` dependency has already validated the JWT and built an
    AuthContext. `require_operations_manager_dep` (from auth_msal) is the
    preferred way to gate endpoints. The legacy `require_operations_manager`
    helper is still around for endpoints not yet migrated.
"""
from fastapi import HTTPException


OPERATIONS_MANAGER_NAME = "María Esteban"


def require_operations_manager(actor: str | None, action_label: str) -> None:
    """Legacy check: 403 if `actor` (from request body) isn't OM. Still in
    use by endpoints not yet migrated to MSAL."""
    if actor != OPERATIONS_MANAGER_NAME:
        raise HTTPException(
            status_code=403,
            detail=(
                f"Solo el Operations Manager ({OPERATIONS_MANAGER_NAME}) "
                f"puede {action_label}. Actor recibido: {actor!r}."
            ),
        )


def require_chain_active(chain, action_label: str = "esta operación") -> None:
    """Raise 409 if the chain is in soft-deleted state."""
    if chain is not None and getattr(chain, "is_active", True) is False:
        raise HTTPException(
            status_code=409,
            detail=(
                f"La cadena {chain.id!r} está inactiva — {action_label} no permitida. "
                f"Reactívala primero desde su pantalla de detalle."
            ),
        )
