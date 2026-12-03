#!/usr/bin/env python3
"""Memory core: pull your AI chat history into the vault, and save memories by hand.

Used by the `memory-core` skill. Standard library only.

  python memory.py status                       vault location, what's imported, what's new
  python memory.py import claude                Claude Code sessions (~/.claude/projects)
  python memory.py import codex                 Codex sessions (~/.codex/sessions)
  python memory.py import chatgpt <file>        a ChatGPT export (conversations.json, or the export .zip)
  python memory.py import all                   claude + codex
  python memory.py remember "<text>" [--title T] [--tag t ...]   save one memory note
  python memory.py import ... --since 2026-11-01   only sessions on or after a date
  python memory.py search <words>               keyword search over the vault (no API key needed)
  python memory.py recent                       latest memories and chats, profile and sync state (JSON, for the Console)
  python memory.py forget <vault path>          delete one saved memory (wiki/memories/ only)
  python memory.py sync                         import new Claude Code + Codex chats and re-index; prints only when
                                                something changed (the scheduled "memory-sync" Hermes cron runs this)
  python memory.py --install-cron               register the no-agent "memory-sync" Hermes cron (every 6 hours)

Chats land in <vault>/sources/chats/<tool>/ as one markdown note per session, user and
assistant turns only (tool calls, system prompts and reasoning are dropped).
Common provider tokens and KEY=value / password: value pairs are redacted. Re-running only
rewrites sessions that grew.
Memories land in <vault>/wiki/memories/. After an import, run index_vault.py
(or pass --index) so search and the assistant can find it.

The vault is AGENTIC_OS_VAULT, else vault_path in ~/.hermes/agentic-os/config.json,
else ~/Documents/Second Brain (created with its four zones if missing).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

HOME = Path.home()
HERE = Path(__file__).resolve().parent
ZONES = ("sources", "wiki", "journal", "schema")
SECRET = re.compile(
    r"\b(sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|ak_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|"
    r"gh[pousr]_[A-Za-z0-9]{30,}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|hf_[A-Za-z0-9]{20,}|"
    r"eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,})"
)
# Name=value pairs for keys the token formats above cannot see (FISH_API_KEY=..., password: ...).
SECRET_ENV = re.compile(
    r"(?i)\b((?:API[-_]?KEY|APIKEY|ACCESS[-_]?TOKEN|AUTH[-_]?TOKEN|CLIENT[-_]?SECRET|PRIVATE[-_]?KEY|"
    r"TOKEN|SECRET|PASSWORD|PASSWD)|[A-Z0-9]+_[A-Z0-9_]*(?:KEY|TOKEN|SECRET))"
    r"(\s*[=:]\s*)(?:\"([^\"\n]{4,})\"|'([^'\n]{4,})'|([^\s'\"\n]{6,}))"
)
NOISE = re.compile(r"<(system-reminder|command-[a-z-]+|local-command-[a-z-]+|environment_context|user_instructions|"
                   r"permissions instructions|turn_aborted|skill|INSTRUCTIONS)[^>]*>.*?</\1[^>]*>", re.S)


def vault() -> Path:
    v = os.environ.get("AGENTIC_OS_VAULT")
    if not v:
        try:
            v = json.loads((HOME / ".hermes" / "agentic-os" / "config.json").read_text(encoding="utf-8")).get("vault_path")
        except (OSError, ValueError):
            v = None
    p = Path(v) if v else HOME / "Documents" / "Second Brain"
    for z in ZONES:
        (p / z).mkdir(parents=True, exist_ok=True)
    return p


def _redact_assignment(m: re.Match) -> str:
    if m.group(3) is not None:
        value = '"[redacted key]"'
    elif m.group(4) is not None:
        value = "'[redacted key]'"
    else:
        value = "[redacted key]"
    return f"{m.group(1)}{m.group(2)}{value}"


def scrub(text: str) -> str:
    """Redact known provider tokens and KEY=value / password: value pairs."""
    text = SECRET_ENV.sub(_redact_assignment, text or "")
    return SECRET.sub("[redacted key]", text)


def clean(text: str) -> str:
    text = NOISE.sub("", text or "")
    return scrub(text).strip()


def slug(s: str, n: int = 60) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return (s[:n].rstrip("-") or "untitled")


def yaml_str(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def write_session(out_dir: Path, tool: str, sid: str, started: str, title: str, turns: list[tuple[str, str]],
                  extra: dict | None = None) -> str:
    """Returns 'new', 'updated' or 'same'."""
    title = scrub(title)
    turns = [(r, t) for r, t in turns if t]
    if not turns:
        return "empty"
    day = (started or "")[:10] or "undated"
    out_dir.mkdir(parents=True, exist_ok=True)
    existing = next(out_dir.glob(f"*-{sid[:8]}.md"), None)
    path = existing or out_dir / f"{day}-{slug(title)}-{sid[:8]}.md"
    fm = {"type": "chat", "source": tool, "session": sid, "date": day, "title": title, "turns": len(turns), **(extra or {})}
    head = "---\n" + "\n".join(f"{k}: {yaml_str(str(v))}" for k, v in fm.items()) + "\ntags: [chat, " + tool + "]\n---\n\n"
    body = f"# {title}\n\n" + "\n\n".join(f"**{'You' if r == 'user' else tool.title()}:** {t}" for r, t in turns) + "\n"
    text = head + body
    if existing and existing.read_text(encoding="utf-8") == text:
        return "same"
    path.write_text(text, encoding="utf-8")
    return "updated" if existing else "new"


def title_from(turns: list[tuple[str, str]]) -> str:
    first = next((t for r, t in turns if r == "user" and t), "Untitled chat")
    first = re.sub(r"\[@?\$?([^\]]*)\]\([^)]*\)", r"\1", first)  # markdown links -> their text
    first = re.sub(r"\s+", " ", first).strip()
    return first[:80].rstrip() + ("…" if len(first) > 80 else "")


# -- Claude Code ---------------------------------------------------------------

def claude_sessions(since: str | None):
    for f in sorted((HOME / ".claude" / "projects").glob("*/*.jsonl")):
        turns, started, cwd, sid = [], "", "", f.stem
        for line in f.open(encoding="utf-8", errors="replace"):
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if d.get("type") not in ("user", "assistant") or d.get("isMeta") or d.get("isSidechain"):
                continue
            started = started or d.get("timestamp", "")
            cwd = cwd or d.get("cwd", "")
            msg = d.get("message") or {}
            c = msg.get("content")
            if isinstance(c, list):
                c = "\n".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
            t = clean(c if isinstance(c, str) else "")
            if t and not t.startswith("Caveat:"):
                turns.append((msg.get("role", d["type"]), t))
        if since and started[:10] < since:
            continue
        yield sid, started, turns, {"cwd": cwd}


# -- Codex ---------------------------------------------------------------------

def codex_sessions(since: str | None):
    for f in sorted((HOME / ".codex" / "sessions").rglob("*.jsonl")):
        turns, started, cwd, sid = [], "", "", f.stem[-36:]
        for line in f.open(encoding="utf-8", errors="replace"):
            try:
                d = json.loads(line)
            except ValueError:
                continue
            p = d.get("payload") or {}
            if d.get("type") == "session_meta":
                started, cwd, sid = p.get("timestamp", started), p.get("cwd", ""), p.get("id", sid)
            elif d.get("type") == "response_item" and p.get("type") == "message" and p.get("role") in ("user", "assistant"):
                t = clean("\n".join(b.get("text", "") for b in p.get("content", []) if isinstance(b, dict)))
                if t:
                    turns.append((p["role"], t))
        if since and started[:10] < since:
            continue
        yield sid, started, turns, {"cwd": cwd}


# -- ChatGPT export ------------------------------------------------------------

def chatgpt_sessions(src: Path, since: str | None):
    if src.suffix.lower() == ".zip":
        with zipfile.ZipFile(src) as z:
            name = next(n for n in z.namelist() if n.endswith("conversations.json"))
            data = json.loads(z.read(name).decode("utf-8"))
    else:
        data = json.loads(src.read_text(encoding="utf-8"))
    for conv in data:
        nodes = conv.get("mapping") or {}
        node = conv.get("current_node")
        chain = []
        while node and node in nodes:  # walk from the leaf back to the root: the visible branch
            chain.append(nodes[node])
            node = nodes[node].get("parent")
        turns = []
        for n in reversed(chain):
            m = n.get("message") or {}
            role = (m.get("author") or {}).get("role")
            parts = (m.get("content") or {}).get("parts") or []
            t = clean("\n".join(p for p in parts if isinstance(p, str)))
            if role in ("user", "assistant") and t:
                turns.append((role, t))
        ts = conv.get("create_time")
        started = dt.datetime.fromtimestamp(ts, dt.timezone.utc).isoformat() if ts else ""
        if since and started[:10] < since:
            continue
        sid = conv.get("id") or conv.get("conversation_id") or slug(scrub(conv.get("title", "")))
        yield sid, started, turns, \
            {"original_title": conv.get("title") or ""}


def run_import(tool: str, src: str | None, since: str | None) -> dict:
    v = vault()
    out = v / "sources" / "chats" / tool
    gen = {"claude": lambda: claude_sessions(since), "codex": lambda: codex_sessions(since),
           "chatgpt": lambda: chatgpt_sessions(Path(src), since)}[tool]
    counts = {"new": 0, "updated": 0, "same": 0, "empty": 0}
    for sid, started, turns, extra in gen():
        title = scrub(extra.pop("original_title", "") or title_from(turns))
        counts[write_session(out, tool, sid, started, title, turns, extra)] += 1
    return {"tool": tool, "folder": str(out), **counts}


def remember(text: str, title: str | None, tags: list[str]) -> Path:
    v = vault()
    d = v / "wiki" / "memories"
    d.mkdir(parents=True, exist_ok=True)
    now = dt.datetime.now().astimezone()
    text = scrub(text or "").strip()
    title = scrub(title or "").strip()
    if not title:
        flat = re.sub(r"\s+", " ", text).strip()
        title = flat if len(flat) <= 70 else flat[:70].rsplit(" ", 1)[0].rstrip(",;:") + "…"
        title = title or "Memory"
    path = d / f"{now:%Y-%m-%d}-{slug(title, 50)}.md"
    i = 2
    while path.exists():
        path = d / f"{now:%Y-%m-%d}-{slug(title, 50)}-{i}.md"
        i += 1
    path.write_text(f"---\ntype: memory\ntitle: {yaml_str(title)}\ndate: {now:%Y-%m-%d}\nsaved: {now.isoformat(timespec='seconds')}\n"
                    f"tags: [{', '.join(['memory', *tags])}]\n---\n\n{text}\n", encoding="utf-8")
    return path


def search(q: str, n: int = 8) -> list[dict]:
    """Keyword search over the vault index (works without any API key)."""
    import sqlite3
    dbp = vault() / "vault.db"
    words = re.findall(r"\w+", q.lower())
    if not dbp.exists() or not words:
        return []
    match = " OR ".join(f'"{w}"*' for w in words)
    c = sqlite3.connect(dbp)
    rows = c.execute("SELECT path, title, snippet(pages_fts, 2, '[', ']', ' … ', 14) FROM pages_fts WHERE pages_fts MATCH ? "
                     "ORDER BY bm25(pages_fts) LIMIT ?", (match, n)).fetchall()
    return [{"path": r[0], "title": r[1], "snippet": r[2]} for r in rows]


SYNC_STATE = HOME / ".hermes" / "agentic-os" / "memory-sync.json"
FM = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.S)


def note_meta(path: Path, root: Path) -> dict:
    """Title, date and a short preview from a vault note (frontmatter + first body text)."""
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return {}
    meta, body = {}, text
    m = FM.match(text)
    if m:
        body = text[m.end():]
        for line in m.group(1).splitlines():
            k, _, v = line.partition(":")
            v = v.strip()
            if v.startswith('"'):
                try:
                    v = json.loads(v)
                except ValueError:
                    v = v.strip('"')
            meta[k.strip()] = v
    preview = re.sub(r"\s+", " ", re.sub(r"^#.*$|\*\*(You|Claude|Codex|Chatgpt):\*\*", "", body, flags=re.M)).strip()
    return {"path": path.relative_to(root).as_posix(), "title": meta.get("title") or path.stem, "date": meta.get("date", ""),
            "source": meta.get("source", ""), "turns": meta.get("turns", ""), "tags": meta.get("tags", ""),
            "preview": preview[:220], "mtime": path.stat().st_mtime}


def recent(n: int = 40) -> dict:
    v = vault()
    mem = sorted((v / "wiki" / "memories").glob("*.md"), key=lambda f: f.stat().st_mtime, reverse=True) \
        if (v / "wiki" / "memories").exists() else []
    chats = sorted((v / "sources" / "chats").glob("*/*.md"), key=lambda f: (f.name[:10], f.stat().st_mtime), reverse=True)
    profile = {k: (v / "wiki" / "profile" / f"{k}.md").exists() for k in ("business", "life")}
    try:
        sync = json.loads(SYNC_STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        sync = {}
    return {"vault": str(v), "memories": [note_meta(f, v) for f in mem[:n]], "memory_count": len(mem),
            "chats": [note_meta(f, v) for f in chats[:n]], "chat_counts": {t.name: len(list(t.glob("*.md")))
                                                                          for t in (v / "sources" / "chats").glob("*") if t.is_dir()},
            "profile": profile, "sync": sync, "indexed": (v / "vault.db").exists()}


def forget(rel: str) -> Path:
    """Delete one saved memory. Only notes under wiki/memories/ can be forgotten this way."""
    v = vault()
    root = (v / "wiki" / "memories").resolve()
    target = (v / rel).resolve()
    if target.parent != root or target.suffix != ".md" or not target.exists():
        raise SystemExit(f"Not a saved memory: {rel}")
    target.unlink()
    return target


def index_python() -> str:
    """index_vault.py needs PyYAML; Hermes' own Python has it."""
    venv = Path(os.environ.get("LOCALAPPDATA", "")) / "hermes" / "hermes-agent" / "venv"
    for p in (venv / "Scripts" / "python.exe", HOME / ".hermes" / "hermes-agent" / "venv" / "bin" / "python"):
        if p.exists():
            return str(p)
    return sys.executable


def index() -> None:
    r = subprocess.run([index_python(), str(HERE / "index_vault.py"), "--vault", str(vault())], capture_output=True, text=True)
    print((r.stdout or r.stderr).strip().splitlines()[-1] if (r.stdout or r.stderr).strip() else f"indexer exited {r.returncode}",
          file=sys.stderr)


def install_cron() -> int:
    """Register the no-agent memory-sync Hermes job, once. Safe to re-run."""
    home = Path(os.environ.get("HERMES_HOME") or HOME / ".hermes")
    scripts = home / "scripts"
    scripts.mkdir(parents=True, exist_ok=True)
    wrapper = scripts / "agentic-os-memory-sync.py"
    wrapper.write_text(
        "#!/usr/bin/env python3\n"
        '"""Run the Agentic OS memory sync. Generated by scripts/memory.py --install-cron."""\n'
        "import runpy\nimport sys\n\n"
        f"sys.argv = [{str(HERE / 'memory.py')!r}, 'sync']\n"
        f"runpy.run_path({str(HERE / 'memory.py')!r}, run_name='__main__')\n",
        encoding="utf-8",
    )
    jobs = home / "cron" / "jobs.json"
    try:
        data = json.loads(jobs.read_text(encoding="utf-8"))
        names = {j.get("name") for j in (data.get("jobs") or []) if isinstance(j, dict)}
    except (OSError, ValueError, AttributeError):
        names = set()
    if "memory-sync" in names:
        print(json.dumps({"cron": "memory-sync", "status": "already registered", "script": str(wrapper)}))
        return 0
    cmd = ["hermes", "cron", "create", "0 */6 * * *", "--name", "memory-sync", "--no-agent",
           "--script", wrapper.name, "--deliver", "local"]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        print("The hermes CLI is not on PATH; install Hermes first, then re-run --install-cron.", file=sys.stderr)
        return 1
    if r.returncode:
        print((r.stderr or r.stdout).strip(), file=sys.stderr)
        return r.returncode
    print(json.dumps({"cron": "memory-sync", "status": "registered", "schedule": "0 */6 * * *",
                      "script": str(wrapper), "output": (r.stdout or "").strip().splitlines()[:1]}))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", nargs="?", choices=["status", "import", "remember", "search", "sync", "recent", "forget"])
    ap.add_argument("args", nargs="*")
    ap.add_argument("--since", help="YYYY-MM-DD")
    ap.add_argument("--title")
    ap.add_argument("--tag", action="append", default=[])
    ap.add_argument("--index", action="store_true", help="re-index the vault afterwards")
    ap.add_argument("--stdin", action="store_true", help="read the memory text from stdin, not argv")
    ap.add_argument("--install-cron", action="store_true", help='register the no-agent "memory-sync" Hermes cron')
    a = ap.parse_args()

    if a.install_cron:
        return install_cron()
    if not a.action:
        ap.print_help()
        return 2

    if a.action == "status":
        v = vault()
        chats = {t.name: len(list(t.glob("*.md"))) for t in (v / "sources" / "chats").glob("*") if t.is_dir()}
        print(json.dumps({
            "vault": str(v), "imported_chats": chats,
            "memories": len(list((v / "wiki" / "memories").glob("*.md"))) if (v / "wiki" / "memories").exists() else 0,
            "available": {"claude": len(list((HOME / ".claude" / "projects").glob("*/*.jsonl"))),
                          "codex": len(list((HOME / ".codex" / "sessions").rglob("*.jsonl")))},
        }, indent=2))
        return 0

    if a.action == "sync":  # scheduled job: import new Claude Code + Codex chats, re-index, quiet when nothing changed
        res = [run_import(t, None, a.since) for t in ("claude", "codex")]
        changed = sum(r["new"] + r["updated"] for r in res)
        summary = ""
        if changed:
            index()
            parts = [f"{r['new']} new, {r['updated']} updated from {r['tool'].title()}" for r in res if r["new"] or r["updated"]]
            summary = f"Memory sync: {'; '.join(parts)}."
            print(summary)
        now = dt.datetime.now().astimezone().isoformat(timespec="seconds")
        try:
            prev = json.loads(SYNC_STATE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            prev = {}
        SYNC_STATE.parent.mkdir(parents=True, exist_ok=True)
        SYNC_STATE.write_text(json.dumps({"last_run": now, "last_change": now if changed else prev.get("last_change"),
                                          "last_summary": summary or prev.get("last_summary", "")}), encoding="utf-8")
        return 0

    if a.action == "recent":
        print(json.dumps(recent(), ensure_ascii=False))
        return 0

    if a.action == "forget":
        if not a.args:
            print("Say which memory to forget (its vault path).", file=sys.stderr)
            return 2
        gone = forget(a.args[0])
        if a.index:
            index()
        print(json.dumps({"forgot": gone.name}))
        return 0

    if a.action == "search":
        print(json.dumps(search(" ".join(a.args)), indent=2, ensure_ascii=False))
        return 0

    if a.action == "remember":
        text = (sys.stdin.read() if a.stdin else " ".join(a.args)).strip()
        if not text:
            print("Nothing to remember.", file=sys.stderr)
            return 2
        p = remember(text, a.title, a.tag)
        print(json.dumps({"saved": str(p)}))
        if a.index:
            index()
        return 0

    if not a.args:
        print("Say what to import: claude, codex, chatgpt <file>, or all.", file=sys.stderr)
        return 2
    tool = a.args[0].lower()
    tools = ["claude", "codex"] if tool == "all" else [tool]
    if any(t not in ("claude", "codex", "chatgpt") for t in tools):
        print(f"Unknown source '{tool}'. Use claude, codex, chatgpt <file>, or all.", file=sys.stderr)
        return 2
    if "chatgpt" in tools:
        if len(a.args) < 2 or not Path(a.args[1]).exists():
            print("Give the ChatGPT export: conversations.json or the export .zip "
                  "(ChatGPT → Settings → Data controls → Export data).", file=sys.stderr)
            return 2
    results = [run_import(t, a.args[1] if t == "chatgpt" else None, a.since) for t in tools]
    print(json.dumps(results, indent=2))
    if a.index:
        index()
    return 0


if __name__ == "__main__":
    sys.exit(main())
