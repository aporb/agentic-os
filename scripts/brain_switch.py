#!/usr/bin/env python3
"""Switch the assistant's brain across four quadrants: cloud or local, standard or uncensored.

Used by the `brain-switch` skill. Runs `hermes config set` against the profile in
HERMES_HOME (Hermes sets it for its own sessions) or --profile. Standard library only.

  python brain_switch.py status                 what is active, Ollama up?, local models
  python brain_switch.py list                   local models Ollama has pulled
  python brain_switch.py local [name]           "qwen", "gemma 4 12b"; no name = last local model used
  python brain_switch.py cloud                  back to the cloud model that was active before
  python brain_switch.py uncensored [model]     uncensored cloud API (abliteration.ai): "flash" (default), "v2", "standard"
  python brain_switch.py uncensored local       the uncensored (abliterated) local model you pulled

Quadrants: cloud/standard (Opus etc.), cloud/uncensored (abliteration.ai), local/standard
(Ollama), local/uncensored (an abliterated Ollama model; `model_pick.py pull uncensored`).
The uncensored API needs ABLIT_KEY in the Hermes profile's .env (presence is checked, never read out).

Going local saves the current cloud model, provider and base_url to
~/.hermes/agentic-os/brain.json so `cloud` can put them back exactly.
Hermes needs a 64k context for tool use; Ollama defaults far lower, so the first
switch to a model creates a `<model>-64k` variant (a config layer, no download).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

AOS = Path.home() / ".hermes" / "agentic-os"
STATE = AOS / "brain.json"
OLLAMA = (os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/")
if not OLLAMA.startswith("http"):
    OLLAMA = f"http://{OLLAMA}"
LOCAL_BASE = f"{OLLAMA}/v1"
CTX = 65536
CTX_SUFFIX = "-64k"
UNC_PROVIDER = "uncensored"
UNC_BASE = (os.environ.get("ABLIT_BASE_URL") or "https://api.abliteration.ai/v1").rstrip("/")
UNC_KEY = "ABLIT_KEY"
UNC_MODELS = {"flash": "abliterated-model-large-flash", "deepseek": "abliterated-model-large-flash",
              "v2": "abliterated-model-large-v2", "large": "abliterated-model-large-v2", "glm": "abliterated-model-large-v2",
              "standard": "abliterated-model", "small": "abliterated-model"}
UNCENSORED_TAG = re.compile(r"abliterat|uncensor", re.I)


def hermes_bin() -> str:
    found = shutil.which("hermes")
    if found:
        return found
    local = Path(os.environ.get("LOCALAPPDATA", "")) / "hermes" / "bin" / "hermes.exe"
    return str(local) if local.exists() else "hermes"


def hermes(args: list[str], profile: str | None) -> str:
    cmd = [hermes_bin()] + (["-p", profile] if profile else []) + args
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise SystemExit(f"hermes {' '.join(args)} failed: {(r.stderr or r.stdout).strip()[:300]}")
    return r.stdout.strip()


def get(key: str, profile: str | None) -> str:
    try:
        out = hermes(["config", "get", key], profile)
    except SystemExit:
        return ""
    return "" if out in ("None", "null", "") else out


def set_(key: str, value: str, profile: str | None) -> None:
    hermes(["config", "set", key, value], profile)


def unset(key: str, profile: str | None) -> None:
    try:
        hermes(["config", "unset", key], profile)
    except SystemExit:
        pass


def ollama(path: str, body: dict | None = None, timeout: float = 5) -> dict | None:
    req = urllib.request.Request(f"{OLLAMA}{path}", data=json.dumps(body).encode() if body is not None else None,
                                 headers={"content-type": "application/json"}, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace").strip()
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return None
    # /api/create streams NDJSON status lines; keep the last one.
    last = raw.splitlines()[-1] if raw else "{}"
    try:
        return json.loads(last)
    except ValueError:
        return {}


def local_models() -> list[str] | None:
    tags = ollama("/api/tags")
    if tags is None:
        return None
    return sorted(m["name"] for m in tags.get("models", []))


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower().replace("latest", ""))


def base_name(tag: str) -> str:
    name, _, size = tag.partition(":")
    if size.endswith(CTX_SUFFIX):
        size = size[: -len(CTX_SUFFIX)]
    return f"{name}:{size}" if size else name


def match(spoken: str, tags: list[str]) -> list[str]:
    bases = sorted({base_name(t) for t in tags})
    want = norm(spoken)
    exact = [b for b in bases if norm(b) == want]
    if exact:
        return exact
    return [b for b in bases if want in norm(b)]


def ensure_ctx(tag: str, tags: list[str]) -> str:
    name, _, size = tag.partition(":")
    variant = f"{name}:{(size or 'latest')}{CTX_SUFFIX}"
    if variant in tags:
        return variant
    r = ollama("/api/create", {"model": variant, "from": tag, "parameters": {"num_ctx": CTX}, "stream": False}, timeout=120)
    if r is None or r.get("error"):
        print(f"warning: could not create {variant} ({(r or {}).get('error', 'Ollama unreachable')}); using {tag} at its default context",
              file=sys.stderr)
        return tag
    return variant


def load_state() -> dict:
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(s: dict) -> None:
    AOS.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(s, indent=2), encoding="utf-8")


def is_local(base_url: str) -> bool:
    return bool(base_url) and (":11434" in base_url or base_url.rstrip("/") == LOCAL_BASE)


def quadrant(cur: dict) -> dict:
    where = "local" if is_local(cur["base_url"]) else "cloud"
    unc = cur["provider"] == UNC_PROVIDER or bool(UNCENSORED_TAG.search(cur["default"] or ""))
    return {"where": where, "filter": "uncensored" if unc else "standard"}


def is_home_cloud(cur: dict) -> bool:
    """The everyday cloud brain: the one `cloud` restores."""
    return quadrant(cur) == {"where": "cloud", "filter": "standard"}


def has_key(name: str, profile: str | None) -> bool:
    if os.environ.get(name):
        return True
    try:
        env = Path(hermes(["config", "path"], profile).splitlines()[-1].strip()).parent / ".env"
        return any(re.match(rf"^\s*{name}\s*=\s*\S", line) for line in env.read_text(encoding="utf-8").splitlines())
    except (OSError, SystemExit):
        return False


def current(profile: str | None) -> dict:
    return {"default": get("model.default", profile), "provider": get("model.provider", profile),
            "base_url": get("model.base_url", profile)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["status", "list", "local", "cloud", "uncensored"])
    ap.add_argument("name", nargs="*")
    ap.add_argument("--profile", default=None, help="Hermes profile (default: HERMES_HOME's profile)")
    a = ap.parse_args()
    p = a.profile
    state = load_state()
    cur = current(p)
    tags = local_models()

    if a.action in ("status", "list"):
        q = quadrant(cur)
        out = {"active": q["where"], "quadrant": f"{q['where']} / {q['filter']}", "model": cur["default"], "provider": cur["provider"],
               "ollama": "up" if tags is not None else "not running",
               "local_models": sorted({base_name(t) for t in tags or []}),
               "uncensored_local_models": sorted({base_name(t) for t in tags or [] if UNCENSORED_TAG.search(t)}),
               "uncensored_api_key": has_key(UNC_KEY, p),
               "cloud_saved": state.get("cloud", {}).get("default")}
        print(json.dumps(out if a.action == "status" else out["local_models"], indent=2))
        return 0

    if a.action == "uncensored" and not (a.name and a.name[0].lower() == "local"):
        word = norm(" ".join(a.name)) or "flash"
        model = next((v for k, v in UNC_MODELS.items() if k in word or norm(v) == word), None)
        if not model:
            print(f"No uncensored API model matches '{' '.join(a.name)}'. Options: flash (DeepSeek V4.1 Flash), v2 (GLM-5.3), standard.",
                  file=sys.stderr)
            return 5
        if not has_key(UNC_KEY, p):
            print(f"The uncensored API needs {UNC_KEY} in this Hermes profile's .env (create a key at https://abliteration.ai/console). "
                  "Nothing was changed.", file=sys.stderr)
            return 8
        if is_home_cloud(cur):
            state["cloud"] = cur
        set_(f"providers.{UNC_PROVIDER}.name", "abliteration.ai", p)
        set_(f"providers.{UNC_PROVIDER}.base_url", UNC_BASE, p)
        set_(f"providers.{UNC_PROVIDER}.key_env", UNC_KEY, p)
        set_("model.default", model, p)
        set_("model.provider", UNC_PROVIDER, p)
        set_("model.base_url", UNC_BASE, p)
        state.update(active="uncensored", model=model)
        save_state(state)
        print(json.dumps({"active": "cloud", "quadrant": "cloud / uncensored", "model": model, "endpoint": UNC_BASE}))
        return 0

    if a.action in ("local", "uncensored"):
        unc_only = a.action == "uncensored"
        if unc_only:
            a.name = a.name[1:]
            if tags is not None:
                tags = [t for t in tags if UNCENSORED_TAG.search(t)]
                if not tags:
                    print("No uncensored local model pulled yet. `model_pick.py` names the best one for this machine; "
                          "`model_pick.py pull uncensored` downloads it.", file=sys.stderr)
                    return 4
        if tags is None:
            print("Ollama is not running (or not installed). Start it, or install it from https://ollama.com.", file=sys.stderr)
            return 3
        if not tags:
            print("Ollama has no models yet. Pull one first, e.g. `ollama pull qwen3.5:9b`.", file=sys.stderr)
            return 4
        spoken = " ".join(a.name).strip()
        if spoken:
            hits = match(spoken, tags)
            if not hits:
                print(f"No local model matches '{spoken}'. Pulled: {', '.join(sorted({base_name(t) for t in tags}))}", file=sys.stderr)
                return 5
            if len(hits) > 1:
                print(f"'{spoken}' matches several: {', '.join(hits)}. Say which one.", file=sys.stderr)
                return 6
            pick = hits[0]
        else:
            pick = state.get("local_uncensored" if unc_only else "local_default") or sorted({base_name(t) for t in tags})[0]
            if pick not in {base_name(t) for t in tags}:
                pick = sorted({base_name(t) for t in tags})[0]
        model = ensure_ctx(pick, tags)
        if is_home_cloud(cur):
            state["cloud"] = cur
        set_("model.default", model, p)
        set_("model.provider", "custom", p)
        set_("model.base_url", LOCAL_BASE, p)
        state.update(active="local", model=model, **{"local_uncensored" if unc_only else "local_default": pick})
        save_state(state)
        q = quadrant({"base_url": LOCAL_BASE, "provider": "custom", "default": model})
        print(json.dumps({"active": "local", "quadrant": f"{q['where']} / {q['filter']}", "model": pick, "served_as": model}))
        return 0

    # cloud
    saved = state.get("cloud")
    looks_local = bool(saved and re.fullmatch(r"[\w./-]+:[\w.-]+", saved.get("default") or ""))  # Ollama tag, e.g. qwen3.5:9b
    if saved and saved.get("default") and (looks_local or not is_home_cloud({"default": saved["default"],
                                                                            "provider": saved.get("provider") or "",
                                                                            "base_url": saved.get("base_url") or ""})):
        # Something else rewrote the saved state with a local or uncensored model; restoring it would break the brain.
        print(f"The saved cloud brain looks wrong ({saved['default']}). Not restoring it; use a cloud alias instead "
              "(hermes config get model_aliases), e.g. switch your brain to opus.", file=sys.stderr)
        return 9
    if not saved or not saved.get("default"):
        if is_home_cloud(cur):
            print(json.dumps({"active": "cloud", "model": cur["default"], "note": "already on the cloud brain"}))
            return 0
        print("No saved cloud model to go back to. Use the cloud aliases instead (hermes config get model_aliases).", file=sys.stderr)
        return 7
    set_("model.default", saved["default"], p)
    set_("model.provider", saved.get("provider") or "auto", p)
    if saved.get("base_url"):
        set_("model.base_url", saved["base_url"], p)
    else:
        unset("model.base_url", p)
    state.update(active="cloud", model=saved["default"])
    save_state(state)
    print(json.dumps({"active": "cloud", "model": saved["default"], "provider": saved.get("provider")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
