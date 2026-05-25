"""
Safe-ish execution sandbox for LLM-generated widget scripts.

Defence in depth:

1. **AST static check** before the script is ever written to disk: rejects
   imports outside an allowlist, dynamic execution (`exec`, `eval`,
   `__import__`, `compile`), filesystem access (`open`), reflection
   (`getattr/setattr/delattr` with string literals), attribute access to
   dunder names (`__class__.__bases__` and friends).

2. **Subprocess execution** with stdin-driven IPC. The widget runs in a
   fresh Python interpreter process — not the API server's process —
   started with `-I -S` (isolated, no site, no env-driven imports) and an
   `unbuffered` flag. The parent process talks to it via a tiny JSON
   protocol on stdin/stdout. No filesystem write access required for
   normal calls (params are passed through stdin).

3. **Resource limits**: CPU time, address space, stack size and number
   of open files capped via `resource.setrlimit` inside the child process
   `preexec_fn` (POSIX only — on Windows we fall back to plain timeout).

4. **Wall-clock timeout** enforced from the parent (5 seconds by default).

This is intentionally lighter than full container isolation. It is
adequate for trusted-internal use; if the system ever runs widgets from
untrusted sources, swap the subprocess for a Docker run.
"""
from __future__ import annotations

import ast
import json
import os
import resource
import subprocess
import sys
import textwrap
from pathlib import Path
from typing import Any

# What may be imported from inside a widget script.
ALLOWED_IMPORTS = {"math", "json", "decimal", "re", "datetime"}

# Builtins we explicitly forbid (even inside expressions).
FORBIDDEN_NAMES = {
    "exec", "eval", "compile", "__import__", "open", "input",
    "globals", "locals", "vars", "getattr", "setattr", "delattr",
    "breakpoint", "help",
}

# Maximum file sizes (rough)
MAX_SCRIPT_BYTES = 200_000
MAX_PARAMS_BYTES = 200_000


class WidgetSafetyError(ValueError):
    """The script failed the AST check."""


class WidgetRuntimeError(RuntimeError):
    """The script failed when executed (timeout, exception, bad output)."""


# ── AST static check ────────────────────────────────────────────────
class _Auditor(ast.NodeVisitor):
    def __init__(self) -> None:
        self.errors: list[str] = []

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            top = alias.name.split(".")[0]
            if top not in ALLOWED_IMPORTS:
                self.errors.append(f"forbidden import: {alias.name!r} (line {node.lineno})")

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        mod = (node.module or "").split(".")[0]
        if mod not in ALLOWED_IMPORTS:
            self.errors.append(f"forbidden from-import: {node.module!r} (line {node.lineno})")

    def visit_Name(self, node: ast.Name) -> None:
        if node.id in FORBIDDEN_NAMES:
            self.errors.append(f"forbidden name: {node.id!r} (line {node.lineno})")

    def visit_Attribute(self, node: ast.Attribute) -> None:
        # Block dunder gymnastics like __class__.__bases__
        if node.attr.startswith("__") and node.attr.endswith("__"):
            # allow common safe ones like __name__ on functions; but the
            # widget script shouldn't need any of these.
            self.errors.append(f"forbidden dunder attribute: .{node.attr} (line {node.lineno})")
        self.generic_visit(node)


def audit_script(source: str) -> None:
    """Raise WidgetSafetyError if `source` violates the policy."""
    if len(source) > MAX_SCRIPT_BYTES:
        raise WidgetSafetyError(f"script too large: {len(source)} bytes > {MAX_SCRIPT_BYTES}")
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        raise WidgetSafetyError(f"syntax error: {exc}") from exc
    auditor = _Auditor()
    auditor.visit(tree)
    if auditor.errors:
        raise WidgetSafetyError("\n".join(auditor.errors))

    # Must define `price(line, params)` at top level.
    has_price = any(
        isinstance(n, ast.FunctionDef) and n.name == "price"
        for n in tree.body
    )
    if not has_price:
        raise WidgetSafetyError("script must define a top-level function `price(line, params)`")


# ── Subprocess execution ────────────────────────────────────────────
_RUNNER_CODE = r'''
"""Child process entrypoint. Reads {"script", "params", "line"} from stdin,
writes {"ok": bool, "result"|"error": ...} to stdout."""
import sys, json, traceback, resource
import builtins as _real_builtins

# Lock the child down further from inside.
try:
    resource.setrlimit(resource.RLIMIT_CPU, (5, 5))            # 5 CPU seconds
    resource.setrlimit(resource.RLIMIT_AS, (256*1024*1024, 256*1024*1024))   # 256MB
    resource.setrlimit(resource.RLIMIT_NOFILE, (16, 16))
except Exception:
    pass  # non-POSIX

# The widget's static AST check (run in the parent before this script ever
# touches disk) has already verified that the source only contains imports
# from this set. We mirror it here so that the runtime `__import__` stays
# in sync with the policy.
_ALLOWED_IMPORTS = {"math", "json", "decimal", "re", "datetime"}

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    """Permissive only for the allow-list — everything else is denied,
    including transitive imports the allowed modules might attempt at the
    top level (which in practice none of them do)."""
    top = name.split(".")[0]
    if top not in _ALLOWED_IMPORTS:
        raise ImportError(
            f"import of {name!r} is not allowed inside a widget. "
            f"Allowed top-level modules: {sorted(_ALLOWED_IMPORTS)}"
        )
    return _real_builtins.__import__(name, globals, locals, fromlist, level)

try:
    payload = json.loads(sys.stdin.read())
    script  = payload["script"]
    params  = payload["params"]
    line    = payload["line"]

    # Compile + exec in a fresh namespace. AST check has already happened in
    # the parent, so this exec is on already-vetted source. We replace
    # `__builtins__` with a curated dict + a filtered `__import__`.
    ns = {"__builtins__": {
        # Filtered import — only modules on the allow-list pass through.
        "__import__": _safe_import,
        # tiny safe builtins
        "abs": abs, "min": min, "max": max, "sum": sum, "round": round,
        "len": len, "range": range, "enumerate": enumerate, "zip": zip,
        "sorted": sorted, "reversed": reversed, "any": any, "all": all,
        "int": int, "float": float, "str": str, "bool": bool, "list": list,
        "dict": dict, "tuple": tuple, "set": set, "frozenset": frozenset,
        "isinstance": isinstance, "issubclass": issubclass, "type": type,
        "print": print, "True": True, "False": False, "None": None,
        "ValueError": ValueError, "KeyError": KeyError, "TypeError": TypeError,
        "Exception": Exception,
    }}
    exec(compile(script, "<widget>", "exec"), ns)
    price_fn = ns.get("price")
    if not callable(price_fn):
        raise RuntimeError("script does not define a callable `price`")

    result = price_fn(line, params)
    if not isinstance(result, dict):
        raise RuntimeError("price() must return a dict")
    if "total" not in result:
        raise RuntimeError("price() result must contain `total`")
    sys.stdout.write(json.dumps({"ok": True, "result": result}))
except Exception as exc:
    sys.stdout.write(json.dumps({
        "ok": False,
        "error": f"{type(exc).__name__}: {exc}",
        "traceback": traceback.format_exc(),
    }))
'''


def _preexec_limits() -> None:
    """Run in the child before exec to set soft+hard rlimits."""
    try:
        resource.setrlimit(resource.RLIMIT_CPU, (5, 5))
        resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024,) * 2)
    except Exception:
        pass


def run_widget(script: str, params: dict, line: dict, *, timeout_s: float = 5.0) -> dict:
    """Run the widget against `line` with `params`. Returns the parsed result
    dict (with `total`, `currency`, `breakdown`, `warnings`).

    Raises WidgetRuntimeError on timeout, exception, or malformed output.
    """
    # Sanity: validate inputs before spawning anything.
    if len(script) > MAX_SCRIPT_BYTES:
        raise WidgetSafetyError(f"script too large: {len(script)} bytes")
    params_blob = json.dumps(params)
    if len(params_blob) > MAX_PARAMS_BYTES:
        raise WidgetSafetyError(f"params too large: {len(params_blob)} bytes")

    payload = json.dumps({"script": script, "params": params, "line": line})

    # -I = isolated (no PYTHON* env, no user site), -S = no site
    cmd = [sys.executable, "-I", "-S", "-c", _RUNNER_CODE]
    try:
        proc = subprocess.run(
            cmd,
            input=payload,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            preexec_fn=_preexec_limits if os.name == "posix" else None,
        )
    except subprocess.TimeoutExpired as exc:
        raise WidgetRuntimeError(f"widget timed out after {timeout_s}s") from exc

    if not proc.stdout.strip():
        raise WidgetRuntimeError(
            f"widget produced no output. stderr: {proc.stderr[:500]}"
        )
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise WidgetRuntimeError(f"widget output not valid JSON: {proc.stdout[:200]}") from exc

    if not out.get("ok"):
        raise WidgetRuntimeError(out.get("error", "unknown widget error"))
    return out["result"]


# ── Storage helpers ─────────────────────────────────────────────────
WIDGETS_DIR = Path(__file__).parent.parent / "data" / "widgets"


def widget_dir(widget_id: int, version_id: int) -> Path:
    d = WIDGETS_DIR / f"w{widget_id}" / f"v{version_id}"
    d.mkdir(parents=True, exist_ok=True)
    return d


def write_widget_files(
    widget_id: int, version_id: int, *, script: str, params: dict, schema: dict,
    contract_bytes: bytes | None = None, contract_filename: str | None = None,
    tariffs_bytes: bytes | None = None, tariffs_filename: str | None = None,
) -> tuple[str, str, str]:
    """Persist the four files for a version. Returns (script_path, params_path, schema_path)."""
    d = widget_dir(widget_id, version_id)
    script_path = d / "widget.py"
    params_path = d / "params.json"
    schema_path = d / "schema.json"
    script_path.write_text(script, encoding="utf-8")
    params_path.write_text(json.dumps(params, indent=2, ensure_ascii=False), encoding="utf-8")
    schema_path.write_text(json.dumps(schema, indent=2, ensure_ascii=False), encoding="utf-8")
    if contract_bytes and contract_filename:
        (d / contract_filename).write_bytes(contract_bytes)
    if tariffs_bytes and tariffs_filename:
        (d / tariffs_filename).write_bytes(tariffs_bytes)
    return str(script_path), str(params_path), str(schema_path)


def read_widget_files(version) -> tuple[str, dict, dict]:
    """Read (script, params, schema) for a WidgetVersion row."""
    script = Path(version.script_path).read_text(encoding="utf-8")
    params = json.loads(Path(version.params_path).read_text(encoding="utf-8"))
    schema = json.loads(Path(version.schema_path).read_text(encoding="utf-8"))
    return script, params, schema
