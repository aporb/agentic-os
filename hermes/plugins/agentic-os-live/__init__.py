"""Live turn mirror for the Agentic OS Brain HUD.

Hermes stays the only place you talk to the assistant (voice, CLI, Telegram).
This plugin just records what is happening in the current turn into
~/.hermes/agentic-os/live.json, which the Console polls read-only:

  state   listening | thinking | working | speaking | idle
  heard   what the user said (truncated)
  said    the assistant's reply (truncated)
  tool    tool currently running
  focus   Brain node to fly to: a vault note path relative to the vault root,
          "skill:<name>", or "mcp:<server>"
  model   active model (the HUD reskins per model family)

Every hook is best-effort and never raises; a broken mirror must never break a turn.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional

_AOS = Path.home() / ".hermes" / "agentic-os"
_LIVE = _AOS / "live.json"
_lock = threading.Lock()
_state: Dict[str, Any] = {}
_vault: Optional[str] = None
_MAX = 600


def _vault_root() -> Optional[str]:
    """Vault path from the Console config, normalised to a lowercase forward-slash prefix."""
    global _vault
    if _vault is None:
        try:
            p = json.loads((_AOS / "config.json").read_text(encoding="utf-8")).get("vault_path") or ""
        except (OSError, ValueError):
            p = ""
        m = re.match(r"^/([a-zA-Z])(/.*)?$", p)
        if os.name == "nt" and m:
            p = f"{m.group(1)}:{m.group(2) or ''}"
        _vault = os.path.expanduser(p).replace("\\", "/").rstrip("/").lower() if p else ""
    return _vault or None


def _clip(s: Any) -> str:
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= _MAX else s[: _MAX - 1] + "…"


def _write(**changes: Any) -> None:
    try:
        with _lock:
            _state.update(changes)
            _state["at"] = int(time.time() * 1000)
            _AOS.mkdir(parents=True, exist_ok=True)
            tmp = _LIVE.with_suffix(".tmp")
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(json.dumps(_state, ensure_ascii=False))
            os.chmod(tmp, 0o600)
            os.replace(tmp, _LIVE)
    except Exception:  # noqa: BLE001 - never break the agent
        pass


_PATH_RE = re.compile(r"[A-Za-z]:[\\/][^\"'\n<>|*?]+?\.md|/[^\"'\s<>|*?]+?\.md|~[\\/][^\"'\n<>|*?]+?\.md")


def _vault_rel(text: str) -> Optional[str]:
    """First markdown path inside the vault mentioned in `text`, relative to the vault root."""
    root = _vault_root()
    if not root:
        return None
    for m in _PATH_RE.finditer(text):
        p = os.path.expanduser(m.group(0)).replace("\\", "/")
        mm = re.match(r"^/([a-zA-Z])/(.*)$", p)
        if os.name == "nt" and mm:
            p = f"{mm.group(1)}:/{mm.group(2)}"
        if p.lower().startswith(root + "/"):
            return p[len(root) + 1:]
    return None


def _focus_from_reply(text: str) -> Optional[str]:
    m = re.search(r"[?&]focus=([^\s)\]>\"']+)", text)
    if m:
        from urllib.parse import unquote
        return unquote(m.group(1))
    return _vault_rel(text)


def _on_pre_transcription(**_: Any) -> None:
    _write(state="listening", tool=None)


def _on_pre_llm_call(user_message: Any = "", model: str = "", platform: str = "", **_: Any) -> None:
    _write(state="thinking", heard=_clip(user_message), said="", tool=None, focus=None,
           model=model or _state.get("model"), platform=platform or "", turn_started=int(time.time() * 1000))


def _on_pre_tool_call(tool_name: str = "", args: Optional[Dict[str, Any]] = None, **_: Any) -> None:
    change: Dict[str, Any] = {"state": "working", "tool": tool_name}
    try:
        blob = json.dumps(args or {}, ensure_ascii=False)
    except (TypeError, ValueError):
        blob = str(args)
    rel = _vault_rel(blob.replace("\\\\", "/"))
    if rel:
        change["focus"] = rel
    elif tool_name in ("skill_view", "skill_run", "skill") and isinstance(args, dict) and args.get("name"):
        change["focus"] = f"skill:{args['name']}"
    elif tool_name.startswith("mcp_"):
        change["focus"] = f"mcp:{tool_name[4:].split('_', 1)[0]}"
    _write(**change)


def _on_post_llm_call(assistant_response: Any = "", model: str = "", **_: Any) -> None:
    said = str(assistant_response or "")
    words = len(said.split())
    change: Dict[str, Any] = {
        "state": "speaking", "said": _clip(said), "tool": None, "model": model or _state.get("model"),
        # The HUD drops back to idle after the estimated read-out time (~150 wpm).
        "speak_until": int(time.time() * 1000) + int(min(90, 1.5 + words / 2.5) * 1000),
    }
    f = _focus_from_reply(said)
    if f:
        change["focus"] = f
    _write(**change)


def _on_stopped(**_: Any) -> None:
    _write(state="idle", tool=None)


def register(ctx) -> None:
    ctx.register_hook("pre_transcription", _on_pre_transcription)
    ctx.register_hook("pre_llm_call", _on_pre_llm_call)
    ctx.register_hook("pre_tool_call", _on_pre_tool_call)
    ctx.register_hook("post_llm_call", _on_post_llm_call)
    ctx.register_hook("agent_loop_stopped", _on_stopped)
