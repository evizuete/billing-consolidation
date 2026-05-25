"""
Router /chains/{chain_id}/at-config — qué conceptos AT están activos para
una cadena, con override sobre la matriz por defecto del país.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from app.db import get_session
from app.models import (
    Chain, ChainATConfig, ChainATConfigRead,
    ATSubconcept, ATCountryApplicability,
)

router = APIRouter(prefix="/chains/{chain_id}/at-config", tags=["chain-at-config"])


class ATConfigUpdate(BaseModel):
    subconcept_code: str
    active: bool
    note: str | None = None


@router.get("", response_model=list[ChainATConfigRead])
def list_config(chain_id: str, s: Session = Depends(get_session)) -> list[ChainATConfigRead]:
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, detail=f"Cadena {chain_id} no encontrada")
    cfgs = s.exec(
        select(ChainATConfig).where(ChainATConfig.chain_id == chain_id)
    ).all()
    # which subconcepts are default-applicable for this country?
    default_iso = {
        a.subconcept_code for a in s.exec(
            select(ATCountryApplicability).where(ATCountryApplicability.country_iso == chain.country_iso)
        ).all()
    }
    out: list[ChainATConfigRead] = []
    for cfg in cfgs:
        sc = s.get(ATSubconcept, cfg.subconcept_code)
        out.append(ChainATConfigRead(
            chain_id=cfg.chain_id,
            subconcept_code=cfg.subconcept_code,
            subconcept_description=sc.description if sc else "",
            active=cfg.active,
            is_default_for_country=cfg.subconcept_code in default_iso,
            note=cfg.note,
        ))
    return sorted(out, key=lambda x: x.subconcept_code)


@router.put("", response_model=ChainATConfigRead)
def upsert_config(
    chain_id: str,
    update: ATConfigUpdate,
    s: Session = Depends(get_session),
) -> ChainATConfigRead:
    """Activa o desactiva un sub-concepto en la cadena; si no existía, lo crea."""
    chain = s.get(Chain, chain_id)
    if not chain:
        raise HTTPException(404, detail=f"Cadena {chain_id} no encontrada")
    sc = s.get(ATSubconcept, update.subconcept_code)
    if not sc:
        raise HTTPException(404, detail=f"Sub-concepto {update.subconcept_code} no existe")
    existing = s.exec(
        select(ChainATConfig).where(
            ChainATConfig.chain_id == chain_id,
            ChainATConfig.subconcept_code == update.subconcept_code,
        )
    ).first()
    if existing:
        existing.active = update.active
        existing.note = update.note
        s.add(existing)
    else:
        existing = ChainATConfig(
            chain_id=chain_id,
            subconcept_code=update.subconcept_code,
            active=update.active,
            note=update.note,
        )
        s.add(existing)
    s.commit()
    s.refresh(existing)
    default_iso = {
        a.subconcept_code for a in s.exec(
            select(ATCountryApplicability).where(ATCountryApplicability.country_iso == chain.country_iso)
        ).all()
    }
    return ChainATConfigRead(
        chain_id=existing.chain_id,
        subconcept_code=existing.subconcept_code,
        subconcept_description=sc.description,
        active=existing.active,
        is_default_for_country=existing.subconcept_code in default_iso,
        note=existing.note,
    )
