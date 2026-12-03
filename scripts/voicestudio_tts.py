#!/usr/bin/env python3
"""Hermes command TTS provider for Voice Studio (a local, open-source voice cloning app).

Hermes calls it as configured by scripts/voice_switch.py:

  tts.providers.voicestudio.command: python voicestudio_tts.py {text_path} {output_path} {voice}

It posts to Voice Studio's ElevenLabs-compatible endpoint on the loopback interface
(no key needed there) and writes MP3. Override the address with VOICESTUDIO_URL.
Standard library only.
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE = (os.environ.get("VOICESTUDIO_URL") or "http://127.0.0.1:3900").rstrip("/") + "/elevenlabs"
LIMIT = 4000  # Voice Studio accepts 4,096 characters per request


def chunks(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= LIMIT:
        return [text] if text else []
    out, cur = [], ""
    for sentence in re.split(r"(?<=[.!?])\s+", text):
        while len(sentence) > LIMIT:
            out.append(sentence[:LIMIT])
            sentence = sentence[LIMIT:]
        if len(cur) + len(sentence) + 1 > LIMIT:
            out.append(cur)
            cur = sentence
        else:
            cur = f"{cur} {sentence}".strip()
    if cur:
        out.append(cur)
    return out


def synth(text: str, voice: str) -> bytes:
    url = f"{BASE}/v1/text-to-speech/{urllib.parse.quote(voice or 'default', safe='')}?output_format=mp3_44100_128"
    req = urllib.request.Request(url, data=json.dumps({"text": text}).encode("utf-8"),
                                 headers={"content-type": "application/json", "accept": "audio/mpeg"}, method="POST")
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: voicestudio_tts.py <text_path> <output_path> [voice_id]", file=sys.stderr)
        return 2
    text = Path(sys.argv[1]).read_text(encoding="utf-8")
    voice = sys.argv[3] if len(sys.argv) > 3 else "default"
    try:
        audio = b"".join(synth(c, voice) for c in chunks(text))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        print(f"Voice Studio returned {e.code}: {detail}", file=sys.stderr)
        return 1
    except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
        print(f"Voice Studio is not reachable at {BASE} ({e}). Open the Voice Studio app and try again.", file=sys.stderr)
        return 1
    if not audio:
        print("Voice Studio returned no audio", file=sys.stderr)
        return 1
    Path(sys.argv[2]).write_bytes(audio)
    return 0


if __name__ == "__main__":
    sys.exit(main())
