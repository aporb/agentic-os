#!/usr/bin/env python3
"""Reuse the tool connections you already set up in other AI apps, instead of wiring them twice.

Used by the `connect-tools` skill. Finds MCP servers configured in Claude Code, Claude Desktop,
Codex and Cursor, shows which ones the assistant (Hermes) doesn't have yet, and copies them over.
Standard library only (Python 3.11+ for Codex's TOML).

  python connections.py scan [--json]              every MCP server found, and whether Hermes has it
  python connections.py import <name> [--from claude-desktop|claude-code|codex|cursor] [--profile P]
  python connections.py import all [--profile P]   everything Hermes doesn't have yet

Secret values (env vars, headers) are copied file to file and never printed. After an import,
`hermes mcp test <name>` checks it; OAuth servers need `hermes mcp login <name>` once.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HOME = Path.home()


def hermes_bin() -> str:
    found = shutil.which("hermes")
    if found:
        return found
    local = Path(os.environ.get("LOCALAPPDATA", "")) / "hermes" / "bin" / "hermes.exe"
    return str(local) if local.exists() else "hermes"


def hermes(args: list[str], profile: str | None, check: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run([hermes_bin()] + (["-p", profile] if profile else []) + args, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        raise SystemExit(f"hermes {args[0]} {args[1] if len(args) > 1 else ''} failed: {(r.stderr or r.stdout).strip()[:300]}")
    return r


def read_json(p: Path) -> dict:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def from_claude_desktop() -> dict:
    paths = [Path(os.environ.get("APPDATA", "")) / "Claude" / "claude_desktop_config.json",
             HOME / "Library" / "Application Support" / "Claude" / "claude_desktop_config.json",
             HOME / ".config" / "Claude" / "claude_desktop_config.json"]
    paths += [Path(p) for p in glob.glob(os.path.join(os.environ.get("LOCALAPPDATA", ""), "Packages", "Claude_*", "LocalCache",
                                                      "Roaming", "Claude", "claude_desktop_config.json"))]
    out = {}
    for p in paths:
        out.update(read_json(p).get("mcpServers") or {})
    return out


def from_claude_code() -> dict:
    d = read_json(HOME / ".claude.json")
    out = dict(d.get("mcpServers") or {})
    for proj in (d.get("projects") or {}).values():
        for k, v in (proj.get("mcpServers") or {}).items():
            out.setdefault(k, v)
    return out


def from_codex() -> dict:
    try:
        import tomllib
        d = tomllib.loads((HOME / ".codex" / "config.toml").read_text(encoding="utf-8"))
    except (ImportError, OSError, ValueError):
        return {}
    out = {}
    for k, v in (d.get("mcp_servers") or {}).items():
        e = {kk: v[kk] for kk in ("command", "args", "env", "url") if kk in v}
        if v.get("http_headers"):
            e["headers"] = v["http_headers"]
        if v.get("env_vars"):  # names Codex forwards from its own environment
            e.setdefault("env", {}).update({n: os.environ[n] for n in v["env_vars"] if n in os.environ})
        out[k] = e
    return out


def from_cursor() -> dict:
    return read_json(HOME / ".cursor" / "mcp.json").get("mcpServers") or {}


SOURCES = {"claude-desktop": from_claude_desktop, "claude-code": from_claude_code, "codex": from_codex, "cursor": from_cursor}


def hermes_servers(profile: str | None) -> set[str]:
    out = hermes(["mcp", "list"], profile, check=False).stdout
    return {m.group(1) for m in re.finditer(r"^\s{2}([A-Za-z0-9_.-]+)\s{2,}\S", out, re.M) if m.group(1) not in ("Name",)}


def to_hermes(cfg: dict) -> dict:
    """Claude/Codex/Cursor entry → Hermes mcp_servers entry (same field names)."""
    if cfg.get("url"):
        e = {"url": cfg["url"]}
        if cfg.get("headers"):
            e["headers"] = cfg["headers"]
        if cfg.get("type") == "sse" or cfg.get("transport") == "sse":
            e["transport"] = "sse"
        return e
    e = {"command": cfg.get("command"), "args": list(cfg.get("args") or [])}
    if cfg.get("env"):
        e["env"] = {k: str(v) for k, v in cfg["env"].items()}
    return e


def scan(profile: str | None) -> list[dict]:
    have = hermes_servers(profile)
    rows, seen = [], set()
    for src, fn in SOURCES.items():
        for name, cfg in fn().items():
            if not isinstance(cfg, dict) or (not cfg.get("command") and not cfg.get("url")):
                continue
            rows.append({"name": name, "from": src, "transport": "http" if cfg.get("url") else "stdio",
                         "has_secrets": bool(cfg.get("env") or cfg.get("headers")), "in_hermes": name in have,
                         "duplicate": name in seen})
            seen.add(name)
    for name in sorted(have - seen):
        rows.append({"name": name, "from": "hermes", "transport": "", "has_secrets": False, "in_hermes": True, "duplicate": False})
    return rows


def do_import(name: str, src: str | None, profile: str | None) -> dict:
    found = [(s, fn().get(name)) for s, fn in SOURCES.items() if (not src or s == src)]
    found = [(s, c) for s, c in found if isinstance(c, dict)]
    if not found:
        raise SystemExit(f"No MCP server named '{name}' in {src or 'Claude Desktop, Claude Code, Codex or Cursor'}.")
    s, cfg = found[0]
    entry = to_hermes(cfg)
    if not entry.get("url") and not entry.get("command"):
        raise SystemExit(f"'{name}' in {s} has neither a command nor a URL.")
    hermes(["config", "set", f"mcp_servers.{name}", json.dumps(entry)], profile)
    t = hermes(["mcp", "test", name], profile, check=False)
    ok = t.returncode == 0 and not re.search(r"fail|error|✗", t.stdout + t.stderr, re.I)
    return {"imported": name, "from": s, "transport": "http" if entry.get("url") else "stdio", "test": "ok" if ok else
            "failed: " + (t.stdout + t.stderr).strip().splitlines()[-1][:200] if (t.stdout + t.stderr).strip() else "failed"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["scan", "import"])
    ap.add_argument("name", nargs="?")
    ap.add_argument("--from", dest="src", choices=list(SOURCES))
    ap.add_argument("--profile")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.action == "scan":
        rows = scan(a.profile)
        if a.json:
            print(json.dumps(rows, indent=2))
        else:
            if not rows:
                print("No MCP servers found in Claude Desktop, Claude Code, Codex, Cursor or Hermes.")
            for r in rows:
                state = "in Hermes" if r["in_hermes"] else "can import"
                print(f"{r['name']:24} {r['from']:15} {r['transport']:6} {state}")
        return 0
    if not a.name:
        print("Say which server to import, or 'all'.", file=sys.stderr)
        return 2
    if a.name == "all":
        todo = [r for r in scan(a.profile) if not r["in_hermes"] and not r["duplicate"] and (not a.src or r["from"] == a.src)]
        print(json.dumps([do_import(r["name"], r["from"], a.profile) for r in todo] or {"note": "nothing new to import"}, indent=2))
        return 0
    print(json.dumps(do_import(a.name, a.src, a.profile)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
