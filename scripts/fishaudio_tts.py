#!/usr/bin/env python3
"""Hermes command-TTS adapter for Fish Audio (https://fish.audio). Standard library only.

  python fishaudio_tts.py <text_path> <output_path> <voice_id>

Wired up by voice_switch.py as tts.providers.fishaudio. <voice_id> is a Fish Audio
model id (the `_id` of a library voice or your own clone). The key comes from
FISH_API_KEY in the environment, else from the Hermes profile's .env (HERMES_HOME).
Emotion tags work in the text, e.g. "[excited] We closed the deal." (S2 models).
FISH_MODEL overrides the speech model (default s2.1-pro).
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = (os.environ.get("FISH_API_URL") or "https://api.fish.audio").rstrip("/")
MODEL = os.environ.get("FISH_MODEL") or "s2.1-pro"
CHUNK = 1500


def api_key() -> str:
    key = os.environ.get("FISH_API_KEY", "").strip()
    if key:
        return key
    home = os.environ.get("HERMES_HOME")
    if home:
        try:
            for line in (Path(home) / ".env").read_text(encoding="utf-8").splitlines():
                m = re.match(r"^\s*FISH_API_KEY\s*=\s*(.+?)\s*$", line)
                if m:
                    return m.group(1).strip().strip('"').strip("'")
        except OSError:
            pass
    return ""


def chunks(text: str) -> list[str]:
    out, cur = [], ""
    for part in re.split(r"(?<=[.!?])\s+", text.strip()):
        while len(part) > CHUNK:
            out.append(part[:CHUNK])
            part = part[CHUNK:]
        if len(cur) + len(part) + 1 > CHUNK and cur:
            out.append(cur)
            cur = part
        else:
            cur = f"{cur} {part}".strip()
    if cur:
        out.append(cur)
    return out


def tts(text: str, voice: str, key: str) -> bytes:
    body = {"text": text, "reference_id": voice, "format": "mp3", "mp3_bitrate": 128, "latency": "normal"}
    req = urllib.request.Request(f"{API}/v1/tts", data=json.dumps(body).encode("utf-8"), method="POST",
                                 headers={"authorization": f"Bearer {key}", "content-type": "application/json", "model": MODEL})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        try:
            j = json.loads(detail)
            detail = j.get("message") or j.get("reason") or detail
        except ValueError:
            pass
        hint = {401: "the key was rejected", 402: "the Fish Audio account is out of credit"}.get(e.code, "")
        raise SystemExit(f"Fish Audio returned {e.code}{' (' + hint + ')' if hint else ''}: {detail}")
    except (urllib.error.URLError, TimeoutError) as e:
        raise SystemExit(f"Can't reach Fish Audio: {e}")


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    text_path, out_path, voice = sys.argv[1:]
    key = api_key()
    if not key:
        print("FISH_API_KEY isn't set for this Hermes profile.", file=sys.stderr)
        return 4
    text = Path(text_path).read_text(encoding="utf-8")
    if not text.strip():
        print("nothing to say", file=sys.stderr)
        return 2
    Path(out_path).write_bytes(b"".join(tts(c, voice, key) for c in chunks(text)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
