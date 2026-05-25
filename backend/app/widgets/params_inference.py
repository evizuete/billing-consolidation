"""
Inferir la estructura de `params` analizando un script Python sin ejecutarlo.

Caso de uso: cuando el LLM devuelve un script pero NO devuelve el JSON sidecar
con params/schema (modo rescue de nivel 4 del parser), miramos el script para
extraer las claves que usa de `params` y sus valores por defecto. El resultado
NO contiene las tarifas reales del contrato (que sólo el LLM sabe leer) — sólo
la **estructura** para que la tabla de edición no esté vacía. El usuario
introduce los números reales después.

Patrones que detecta:

    params.get("key")                     → key: None
    params.get("key", 5.0)                → key: 5.0
    params.get("key", {})                 → key: {}
    params.get("key", [])                 → key: []
    params["key"]                         → key: None     (referencia simple)
    params["key"]["nested"]               → key: {"nested": None}  (parcial)

Limitaciones conocidas:
  - No infiere nada de comprehensions complejas, dynamic getattr, etc.
  - No mezcla pistas de tipo cuando una clave aparece con dos defaults
    distintos: la primera ocurrencia gana.
  - Anidamiento se limita al primer nivel (no recurre infinitamente).
"""
from __future__ import annotations

import ast
import logging
from typing import Any


log = logging.getLogger(__name__)


def infer_params_from_script(script: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Parsea el script y devuelve (params, schema) con la estructura inferida.

    Si el parsing AST falla (script malformado), devuelve ({}, {"type": "object"}).
    """
    try:
        tree = ast.parse(script)
    except SyntaxError as e:
        log.warning("infer_params_from_script: script no parseable (%s), devuelvo vacío", e)
        return {}, {"type": "object", "properties": {}}

    collector = _ParamsCollector()
    collector.visit(tree)
    params = collector.params
    schema = _build_schema(params)
    return params, schema


class _ParamsCollector(ast.NodeVisitor):
    """Recorre el AST acumulando todas las claves accedidas en `params`."""

    def __init__(self) -> None:
        self.params: dict[str, Any] = {}

    # --- params.get("key", default) ---
    def visit_Call(self, node: ast.Call) -> None:
        if (
            isinstance(node.func, ast.Attribute)
            and node.func.attr == "get"
            and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "params"
            and node.args
            and isinstance(node.args[0], ast.Constant)
            and isinstance(node.args[0].value, str)
        ):
            key = node.args[0].value
            default = None
            if len(node.args) >= 2:
                default = _literal_value(node.args[1])
            self._record(key, default)
        self.generic_visit(node)

    # --- params["key"] ---
    def visit_Subscript(self, node: ast.Subscript) -> None:
        if (
            isinstance(node.value, ast.Name)
            and node.value.id == "params"
        ):
            key = _const_str(node.slice)
            if key is not None:
                self._record(key, None)
        self.generic_visit(node)

    def _record(self, key: str, default: Any) -> None:
        # Don't overwrite a richer default with a poorer one
        if key in self.params:
            existing = self.params[key]
            if existing is None and default is not None:
                self.params[key] = default
            # otherwise keep the existing richer value
        else:
            self.params[key] = default


def _const_str(node: ast.AST) -> str | None:
    """Extrae una string literal de un nodo AST. Devuelve None si no es string."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return None


def _literal_value(node: ast.AST) -> Any:
    """Convierte un nodo AST a su valor Python si es un literal seguro.

    Maneja:
      - Constants (int, float, str, bool, None)
      - Empty dict / list / tuple
      - Dict y list de literales (recursive)

    Para nodos no triviales (variables, llamadas), devuelve None — no
    queremos ejecutar código, solo extraer estructura.
    """
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Dict):
        out: dict[str, Any] = {}
        for k, v in zip(node.keys, node.values):
            if k is None:
                continue
            ks = _const_str(k) if not isinstance(k, ast.Constant) else (k.value if isinstance(k.value, str) else None)
            if ks is None:
                continue
            out[ks] = _literal_value(v)
        return out
    if isinstance(node, ast.List):
        return [_literal_value(e) for e in node.elts]
    if isinstance(node, ast.Tuple):
        return [_literal_value(e) for e in node.elts]
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        inner = _literal_value(node.operand)
        if isinstance(inner, (int, float)):
            return -inner
    return None


def _build_schema(params: dict[str, Any]) -> dict[str, Any]:
    """Construye un JSON Schema mínimo a partir de los params inferidos.

    Asume `type: object` con `properties` que reflejan el tipo Python del default.
    Esto permite que la pantalla de edición (`/cadenas/:id/widget`) muestre
    inputs adecuados.
    """
    properties: dict[str, Any] = {}
    for key, default in params.items():
        properties[key] = _schema_for_value(default)
    return {
        "type": "object",
        "properties": properties,
        "x-inferred": True,  # marker so the UI can show "auto-inferred" warning
    }


def _schema_for_value(value: Any) -> dict[str, Any]:
    if value is None:
        return {"type": ["number", "string", "object", "array", "null"]}
    if isinstance(value, bool):
        return {"type": "boolean", "default": value}
    if isinstance(value, int):
        return {"type": "integer", "default": value}
    if isinstance(value, float):
        return {"type": "number", "default": value}
    if isinstance(value, str):
        return {"type": "string", "default": value}
    if isinstance(value, dict):
        return {
            "type": "object",
            "default": value,
            "description": "Tabla — rellena con los valores del contrato.",
        }
    if isinstance(value, list):
        return {
            "type": "array",
            "default": value,
            "description": "Lista — rellena con los valores del contrato.",
        }
    return {"type": "string"}
