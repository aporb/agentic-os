#!/usr/bin/env python3
"""Magic photo search: find any photo on this machine by what's in it, not its file name.

Used by the `photo-search` skill and the Console's Library page. A local vision model
(Ollama; default qwen3.5:9b) looks at each photo once and writes a one-line caption
plus keywords into ~/.hermes/agentic-os/photos.db (SQLite FTS5). Nothing leaves the
machine. Standard library only.

  python photo_index.py index [folder ...] [--limit N]   caption new photos (default: Pictures folders)
  python photo_index.py search <words> [--json] [-n 30]   best matches first
  python photo_index.py status [--json]
  python photo_index.py path <id>                         file path for a result id

Re-running `index` skips photos already captioned (same path, size and mtime).
PHOTO_MODEL overrides the model; OLLAMA_HOST the Ollama address.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HOME = Path.home()
DB = HOME / ".hermes" / "agentic-os" / "photos.db"
EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}
OLLAMA = (os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/")
if not OLLAMA.startswith("http"):
    OLLAMA = f"http://{OLLAMA}"
MODEL = os.environ.get("PHOTO_MODEL") or "qwen3.5:9b"
MAX_BYTES = 25 * 1024 * 1024
CLOUD_ONLY = 0x1000 | 0x40000 | 0x400000  # FILE_ATTRIBUTE_OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS
PROMPT = ("Describe this image for a search index. Reply with JSON only: "
          '{"caption": "<one plain sentence of what is shown>", "keywords": ["<8-15 lowercase words: objects, people, '
          'setting, colours, text visible, kind of image e.g. photo/screenshot/diagram>"]}')


def default_folders() -> list[Path]:
    cands = [HOME / "Pictures", HOME / "OneDrive" / "Pictures", HOME / "Desktop", HOME / "Downloads"]
    return [p for p in cands if p.is_dir()]


def db() -> sqlite3.Connection:
    DB.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB)
    c.executescript("""
      CREATE TABLE IF NOT EXISTS photos (id INTEGER PRIMARY KEY, path TEXT UNIQUE, size INTEGER, mtime REAL,
        caption TEXT, keywords TEXT, model TEXT, indexed_at REAL);
      CREATE VIRTUAL TABLE IF NOT EXISTS photos_fts USING fts5(caption, keywords, name, content='photos', content_rowid='id');
      CREATE TRIGGER IF NOT EXISTS photos_ai AFTER INSERT ON photos BEGIN
        INSERT INTO photos_fts(rowid, caption, keywords, name) VALUES (new.id, new.caption, new.keywords, new.path); END;
      CREATE TRIGGER IF NOT EXISTS photos_ad AFTER DELETE ON photos BEGIN
        INSERT INTO photos_fts(photos_fts, rowid, caption, keywords, name) VALUES ('delete', old.id, old.caption, old.keywords, old.path); END;
      CREATE TRIGGER IF NOT EXISTS photos_au AFTER UPDATE ON photos BEGIN
        INSERT INTO photos_fts(photos_fts, rowid, caption, keywords, name) VALUES ('delete', old.id, old.caption, old.keywords, old.path);
        INSERT INTO photos_fts(rowid, caption, keywords, name) VALUES (new.id, new.caption, new.keywords, new.path); END;
    """)
    return c


def describe(path: Path) -> dict:
    body = {"model": MODEL, "prompt": PROMPT, "images": [base64.b64encode(path.read_bytes()).decode()],
            "stream": False, "format": "json", "think": False, "keep_alive": "10m", "options": {"temperature": 0.1, "num_ctx": 8192}}
    req = urllib.request.Request(f"{OLLAMA}/api/generate", data=json.dumps(body).encode(), headers={"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        out = json.loads(r.read().decode("utf-8")).get("response", "")
    try:
        d = json.loads(out)
    except ValueError:
        m = re.search(r"\{.*\}", out, re.S)
        d = json.loads(m.group(0)) if m else {"caption": out.strip()[:300], "keywords": []}
    kw = d.get("keywords") or []
    if isinstance(kw, str):
        kw = re.split(r"[,;]\s*", kw)
    return {"caption": str(d.get("caption", "")).strip(), "keywords": " ".join(str(k).strip().lower() for k in kw if k)}


def candidates(folders: list[Path]):
    for root in folders:
        for dirpath, dirnames, files in os.walk(root):
            dirnames[:] = [d for d in dirnames if not d.startswith(".") and d.lower() not in ("node_modules", "$recycle.bin")]
            for f in files:
                p = Path(dirpath) / f
                if p.suffix.lower() in EXTS:
                    yield p


def index(folders: list[Path], limit: int | None) -> int:
    try:
        urllib.request.urlopen(f"{OLLAMA}/api/tags", timeout=4).read()
    except (urllib.error.URLError, ConnectionError, TimeoutError):
        print("Ollama is not running. Start it (or install it from https://ollama.com), then index again.", file=sys.stderr)
        return 3
    c = db()
    known = {row[0]: (row[1], row[2]) for row in c.execute("SELECT path, size, mtime FROM photos")}
    todo = []
    skipped_cloud = 0
    for p in candidates(folders):
        try:
            st = p.stat()
        except OSError:
            continue
        if st.st_size < 2048 or st.st_size > MAX_BYTES:  # icons, thumbnails, huge raws
            continue
        if getattr(st, "st_file_attributes", 0) & CLOUD_ONLY:  # OneDrive "online-only": would force a download
            skipped_cloud += 1
            continue
        if known.get(str(p)) == (st.st_size, st.st_mtime):
            continue
        todo.append((p, st))
    total = len(todo) if limit is None else min(limit, len(todo))
    print(f"{len(todo)} new or changed photos; captioning {total} with {MODEL} (local)."
          + (f" Skipped {skipped_cloud} online-only OneDrive files (make them available offline to include them)." if skipped_cloud else ""),
          flush=True)
    done = failed = 0
    t0 = time.time()
    for p, st in todo[:total]:
        try:
            d = describe(p)
        except (urllib.error.URLError, TimeoutError, ValueError, OSError) as e:
            failed += 1
            print(f"  skip {p.name}: {e}", file=sys.stderr)
            continue
        c.execute("""INSERT INTO photos(path, size, mtime, caption, keywords, model, indexed_at) VALUES (?,?,?,?,?,?,?)
                     ON CONFLICT(path) DO UPDATE SET size=excluded.size, mtime=excluded.mtime, caption=excluded.caption,
                     keywords=excluded.keywords, model=excluded.model, indexed_at=excluded.indexed_at""",
                  (str(p), st.st_size, st.st_mtime, d["caption"], d["keywords"], MODEL, time.time()))
        c.commit()
        done += 1
        if done % 10 == 0 or done == total:
            rate = (time.time() - t0) / done
            print(f"  {done}/{total}  ~{rate:.0f}s per photo", flush=True)
    # Forget photos that were deleted or moved.
    gone = [r[0] for r in c.execute("SELECT id, path FROM photos") if not Path(r[1]).exists()]
    c.executemany("DELETE FROM photos WHERE id=?", [(i,) for i in gone])
    c.commit()
    print(json.dumps({"captioned": done, "failed": failed, "removed_missing": len(gone),
                      "remaining": len(todo) - total, "indexed_total": c.execute("SELECT count(*) FROM photos").fetchone()[0]}))
    return 0


def search(q: str, n: int) -> list[dict]:
    words = re.findall(r"\w+", q.lower())
    if not words or not DB.exists():
        return []
    match = " OR ".join(f'"{w}"*' for w in words)
    rows = db().execute("""SELECT p.id, p.path, p.caption, p.keywords, bm25(photos_fts, 2.0, 3.0, 1.0) AS score
                           FROM photos_fts JOIN photos p ON p.id = photos_fts.rowid
                           WHERE photos_fts MATCH ? ORDER BY score LIMIT ?""", (match, n)).fetchall()
    return [{"id": r[0], "path": r[1], "name": Path(r[1]).name, "caption": r[2], "keywords": r[3]} for r in rows]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["index", "search", "status", "path"])
    ap.add_argument("args", nargs="*")
    ap.add_argument("--limit", type=int)
    ap.add_argument("-n", type=int, default=30)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.action == "index":
        folders = [Path(f).expanduser() for f in a.args] or default_folders()
        missing = [str(f) for f in folders if not f.is_dir()]
        if missing:
            print(f"Not a folder: {', '.join(missing)}", file=sys.stderr)
            return 2
        return index(folders, a.limit)
    if a.action == "search":
        res = search(" ".join(a.args), a.n)
        if a.json:
            print(json.dumps(res))
        else:
            for r in res:
                print(f"{r['id']:>6}  {r['name']}  {r['caption']}\n        {r['path']}")
            if not res:
                print("No matches.")
        return 0
    if a.action == "path":
        row = db().execute("SELECT path FROM photos WHERE id=?", (int(a.args[0]),)).fetchone() if a.args else None
        if not row:
            return 5
        print(row[0])
        return 0
    c = db()
    n = c.execute("SELECT count(*) FROM photos").fetchone()[0]
    out = {"indexed": n, "db": str(DB), "model": MODEL, "default_folders": [str(f) for f in default_folders()]}
    print(json.dumps(out, indent=None if a.json else 2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
