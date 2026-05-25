"""
Routers para los catálogos de referencia (operadores 3PL, transportistas
de última milla, empresas Yodeyma, supervisoras).

Política de Fase D:
  - Lectura abierta (listados y reads).
  - Creación, edición y borrado restringidos a Operations Manager.
  - Edición libre — incluyendo el `code` — aunque renombrar el code en
    producción es peligroso (rompería integraciones futuras con Axapta).
    El histórico de cadenas (ChainOperatorHistory.operator_3pl_name_snapshot)
    conserva el nombre del momento, así que la trazabilidad sobrevive.
  - Borrado bloqueado si la entidad está siendo referenciada desde
    cualquier tabla. Si no hay referencias → hard delete.
  - Audit log (CatalogAuditLog) registra create/update/delete.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.auth import require_operations_manager
from app.auth_msal import AuthContext, get_auth_context, ensure_operations_manager
from app.db import get_session
from app.models import (
    CatalogAuditLog, Chain, ChainCarrierLink, ChainOperatorHistory,
    Country, LastMileCarrier, LastMileCarrierRead,
    Operator3PL, Operator3PLRead, OperatorInvoiceTemplate,
    Supervisor, SupervisorRead, System, YodeymaEntity, YodeymaEntityRead,
)


router = APIRouter(tags=["catalogs"])


def _audit(
    s: Session, entity_type: str, entity_id: str, action: str,
    actor: str, field: Optional[str] = None,
    old: Optional[str] = None, new: Optional[str] = None,
    details: Optional[dict] = None,
) -> None:
    s.add(CatalogAuditLog(
        entity_type=entity_type, entity_id=entity_id, action=action,
        field=field, old_value=old, new_value=new, actor=actor, details=details,
    ))


# ─── Country & System (read-only) ────────────────────────────────────
@router.get("/countries", response_model=list[Country])
def list_countries(s: Session = Depends(get_session)) -> list[Country]:
    return s.exec(select(Country).order_by(Country.name_es)).all()


@router.get("/systems", response_model=list[System])
def list_systems(s: Session = Depends(get_session)) -> list[System]:
    return s.exec(select(System)).all()


# ─── Operadores 3PL ──────────────────────────────────────────────────
@router.get("/operators-3pl", response_model=list[Operator3PL])
def list_operators(s: Session = Depends(get_session)) -> list[Operator3PL]:
    return s.exec(select(Operator3PL).order_by(Operator3PL.name)).all()


@router.get("/operators-3pl/with-usage", response_model=list[Operator3PLRead])
def list_operators_with_usage(s: Session = Depends(get_session)) -> list[Operator3PLRead]:
    out: list[Operator3PLRead] = []
    for op in s.exec(select(Operator3PL).order_by(Operator3PL.name)).all():
        chain_ids = sorted({
            c.id for c in s.exec(
                select(Chain).where(Chain.operator_3pl_id == op.id)
            ).all()
        })
        historical = {
            h.chain_id for h in s.exec(
                select(ChainOperatorHistory).where(
                    ChainOperatorHistory.operator_3pl_id == op.id
                )
            ).all()
        }
        all_chains = sorted(set(chain_ids) | historical)
        out.append(Operator3PLRead(
            id=op.id or 0, code=op.code, name=op.name, legal_name=op.legal_name,
            usage_count=len(all_chains), chain_ids_using=all_chains,
        ))
    return out


class Operator3PLCreate(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=1)
    legal_name: Optional[str] = None
    actor: Optional[str] = None


@router.post("/operators-3pl", response_model=Operator3PL, status_code=201)
def create_operator(body: Operator3PLCreate, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> Operator3PL:
    actor = ensure_operations_manager(ctx, body.actor, "crear un operador 3PL")
    if s.exec(select(Operator3PL).where(Operator3PL.code == body.code)).first():
        raise HTTPException(409, detail=f"Operador 3PL con code '{body.code}' ya existe")
    op = Operator3PL(code=body.code, name=body.name, legal_name=body.legal_name)
    s.add(op); s.flush()
    _audit(s, "operator_3pl", str(op.id), "create", actor,
           new=body.name, details={"code": body.code, "legal_name": body.legal_name})
    s.commit(); s.refresh(op)
    return op


class Operator3PLPatch(BaseModel):
    actor: Optional[str] = None
    code: Optional[str] = None
    name: Optional[str] = None
    legal_name: Optional[str] = None


@router.patch("/operators-3pl/{op_id}", response_model=Operator3PL)
def update_operator(op_id: int, body: Operator3PLPatch, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> Operator3PL:
    actor = ensure_operations_manager(ctx, body.actor, "editar un operador 3PL")
    op = s.get(Operator3PL, op_id)
    if not op:
        raise HTTPException(404, "Operador no encontrado")
    if body.code is not None and body.code != op.code:
        clash = s.exec(select(Operator3PL).where(Operator3PL.code == body.code)).first()
        if clash and clash.id != op_id:
            raise HTTPException(409, f"Otro operador ya usa el code '{body.code}'")
        _audit(s, "operator_3pl", str(op_id), "update", actor,
               field="code", old=op.code, new=body.code)
        op.code = body.code
    if body.name is not None and body.name != op.name:
        _audit(s, "operator_3pl", str(op_id), "update", actor,
               field="name", old=op.name, new=body.name)
        op.name = body.name
    if body.legal_name is not None and body.legal_name != op.legal_name:
        _audit(s, "operator_3pl", str(op_id), "update", actor,
               field="legal_name", old=op.legal_name, new=body.legal_name)
        op.legal_name = body.legal_name
    s.add(op); s.commit(); s.refresh(op)
    return op


class DeleteBody(BaseModel):
    actor: Optional[str] = None


@router.delete("/operators-3pl/{op_id}", status_code=204)
def delete_operator(
    op_id: int, body: DeleteBody, s: Session = Depends(get_session),
    ctx: AuthContext = Depends(get_auth_context),
) -> None:
    actor = ensure_operations_manager(ctx, body.actor, "borrar un operador 3PL")
    op = s.get(Operator3PL, op_id)
    if not op:
        raise HTTPException(404)
    chains = s.exec(select(Chain).where(Chain.operator_3pl_id == op_id)).all()
    history = s.exec(select(ChainOperatorHistory).where(ChainOperatorHistory.operator_3pl_id == op_id)).all()
    templates = s.exec(select(OperatorInvoiceTemplate).where(OperatorInvoiceTemplate.operator_3pl_id == op_id)).all()
    if chains or history or templates:
        raise HTTPException(409, detail=(
            f"No se puede borrar: usado por {len(chains)} cadena(s) activa(s), "
            f"{len(history)} histórico(s), {len(templates)} plantilla(s) de factura."
        ))
    _audit(s, "operator_3pl", str(op_id), "delete", actor,
           old=op.name, details={"code": op.code, "legal_name": op.legal_name})
    s.delete(op); s.commit()


# ─── Last-mile carriers ──────────────────────────────────────────────
@router.get("/last-mile-carriers", response_model=list[LastMileCarrier])
def list_carriers(s: Session = Depends(get_session)) -> list[LastMileCarrier]:
    return s.exec(select(LastMileCarrier).order_by(LastMileCarrier.name)).all()


@router.get("/last-mile-carriers/with-usage", response_model=list[LastMileCarrierRead])
def list_carriers_with_usage(s: Session = Depends(get_session)) -> list[LastMileCarrierRead]:
    out: list[LastMileCarrierRead] = []
    for car in s.exec(select(LastMileCarrier).order_by(LastMileCarrier.name)).all():
        chain_ids = sorted({
            link.chain_id for link in s.exec(
                select(ChainCarrierLink).where(ChainCarrierLink.carrier_id == car.id)
            ).all()
        })
        historical: set[str] = set()
        for h in s.exec(select(ChainOperatorHistory)).all():
            if car.id in (h.last_mile_carrier_ids or []):
                historical.add(h.chain_id)
        all_chains = sorted(set(chain_ids) | historical)
        out.append(LastMileCarrierRead(
            id=car.id or 0, code=car.code, name=car.name,
            usage_count=len(all_chains), chain_ids_using=all_chains,
        ))
    return out


class LastMileCarrierCreate(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=1)
    actor: Optional[str] = None


@router.post("/last-mile-carriers", response_model=LastMileCarrier, status_code=201)
def create_carrier(body: LastMileCarrierCreate, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> LastMileCarrier:
    actor = ensure_operations_manager(ctx, body.actor, "crear un transportista")
    if s.exec(select(LastMileCarrier).where(LastMileCarrier.code == body.code)).first():
        raise HTTPException(409, detail=f"Transportista con code '{body.code}' ya existe")
    car = LastMileCarrier(code=body.code, name=body.name)
    s.add(car); s.flush()
    _audit(s, "last_mile_carrier", str(car.id), "create", actor,
           new=body.name, details={"code": body.code})
    s.commit(); s.refresh(car)
    return car


class LastMileCarrierPatch(BaseModel):
    actor: Optional[str] = None
    code: Optional[str] = None
    name: Optional[str] = None


@router.patch("/last-mile-carriers/{car_id}", response_model=LastMileCarrier)
def update_carrier(car_id: int, body: LastMileCarrierPatch, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> LastMileCarrier:
    actor = ensure_operations_manager(ctx, body.actor, "editar un transportista")
    car = s.get(LastMileCarrier, car_id)
    if not car:
        raise HTTPException(404)
    if body.code is not None and body.code != car.code:
        clash = s.exec(select(LastMileCarrier).where(LastMileCarrier.code == body.code)).first()
        if clash and clash.id != car_id:
            raise HTTPException(409, f"Otro transportista usa el code '{body.code}'")
        _audit(s, "last_mile_carrier", str(car_id), "update", actor,
               field="code", old=car.code, new=body.code)
        car.code = body.code
    if body.name is not None and body.name != car.name:
        _audit(s, "last_mile_carrier", str(car_id), "update", actor,
               field="name", old=car.name, new=body.name)
        car.name = body.name
    s.add(car); s.commit(); s.refresh(car)
    return car


@router.delete("/last-mile-carriers/{car_id}", status_code=204)
def delete_carrier(car_id: int, body: DeleteBody, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> None:
    actor = ensure_operations_manager(ctx, body.actor, "borrar un transportista")
    car = s.get(LastMileCarrier, car_id)
    if not car:
        raise HTTPException(404)
    links = s.exec(select(ChainCarrierLink).where(ChainCarrierLink.carrier_id == car_id)).all()
    historical = [h for h in s.exec(select(ChainOperatorHistory)).all()
                  if car_id in (h.last_mile_carrier_ids or [])]
    if links or historical:
        raise HTTPException(409, detail=(
            f"No se puede borrar: enlazado a {len(links)} cadena(s) activa(s) "
            f"y {len(historical)} histórico(s)."
        ))
    _audit(s, "last_mile_carrier", str(car_id), "delete", actor,
           old=car.name, details={"code": car.code})
    s.delete(car); s.commit()


# ─── Empresas Yodeyma ────────────────────────────────────────────────
@router.get("/yodeyma-entities", response_model=list[YodeymaEntity])
def list_entities(s: Session = Depends(get_session)) -> list[YodeymaEntity]:
    return s.exec(select(YodeymaEntity).order_by(YodeymaEntity.code)).all()


@router.get("/yodeyma-entities/with-usage", response_model=list[YodeymaEntityRead])
def list_entities_with_usage(s: Session = Depends(get_session)) -> list[YodeymaEntityRead]:
    out: list[YodeymaEntityRead] = []
    for ye in s.exec(select(YodeymaEntity).order_by(YodeymaEntity.code)).all():
        chain_ids = sorted({
            c.id for c in s.exec(
                select(Chain).where(Chain.yodeyma_entity_code == ye.code)
            ).all()
        })
        out.append(YodeymaEntityRead(
            code=ye.code, legal_name=ye.legal_name,
            country_iso=ye.country_iso, vat_number=ye.vat_number,
            usage_count=len(chain_ids), chain_ids_using=chain_ids,
        ))
    return out


class YodeymaEntityCreate(BaseModel):
    code: str = Field(min_length=2, max_length=20)
    legal_name: str = Field(min_length=1)
    country_iso: Optional[str] = None
    vat_number: Optional[str] = None
    actor: Optional[str] = None


@router.post("/yodeyma-entities", response_model=YodeymaEntity, status_code=201)
def create_entity(body: YodeymaEntityCreate, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> YodeymaEntity:
    actor = ensure_operations_manager(ctx, body.actor, "crear una empresa Yodeyma")
    if s.get(YodeymaEntity, body.code):
        raise HTTPException(409, detail=f"Empresa con code '{body.code}' ya existe")
    if body.country_iso and not s.get(Country, body.country_iso):
        raise HTTPException(422, detail=f"País {body.country_iso!r} no existe")
    ye = YodeymaEntity(
        code=body.code, legal_name=body.legal_name,
        country_iso=body.country_iso, vat_number=body.vat_number,
    )
    s.add(ye)
    _audit(s, "yodeyma_entity", ye.code, "create", actor,
           new=ye.legal_name, details={"country_iso": ye.country_iso})
    s.commit(); s.refresh(ye)
    return ye


class YodeymaEntityPatch(BaseModel):
    actor: Optional[str] = None
    # `code` no editable: es PK y rompería FKs (Chain.yodeyma_entity_code).
    legal_name: Optional[str] = None
    country_iso: Optional[str] = None
    vat_number: Optional[str] = None


@router.patch("/yodeyma-entities/{code}", response_model=YodeymaEntity)
def update_entity(code: str, body: YodeymaEntityPatch, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> YodeymaEntity:
    actor = ensure_operations_manager(ctx, body.actor, "editar una empresa Yodeyma")
    ye = s.get(YodeymaEntity, code)
    if not ye:
        raise HTTPException(404)
    if body.country_iso is not None and body.country_iso != ye.country_iso:
        if body.country_iso and not s.get(Country, body.country_iso):
            raise HTTPException(422, f"País {body.country_iso!r} no existe")
        _audit(s, "yodeyma_entity", code, "update", actor,
               field="country_iso", old=ye.country_iso, new=body.country_iso)
        ye.country_iso = body.country_iso
    if body.legal_name is not None and body.legal_name != ye.legal_name:
        _audit(s, "yodeyma_entity", code, "update", actor,
               field="legal_name", old=ye.legal_name, new=body.legal_name)
        ye.legal_name = body.legal_name
    if body.vat_number is not None and body.vat_number != ye.vat_number:
        _audit(s, "yodeyma_entity", code, "update", actor,
               field="vat_number", old=ye.vat_number, new=body.vat_number)
        ye.vat_number = body.vat_number
    s.add(ye); s.commit(); s.refresh(ye)
    return ye


@router.delete("/yodeyma-entities/{code}", status_code=204)
def delete_entity(code: str, body: DeleteBody, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> None:
    actor = ensure_operations_manager(ctx, body.actor, "borrar una empresa Yodeyma")
    ye = s.get(YodeymaEntity, code)
    if not ye:
        raise HTTPException(404)
    chains = s.exec(select(Chain).where(Chain.yodeyma_entity_code == code)).all()
    if chains:
        raise HTTPException(409, detail=f"No se puede borrar: facturando para {len(chains)} cadena(s).")
    _audit(s, "yodeyma_entity", code, "delete", actor,
           old=ye.legal_name, details={"country_iso": ye.country_iso})
    s.delete(ye); s.commit()


# ─── Supervisoras ────────────────────────────────────────────────────
@router.get("/supervisors", response_model=list[Supervisor])
def list_supervisors(s: Session = Depends(get_session)) -> list[Supervisor]:
    return s.exec(select(Supervisor).order_by(Supervisor.name)).all()


@router.get("/supervisors/with-usage", response_model=list[SupervisorRead])
def list_supervisors_with_usage(s: Session = Depends(get_session)) -> list[SupervisorRead]:
    out: list[SupervisorRead] = []
    for sup in s.exec(select(Supervisor).order_by(Supervisor.name)).all():
        chain_ids = sorted({
            c.id for c in s.exec(select(Chain).where(Chain.supervisor_id == sup.id)).all()
        })
        out.append(SupervisorRead(
            id=sup.id or 0, name=sup.name, email=sup.email,
            usage_count=len(chain_ids), chain_ids_using=chain_ids,
        ))
    return out


class SupervisorCreate(BaseModel):
    name: str = Field(min_length=1)
    email: Optional[str] = None
    actor: Optional[str] = None


@router.post("/supervisors", response_model=Supervisor, status_code=201)
def create_supervisor(body: SupervisorCreate, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> Supervisor:
    actor = ensure_operations_manager(ctx, body.actor, "crear una supervisora")
    sup = Supervisor(name=body.name, email=body.email)
    s.add(sup); s.flush()
    _audit(s, "supervisor", str(sup.id), "create", actor, new=sup.name)
    s.commit(); s.refresh(sup)
    return sup


class SupervisorPatch(BaseModel):
    actor: Optional[str] = None
    name: Optional[str] = None
    email: Optional[str] = None


@router.patch("/supervisors/{sup_id}", response_model=Supervisor)
def update_supervisor(sup_id: int, body: SupervisorPatch, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> Supervisor:
    actor = ensure_operations_manager(ctx, body.actor, "editar una supervisora")
    sup = s.get(Supervisor, sup_id)
    if not sup:
        raise HTTPException(404)
    if body.name is not None and body.name != sup.name:
        _audit(s, "supervisor", str(sup_id), "update", actor,
               field="name", old=sup.name, new=body.name)
        sup.name = body.name
    if body.email is not None and body.email != sup.email:
        _audit(s, "supervisor", str(sup_id), "update", actor,
               field="email", old=sup.email, new=body.email)
        sup.email = body.email
    s.add(sup); s.commit(); s.refresh(sup)
    return sup


@router.delete("/supervisors/{sup_id}", status_code=204)
def delete_supervisor(sup_id: int, body: DeleteBody, s: Session = Depends(get_session), ctx: AuthContext = Depends(get_auth_context)) -> None:
    actor = ensure_operations_manager(ctx, body.actor, "borrar una supervisora")
    sup = s.get(Supervisor, sup_id)
    if not sup:
        raise HTTPException(404)
    chains = s.exec(select(Chain).where(Chain.supervisor_id == sup_id)).all()
    if chains:
        raise HTTPException(409, detail=f"No se puede borrar: supervisora de {len(chains)} cadena(s).")
    _audit(s, "supervisor", str(sup_id), "delete", actor, old=sup.name)
    s.delete(sup); s.commit()


# ─── Audit log ───────────────────────────────────────────────────────
@router.get("/catalogs/audit-log", response_model=list[CatalogAuditLog])
def catalog_audit_log(
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    limit: int = 50,
    s: Session = Depends(get_session),
) -> list[CatalogAuditLog]:
    q = select(CatalogAuditLog)
    if entity_type:
        q = q.where(CatalogAuditLog.entity_type == entity_type)
    if entity_id:
        q = q.where(CatalogAuditLog.entity_id == entity_id)
    q = q.order_by(CatalogAuditLog.at.desc()).limit(limit)
    return s.exec(q).all()
