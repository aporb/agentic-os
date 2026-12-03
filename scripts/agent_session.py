#!/usr/bin/env python3
"""Run Claude Code or Codex on a coding task in the background, and watch it from the OS.

Used by the `agent-sessions` skill, the Console's Sessions page and the Brain view.
Each session is one headless run of a coding agent in one folder. Its live state is
~/.hermes/agentic-os/sessions/<id>.json (steps, summary, changed files); the raw
event stream is <id>.log next to it. Standard library only.

  python agent_session.py start --agent codex|claude --dir <folder> "<task>" [--title T]
  python agent_session.py list [--json]
  python agent_session.py status <id>
  python agent_session.py stop <id>
  python agent_session.py diff <id>                      the session's changes, per file (JSON)
  python agent_session.py commit <id> --message "<msg>"  commit only that session's files
  python agent_session.py discard <id>                   put those files back the way they were before it
  python agent_session.py agents            which agents are installed and signed in

The agent may edit files in the folder and run commands its own sandbox allows (Codex:
workspace-write; Claude Code: edits accepted, a few read-only and test commands allowed).
It is told not to commit, push or deploy: changes stay uncommitted for review.

Files that already had uncommitted edits when a session started are copied to
sessions/<id>.baseline/ first, so `discard` restores your own edits rather than wiping
them back to the last commit.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import uuid
from pathlib import Path

HOME = Path.home()
DIR = HOME / ".hermes" / "agentic-os" / "sessions"
MAX_STEPS = 60
WIN = sys.platform == "win32"
DETACHED = 0x00000008 | 0x00000200 | 0x08000000 if WIN else 0  # detached, new group, no window
RULES = ("\n\nRules for this session: work only inside this folder. Don't commit, push, deploy or delete data; "
         "leave your changes uncommitted for review. When you finish, end with two or three plain sentences: "
         "what you changed, and how you checked it.")
CLAUDE_TOOLS = ["Read", "Edit", "Write", "Glob", "Grep", "Bash(npm run *)", "Bash(npx tsc *)", "Bash(git status*)",
                "Bash(git diff*)", "Bash(python -m pytest*)", "Bash(pytest*)"]


# -- finding the agents ----------------------------------------------------------

def version_key(p: str) -> list:
    return [int(x) if x.isdigit() else x for x in re.split(r"[.\\/]", p)]


def claude_bin() -> str | None:
    found = shutil.which("claude")
    if found:
        return found
    cands = glob.glob(os.path.join(os.environ.get("LOCALAPPDATA", ""), "Claude-Data", "*", "claude-code", "*", "*", "claude.exe"))
    cands += [str(HOME / ".local" / "bin" / "claude"), str(HOME / ".claude" / "local" / "claude")]
    cands = [c for c in cands if os.path.exists(c)]
    return sorted(cands, key=version_key)[-1] if cands else None


def codex_bin() -> str | None:
    found = shutil.which("codex")
    if found:
        return found
    cands = glob.glob(os.path.join(os.environ.get("LOCALAPPDATA", ""), "OpenAI", "Codex", "bin", "*", "codex.exe"))
    return max(cands, key=os.path.getmtime) if cands else None


BINS = {"claude": claude_bin, "codex": codex_bin}
NAMES = {"claude": "Claude Code", "codex": "Codex"}


# -- state -------------------------------------------------------------------------

def path(sid: str, ext: str = "json") -> Path:
    if not re.fullmatch(r"[a-z0-9-]{6,40}", sid):
        raise SystemExit(f"Not a session id: {sid}")
    return DIR / f"{sid}.{ext}"


def load(sid: str) -> dict:
    try:
        return json.loads(path(sid).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise SystemExit(f"No session {sid}.")


def save(s: dict) -> None:
    DIR.mkdir(parents=True, exist_ok=True)
    tmp = path(s["id"], "tmp")
    tmp.write_text(json.dumps(s, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path(s["id"]))


def now() -> float:
    return round(time.time(), 1)


def alive(pid: int | None) -> bool:
    if not pid:
        return False
    if WIN:
        r = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True)
        return str(pid) in r.stdout
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def kill_tree(pid: int | None) -> None:
    if not pid:
        return
    if WIN:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
    else:
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
        except OSError:
            pass


def git(cwd: str, *args: str) -> str:
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.stdout if r.returncode == 0 else ""


def dirty_files(cwd: str) -> dict[str, str]:
    """path -> status + content hash, for tracked changes and untracked files. The hash catches files that were
    already uncommitted before the session and changed again during it."""
    import hashlib
    out = {}
    for line in git(cwd, "status", "--porcelain", "-uall").splitlines():
        if len(line) > 3:
            rel = line[3:].strip().strip('"').split(" -> ")[-1]
            try:
                digest = hashlib.sha1((Path(cwd) / rel).read_bytes()).hexdigest()[:12]
            except OSError:
                digest = "gone"
            out[rel] = f"{line[:2].strip()}:{digest}"
    return out


# -- turning agent events into readable steps ----------------------------------------

def short(text: str, n: int = 180) -> str:
    t = re.sub(r"\s+", " ", text or "").strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def codex_event(d: dict, s: dict) -> list[tuple[str, str]]:
    it = d.get("item") or {}
    kind, typ = d.get("type", ""), it.get("type", "")
    if kind == "item.completed" and typ == "agent_message":
        s["last_message"] = it.get("text", "")
        return [("say", short(it.get("text", "")))]
    if kind == "item.started" and typ == "command_execution":
        cmd = re.sub(r'^"?[^"]*pwsh(\.exe)?"?\s+-Command\s+', "", it.get("command", ""))
        return [("run", short(cmd.strip('"'), 140))]
    if kind == "item.completed" and typ == "file_change":
        return [("edit", ", ".join(c.get("path", "?").replace("\\", "/").split("/")[-1] for c in it.get("changes", []))[:180])]
    if kind == "item.completed" and typ == "todo_list":
        done = sum(1 for x in it.get("items", []) if x.get("completed"))
        return [("plan", f"{done}/{len(it.get('items', []))} steps done")]
    if kind == "turn.completed":
        s["usage"] = d.get("usage")
    if kind in ("turn.failed", "error"):
        s["error"] = short((d.get("error") or {}).get("message") or d.get("message") or "failed", 300)
    return []


def claude_event(d: dict, s: dict) -> list[tuple[str, str]]:
    typ = d.get("type")
    out = []
    if typ == "assistant":
        for b in (d.get("message") or {}).get("content") or []:
            if b.get("type") == "text" and b.get("text", "").strip():
                s["last_message"] = b["text"]
                out.append(("say", short(b["text"])))
            elif b.get("type") == "tool_use":
                inp = b.get("input") or {}
                name = b.get("name", "")
                if name in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
                    out.append(("edit", Path(inp.get("file_path", "?")).name))
                elif name == "Bash":
                    out.append(("run", short(inp.get("command", ""), 140)))
                elif name in ("Read", "Glob", "Grep"):
                    out.append(("look", short(f"{name.lower()} {inp.get('file_path') or inp.get('pattern') or ''}", 140)))
                elif name == "TodoWrite":
                    todos = inp.get("todos") or []
                    out.append(("plan", f"{sum(1 for t in todos if t.get('status') == 'completed')}/{len(todos)} steps done"))
    elif typ == "result":
        s["last_message"] = d.get("result") or s.get("last_message", "")
        s["usage"] = {"cost_usd": d.get("total_cost_usd"), "turns": d.get("num_turns")}
        if d.get("is_error") or re.search(r"not logged in|please run /login", d.get("result") or "", re.I):
            s["error"] = short(d.get("result") or "failed", 300)
    return out


def command(agent: str, binary: str, task: str, cwd: str) -> list[str]:
    if agent == "codex":
        return [binary, "exec", "--json", "--skip-git-repo-check", "-s", "workspace-write", "-C", cwd, task]
    return [binary, "-p", task, "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
            "--allowedTools", *CLAUDE_TOOLS]


def run(sid: str) -> int:
    """The background runner: start the agent, stream its events into the state file."""
    s = load(sid)
    binary = BINS[s["agent"]]()
    if not binary:
        s.update(status="failed", error=f"{NAMES[s['agent']]} isn't installed.", ended=now())
        save(s)
        return 1
    before = dirty_files(s["dir"])
    snapshot(sid, s["dir"], before)
    s.update(status="running", runner_pid=os.getpid(), git=bool(git(s["dir"], "rev-parse", "--is-inside-work-tree")),
             preexisting=sorted(before))
    save(s)
    log = path(sid, "log").open("w", encoding="utf-8")
    proc = subprocess.Popen(command(s["agent"], binary, s["task"] + RULES, s["dir"]), cwd=s["dir"], stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                            creationflags=0x08000000 if WIN else 0, start_new_session=not WIN)
    s["pid"] = proc.pid
    save(s)
    parse = codex_event if s["agent"] == "codex" else claude_event
    last_save = 0.0
    for line in proc.stdout:
        log.write(line)
        try:
            d = json.loads(line)
        except ValueError:
            if line.strip() and not line.startswith("Reading additional input"):
                s.setdefault("stderr", []).append(short(line, 200))
                s["stderr"] = s["stderr"][-5:]
            continue
        for kind, text in parse(d, s):
            if text:
                s["steps"] = (s.get("steps", []) + [{"at": now(), "kind": kind, "text": text}])[-MAX_STEPS:]
                s["step_count"] = s.get("step_count", 0) + 1
        if time.time() - last_save > 0.5:
            if load(sid).get("status") == "stopping":  # stop requested from outside
                kill_tree(proc.pid)
                break
            save(s)
            last_save = time.time()
    code = proc.wait()
    log.close()
    after = dirty_files(s["dir"])
    changed = sorted({f for f in after if before.get(f) != after[f]} | {f for f in before if f not in after})
    stopped = load(sid).get("status") in ("stopping", "stopped")
    s.update(ended=now(), exit_code=code, summary=short(s.get("last_message", ""), 900),
             changes={"files": changed[:200], "count": len(changed), "preexisting": sorted(f for f in changed if f in before),
                      "stat": git(s["dir"], "diff", "--shortstat").strip() if s.get("git") else ""})
    s["status"] = "stopped" if stopped else "failed" if (code != 0 or s.get("error")) else "done"
    if s["status"] == "failed" and not s.get("error"):
        s["error"] = (s.get("stderr") or [f"{NAMES[s['agent']]} exited with code {code}"])[-1]
    if s.get("error") and re.search(r"not logged in|please run /login", s["error"], re.I):
        s["error"] = (f"{NAMES[s['agent']]} isn't signed in for command-line use. Open a terminal and run "
                      f"\"{binary}\" once, then type /login.")
    save(s)
    return 0


# -- review: diff, commit, discard ------------------------------------------------------------

SNAP_MAX = 5 * 1024 * 1024


def baseline_dir(sid: str) -> Path:
    return DIR / f"{sid}.baseline"


def snapshot(sid: str, cwd: str, dirty: dict[str, str]) -> None:
    """Copy files that already had uncommitted edits, so discard can restore them exactly."""
    for rel, st in dirty.items():
        src = Path(cwd) / rel
        if st.endswith(":gone") or not src.is_file() or src.stat().st_size > SNAP_MAX:
            continue
        dst = baseline_dir(sid) / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(src.read_bytes())


def reviewable(s: dict) -> list[str]:
    if s.get("status") in ("running", "starting", "stopping"):
        raise SystemExit("The session is still running.")
    if not s.get("git"):
        raise SystemExit("That folder isn't a git repository, so there's nothing to review here.")
    if (s.get("review") or {}).get("action"):
        raise SystemExit(f"Already {s['review']['action']}.")
    files = (s.get("changes") or {}).get("files") or []
    if not files:
        raise SystemExit("The session didn't change any files.")
    root = Path(s["dir"]).resolve()
    for f in files:  # paths come from git status; refuse anything that escapes the folder
        if root not in (root / f).resolve().parents and (root / f).resolve() != root:
            raise SystemExit(f"Refusing a path outside the folder: {f}")
    return files


def tracked(cwd: str, rel: str) -> bool:
    return subprocess.run(["git", "cat-file", "-e", f"HEAD:{rel}"], cwd=cwd, capture_output=True).returncode == 0


def diff(sid: str) -> list[dict]:
    s = load(sid)
    files = (s.get("changes") or {}).get("files") or []
    out = []
    for f in files[:100]:
        p = Path(s["dir"]) / f
        if tracked(s["dir"], f):
            d = git(s["dir"], "diff", "HEAD", "--", f)
            state = "deleted" if not p.exists() else "modified"
        else:
            r = subprocess.run(["git", "diff", "--no-index", "--", os.devnull, f], cwd=s["dir"], capture_output=True, text=True,
                               encoding="utf-8", errors="replace")
            d, state = r.stdout, "added"
        lines = d.splitlines()
        out.append({"file": f, "state": state, "preexisting": f in ((s.get("changes") or {}).get("preexisting") or []),
                    "adds": sum(1 for l in lines if l.startswith("+") and not l.startswith("+++")),
                    "dels": sum(1 for l in lines if l.startswith("-") and not l.startswith("---")),
                    "diff": d[:200_000], "truncated": len(d) > 200_000})
    return out


def commit(sid: str, message: str) -> dict:
    s = load(sid)
    files = reviewable(s)
    if not message.strip():
        raise SystemExit("Write a commit message.")
    add = subprocess.run(["git", "add", "-A", "--", *files], cwd=s["dir"], capture_output=True, text=True)
    if add.returncode != 0:
        raise SystemExit(f"git add failed: {add.stderr.strip()[:300]}")
    r = subprocess.run(["git", "commit", "-m", message.strip(), "--", *files], cwd=s["dir"], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise SystemExit(f"git commit failed: {(r.stderr or r.stdout).strip()[:300]}")
    sha = git(s["dir"], "rev-parse", "--short", "HEAD").strip()
    s["review"] = {"action": "committed", "sha": sha, "at": now(), "message": message.strip()[:2000]}
    save(s)
    return {"id": sid, "committed": sha, "files": len(files)}


def discard(sid: str) -> dict:
    s = load(sid)
    files = reviewable(s)
    restored, reverted, removed = 0, 0, 0
    for f in files:
        target = Path(s["dir"]) / f
        snap = baseline_dir(sid) / f
        if snap.is_file():  # had your own edits before the session: put those back
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(snap.read_bytes())
            restored += 1
        elif tracked(s["dir"], f):  # clean before the session: back to the last commit
            subprocess.run(["git", "checkout", "HEAD", "--", f], cwd=s["dir"], capture_output=True)
            subprocess.run(["git", "reset", "-q", "--", f], cwd=s["dir"], capture_output=True)
            reverted += 1
        elif f not in (s.get("preexisting") or []) and target.is_file():  # created by the session
            target.unlink()
            removed += 1
    s["review"] = {"action": "discarded", "at": now(), "restored": restored, "reverted": reverted, "removed": removed}
    save(s)
    return {"id": sid, "discarded": len(files), "restored": restored, "reverted": reverted, "removed": removed}


# -- commands ----------------------------------------------------------------------------

def start(agent: str, folder: str, task: str, title: str | None) -> dict:
    d = Path(folder).expanduser().resolve()
    if not d.is_dir():
        raise SystemExit(f"Not a folder: {folder}")
    if not BINS[agent]():
        raise SystemExit(f"{NAMES[agent]} isn't installed on this machine.")
    sid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
    s = {"id": sid, "agent": agent, "agent_name": NAMES[agent], "title": title or short(task, 70), "task": task, "dir": str(d),
         "status": "starting", "started": now(), "steps": [], "step_count": 0}
    save(s)
    py = Path(sys.executable)
    pyw = py.with_name("pythonw.exe")
    subprocess.Popen([str(pyw if WIN and pyw.exists() else py), str(Path(__file__).resolve()), "_run", sid], cwd=str(d),
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=DETACHED, start_new_session=not WIN, close_fds=True)
    return {"id": sid, "agent": NAMES[agent], "dir": str(d), "title": s["title"]}


def sessions() -> list[dict]:
    out = []
    for f in sorted(DIR.glob("*.json"), reverse=True):
        try:
            s = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if s.get("status") in ("running", "starting") and not alive(s.get("runner_pid")) and now() - s.get("started", 0) > 20:
            s.update(status="failed", error=s.get("error") or "The session stopped unexpectedly.", ended=s.get("ended") or now())
            save(s)
        out.append(s)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["start", "list", "status", "stop", "agents", "_run", "diff", "commit", "discard"])
    ap.add_argument("args", nargs="*")
    ap.add_argument("--agent", choices=list(BINS), default="codex")
    ap.add_argument("--dir", default=".")
    ap.add_argument("--title")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--message", "-m", default="")
    ap.add_argument("--stdin", action="store_true", help="read the task text from stdin, not argv")
    a = ap.parse_args()

    if a.action == "_run":
        return run(a.args[0])
    if a.action == "agents":
        print(json.dumps({k: {"name": NAMES[k], "path": f()} for k, f in BINS.items()}, indent=2))
        return 0
    if a.action == "start":
        task = (sys.stdin.read() if a.stdin else " ".join(a.args)).strip()
        if not task:
            print("Say what the agent should do.", file=sys.stderr)
            return 2
        print(json.dumps(start(a.agent, a.dir, task, a.title)))
        return 0
    if a.action == "list":
        ss = sessions()
        if a.json:
            print(json.dumps([{k: s.get(k) for k in ("id", "agent_name", "title", "status", "started", "ended", "dir", "error")}
                              | {"changed": (s.get("changes") or {}).get("count")} for s in ss]))
        else:
            for s in ss[:20]:
                print(f"{s['id']}  {s['status']:8} {s.get('agent_name', ''):11} {s.get('title', '')}")
            if not ss:
                print("No sessions yet.")
        return 0
    if not a.args:
        print("Give a session id.", file=sys.stderr)
        return 2
    sid = a.args[0]
    if a.action == "diff":
        print(json.dumps(diff(sid), ensure_ascii=False))
        return 0
    if a.action == "commit":
        print(json.dumps(commit(sid, a.message)))
        return 0
    if a.action == "discard":
        print(json.dumps(discard(sid)))
        return 0
    if a.action == "status":
        sessions()  # marks dead runners
        print(json.dumps(load(sid), ensure_ascii=False, indent=2))
        return 0
    s = load(sid)  # stop
    if s.get("status") not in ("running", "starting"):
        print(json.dumps({"id": sid, "status": s.get("status"), "note": "not running"}))
        return 0
    s["status"] = "stopping"
    save(s)
    kill_tree(s.get("pid"))
    for _ in range(20):
        time.sleep(0.5)
        if load(sid).get("status") != "stopping":
            break
    s = load(sid)
    if s.get("status") == "stopping":  # runner gone too: finish the record ourselves
        kill_tree(s.get("runner_pid"))
        s.update(status="stopped", ended=now())
        save(s)
    print(json.dumps({"id": sid, "status": load(sid)["status"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
