"""
Loads data/seed.json into the SQLite DB. Idempotent: it wipes and re-creates
all tables before loading.
"""
from __future__ import annotations

import datetime as _dt
import json
import re
from pathlib import Path
from sqlmodel import SQLModel, Session, select

from app.db import engine, init_db
from app.models import (
    Country, YodeymaEntity, Supervisor, Operator3PL, LastMileCarrier,
    ATConcept, ATSubconcept, ATCountryApplicability,
    Chain, ChainCarrierLink, ChainATConfig, ChainIntegrationStatus,
    ChainOperatorHistory, System,
)

SEED_PATH = Path(__file__).parent.parent.parent / "data" / "seed.json"


# ─────────────────────────────────────────────────────────────────────
# Country meta — mirror of extract.py COUNTRY_META, single source of truth
# ─────────────────────────────────────────────────────────────────────
COUNTRY_BY_NAME_ES = {
    "Albania":     ("AL", "EUR"),
    "Alemania":    ("DE", "EUR"),
    "Austria":     ("AT", "EUR"),
    "Bélgica":     ("BE", "EUR"),
    "Bulgaria":    ("BG", "RON"),
    "Chequia":     ("CZ", "EUR"),
    "Croacia":     ("HR", "EUR"),
    "EEUU":        ("US", "USD"),
    "Eslovaquia":  ("SK", "EUR"),
    "Eslovenia":   ("SI", "EUR"),
    "España":      ("ES", "EUR"),
    "Grecia":      ("GR", "EUR"),
    "Holanda":     ("NL", "EUR"),
    "Hungría":     ("HU", "EUR"),
    "Irlanda":     ("IE", "EUR"),
    "Italia":      ("IT", "EUR"),
    "Polonia":     ("PL", "EUR"),
    "Portugal":    ("PT", "EUR"),
    "Rumanía":     ("RO", "RON"),
    "Rusia":       ("RU", "RUB"),
    "Serbia":      ("RS", "EUR"),
    "Ucrania":     ("UA", "UAH"),
    "UK":          ("GB", "GBP"),
    "Lituania":    ("LT", "EUR"),
    "Letonia":     ("LV", "EUR"),
    "Estonia":     ("EE", "EUR"),
}

# Yodeyma local entities (already in extract.py, restated here for clarity).
YODEYMA_ENTITIES = [
    {"code": "YIT",     "legal_name": "Javyk Italia",                  "country_iso": "IT"},
    {"code": "YBEL",    "legal_name": "Lamia SPRL",                    "country_iso": "BE"},
    {"code": "YGBR",    "legal_name": "Vikenias Parfums",              "country_iso": "GB"},
    {"code": "YUSA",    "legal_name": "Nyad Care & Beauty",            "country_iso": "US"},
    {"code": "YHRV",    "legal_name": "Cariclo Beauty",                "country_iso": "HR"},
    {"code": "YGRC",    "legal_name": "Gavanes Prestige & Beauty",     "country_iso": "GR"},
    {"code": "YSRB",    "legal_name": "Helen Health & Beauty",         "country_iso": "RS"},
    {"code": "YIRL",    "legal_name": "Forcis",                        "country_iso": "IE"},
    {"code": "YRO",     "legal_name": "Capis Health & Beauty SRL",     "country_iso": "RO"},
    {"code": "YPL",     "legal_name": "Sambra Health & Beauty",        "country_iso": "PL"},
    {"code": "YRU",     "legal_name": "Antias LLC",                    "country_iso": "RU"},
    {"code": "YUKR",    "legal_name": "Neda Ukraine",                  "country_iso": "UA"},
    {"code": "YODEYMA", "legal_name": "Yodeyma S.L.",                  "country_iso": "ES"},
]

SUPERVISORS = ["Cristina", "Ana", "Justina", "Susana", "Inna", "Onelia"]


# Maps Excel column labels (some are country names, some are groups) → list of ISO
EXCEL_LABEL_TO_ISO: dict[str, list[str]] = {
    "Italia": ["IT"],
    "Bartolini": ["IT"],
    "PVS": ["IT"],
    "Albania": ["AL"],
    "Polonia": ["PL"],
    "Paises Báticos": ["LT", "LV", "EE"],
    "Lituania-Letonia-Estonia": ["LT", "LV", "EE"],
    "Irlanda": ["IE"],
    "República Checa y Eslovaquia": ["CZ", "SK"],
    "Chequia": ["CZ"],
    "Eslovaquia": ["SK"],
    "Hungría y Austria": ["HU", "AT"],
    "Hungría": ["HU"],
    "Austria": ["AT"],
    "Bélgica, Holanda y Alemania (Distrimedia)": ["BE", "NL", "DE"],
    "Bélgica": ["BE"],
    "Holanda": ["NL"],
    "Alemania": ["DE"],
    "España": ["ES"],
    "Portugal": ["PT"],
    "Croacia": ["HR"],
    "UK (Libras)": ["GB"],
    "UK": ["GB"],
    "Eslovenia": ["SI"],
    "Rumanía y Bulgaria (RON)": ["RO", "BG"],
    "Rumanía": ["RO"],
    "Bulgaria": ["BG"],
    "Grecia": ["GR"],
    "EEUU ($)": ["US"],
    "EEUU": ["US"],
    "Serbia": ["RS"],
    "Rusia (Rublo)": ["RU"],
    "Rusia": ["RU"],
    "Ucrania (UAH)": ["UA"],
    "Ucrania": ["UA"],
}


def slug(s: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", str(s).lower())
    return s.strip("-")[:40]


def reset_db() -> None:
    """Drop & recreate every table — destructive."""
    SQLModel.metadata.drop_all(engine)
    init_db()


def run() -> None:
    seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    reset_db()

    with Session(engine) as s:
        # Countries
        for name_es, (iso, curr) in COUNTRY_BY_NAME_ES.items():
            s.add(Country(iso=iso, name_es=name_es, currency=curr))

        # Yodeyma entities
        for ye in YODEYMA_ENTITIES:
            s.add(YodeymaEntity(**ye))

        # Supervisors
        sup_by_name: dict[str, int] = {}
        for n in SUPERVISORS:
            sup = Supervisor(name=n)
            s.add(sup)
            s.flush()
            assert sup.id is not None
            sup_by_name[n] = sup.id

        # AT concepts (raíz)
        for at in seed["at_concepts"]:
            s.add(ATConcept(
                code=at["code"],
                description=at["description"],
                notes=at["notes"],
                validated_by_luigi=at["validated_by_luigi"],
            ))

        # Subconcepts — merge with config rows (some have richer params)
        config_by_subcode: dict[str, dict] = {}
        for cfg in seed["at_configurations"]:
            # First config row wins; later rows are variants we keep in params
            code = cfg["subconcept_code"]
            if code not in config_by_subcode:
                config_by_subcode[code] = cfg

        for sc in seed["at_subconcepts"]:
            cfg = config_by_subcode.get(sc["code"], {})
            s.add(ATSubconcept(
                code=sc["code"],
                parent_code=sc["parent"] or sc["code"][:4],
                description=sc["description"],
                general_code=cfg.get("general_code"),
                general_concept=cfg.get("general_concept"),
                params=cfg.get("params"),
                info_available=cfg.get("info_available"),
                direct_calculation=cfg.get("direct_calculation"),
                estimated_calculation=cfg.get("estimated_calculation"),
            ))

        # Applicability matrix — expand groups to per-country rows
        for entry in seed["at_country_matrix"]:
            label = entry["country_label"]
            isos = EXCEL_LABEL_TO_ISO.get(label, [])
            if not isos:
                # Save with country_iso=None so we don't lose it
                s.add(ATCountryApplicability(
                    subconcept_code=entry["subconcept_code"],
                    country_label=label,
                    country_iso=None,
                ))
            else:
                for iso in isos:
                    s.add(ATCountryApplicability(
                        subconcept_code=entry["subconcept_code"],
                        country_label=label,
                        country_iso=iso,
                    ))

        # Operators 3PL + Last-mile carriers (unique by name)
        op3pl_by_name: dict[str, int] = {}
        for c in seed["chains"]:
            name = c["operator_3pl"]
            if name not in op3pl_by_name:
                op = Operator3PL(code=slug(name), name=name, legal_name=c["operator_3pl_legal_name"])
                s.add(op)
                s.flush()
                assert op.id is not None
                op3pl_by_name[name] = op.id

        lm_by_name: dict[str, int] = {}
        for c in seed["chains"]:
            for carrier_name in c["last_mile_carriers"]:
                if carrier_name and carrier_name not in lm_by_name:
                    lm = LastMileCarrier(code=slug(carrier_name), name=carrier_name)
                    s.add(lm)
                    s.flush()
                    assert lm.id is not None
                    lm_by_name[carrier_name] = lm.id

        # Chains
        for c in seed["chains"]:
            sup_id = None
            sup_label = c.get("supervisor")
            if sup_label:
                # Take first if "Justina/Ana" style
                first = sup_label.split("/")[0].strip()
                sup_id = sup_by_name.get(first)
            chain = Chain(
                id=c["id"],
                country_iso=c["country_iso"],
                operator_3pl_id=op3pl_by_name[c["operator_3pl"]],
                yodeyma_entity_code=c["yodeyma_entity_code"],
                supervisor_id=sup_id,
                invoiced_by=c["invoiced_by"],
            )
            s.add(chain)
            for cname in c["last_mile_carriers"]:
                if cname:
                    s.add(ChainCarrierLink(chain_id=c["id"], carrier_id=lm_by_name[cname]))

        # Default ChainATConfig from the applicability matrix:
        # for every chain in country X, activate every subconcept marked X for that country.
        s.flush()
        for c in seed["chains"]:
            iso = c["country_iso"]
            applicable = s.exec(
                select(ATCountryApplicability).where(ATCountryApplicability.country_iso == iso)
            ).all()
            seen = set()
            for row in applicable:
                if row.subconcept_code in seen:
                    continue
                seen.add(row.subconcept_code)
                s.add(ChainATConfig(
                    chain_id=c["id"],
                    subconcept_code=row.subconcept_code,
                    active=True,
                    note=None,
                ))

        # Integration statuses (Label / Tracking) — best effort, derived from
        # extract.py's integration_states list, mapped to chain via 3PL name guess.
        for st in seed["integration_states"]:
            line = st["integration_line"].upper()
            # Find chain whose 3PL name appears in line
            chain_hit = None
            for c in seed["chains"]:
                op_name = c["operator_3pl"].upper().split()[0]
                if op_name in line:
                    chain_hit = c["id"]
                    break
            if not chain_hit:
                continue
            channel = "API" if "WEB SERVICE" in line or "API" in line else (
                "FTP Yodeyma" if "FTP" in line else None
            )
            for layer, status in (("label", st["label_status"]), ("tracking", st["tracking_status"])):
                norm = "ok" if str(status).strip().upper() in ("OK", "X") and str(status).strip().upper() == "OK" else "pending"
                s.add(ChainIntegrationStatus(
                    chain_id=chain_hit,
                    layer=layer,
                    status=norm,
                    channel=channel,
                ))

        # Systems
        for sysd in seed["systems"]:
            s.add(System(
                name=sysd["application"],
                modules=sysd["modules"],
                engine=sysd["engine"],
                deployment=sysd["deployment"],
                scope=sysd["scope"],
                notes=sysd["notes"],
            ))

        # Initial ChainOperatorHistory: one row per chain marking the
        # current operator as effective from today, end-date open. This
        # is the baseline; every subsequent change_operator action will
        # close this row and create a new one.
        s.flush()  # make sure carrier_id FK resolves
        today = _dt.date.today()
        for c in seed["chains"]:
            op_id = op3pl_by_name[c["operator_3pl"]]
            car_ids: list[int] = []
            car_names: list[str] = []
            for cname in c["last_mile_carriers"]:
                if cname and cname in lm_by_name:
                    car_ids.append(lm_by_name[cname])
                    car_names.append(cname)
            s.add(ChainOperatorHistory(
                chain_id=c["id"],
                operator_3pl_id=op_id,
                operator_3pl_name_snapshot=c["operator_3pl"],
                last_mile_carrier_ids=car_ids,
                last_mile_carrier_names_snapshot=car_names,
                effective_from=today,
                effective_to=None,
                changed_by="(seed)",
                change_reason="initial seed",
            ))

        s.commit()
        # Counts
        print("\n  Seed loaded:")
        for cls in (Country, YodeymaEntity, Supervisor, Operator3PL, LastMileCarrier,
                    ATConcept, ATSubconcept, ATCountryApplicability, Chain,
                    ChainCarrierLink, ChainATConfig, ChainIntegrationStatus, System):
            n = len(s.exec(select(cls)).all())
            print(f"    {cls.__name__:30} {n:5d}")


if __name__ == "__main__":
    run()
