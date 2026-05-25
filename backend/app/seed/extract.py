"""
Extracción de los 4 Excel de Yodeyma a un único JSON consolidado.
Salida: data/seed.json — fuente única de verdad para poblar la BBDD.
"""
import json
import re
from pathlib import Path
import pandas as pd

UPLOADS = Path("/mnt/user-data/uploads")
OUT = Path(__file__).parent.parent.parent / "data" / "seed.json"

# ─────────────────────────────────────────────────────────────────────
# Mapeo país → ISO + divisa + empresa Yodeyma + supervisora (de los xls)
# ─────────────────────────────────────────────────────────────────────
COUNTRY_META = {
    "Albania":     {"iso": "AL", "currency": "EUR", "ye_code": None,         "ye_name": None,                       "supervisor": None},
    "Alemania":    {"iso": "DE", "currency": "EUR", "ye_code": "YBEL",       "ye_name": "Lamia SPRL",               "supervisor": "Ana"},
    "Austria":     {"iso": "AT", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina/Ana"},
    "Bélgica":     {"iso": "BE", "currency": "EUR", "ye_code": "YBEL",       "ye_name": "Lamia SPRL",               "supervisor": "Ana"},
    "Bulgaria":    {"iso": "BG", "currency": "RON", "ye_code": "YRO",        "ye_name": "Capis Health & Beauty SRL","supervisor": "Onelia"},
    "Chequia":     {"iso": "CZ", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
    "Croacia":     {"iso": "HR", "currency": "EUR", "ye_code": "YHRV",       "ye_name": "Cariclo Beauty",           "supervisor": "Ana"},
    "EEUU":        {"iso": "US", "currency": "USD", "ye_code": "YUSA",       "ye_name": "Nyad Care & Beauty",       "supervisor": "Susana"},
    "Eslovaquia":  {"iso": "SK", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
    "Eslovenia":   {"iso": "SI", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
    "España":      {"iso": "ES", "currency": "EUR", "ye_code": "YODEYMA",    "ye_name": "Yodeyma S.L.",             "supervisor": None},
    "Grecia":      {"iso": "GR", "currency": "EUR", "ye_code": "YGRC",       "ye_name": "Gavanes Prestige & Beauty","supervisor": "Onelia"},
    "Holanda":     {"iso": "NL", "currency": "EUR", "ye_code": "YBEL",       "ye_name": "Lamia SPRL",               "supervisor": "Susana"},
    "Hungría":     {"iso": "HU", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina/Ana"},
    "Irlanda":     {"iso": "IE", "currency": "EUR", "ye_code": "YIRL",       "ye_name": "Forcis",                   "supervisor": "Susana"},
    "Italia":      {"iso": "IT", "currency": "EUR", "ye_code": "YIT",        "ye_name": "Javyk Italia",             "supervisor": "Cristina"},
    "Polonia":     {"iso": "PL", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
    "Portugal":    {"iso": "PT", "currency": "EUR", "ye_code": "YODEYMA",    "ye_name": "Yodeyma S.L.",             "supervisor": None},
    "Rumanía":     {"iso": "RO", "currency": "RON", "ye_code": "YRO",        "ye_name": "Capis Health & Beauty SRL","supervisor": "Onelia"},
    "Rusia":       {"iso": "RU", "currency": "RUB", "ye_code": "YRU",        "ye_name": "Antias LLC",               "supervisor": "Inna"},
    "Serbia":      {"iso": "RS", "currency": "EUR", "ye_code": "YSRB",       "ye_name": "Helen Health & Beauty",    "supervisor": "Ana"},
    "Ucrania":     {"iso": "UA", "currency": "UAH", "ye_code": "YUKR",       "ye_name": "Neda Ukraine",             "supervisor": "Inna"},
    "UK":          {"iso": "GB", "currency": "GBP", "ye_code": "YGBR",       "ye_name": "Vikenias Parfums",         "supervisor": "Susana"},
    "Lituania":    {"iso": "LT", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
    "Letonia":     {"iso": "LV", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
    "Estonia":     {"iso": "EE", "currency": "EUR", "ye_code": "YPL",        "ye_name": "Sambra Health & Beauty",   "supervisor": "Justina"},
}

# ─────────────────────────────────────────────────────────────────────
# 1) Catálogo de conceptos AT
# ─────────────────────────────────────────────────────────────────────
def extract_at_concepts() -> list[dict]:
    df = pd.read_excel(UPLOADS / "Diseño_Conceptos_Transporte_Estandares_v4.xlsx",
                       sheet_name="Conceptos Generales", header=None)
    concepts: list[dict] = []
    for i in range(2, len(df)):
        code = df.iloc[i, 1]
        desc = df.iloc[i, 2]
        notes = df.iloc[i, 5] if pd.notna(df.iloc[i, 5]) else None
        validated = df.iloc[i, 6] if pd.notna(df.iloc[i, 6]) else None
        if pd.notna(code) and str(code).startswith("AT"):
            concepts.append({
                "code": str(code).strip(),
                "description": str(desc).strip() if pd.notna(desc) else "",
                "notes": str(notes).strip() if notes else None,
                "validated_by_luigi": bool(validated),
            })
    return concepts

# ─────────────────────────────────────────────────────────────────────
# 2) Sub-conceptos AT y matriz aplicabilidad país × sub-concepto
# ─────────────────────────────────────────────────────────────────────
def extract_subconcepts_and_matrix() -> tuple[list[dict], list[dict]]:
    df = pd.read_excel(UPLOADS / "Diseño_Conceptos_Transporte_Estandares_v4.xlsx",
                       sheet_name="Resumen Operadores TRNSP", header=None)

    # Row 2 (index 2) tiene los nombres de país/subdivisión por columna a partir de col 4.
    # No todas las columnas son países "limpios": Italia tiene 2 sub-columnas (Bartolini, PVS),
    # Paises Báticos = Lituania-Letonia-Estonia (1 col combinada).
    # Mapeamos columna → nombre tal cual aparece en fila 2.
    country_cols: dict[int, str] = {}
    for j in range(4, df.shape[1]):
        v = df.iloc[2, j]
        if pd.notna(v):
            country_cols[j] = str(v).strip()

    subconcepts: list[dict] = []
    matrix: list[dict] = []
    for i in range(3, len(df)):
        group = df.iloc[i, 1]   # AT01
        code = df.iloc[i, 2]    # AT0101
        desc = df.iloc[i, 3]
        if pd.notna(code) and str(code).startswith("AT"):
            subconcepts.append({
                "code": str(code).strip(),
                "parent": str(group).strip() if pd.notna(group) else None,
                "description": str(desc).strip() if pd.notna(desc) else "",
            })
            for j, country_label in country_cols.items():
                v = df.iloc[i, j]
                if pd.notna(v) and str(v).strip().upper() == "X":
                    matrix.append({
                        "subconcept_code": str(code).strip(),
                        "country_label": country_label,
                    })
    return subconcepts, matrix

# ─────────────────────────────────────────────────────────────────────
# 3) Detalles de configuración AT (hojas Configuracion AT*)
# ─────────────────────────────────────────────────────────────────────
def extract_at_configurations() -> list[dict]:
    """Cada hoja Configuracion AT* tiene filas con:
       Código General | Concepto General | Parametros N1..N3 | Código Concepto Operador (AT****)
       | Información disponible | Cálculo Directo | Cálculo estimado Propuesto
    """
    xl = pd.ExcelFile(UPLOADS / "Diseño_Conceptos_Transporte_Estandares_v4.xlsx")
    configs: list[dict] = []
    for sheet in xl.sheet_names:
        if not sheet.startswith("Configuracion AT"):
            continue
        at_parent = sheet.replace("Configuracion ", "").strip()
        df = pd.read_excel(xl, sheet_name=sheet, header=None)
        # detectar col del código operador
        header = [str(df.iloc[0, j]) if pd.notna(df.iloc[0, j]) else "" for j in range(df.shape[1])]
        try:
            col_general_code = next(j for j, h in enumerate(header) if "Código General" in h)
            col_general_concept = col_general_code + 1
            col_op_code = next(j for j, h in enumerate(header) if "Código Concepto Operador" in h)
            col_info = next(j for j, h in enumerate(header) if "Información disponible" in h)
            col_direct = next(j for j, h in enumerate(header) if "Cálculo Directo" in h)
            col_estimated = next(j for j, h in enumerate(header) if "Cálculo estimado" in h)
        except StopIteration:
            continue
        # Params N1..N3 ocupan entre concepto y operador code
        param_cols = list(range(col_general_concept + 1, col_op_code))
        param_labels = [header[c] for c in param_cols]

        for i in range(1, len(df)):
            op_code = df.iloc[i, col_op_code]
            if pd.notna(op_code) and str(op_code).startswith("AT"):
                params = []
                for c, label in zip(param_cols, param_labels):
                    v = df.iloc[i, c]
                    if pd.notna(v) and str(v).strip():
                        params.append({"label": label, "value": str(v).strip()})
                configs.append({
                    "subconcept_code": str(op_code).strip(),
                    "parent_at": at_parent,
                    "general_code": str(df.iloc[i, col_general_code]).strip() if pd.notna(df.iloc[i, col_general_code]) else None,
                    "general_concept": str(df.iloc[i, col_general_concept]).strip() if pd.notna(df.iloc[i, col_general_concept]) else None,
                    "params": params,
                    "info_available": str(df.iloc[i, col_info]).strip() if pd.notna(df.iloc[i, col_info]) else None,
                    "direct_calculation": str(df.iloc[i, col_direct]).strip() if pd.notna(df.iloc[i, col_direct]) else None,
                    "estimated_calculation": str(df.iloc[i, col_estimated]).strip() if pd.notna(df.iloc[i, col_estimated]) else None,
                })
    return configs

# ─────────────────────────────────────────────────────────────────────
# 4) Cadenas país × 3PL × transportista × empresa Yodeyma
# ─────────────────────────────────────────────────────────────────────
def extract_chains() -> list[dict]:
    df = pd.read_excel(UPLOADS / "Diseño_Conceptos_Transporte_Estandares_v4.xlsx",
                       sheet_name="Relación País-Operador Log ", header=None)
    chains: list[dict] = []
    for i in range(2, len(df)):
        country = df.iloc[i, 0]
        op_3pl = df.iloc[i, 1]
        logistic_name = df.iloc[i, 2]
        carriers_str = df.iloc[i, 3]
        invoicer = df.iloc[i, 4]
        if pd.isna(country) or pd.isna(op_3pl):
            continue
        country = str(country).strip()
        meta = COUNTRY_META.get(country, {})
        # transportistas separados por /
        carriers = [c.strip() for c in str(carriers_str).split("/")] if pd.notna(carriers_str) else []
        chain_id = f"{meta.get('iso', '??')}-{slug(op_3pl)}".lower()
        chains.append({
            "id": chain_id,
            "country": country,
            "country_iso": meta.get("iso"),
            "currency": meta.get("currency", "EUR"),
            "operator_3pl": str(op_3pl).strip(),
            "operator_3pl_legal_name": str(logistic_name).strip() if pd.notna(logistic_name) else None,
            "last_mile_carriers": carriers,
            "invoiced_by": str(invoicer).strip() if pd.notna(invoicer) else None,
            "yodeyma_entity_code": meta.get("ye_code"),
            "yodeyma_entity_name": meta.get("ye_name"),
            "supervisor": meta.get("supervisor"),
        })
    return chains

def slug(s: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", str(s).lower())
    return s.strip("-")[:25]

# ─────────────────────────────────────────────────────────────────────
# 5) Integraciones (canales, frecuencia, formato fra)
# ─────────────────────────────────────────────────────────────────────
def extract_integrations() -> list[dict]:
    df = pd.read_excel(UPLOADS / "Almacenes_y_detalle_envio_datos_Operadores_Logisticos_vSeidor.xlsx",
                       sheet_name="Centros Logísticos", header=None)
    integrations: list[dict] = []
    for i in range(1, len(df)):
        warehouse = df.iloc[i, 0]
        company = df.iloc[i, 1]
        info_sent = df.iloc[i, 2]
        channel = df.iloc[i, 3]
        entry_type = df.iloc[i, 4]
        loaded_in_yodeyma = df.iloc[i, 5]
        frequency = df.iloc[i, 6]
        invoice_format = df.iloc[i, 7]
        if pd.isna(warehouse) or pd.isna(company):
            continue
        integrations.append({
            "warehouse_location": str(warehouse).strip(),
            "operator": str(company).strip(),
            "info_sent": str(info_sent).strip() if pd.notna(info_sent) else None,
            "channel": str(channel).strip() if pd.notna(channel) else None,
            "entry_type": str(entry_type).strip() if pd.notna(entry_type) else None,
            "loaded_in_yodeyma": str(loaded_in_yodeyma).strip() if pd.notna(loaded_in_yodeyma) else None,
            "frequency": str(frequency).strip() if pd.notna(frequency) else None,
            "invoice_format": str(invoice_format).strip() if pd.notna(invoice_format) else None,
        })
    return integrations

# ─────────────────────────────────────────────────────────────────────
# 6) Aplicaciones / BBDD del ecosistema
# ─────────────────────────────────────────────────────────────────────
def extract_systems() -> list[dict]:
    df = pd.read_excel(UPLOADS / "Yodeyma_-_Aplicaciones_y_BBDD_implicados_en_operaciones_logísticas_y_ventas.xlsx",
                       sheet_name="Hoja1", header=None)
    systems: list[dict] = []
    for i in range(1, len(df)):
        app = df.iloc[i, 0]
        if pd.isna(app):
            continue
        systems.append({
            "application": str(app).strip(),
            "modules": str(df.iloc[i, 1]).strip() if pd.notna(df.iloc[i, 1]) else None,
            "database": str(df.iloc[i, 2]).strip() if pd.notna(df.iloc[i, 2]) else None,
            "engine": str(df.iloc[i, 3]).strip() if pd.notna(df.iloc[i, 3]) else None,
            "deployment": str(df.iloc[i, 4]).strip() if pd.notna(df.iloc[i, 4]) else None,
            "scope": str(df.iloc[i, 5]).strip() if pd.notna(df.iloc[i, 5]) else None,
            "notes": str(df.iloc[i, 6]).strip() if pd.notna(df.iloc[i, 6]) else None,
        })
    return systems

# ─────────────────────────────────────────────────────────────────────
# 7) Estado integración por cadena (Label / Tracking — del esquema)
# ─────────────────────────────────────────────────────────────────────
def extract_integration_states() -> list[dict]:
    """El esquema de flujo tiene bloques de 3-5 filas por cadena con OK/X
       en columnas Label / Tracking. Lo extraemos best-effort."""
    df = pd.read_excel(UPLOADS / "Yodeyma_-_Esquema_Flujo_Información.xlsx",
                       sheet_name="Esquema", header=None)
    states: list[dict] = []
    for i in range(len(df)):
        # buscar una fila con un código YE en col 4 y un operador en col 5
        ye_code = df.iloc[i, 4] if df.shape[1] > 4 else None
        operator_line = df.iloc[i, 5] if df.shape[1] > 5 else None
        if pd.notna(ye_code) and pd.notna(operator_line) and " - " in str(operator_line).upper():
            label = df.iloc[i, 7] if df.shape[1] > 7 else None
            tracking = df.iloc[i, 8] if df.shape[1] > 8 else None
            states.append({
                "ye_code": str(ye_code).strip(),
                "integration_line": str(operator_line).strip(),
                "label_status": str(label).strip() if pd.notna(label) else "X",
                "tracking_status": str(tracking).strip() if pd.notna(tracking) else "X",
            })
    return states

# ─────────────────────────────────────────────────────────────────────
def main():
    print("Extrayendo conceptos AT...")
    at_concepts = extract_at_concepts()
    print(f"  → {len(at_concepts)} conceptos AT")

    print("Extrayendo sub-conceptos AT y matriz país × concepto...")
    subconcepts, matrix = extract_subconcepts_and_matrix()
    print(f"  → {len(subconcepts)} sub-conceptos, {len(matrix)} aplicabilidades")

    print("Extrayendo configuraciones detalladas por AT...")
    at_configs = extract_at_configurations()
    print(f"  → {len(at_configs)} configuraciones")

    print("Extrayendo cadenas país × operador...")
    chains = extract_chains()
    print(f"  → {len(chains)} cadenas")

    print("Extrayendo integraciones...")
    integrations = extract_integrations()
    print(f"  → {len(integrations)} integraciones")

    print("Extrayendo sistemas / aplicaciones...")
    systems = extract_systems()
    print(f"  → {len(systems)} sistemas")

    print("Extrayendo estados de integración (Label / Tracking)...")
    integration_states = extract_integration_states()
    print(f"  → {len(integration_states)} estados")

    out = {
        "at_concepts": at_concepts,
        "at_subconcepts": subconcepts,
        "at_country_matrix": matrix,
        "at_configurations": at_configs,
        "chains": chains,
        "integrations": integrations,
        "systems": systems,
        "integration_states": integration_states,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print(f"\n✓ Volcado en {OUT} ({OUT.stat().st_size:,} bytes)")

if __name__ == "__main__":
    main()
