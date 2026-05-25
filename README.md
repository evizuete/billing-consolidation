# Yodeyma · Hotfix 3 — params inferidos en modo rescue

Sustituye al hotfix 2. Añade inferencia AST de params cuando el LLM solo devuelve script (modo rescue de nivel 4).

## El problema que resuelve

En el hotfix 2, si la respuesta del LLM se cortaba antes de emitir el bloque JSON sidecar, entrábamos en modo rescue de nivel 4 con `params={}`. La tabla de edición de params se veía vacía y el usuario no tenía pista de qué tarifas faltaban.

## Cómo lo resuelve

Cuando entra modo rescue, ahora analizo el AST del script Python con la stdlib `ast` para detectar **todas las llamadas a `params.get("key", default)` y accesos `params["key"]`**, y construyo el dict `params` con los defaults del código.

Ejemplo. Si el script contiene:

```python
courier_rates = params.get("courier_rates", {})
fuel_percentage = params.get("fuel_percentage", 0.0)
cod_rates = params.get("cod_rates", {})
```

El rescue devuelve:

```python
params = {
    "courier_rates": {},
    "fuel_percentage": 0.0,
    "cod_rates": {},
}
schema = {
    "type": "object",
    "properties": {
        "courier_rates": {"type": "object", "default": {}},
        "fuel_percentage": {"type": "number", "default": 0.0},
        "cod_rates": {"type": "object", "default": {}},
    },
    "x-inferred": True,
}
```

La pantalla `/cadenas/:id/widget` ya itera sobre los `params` para mostrar la tabla editable, así que **los campos aparecen** y puedes rellenarlos a mano con las tarifas reales del contrato.

## Aviso honesto

Los valores **son los defaults del código** (probablemente ceros y dicts vacíos), no los valores reales de tu contrato. **Tienes que rellenarlos a mano**, mirando el contrato y tecleando las tarifas en la tabla. La inferencia te da la **estructura**, no los **datos**.

Si quieres los datos automáticos, depende de que el LLM emita el JSON sidecar correctamente. Con `max_tokens=16000` del hotfix 2 esto debería pasar para contratos hasta unas 20-30 páginas.

## Patrones que detecta la inferencia

```
params.get("k")              → k: None
params.get("k", 5.0)         → k: 5.0
params.get("k", {})          → k: {}
params.get("k", [])          → k: []
params.get("k", {"a": 1})    → k: {"a": 1}     (literales anidados)
params.get("k", True)        → k: True
params["k"]                  → k: None
```

No detecta:
- Llamadas con keyword args (`params.get(key="k")`)
- Defaults que son variables o expresiones (`params.get("k", default_var)`)
- Defaults negativos no constantes
- Comprehensions

Limitaciones esperadas — son patrones que rara vez aparecen en scripts generados por LLM.

## Tests verificados

```
✓ Script real con 4 claves de params.get(): inferidas las 4 con defaults correctos
✓ Subscript params["key"]: detectado, default None
✓ Mix de tipos (dict literal, float, bool, list): inferidos con sus tipos
✓ Script malformado: devuelve {} sin crashear
✓ Doble visita a una clave: la versión con default más rico gana
✓ E2E rescue: script + params inferidos + schema con x-inferred=true
```

## Cómo verificar el comportamiento

1. Despliega este hotfix.
2. **Caso A: el LLM emite el JSON sidecar completo** (lo esperable con max_tokens=16000):
   - Sin rescue. params/schema vienen del LLM con valores reales del contrato.
   - Notes_for_operations sin warning.
3. **Caso B: el LLM se trunca o no emite JSON**:
   - Modo rescue. params vienen del AST del script.
   - Notes_for_operations contiene el aviso.
   - Tabla de params editable muestra la estructura inferida.

En logs del backend verás líneas como:

```
WARNING  app.widgets.generator  LLM output rescued in level-4 mode: ...
                                Inferred 4 param key(s) from the script AST: 
                                ['courier_rates', 'fulfillment_rates', 'fuel_percentage', 'cod_rates']
```

## Estructura

```
yodeyma-fase-b3-hotfix3/
└── backend/app/widgets/
    ├── generator.py            MODIFICADO — rescue usa el inferidor
    └── params_inference.py     ★ NUEVO — visitor AST
```

Frontend sin cambios.
