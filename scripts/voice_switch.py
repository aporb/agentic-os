#!/usr/bin/env python3
"""Switch the assistant's speaking voice between engines and cloned voices.

Used by the `voice-switch` skill. Runs `hermes config set` against the profile in
HERMES_HOME (Hermes sets it for its own sessions) or --profile. Standard library only.

  python voice_switch.py status          active engine and voice, what each engine has
  python voice_switch.py list            every voice you can switch to, by name
  python voice_switch.py set <name>      a voice by name: "amy", "my clone", a Voice Studio clone
  python voice_switch.py local           last local voice used (Voice Studio clone, else Piper)
  python voice_switch.py cloud           back to the cloud voice (ElevenLabs) that was active before
  python voice_switch.py search <words>  search the Fish Audio voice library ("jarvis", "deep british narrator")

Engines:
  piper        local, free; voices downloaded under <profile>/cache/piper-voices
  voicestudio  local, free voice cloning (https://github.com/debpalash/VoiceStudio, app must be open)
  elevenlabs   cloud, paid; needs ELEVENLABS_API_KEY in the Hermes profile
  fishaudio    cloud, paid per character, large public voice library; needs FISH_API_KEY in the Hermes profile.
               `set <name>` falls back to the library when no saved voice matches; voices used once are saved.

State for "switch back" and the Console lives in ~/.hermes/agentic-os/voice.json.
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
import urllib.parse
import urllib.request
from pathlib import Path

AOS = Path.home() / ".hermes" / "agentic-os"
STATE = AOS / "voice.json"
VS = (os.environ.get("VOICESTUDIO_URL") or "http://127.0.0.1:3900").rstrip("/") + "/elevenlabs"
HERE = Path(__file__).resolve().parent
LOCAL_ENGINES = ("piper", "voicestudio")
FILLER = {"the", "a", "an", "my", "voice", "like", "sound", "of", "to", "please"}
FISH = (os.environ.get("FISH_API_URL") or "https://api.fish.audio").rstrip("/")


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
    return "" if out in ("None", "null") else out


def set_(key: str, value: str, profile: str | None) -> None:
    # Hermes reads tts.providers.<name> but its config validator doesn't list those keys.
    hermes(["config", "set", key, value] + (["--force"] if key.startswith("tts.providers.") else []), profile)


def profile_home(profile: str | None) -> Path:
    return Path(hermes(["config", "path"], profile).splitlines()[-1].strip()).parent


def has_env_key(home: Path, name: str) -> bool:
    if os.environ.get(name):
        return True
    try:
        return any(re.match(rf"^\s*{name}\s*=\s*\S", line) for line in (home / ".env").read_text(encoding="utf-8").splitlines())
    except OSError:
        return False


def piper_voices(home: Path) -> list[dict]:
    d = home / "cache" / "piper-voices"
    if not d.is_dir():
        return []
    out = []
    for f in sorted(d.glob("*.onnx")):
        vid = f.stem  # en_US-amy-medium
        parts = vid.split("-")
        out.append({"engine": "piper", "id": vid, "name": parts[1] if len(parts) > 1 else vid, "local": True})
    return out


def voicestudio_voices() -> list[dict] | None:
    try:
        with urllib.request.urlopen(f"{VS}/v1/voices", timeout=4) as r:
            data = json.loads(r.read().decode("utf-8", "replace"))
    except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError):
        return None
    out = []
    for v in data.get("voices", data if isinstance(data, list) else []):
        vid = v.get("voice_id") or v.get("id")
        if vid:
            out.append({"engine": "voicestudio", "id": vid, "name": v.get("name") or vid, "local": True})
    return out


def fish_key(home: Path) -> str:
    if os.environ.get("FISH_API_KEY"):
        return os.environ["FISH_API_KEY"].strip()
    try:
        for line in (home / ".env").read_text(encoding="utf-8").splitlines():
            m = re.match(r"^\s*FISH_API_KEY\s*=\s*(.+?)\s*$", line)
            if m:
                return m.group(1).strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


def fish_search(query: str, key: str, size: int = 10) -> list[dict] | None:
    url = f"{FISH}/model?" + urllib.parse.urlencode({"title": query, "page_size": size, "sort_by": "score"})
    req = urllib.request.Request(url, headers={"authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            data = json.loads(r.read().decode("utf-8", "replace"))
    except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as e:
        print(f"Fish Audio search failed: {e}", file=sys.stderr)
        return None
    return [{"engine": "fishaudio", "id": i["_id"], "name": i.get("title") or i["_id"], "local": False,
             "likes": i.get("like_count", 0), "uses": i.get("task_count", 0), "languages": i.get("languages", [])}
            for i in data.get("items", []) if i.get("_id") and i.get("state", "trained") == "trained"]


def load_state() -> dict:
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(s: dict) -> None:
    AOS.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(s, indent=2), encoding="utf-8")


def current(profile: str | None) -> dict:
    eng = get("tts.provider", profile) or "edge"
    if eng == "piper":
        vid = get("tts.piper.voice", profile)
    elif eng == "elevenlabs":
        vid = get("tts.elevenlabs.voice_id", profile)
    elif eng in ("voicestudio", "fishaudio"):
        vid = get(f"tts.providers.{eng}.voice", profile)
    else:
        vid = get(f"tts.{eng}.voice", profile)
    return {"engine": eng, "id": vid, "local": eng in LOCAL_ENGINES}


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def apply(v: dict, profile: str | None) -> None:
    if v["engine"] == "piper":
        set_("tts.piper.voice", v["id"], profile)
    elif v["engine"] in ("voicestudio", "fishaudio"):
        e = v["engine"]
        py = Path(sys.executable).as_posix()
        script = (HERE / f"{e}_tts.py").as_posix()
        set_(f"tts.providers.{e}.type", "command", profile)
        set_(f"tts.providers.{e}.command", f'"{py}" "{script}" {{text_path}} {{output_path}} {{voice}}', profile)
        set_(f"tts.providers.{e}.voice", v["id"], profile)
        set_(f"tts.providers.{e}.format", "mp3", profile)
        set_(f"tts.providers.{e}.timeout", "300" if e == "voicestudio" else "120", profile)
        set_(f"tts.providers.{e}.voice_compatible", "true", profile)
    elif v["engine"] == "elevenlabs" and v.get("id"):
        set_("tts.elevenlabs.voice_id", v["id"], profile)
    set_("tts.provider", v["engine"], profile)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["status", "list", "set", "local", "cloud", "search"])
    ap.add_argument("name", nargs="*")
    ap.add_argument("--profile", default=None)
    a = ap.parse_args()
    p = a.profile
    home = profile_home(p)
    state = load_state()
    cur = current(p)
    vs = voicestudio_voices()
    pipers = piper_voices(home)
    eleven_ready = has_env_key(home, "ELEVENLABS_API_KEY")
    cloud = state.get("cloud") or ({"engine": "elevenlabs", "id": get("tts.elevenlabs.voice_id", p), "name": "ElevenLabs", "local": False}
                                   if eleven_ready else None)
    fkey = fish_key(home)
    fish_saved = [dict(v, engine="fishaudio", local=False) for v in state.get("fish_voices", [])] if fkey else []
    voices = (vs or []) + pipers + fish_saved + ([cloud] if cloud else [])

    if a.action == "search":
        if not fkey:
            print("FISH_API_KEY isn't set for this Hermes profile, so the Fish Audio library isn't available.", file=sys.stderr)
            return 4
        found = fish_search(" ".join(a.name), fkey)
        if found is None:
            return 3
        print(json.dumps([{k: v[k] for k in ("name", "id", "likes", "languages")} for v in found], indent=2))
        return 0

    if a.action in ("status", "list"):
        if a.action == "list":
            print(json.dumps([{k: v[k] for k in ("engine", "name", "id")} for v in voices], indent=2))
            return 0
        print(json.dumps({"active": cur, "label": state.get("label"),
                          "voicestudio": "up" if vs is not None else "not running", "voicestudio_clones": [v["name"] for v in vs or []],
                          "piper_voices": [v["name"] for v in pipers], "elevenlabs_key": eleven_ready,
                          "fishaudio_key": bool(fkey), "fishaudio_saved": [v["name"] for v in fish_saved]}, indent=2))
        return 0

    if a.action == "set":
        spoken = norm(" ".join(a.name))
        if not spoken:
            print("say which voice", file=sys.stderr)
            return 2
        hits = [v for v in voices if norm(v["name"]) == spoken or norm(v["id"]) == spoken] \
            or [v for v in voices if spoken in norm(v["name"]) or spoken in norm(v["id"])]
        if not hits and fkey:
            # Not saved yet: take the best-scored library voice whose title contains the name.
            words = [w for w in re.findall(r"[a-z0-9]+", " ".join(a.name).lower()) if w not in FILLER] or [spoken]
            found = fish_search(" ".join(words), fkey, 20) or []
            hits = [v for v in found if all(w in norm(v["name"]) for w in words)][:1]
        if not hits:
            extra = "" if vs is not None else " (Voice Studio isn't running, so its clones aren't listed)"
            print(f"No voice matches '{' '.join(a.name)}'. Available: {', '.join(v['name'] for v in voices) or 'none'}{extra}", file=sys.stderr)
            return 5
        if len({(v['engine'], v['id']) for v in hits}) > 1:
            print(f"Several voices match: {', '.join(v['name'] + ' (' + v['engine'] + ')' for v in hits)}. Say which one.", file=sys.stderr)
            return 6
        pick = hits[0]
    elif a.action == "local":
        last = state.get("local_last")
        pick = next((v for v in voices if last and v["engine"] == last["engine"] and v["id"] == last["id"]), None) \
            or next(iter(vs or []), None) or next(iter(pipers), None)
        if not pick:
            print("No local voice available: open Voice Studio (for cloned voices) or download a Piper voice.", file=sys.stderr)
            return 3
    else:  # cloud
        if not cloud or not eleven_ready:
            print("No cloud voice: ELEVENLABS_API_KEY isn't set for this Hermes profile.", file=sys.stderr)
            return 4
        pick = cloud

    if not cur["local"] and cur["engine"] == "elevenlabs":
        state["cloud"] = {"engine": "elevenlabs", "id": cur["id"], "name": "ElevenLabs", "local": False}
    apply(pick, p)
    if pick["engine"] == "fishaudio":
        saved = [v for v in state.get("fish_voices", []) if v["id"] != pick["id"]]
        state["fish_voices"] = [{"id": pick["id"], "name": pick["name"]}] + saved[:19]
    if pick["local"]:
        state["local_last"] = {"engine": pick["engine"], "id": pick["id"]}
    label = f"{'local' if pick['local'] else 'cloud'} voice · {pick['name']}"
    state.update(engine=pick["engine"], id=pick["id"], name=pick["name"], local=pick["local"], label=label)
    save_state(state)
    print(json.dumps({"engine": pick["engine"], "voice": pick["name"], "local": pick["local"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
