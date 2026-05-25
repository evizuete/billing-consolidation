"""
App settings loaded from environment.

Auth section is required in production. In development, if AZURE_TENANT_ID
is unset, the backend falls into "no auth" mode: it accepts any actor sent
in the request body, mimicking the pre-MSAL behavior. This lets the dev
test loop keep working before the Azure app registration is wired up.

To enable Entra ID auth, set in `.env`:

    AZURE_TENANT_ID=<tenant guid>
    AZURE_CLIENT_ID=<application/client id>
    AZURE_AUDIENCE=api://<client id>           # or the api scope you publish

Optional:
    AZURE_REQUIRED_APP_ROLE=OperationsManager  # role name that grants OM
    YODEYMA_AUTH_DEV_BYPASS=0                  # set to 1 to force-bypass even if tenant set
"""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv


# Load .env from project root if present (idempotent)
_ENV_PATH = Path(__file__).parent.parent / ".env"
if _ENV_PATH.exists():
    load_dotenv(_ENV_PATH)


class Settings:
    """Singleton-ish settings reader. Use `get_settings()` to access it."""

    def __init__(self) -> None:
        # Azure / Entra ID
        self.azure_tenant_id: Optional[str] = os.getenv("AZURE_TENANT_ID") or None
        self.azure_client_id: Optional[str] = os.getenv("AZURE_CLIENT_ID") or None
        self.azure_audience: Optional[str] = (
            os.getenv("AZURE_AUDIENCE") or
            (f"api://{self.azure_client_id}" if self.azure_client_id else None)
        )
        self.required_app_role: str = os.getenv("AZURE_REQUIRED_APP_ROLE", "OperationsManager")

        # Allow forcing dev bypass even when tenant configured (useful for E2E tests).
        self.dev_bypass: bool = os.getenv("YODEYMA_AUTH_DEV_BYPASS", "0") == "1"

        # OpenID Connect discovery URL is derived from tenant.
        self.oidc_metadata_url: Optional[str] = (
            f"https://login.microsoftonline.com/{self.azure_tenant_id}/v2.0/.well-known/openid-configuration"
            if self.azure_tenant_id else None
        )

    @property
    def auth_enabled(self) -> bool:
        """True when Entra ID config is complete AND dev bypass is off.

        When False, the backend operates in 'no auth' mode for development:
        it trusts whatever `actor` is sent in the request body.
        """
        return (
            not self.dev_bypass
            and bool(self.azure_tenant_id)
            and bool(self.azure_client_id)
            and bool(self.azure_audience)
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
