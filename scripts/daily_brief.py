#!/usr/bin/env python3
"""Build the daily brief: today's calendar, email that needs you, what ran overnight, your priorities.

Used by the Console (Today page, Brain view), the `morning-brief` skill and a morning Hermes
cron. Writes ~/.hermes/agentic-os/brief.json and prints it. No AI call: the headline is built
from the data, so it's instant and free. Standard library only; Gmail and Calendar are read
through Hermes' google-workspace skill (scripts/google_api.py) with the assistant's profile.

  python daily_brief.py              build, save, print JSON
  python daily_brief.py --text       build, save, print the spoken version
  python daily_brief.py --cached     print the last saved brief without rebuilding
  python daily_brief.py --quiet      build and save only (for the scheduled job)

The Hermes profile is the Console's (hermes_profile in ~/.hermes/agentic-os/config.json), else HERMES_HOME.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
from email.utils import parseaddr
from pathlib import Path

HOME = Path.home()
AOS = HOME / ".hermes" / "agentic-os"
OUT = AOS / "brief.json"
HERMES_ROOT = Path(os.environ.get("LOCALAPPDATA", "")) / "hermes" if os.name == "nt" else HOME / ".hermes"
EMAIL_QUERY = "is:unread category:primary newer_than:2d -from:me"


def cfg() -> dict:
    try:
        return json.loads((AOS / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def profile_home() -> Path:
    """The Console's configured profile first (HERMES_HOME is often set machine-wide to the Hermes root)."""
    prof = cfg().get("hermes_profile")
    if prof and (HERMES_ROOT / "profiles" / prof).is_dir():
        return HERMES_ROOT / "profiles" / prof
    if os.environ.get("HERMES_HOME"):
        return Path(os.environ["HERMES_HOME"])
    return HERMES_ROOT


def vault() -> Path:
    v = os.environ.get("AGENTIC_OS_VAULT") or cfg().get("vault_path")
    return Path(v) if v else HOME / "Documents" / "Second Brain"


def hermes_python() -> str:
    for p in (HERMES_ROOT / "hermes-agent" / "venv" / "Scripts" / "python.exe", HERMES_ROOT / "hermes-agent" / "venv" / "bin" / "python"):
        if p.exists():
            return str(p)
    return sys.executable


def gapi(*args: str) -> tuple[object | None, str | None]:
    script = HERMES_ROOT / "hermes-agent" / "skills" / "productivity" / "google-workspace" / "scripts" / "google_api.py"
    if not script.exists():
        return None, "Hermes' Google Workspace skill isn't installed."
    if not (profile_home() / "google_token.json").exists():
        return None, "Google isn't connected. Ask your assistant to connect Gmail and Calendar."
    r = subprocess.run([hermes_python(), str(script), *args], capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "HERMES_HOME": str(profile_home()), "PYTHONIOENCODING": "utf-8"}, timeout=60)
    out = r.stdout.strip()
    if r.returncode == 0 and re.fullmatch(r"No (messages|events|results)[^\n]*\.?", out):
        return [], None
    start = min([i for i in (out.find("["), out.find("{")) if i >= 0], default=-1)
    if r.returncode != 0 or start < 0:
        err = (r.stderr or r.stdout).strip().splitlines()
        err = [l for l in err if "Warning" not in l and "warnings.warn" not in l]
        return None, (err[-1] if err else f"google_api exited {r.returncode}")[:300]
    try:
        return json.loads(out[start:]), None
    except ValueError as e:
        return None, f"unreadable Google response: {e}"


# -- calendar -------------------------------------------------------------------------

def parse_when(v: str) -> tuple[dt.datetime, bool]:
    """Google start/end → local datetime, all-day flag."""
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v or ""):
        return dt.datetime.fromisoformat(v).astimezone(), True
    return dt.datetime.fromisoformat(v.replace("Z", "+00:00")).astimezone(), False


def clock(t: dt.datetime) -> str:
    return t.strftime("%I:%M %p").lstrip("0").replace(":00 ", " ")


def calendar(now: dt.datetime) -> dict:
    day0 = now.replace(hour=0, minute=0, second=0, microsecond=0)
    events, err = gapi("calendar", "list", "--start", day0.isoformat(), "--end", (day0 + dt.timedelta(days=2)).isoformat(), "--max", "50")
    if err:
        return {"ok": False, "error": err, "today": [], "next": None, "tomorrow": []}
    today, tomorrow = [], []
    for e in events or []:
        if e.get("status") == "cancelled":
            continue
        try:
            s, allday = parse_when(e.get("start", ""))
            en, _ = parse_when(e.get("end", "")) if e.get("end") else (s, allday)
        except ValueError:
            continue
        item = {"summary": e.get("summary") or "(no title)", "start": s.isoformat(), "end": en.isoformat(), "all_day": allday,
                "time": "all day" if allday else f"{clock(s)} – {clock(en)}", "location": e.get("location") or "",
                "link": e.get("htmlLink") or ""}
        (today if s.date() == now.date() or (allday and s.date() <= now.date() < en.date()) else tomorrow).append(item)
    upcoming = [e for e in today if not e["all_day"] and dt.datetime.fromisoformat(e["end"]) > now]
    nxt = min(upcoming, key=lambda e: e["start"], default=None)
    return {"ok": True, "error": None, "today": today, "next": nxt, "tomorrow": [e for e in tomorrow if not e["all_day"]][:3]}


# -- email ------------------------------------------------------------------------------

def email() -> dict:
    msgs, err = gapi("gmail", "search", EMAIL_QUERY, "--max", "25")
    if err:
        return {"ok": False, "error": err, "count": 0, "items": []}
    items = []
    for m in msgs or []:
        name, addr = parseaddr(m.get("from", ""))
        snippet = re.sub(r"[\s͏‌​]+", " ", m.get("snippet") or "").strip(" .…")
        items.append({"id": m.get("id"), "from": name or addr, "address": addr, "subject": m.get("subject") or "(no subject)",
                      "date": m.get("date", ""), "snippet": snippet[:160]})
    return {"ok": True, "error": None, "count": len(items), "query": EMAIL_QUERY, "items": items[:8]}


# -- overnight + priorities ---------------------------------------------------------------

def overnight(now: dt.datetime) -> dict:
    since = (now - dt.timedelta(hours=18)).timestamp()
    sessions = []
    for f in sorted((AOS / "sessions").glob("*.json"), reverse=True)[:40]:
        try:
            s = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if (s.get("ended") or s.get("started") or 0) >= since:
            sessions.append({"title": s.get("title"), "agent": s.get("agent_name"), "status": s.get("status"),
                             "changed": (s.get("changes") or {}).get("count")})
    try:
        mem = json.loads((AOS / "memory-sync.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        mem = {}
    fresh_mem = mem.get("last_change") and dt.datetime.fromisoformat(mem["last_change"]).timestamp() >= since
    return {"sessions": sessions[:6], "memory": mem.get("last_summary") if fresh_mem else None}


def priorities() -> dict:
    p = vault() / "wiki" / "profile" / "business.md"
    if not p.exists():
        return {"profile": False, "items": []}
    text = p.read_text(encoding="utf-8", errors="replace")
    m = re.search(r"\*\*This quarter:?\*\*:?\s*(.+)", text)
    items = []
    if m:
        items = [x.strip(" .") for x in re.split(r"\s*\d\.\s*", m.group(1)) if x.strip(" .")]
    return {"profile": True, "items": items[:5]}


# -- headline -------------------------------------------------------------------------------

def plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def headline(now: dt.datetime, cal: dict, mail: dict, night: dict, name: str) -> str:
    part = "morning" if now.hour < 12 else "afternoon" if now.hour < 18 else "evening"
    bits = [f"Good {part}{', ' + name if name else ''}."]
    if cal["ok"]:
        timed = [e for e in cal["today"] if not e["all_day"]]
        if not timed:
            bits.append("Nothing on your calendar today.")
        elif cal["next"]:
            nxt = cal["next"]
            starts = dt.datetime.fromisoformat(nxt["start"])
            when = "now" if starts <= now else f"at {clock(starts)}"
            bits.append(f"{plural(len(timed), 'event')} today; next is {nxt['summary']} {when}.")
        else:
            bits.append("Your event today is done." if len(timed) == 1 else f"All {len(timed)} events today are done.")
    if mail["ok"]:
        if mail["count"]:
            top = mail["items"][0]
            more = "25 or more" if mail["count"] >= 25 else str(mail["count"])
            bits.append(f"{more} unread in your primary inbox; latest from {top['from']}: {top['subject']}.")
        else:
            bits.append("Inbox clear.")
    done = [s for s in night["sessions"] if s["status"] == "done"]
    if done:
        bits.append(f"{done[0]['agent']} finished {done[0]['title']}" + (f" and {len(done) - 1} more" if len(done) > 1 else "") + ".")
    return " ".join(bits)


def build() -> dict:
    now = dt.datetime.now().astimezone()
    name = (cfg().get("user_name") or "").split(" ")[0]
    cal, mail, night, pri = calendar(now), email(), overnight(now), priorities()
    brief = {"generated": now.isoformat(timespec="seconds"), "date": now.date().isoformat(), "calendar": cal, "email": mail,
             "overnight": night, "priorities": pri, "headline": headline(now, cal, mail, night, name)}
    AOS.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(json.dumps(brief, ensure_ascii=False, indent=1))
    os.chmod(tmp, 0o600)
    os.replace(tmp, OUT)
    return brief


def as_text(b: dict) -> str:
    lines = [b["headline"]]
    if b["calendar"]["ok"] and b["calendar"]["today"]:
        lines.append("Today: " + "; ".join(f"{e['time']} {e['summary']}" for e in b["calendar"]["today"]))
    elif not b["calendar"]["ok"]:
        lines.append(f"Calendar: {b['calendar']['error']}")
    if b["email"]["ok"] and b["email"]["items"]:
        lines.append("Email: " + "; ".join(f"{m['from']}: {m['subject']}" for m in b["email"]["items"][:5]))
    elif not b["email"]["ok"]:
        lines.append(f"Email: {b['email']['error']}")
    if b["priorities"]["items"]:
        lines.append("This quarter: " + "; ".join(b["priorities"]["items"]))
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--text", action="store_true")
    ap.add_argument("--cached", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    if a.cached:
        try:
            b = json.loads(OUT.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            print("No brief yet.", file=sys.stderr)
            return 1
    else:
        b = build()
    if a.quiet:
        return 0
    print(as_text(b) if a.text else json.dumps(b, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
