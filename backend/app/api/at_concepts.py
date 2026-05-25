"""
Router /at — catálogo de conceptos AT, sub-conceptos y matriz de aplicabilidad.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select

from app.db import get_session
from app.models import (
    ATConcept, ATSubconcept, ATCountryApplicability, ATSubconceptRead,
)

router = APIRouter(prefix="/at", tags=["at-concepts"])


@router.get("/concepts", response_model=list[ATConcept])
def list_concepts(s: Session = Depends(get_session)) -> list[ATConcept]:
    return s.exec(select(ATConcept).order_by(ATConcept.code)).all()


@router.get("/subconcepts", response_model=list[ATSubconceptRead])
def list_subconcepts(
    parent: str | None = None,
    s: Session = Depends(get_session),
) -> list[ATSubconceptRead]:
    q = select(ATSubconcept)
    if parent:
        q = q.where(ATSubconcept.parent_code == parent)
    subs = s.exec(q.order_by(ATSubconcept.code)).all()
    # Pre-cache concept descriptions
    parents = {c.code: c.description for c in s.exec(select(ATConcept)).all()}
    # Pre-cache applicability per subconcept
    apps = s.exec(select(ATCountryApplicability)).all()
    iso_by_sub: dict[str, list[str]] = {}
    for a in apps:
        if a.country_iso:
            iso_by_sub.setdefault(a.subconcept_code, []).append(a.country_iso)
    return [
        ATSubconceptRead(
            code=sc.code,
            parent_code=sc.parent_code,
            parent_description=parents.get(sc.parent_code, ""),
            description=sc.description,
            general_code=sc.general_code,
            general_concept=sc.general_concept,
            direct_calculation=sc.direct_calculation,
            params=sc.params,
            countries_applicable=sorted(set(iso_by_sub.get(sc.code, []))),
        )
        for sc in subs
    ]


@router.get("/subconcepts/{code}", response_model=ATSubconceptRead)
def get_subconcept(code: str, s: Session = Depends(get_session)) -> ATSubconceptRead:
    sc = s.get(ATSubconcept, code)
    if not sc:
        raise HTTPException(404, detail=f"Sub-concepto {code} no encontrado")
    parent = s.get(ATConcept, sc.parent_code)
    isos = sorted({
        a.country_iso for a in s.exec(
            select(ATCountryApplicability).where(ATCountryApplicability.subconcept_code == code)
        ).all()
        if a.country_iso
    })
    return ATSubconceptRead(
        code=sc.code,
        parent_code=sc.parent_code,
        parent_description=parent.description if parent else "",
        description=sc.description,
        general_code=sc.general_code,
        general_concept=sc.general_concept,
        direct_calculation=sc.direct_calculation,
        params=sc.params,
        countries_applicable=list(isos),
    )


@router.get("/applicability/country/{iso}")
def applicability_for_country(
    iso: str, s: Session = Depends(get_session)
) -> list[str]:
    """Qué sub-conceptos aplican en un país (uniques)."""
    rows = s.exec(
        select(ATCountryApplicability).where(ATCountryApplicability.country_iso == iso.upper())
    ).all()
    return sorted({r.subconcept_code for r in rows})
