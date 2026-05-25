"""
Slug generator for new chains.

Rule: lowercased country ISO + "-" + slugged operator name.
  Italy + "Bartolini"      → "it-bartolini"
  Spain + "SEUR Geopost"   → "es-seur-geopost"
  France + "NoLimit FR"    → "fr-nolimit-fr"

If the generated slug already exists, suffix "-2", "-3", … until unique.
This is deterministic enough that two users creating chains for the same
country/operator from different sessions get predictable IDs.
"""
from __future__ import annotations

import re
import unicodedata

from sqlmodel import Session, select

from app.models import Chain


def slugify_operator(operator_name: str) -> str:
    """Lowercase, strip accents, replace non-alphanum with hyphens, collapse."""
    nkfd = unicodedata.normalize("NFKD", operator_name)
    no_accents = "".join(c for c in nkfd if not unicodedata.combining(c))
    lowered = no_accents.lower()
    # Replace anything that is not [a-z0-9] with a hyphen
    cleaned = re.sub(r"[^a-z0-9]+", "-", lowered)
    return cleaned.strip("-")


def generate_chain_id(
    *, country_iso: str, operator_name: str, session: Session,
) -> str:
    """Build a unique chain id from country and operator. Suffixes -2, -3…
    if there is a collision. Never returns an empty string."""
    base = f"{country_iso.lower()}-{slugify_operator(operator_name)}"
    if not base or base.endswith("-"):
        # operator name was empty/garbage — fall back to country only
        base = country_iso.lower()
    candidate = base
    n = 2
    while session.get(Chain, candidate) is not None:
        candidate = f"{base}-{n}"
        n += 1
    return candidate
