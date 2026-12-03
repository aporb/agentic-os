#!/usr/bin/env python3
"""Generate images and videos with the Higgsfield API (https://docs.higgsfield.ai). Standard library only.

Used by the `image-video-generation` skill. Results are downloaded to
~/Pictures/Agentic OS/Higgsfield/ (so the photo index can find them later).

  python higgsfield.py image "<prompt>" [--aspect 16:9] [--resolution 1080p] [--count 4] [--model higgsfield-ai/soul/standard]
  python higgsfield.py video "<prompt>" --image <file or https url> [--duration 6] [--model minimax/hailuo-2.3/standard/image-to-video]
  python higgsfield.py run <endpoint-id> '<json body>'      any model in the catalog (docs.higgsfield.ai/docs/models)
  python higgsfield.py status <request_id>                  check or download an earlier job
  python higgsfield.py check                                key present? (never prints it)

Credentials: HF_KEY="<key id>:<key secret>", or HF_API_KEY_ID + HF_API_KEY_SECRET, from the
environment or the Hermes profile's .env (HERMES_HOME). Every job costs credits; outputs on
Higgsfield expire after 7 days, which is why they are downloaded.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = (os.environ.get("HF_API_URL") or "https://api.higgsfield.ai").rstrip("/")
OUT = Path.home() / "Pictures" / "Agentic OS" / "Higgsfield"
IMAGE_MODEL = "higgsfield-ai/soul/standard"
VIDEO_MODEL = "minimax/hailuo-2.3/standard/image-to-video"
TERMINAL = {"completed", "failed", "nsfw", "canceled"}


def env_value(name: str) -> str:
    if os.environ.get(name):
        return os.environ[name].strip()
    homes = [os.environ.get("HERMES_HOME")] + [str(Path(os.environ.get("LOCALAPPDATA", "")) / "hermes" / "profiles" / "jarvis")]
    for h in filter(None, homes):
        try:
            for line in (Path(h) / ".env").read_text(encoding="utf-8").splitlines():
                m = re.match(rf"^\s*{name}\s*=\s*(.+?)\s*$", line)
                if m:
                    return m.group(1).strip().strip('"').strip("'")
        except OSError:
            continue
    return ""


def credentials() -> str:
    pair = env_value("HF_KEY") or env_value("HF_CREDENTIALS")
    if not pair:
        kid, sec = env_value("HF_API_KEY_ID"), env_value("HF_API_KEY_SECRET")
        pair = f"{kid}:{sec}" if kid and sec else ""
    return pair if ":" in pair else ""


def call(method: str, url: str, body: dict | None = None, key: str = "") -> dict:
    req = urllib.request.Request(url if url.startswith("http") else f"{API}/{url.lstrip('/')}", method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"authorization": f"Key {key}", "content-type": "application/json", "accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode("utf-8") or "{}"
            return json.loads(raw)
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:400]
        hint = {401: "the key was rejected", 402: "out of credits", 404: "model not available to this account",
                422: "a field isn't valid for this model"}.get(e.code, "")
        raise SystemExit(f"Higgsfield returned {e.code}{' (' + hint + ')' if hint else ''}: {detail}")
    except (urllib.error.URLError, TimeoutError) as e:
        raise SystemExit(f"Can't reach Higgsfield: {e}")


def upload(path: Path, key: str) -> str:
    ctype = mimetypes.guess_type(path.name)[0] or "image/jpeg"
    u = call("POST", "files/generate-upload-url", {"content_type": ctype}, key)
    headers = dict(u.get("upload_headers") or {})
    headers.setdefault("Content-Type", ctype)
    req = urllib.request.Request(u["upload_url"], data=path.read_bytes(), method="PUT", headers=headers)  # presigned: no credentials
    with urllib.request.urlopen(req, timeout=120):
        pass
    return u["public_url"]


def outputs(res: dict) -> list[str]:
    urls = [i.get("url") for i in res.get("images") or [] if isinstance(i, dict)]
    for k in ("video", "audio"):
        if isinstance(res.get(k), dict):
            urls.append(res[k].get("url"))
    return [u for u in urls if u]


def save(urls: list[str], rid: str, prompt: str) -> list[str]:
    OUT.mkdir(parents=True, exist_ok=True)
    stem = re.sub(r"[^a-z0-9]+", "-", prompt.lower()).strip("-")[:40] or "higgsfield"
    paths = []
    for i, u in enumerate(urls, 1):
        ext = Path(u.split("?")[0]).suffix or ".bin"
        p = OUT / f"{time.strftime('%Y%m%d-%H%M%S')}-{stem}-{rid[:6]}-{i}{ext}"
        with urllib.request.urlopen(u, timeout=300) as r:
            p.write_bytes(r.read())
        paths.append(str(p))
    return paths


def wait(rid: str, status_url: str | None, key: str, prompt: str, timeout: int) -> int:
    url = status_url or f"requests/{rid}/status"
    t0, delay, last = time.time(), 2.0, ""
    while True:
        res = call("GET", url, key=key)
        st = res.get("status", "")
        if st != last:
            print(f"{st}…", file=sys.stderr, flush=True)
            last = st
        if st in TERMINAL:
            break
        if time.time() - t0 > timeout:
            print(json.dumps({"request_id": rid, "status": st, "note": f"still running; check later with: status {rid}"}))
            return 0
        time.sleep(delay)
        delay = min(delay * 1.5, 15)
    if st != "completed":
        msg = {"nsfw": "rejected by Higgsfield's content filter", "canceled": "canceled"}.get(st, res.get("error") or "failed")
        print(f"Job {rid} {st}: {msg}", file=sys.stderr)
        return 1
    files = save(outputs(res), rid, prompt)
    print(json.dumps({"request_id": rid, "status": st, "files": files, "expires_at": res.get("expires_at")}))
    return 0


def submit(model: str, body: dict, key: str, prompt: str, timeout: int) -> int:
    r = call("POST", model, body, key)
    rid = r.get("request_id")
    if not rid:
        print(f"Unexpected response: {json.dumps(r)[:300]}", file=sys.stderr)
        return 1
    print(f"submitted {model} as {rid}", file=sys.stderr)
    return wait(rid, r.get("status_url"), key, prompt, timeout)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["image", "video", "run", "status", "check"])
    ap.add_argument("args", nargs="*")
    ap.add_argument("--model")
    ap.add_argument("--aspect", default="16:9", choices=["9:16", "16:9", "4:3", "3:4", "1:1", "2:3", "3:2"])
    ap.add_argument("--resolution", default="1080p", choices=["720p", "1080p"])
    ap.add_argument("--count", type=int, default=1, choices=[1, 4])
    ap.add_argument("--image", help="input image for video: local file or https URL")
    ap.add_argument("--duration", type=int, default=6, choices=[6, 10])
    ap.add_argument("--timeout", type=int, default=600, help="seconds to wait before returning the request id")
    a = ap.parse_args()

    key = credentials()
    if a.action == "check":
        print(json.dumps({"higgsfield_key": bool(key)}))
        return 0
    if not key:
        print("No Higgsfield key. Add HF_KEY=<key id>:<key secret> to the Hermes profile's .env "
              "(create one at https://console.higgsfield.ai → API keys).", file=sys.stderr)
        return 4

    if a.action == "status":
        return wait(a.args[0], None, key, "higgsfield", a.timeout) if a.args else 2

    if a.action == "run":
        if len(a.args) < 2:
            print("usage: run <endpoint-id> '<json body>'", file=sys.stderr)
            return 2
        body = json.loads(a.args[1])
        return submit(a.args[0], body, key, str(body.get("prompt", a.args[0])), a.timeout)

    prompt = " ".join(a.args).strip()
    if not prompt:
        print("Say what to make.", file=sys.stderr)
        return 2
    if a.action == "image":
        body = {"prompt": prompt, "aspect_ratio": a.aspect, "resolution": a.resolution, "batch_size": a.count}
        return submit(a.model or IMAGE_MODEL, body, key, prompt, a.timeout)

    if not a.image:
        print("A video needs a starting image: --image <file or https url> (make one with `image` first).", file=sys.stderr)
        return 2
    src = a.image if a.image.startswith("https://") else upload(Path(a.image).expanduser(), key)
    return submit(a.model or VIDEO_MODEL, {"prompt": prompt, "image_url": src, "duration": a.duration}, key, prompt, a.timeout)


if __name__ == "__main__":
    sys.exit(main())
