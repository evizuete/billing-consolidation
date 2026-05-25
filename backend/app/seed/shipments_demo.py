"""
Generate demo shipments for selected chains. Useful for the empty-database
demo so screens have something to show.

Run after `python -m app.seed.load`:
    python -m app.seed.shipments_demo
"""
from __future__ import annotations

import random
from datetime import date, timedelta

from sqlmodel import Session, select

from app.db import engine
from app.models import Chain, Shipment


# Per-chain plausible shipment profile
PROFILES: dict[str, dict] = {
    "it-bartolini": {
        "zones": ["IT-Norte", "IT-Centro", "IT-Sur"],
        "cps": ["20121", "20133", "00185", "80133", "10121"],
        "weight_dist": [0.5, 1.2, 2.0, 3.5, 5.0, 7.5, 12.0],
        "services": ["Standard", "Express"],
    },
    "es-seur": {
        "zones": ["ES-Peninsula", "ES-Baleares", "ES-Canarias"],
        "cps": ["28001", "08001", "41001", "46001", "29001"],
        "weight_dist": [0.6, 1.5, 2.5, 4.0, 6.5],
        "services": ["Standard", "Express", "Premium"],
    },
    "de-distrimedia": {
        "zones": ["DE-Mainland"],
        "cps": ["10115", "80331", "20095", "60311", "50667"],
        "weight_dist": [0.5, 1.0, 2.0, 3.5, 5.0, 10.0],
        "services": ["Standard"],
    },
    "nl-distrimedia": {
        "zones": ["NL-Mainland"],
        "cps": ["1011", "3011", "5611", "2511"],
        "weight_dist": [0.5, 1.2, 2.5, 4.0],
        "services": ["Standard", "Express"],
    },
    "be-distrimedia": {
        "zones": ["BE-Centro", "BE-Norte", "BE-Sur"],
        "cps": ["1000", "2000", "4000", "9000"],
        "weight_dist": [0.5, 1.0, 2.0, 4.0],
        "services": ["Standard"],
    },
    "us-manifest": {
        "zones": ["US-East", "US-Central", "US-West"],
        "cps": ["10001", "60601", "94102", "30303"],
        "weight_dist": [0.8, 1.5, 3.0, 5.5, 10.0],
        "services": ["Ground", "Express"],
    },
    "fr-distrimedia": {
        "zones": ["FR-Mainland"],
        "cps": ["75001", "13001", "69001", "33000", "59000"],
        "weight_dist": [0.4, 1.0, 1.8, 3.0, 4.5, 8.0],
        "services": ["Standard", "Express"],
    },
}


def run(n_per_chain: int = 30, period: tuple[date, date] | None = None) -> None:
    if period is None:
        today = date.today()
        first = today.replace(day=1)
        period = (first, today)
    start, end = period

    with Session(engine) as s:
        all_chains = {c.id: c for c in s.exec(select(Chain)).all()}
        rng = random.Random(42)
        total = 0

        for chain_id, prof in PROFILES.items():
            if chain_id not in all_chains:
                print(f"  Skipping {chain_id}: chain not in DB.")
                continue
            chain = all_chains[chain_id]
            # Delete existing demo shipments for this chain
            existing = s.exec(select(Shipment).where(Shipment.chain_id == chain_id)).all()
            for sh in existing:
                s.delete(sh)
            s.flush()

            days = (end - start).days + 1
            for i in range(n_per_chain):
                d = start + timedelta(days=rng.randint(0, max(0, days - 1)))
                w = rng.choice(prof["weight_dist"]) + rng.uniform(-0.2, 0.4)
                cp = rng.choice(prof["cps"])
                zone = rng.choice(prof["zones"])
                svc = rng.choice(prof["services"])
                pay = rng.choices(["prepaid", "cod_cash", "cod_card"], weights=[0.85, 0.08, 0.07])[0]
                sh = Shipment(
                    chain_id=chain_id,
                    tracking=f"{chain_id.upper().replace('-', '')[:4]}-{d.strftime('%y%m')}-{i:04d}",
                    shipped_at=d,
                    weight_kg=round(max(0.1, w), 2),
                    cp=cp,
                    country_iso=chain.country_iso,
                    zone=zone,
                    service=svc,
                    payment_type=pay,
                    declared_value=round(rng.uniform(15, 120), 2),
                    order_type=rng.choice(["B2C", "B2C", "B2B"]),
                    order_ref=f"PD-{rng.randint(100000, 999999)}",
                )
                s.add(sh)
                total += 1
            print(f"  {chain_id:25} +{n_per_chain} pedidos {start}…{end}")

        s.commit()
        print(f"\n  Total: {total} demo shipments inserted")


if __name__ == "__main__":
    run()
