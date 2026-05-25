"""
LLM-driven widget generation.

The Anthropic API is called with:
 - the AT catalog from the seed (so the model knows what concepts to map to)
 - any AT concepts already active for this chain
 - the contract PDF and the tariffs Excel as attachments
 - a worked example showing the expected JSON output shape

Returns a parsed `(script, params, schema, synthetic_tests, detected_at_codes)`
or raises if the model output is malformed or fails the AST audit.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
import textwrap
from pathlib import Path
from typing import Any

from app.widgets.sandbox import audit_script, WidgetSafetyError


log = logging.getLogger(__name__)


SYSTEM_PROMPT = """You are an expert at reading logistics carrier contracts and producing precise pricing functions.

# OUTPUT FORMAT (CRITICAL — READ CAREFULLY)

You will output **two fenced blocks in this exact order**:

1. A Python code block with the pricing function:

```python
def price(line, params):
    # ... your implementation here ...
    return {"total": ..., "currency": "EUR", "breakdown": [...], "warnings": [...]}
```

2. Immediately after, a JSON code block with everything else:

```json
{
  "params": { ...editable rate tables, surcharges, fuel %, COD fixes... },
  "schema": { ...JSON Schema for params, used to render a typed form... },
  "synthetic_tests": [
    {
      "name": "Example from contract section X.Y",
      "input_line": { "weight_kg": 2.4, "zone": "IT-Norte", "service": "Standard", "cp": "20121" },
      "expected_total": 4.30,
      "expected_breakdown": [{"code": "AT0101", "amount": 4.30}],
      "note": "Verbatim example from contract page N"
    }
  ],
  "detected_at_codes": ["AT0101", "AT0301", "AT1101"],
  "notes_for_operations": "Free text summarising what params they may need to tweak."
}
```

DO NOT include the script inside the JSON block. DO NOT escape the script as a JSON string. The script lives **only** in the python fenced block above. The JSON block must be parseable by `json.loads` directly.

NO PROSE before, between, or after the two fenced blocks. NO additional commentary.

# CONSTRAINTS ON THE PYTHON SCRIPT

- MUST define a top-level function `price(line, params)` returning a dict with keys
  `total` (float), `currency` (str), `breakdown` (list of {code, concept, amount}),
  and `warnings` (list of strings).
- MUST NOT import anything outside: math, json, decimal, re, datetime.
- MUST NOT use eval, exec, compile, open, getattr/setattr/delattr with literals,
  __class__, __bases__ or other dunder reflection.
- MUST be a pure function: no I/O, no network, no side effects.
- MUST read all rate tables, surcharges, fuel %, etc. from `params` — do NOT
  hardcode numeric tariffs in the script itself. The script is the *logic*,
  params is the *data*.

The `line` dict will contain at least: weight_kg (float), cp (postal code, str),
country (ISO, str), service (str e.g. "Standard"/"Express"), value (float, declared
value), payment_type (str: "prepaid"/"cod_cash"/"cod_card"), order_type (str). Your
script must tolerate missing optional fields with reasonable defaults.

# AT CODE CATALOG (use ONLY these codes in breakdown entries)

{at_catalog}

The chain you are pricing for has these AT subconcepts already marked as active:
{active_at_codes}

# DETECTING AT CODES (`detected_at_codes` field)

The `detected_at_codes` list must enumerate **every AT subconcept** that the script can emit in its `breakdown` under any input. This is what the user will review at upload time to confirm the agreement's scope.

Be thorough but precise:

- INCLUDE every code that appears explicitly in the script's breakdown logic (literal `"code": "AT0101"` strings, conditional branches that emit lines, etc).
- INCLUDE codes that the script always emits unconditionally (base tariff, fuel surcharge if always applied).
- INCLUDE codes only emitted conditionally (e.g. COD fee only if `payment_type` is cod) — they are still part of the scope.
- DO NOT include codes the script never emits, even if mentioned in the contract as theoretically possible but not implemented.
- If the contract describes a concept but you intentionally omitted it from the script (e.g. because the contract is ambiguous and no example clarifies it), DO NOT list it. Mention the omission in `notes_for_operations`.

Order the list logically: base tariff first, then surcharges, then conditional services (COD, returns, insurance), then special cases.

# SYNTHETIC TESTS

Extract any worked examples found in the contract (e.g. "Example: a 2kg parcel
to Milan costs €X") into `synthetic_tests`. If none are present, return an empty
list — do NOT fabricate tests.
"""


def _build_at_catalog_snippet(at_subconcepts: list[dict]) -> str:
    """Compact catalog the LLM can fit in its prompt."""
    lines = []
    for sc in at_subconcepts:
        lines.append(f"  {sc['code']}: {sc['description']}")
    return "\n".join(lines)


def generate_widget(
    *,
    chain_id: str,
    currency: str,
    active_at_codes: list[str],
    at_subconcepts: list[dict],
    contract_bytes: bytes | None = None,
    contract_filename: str | None = None,
    tariffs_bytes: bytes | None = None,
    tariffs_filename: str | None = None,
    extra_hints: str | None = None,
) -> dict:
    """Call Claude API. Returns parsed dict {script, params, schema, ...}.

    Raises RuntimeError if ANTHROPIC_API_KEY not set or if the API call
    or parsing fails.
    """
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise RuntimeError(
            "ANTHROPIC_API_KEY not set. Set it in your environment "
            "(export ANTHROPIC_API_KEY=sk-ant-...) and restart the backend."
        )

    # Lazy import so the module loads even without anthropic installed in some envs.
    try:
        import anthropic
    except ImportError as exc:
        raise RuntimeError("anthropic SDK not installed; pip install anthropic") from exc

    client = anthropic.Anthropic(api_key=api_key)

    # Build the system prompt without using str.format(): the prompt contains
    # JSON example blocks with `{` and `}` that .format() would interpret as
    # placeholders (and raise KeyError on the first one). Simple textual
    # substitution on two well-known markers is enough and immune to JSON braces.
    system = (
        SYSTEM_PROMPT
        .replace("{at_catalog}", _build_at_catalog_snippet(at_subconcepts))
        .replace(
            "{active_at_codes}",
            ", ".join(active_at_codes) or "(none yet — pick from catalog)",
        )
    )

    # Build user message with attachments. Anthropic supports PDF natively in
    # the messages API; for Excel we send as document with mime hint.
    content_blocks: list[dict] = []
    if contract_bytes and contract_filename:
        content_blocks.append({
            "type": "document",
            "source": {
                "type": "base64",
                "media_type": "application/pdf",
                "data": base64.b64encode(contract_bytes).decode("ascii"),
            },
            "title": contract_filename,
        })
    if tariffs_bytes and tariffs_filename:
        content_blocks.append({
            "type": "document",
            "source": {
                "type": "base64",
                "media_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "data": base64.b64encode(tariffs_bytes).decode("ascii"),
            },
            "title": tariffs_filename,
        })

    text_prompt = textwrap.dedent(f"""
        Generate the widget for chain `{chain_id}` (currency {currency}).
        Read the attached contract and tariffs and produce the JSON described
        in the system prompt. {extra_hints or ""}
    """).strip()
    content_blocks.append({"type": "text", "text": text_prompt})

    response = client.messages.create(
        model="claude-sonnet-4-20250514",
        max_tokens=16000,
        system=system,
        messages=[{"role": "user", "content": content_blocks}],
    )

    # Detect truncated responses early — if stop_reason is "max_tokens"
    # the JSON sidecar is almost certainly missing/incomplete and parsing
    # will fail. Surface a clearer error so the user knows the cause.
    if getattr(response, "stop_reason", None) == "max_tokens":
        log.warning(
            "LLM response was truncated (hit max_tokens=%d). The script may "
            "be valid but params/schema/AT codes are likely missing. Consider "
            "shortening the contract or increasing max_tokens.",
            16000,
        )

    text = "".join(b.text for b in response.content if getattr(b, "type", None) == "text")
    parsed = _extract_json(text)

    # Validate shape
    for key in ("script", "params", "schema"):
        if key not in parsed:
            raise RuntimeError(f"LLM output missing key {key!r}. Raw: {text[:500]}")

    # Audit script before returning.
    audit_script(parsed["script"])

    # Normalise optional keys
    parsed.setdefault("synthetic_tests", [])
    parsed.setdefault("detected_at_codes", [])
    parsed.setdefault("notes_for_operations", "")
    parsed["_llm_model"] = response.model
    parsed["_llm_usage"] = {
        "input_tokens": response.usage.input_tokens,
        "output_tokens": response.usage.output_tokens,
    }
    return parsed


def _extract_json(text: str) -> dict:
    """Four-level extraction of the LLM output.

    Level 1 (new format, since the bugfix): the output has two fenced blocks
    in order — a ```python block with the script and a ```json block with the
    rest. We extract both and merge into the expected dict shape.

    Level 2 (legacy format, pre-fix): everything is one JSON object with
    `script` as a string field. We parse it directly with json.loads.

    Level 3 (broken JSON): the LLM returned the legacy shape but with
    unescaped newlines inside the `script` string, which is invalid JSON.
    We attempt a targeted repair using json.dumps for proper escaping.

    Level 4 (python rescue): the LLM produced a python fence but no
    parseable JSON sidecar. We rescue just the script and leave the user
    to fill params/schema manually. Logged as a warning.

    If all four levels fail, raise with the raw text so the user can debug.
    """
    text = text.strip()
    log.info(
        "LLM generator output: %d chars, starts with %r",
        len(text), text[:80].replace("\n", "\\n"),
    )

    # ── Level 1: new format (python fence + json fence) ────────────
    parsed = _try_parse_dual_blocks(text)
    if parsed is not None:
        return parsed

    # ── Level 2: legacy single-JSON ────────────────────────────────
    # Strip any wrapping ```...``` if the LLM put the whole thing in a fence
    cleaned = text
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z]*\s*", "", cleaned)
        cleaned = re.sub(r"\s*```\s*$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        blob = cleaned[start : end + 1]
        try:
            parsed = json.loads(blob)
            # Only accept if it has the script key — otherwise this is some
            # inner JSON-like blob (e.g. the {} inside the python return),
            # not the full LLM output. Fall through to level 4.
            if isinstance(parsed, dict) and "script" in parsed:
                return parsed
        except json.JSONDecodeError:
            # ── Level 3: try to repair the script field ────────────
            repaired = _repair_script_field(blob)
            if repaired is not None:
                try:
                    parsed = json.loads(repaired)
                    if isinstance(parsed, dict) and "script" in parsed:
                        return parsed
                except json.JSONDecodeError:
                    pass

    # ── Level 4: rescue mode — extract python fence alone, no JSON ──
    # Si el LLM puso bien el bloque python pero ningún JSON parseable, al
    # menos rescatamos el script + inferimos la estructura de `params`
    # leyendo las llamadas params.get(...) y params['...'] del propio script.
    # Los valores serán los defaults del código (probablemente 0, dict vacío,
    # etc.) — el usuario tendrá que rellenar los números reales del contrato,
    # pero la tabla ya no se verá vacía.
    py_only = re.search(
        r"```(?:python|py)\s+(.*?)```", text, re.DOTALL | re.IGNORECASE
    )
    if py_only:
        script = py_only.group(1).strip()
        from app.widgets.params_inference import infer_params_from_script
        inferred_params, inferred_schema = infer_params_from_script(script)
        log.warning(
            "LLM output rescued in level-4 mode: python fence found, JSON sidecar "
            "missing/unparseable. Inferred %d param key(s) from the script AST: %s",
            len(inferred_params), list(inferred_params.keys()),
        )
        return {
            "script": script,
            "params": inferred_params,
            "schema": inferred_schema,
            "detected_at_codes": [],
            "synthetic_tests": [],
            "notes_for_operations": (
                "⚠ El LLM devolvió el script pero no metadatos parseables. "
                "Los valores en `params` son los defaults inferidos del código — "
                "rellena con las tarifas reales del contrato. Revisa también los "
                "AT codes manualmente desde el detalle del acuerdo."
            ),
            "_rescued": True,
        }

    raise RuntimeError(
        f"LLM output not parseable. Tried 4 levels: dual-block (python+json fences), "
        f"legacy single-JSON, repaired-JSON, and python-only rescue. "
        f"None matched. Raw output (first 1200 chars):\n\n{text[:1200]}"
    )


def _try_parse_dual_blocks(text: str) -> dict | None:
    """Extract a python fence and a json fence from the LLM output and merge
    them into the expected dict shape. Returns None if either block is
    missing (so the caller can fall through to legacy parsing).

    The python fence's content becomes the `script` field. The json fence's
    content provides `params`, `schema`, `synthetic_tests`, `detected_at_codes`,
    `notes_for_operations` (whatever the LLM included).

    Regex tolerance: the fence opener may be `\\`\\`\\`python` followed by
    a newline OR a single space OR nothing (some logs/copies collapse
    whitespace). We accept `\\s+` (any whitespace) after the language tag.
    """
    # `\s+?` non-greedy + `re.DOTALL` so the content can span newlines.
    # Closing fence: `\n```` or `\r\n```` at start of line.
    py_match = re.search(
        r"```(?:python|py)\s+(.*?)```", text, re.DOTALL | re.IGNORECASE
    )
    js_match = re.search(
        r"```(?:json|jsonc)\s+(.*?)```", text, re.DOTALL | re.IGNORECASE
    )
    if not py_match or not js_match:
        log.debug("dual-block parse failed: py=%s js=%s",
                  bool(py_match), bool(js_match))
        return None
    script = py_match.group(1).strip()
    json_blob = js_match.group(1).strip()
    try:
        extras = json.loads(json_blob)
    except json.JSONDecodeError as e:
        log.debug("dual-block json sidecar invalid (%s), trying repair", e)
        repaired = _repair_script_field(json_blob)
        if repaired is None:
            return None
        try:
            extras = json.loads(repaired)
        except json.JSONDecodeError:
            return None
    if not isinstance(extras, dict):
        return None
    extras["script"] = script
    return extras
    try:
        extras = json.loads(json_blob)
    except json.JSONDecodeError:
        # JSON sidecar malformed — try repair on its own
        repaired = _repair_script_field(json_blob)
        if repaired is None:
            return None
        try:
            extras = json.loads(repaired)
        except json.JSONDecodeError:
            return None
    if not isinstance(extras, dict):
        return None
    extras["script"] = script
    return extras


def _repair_script_field(blob: str) -> str | None:
    """Attempt to fix invalid JSON where the `script` string contains
    unescaped newlines (LLMs sometimes do this when generating Python code).

    Strategy: locate the opening `"script": "`, then walk to the matching
    closing quote (skipping over already-escaped quotes), and escape any
    raw newlines, carriage returns, tabs inside that range. Other strings
    in the JSON are left alone.

    Returns the repaired JSON text, or None if the script field isn't
    recognisable.
    """
    # Match `"script"` key with flexible whitespace
    key_match = re.search(r'"script"\s*:\s*"', blob)
    if not key_match:
        return None
    value_start = key_match.end()
    # Walk forward looking for the closing unescaped quote
    i = value_start
    while i < len(blob):
        ch = blob[i]
        if ch == "\\" and i + 1 < len(blob):
            # Skip escape pair (handles \", \\, \n already-escaped, etc.)
            i += 2
            continue
        if ch == '"':
            break
        i += 1
    if i >= len(blob):
        return None  # unterminated string, can't repair safely
    value_end = i
    raw_value = blob[value_start:value_end]
    # Use json.dumps to properly escape: this handles backslashes, quotes,
    # newlines, tabs, control chars, unicode — everything JSON requires.
    # We strip the outer quotes that json.dumps adds since we're inserting
    # back between the original `"..."` markers.
    escaped = json.dumps(raw_value)
    # escaped looks like: "def price...\n    import math\n..."
    # Strip the surrounding quotes that json.dumps adds:
    if escaped.startswith('"') and escaped.endswith('"'):
        escaped = escaped[1:-1]
    return blob[:value_start] + escaped + blob[value_end:]
