"""
Yodeyma · Facturas de Transportistas — FastAPI backend.

Run locally:
    uvicorn app.main:app --reload --port 8000

Swagger UI: http://localhost:8000/docs
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db import init_db
from app.api import (
    chains, at_concepts, chain_at_config, catalogs, widgets,
    shipments, invoices, reconciliations, disputes,
    auth as auth_api, dashboard, settings as settings_api,
    notifications as notifications_api, agreements,
)


app = FastAPI(
    title="Yodeyma · Facturas de Transportistas",
    description="Backend para el módulo de facturación de operadores logísticos.",
    version="0.1.0",
)

# CORS — abierto en dev. En producción restringir a los dominios reales.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:4200", "http://127.0.0.1:4200"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/", tags=["root"])
def root() -> dict[str, str]:
    return {
        "service": "yodeyma-facturas-transportistas",
        "version": "0.1.0",
        "docs": "/docs",
    }


@app.get("/health", tags=["root"])
def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(catalogs.router)
app.include_router(chains.router)
app.include_router(at_concepts.router)
app.include_router(chain_at_config.router)
app.include_router(widgets.router)
app.include_router(shipments.router)
app.include_router(invoices.router)
app.include_router(reconciliations.router)
app.include_router(disputes.router)
app.include_router(auth_api.router)
app.include_router(dashboard.router)
app.include_router(settings_api.router)
app.include_router(notifications_api.router)
app.include_router(agreements.router)
