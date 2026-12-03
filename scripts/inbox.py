#!/usr/bin/env python3
"""The Console's inbox: list, read, archive, star and reply to Gmail through Hermes.

Used by the Inbox page and the `inbox` skill. Gmail access goes through Hermes'
google-workspace skill with the Console's profile (same as daily_brief.py), so it uses the
scopes you approved and nothing is stored here. Standard library only.

  python inbox.py list [--view needs|unread|inbox|starred] [--max 30]
  python inbox.py get <id>
  python inbox.py act <id> archive|read|unread|star|unstar
  python inbox.py reply <id>            reply body on stdin; sends immediately

Replying sends a real email. The Console only calls `reply` after you press Send.
"""
from __future__ import annotations

import argparse
import html
import json
from html.parser import HTMLParser
import re
import sys
from email.utils import parseaddr
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from daily_brief import gapi  # noqa: E402  (shared Hermes Google helper)

VIEWS = {
    "needs": "in:inbox is:unread category:primary",
    "unread": "in:inbox is:unread",
    "inbox": "in:inbox newer_than:14d",
    "starred": "is:starred",
}
ACTIONS = {
    "archive": ("", "INBOX"), "read": ("", "UNREAD"), "unread": ("UNREAD", ""),
    "star": ("STARRED", ""), "unstar": ("", "STARRED"),
}
ID = re.compile(r"[0-9a-f]{8,40}")


class _Text(HTMLParser):
    """HTML mail → readable plain text: drop head/style/script, keep line breaks at block ends."""
    BLOCK = {"p", "div", "br", "tr", "li", "h1", "h2", "h3", "h4", "table", "section", "blockquote"}
    SKIP = {"style", "script", "head", "title", "noscript"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


def html_to_text(body: str) -> str:
    p = _Text()
    try:
        p.feed(body)
    except Exception:  # malformed markup: fall back to tag stripping
        return re.sub(r"<[^>]+>", " ", body)
    lines = [re.sub(r"[ \t ͏‌​­]+", " ", l).strip() for l in "".join(p.out).splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def clean(text: str) -> str:
    return re.sub(r"[\s͏‌​­]+", " ", html.unescape(text or "")).strip(" .…")


def labels(v) -> list[str]:
    if isinstance(v, list):
        return v
    return re.findall(r"[A-Z_0-9]+", str(v or ""))


def item(m: dict) -> dict:
    name, addr = parseaddr(m.get("from", ""))
    lab = labels(m.get("labels"))
    return {"id": m.get("id"), "thread": m.get("threadId"), "from": name or addr, "address": addr,
            "subject": m.get("subject") or "(no subject)", "date": m.get("date", ""), "snippet": clean(m.get("snippet"))[:240],
            "unread": "UNREAD" in lab, "starred": "STARRED" in lab, "inbox": "INBOX" in lab,
            "category": next((l.replace("CATEGORY_", "").lower() for l in lab if l.startswith("CATEGORY_")), "primary")}


def need_id(i: str) -> str:
    if not ID.fullmatch(i or ""):
        raise SystemExit(f"Not a Gmail message id: {i}")
    return i


def fail(err: str) -> int:
    print(err, file=sys.stderr)
    return 3


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["list", "get", "act", "reply"])
    ap.add_argument("args", nargs="*")
    ap.add_argument("--view", default="needs", choices=list(VIEWS))
    ap.add_argument("--max", type=int, default=30)
    a = ap.parse_args()

    if a.action == "list":
        msgs, err = gapi("gmail", "search", VIEWS[a.view], "--max", str(max(1, min(a.max, 100))))
        if err:
            return fail(err)
        print(json.dumps({"view": a.view, "query": VIEWS[a.view], "items": [item(m) for m in msgs or []]}, ensure_ascii=False))
        return 0

    mid = need_id(a.args[0] if a.args else "")
    if a.action == "get":
        m, err = gapi("gmail", "get", mid)
        if err:
            return fail(err)
        out = item(m)
        body = (m.get("body") or "").replace("\r\n", "\n").strip()
        if re.search(r"<(html|body|div|table|p|br)\b", body[:4000], re.I):
            body = html_to_text(body)
        out.update(to=m.get("to", ""), body=body[:60_000], body_missing=len(clean(body)) < 40)
        print(json.dumps(out, ensure_ascii=False))
        return 0

    if a.action == "act":
        what = (a.args[1] if len(a.args) > 1 else "").lower()
        if what not in ACTIONS:
            raise SystemExit(f"Action must be one of {', '.join(ACTIONS)}.")
        add, remove = ACTIONS[what]
        args = ["gmail", "modify", mid] + (["--add-labels", add] if add else []) + (["--remove-labels", remove] if remove else [])
        _, err = gapi(*args)
        if err and "exited 0" not in err:
            return fail(err)
        print(json.dumps({"id": mid, "done": what}))
        return 0

    body = sys.stdin.read().strip()
    if not body:
        raise SystemExit("The reply is empty.")
    res, err = gapi("gmail", "reply", mid, "--body", body[:20_000])
    if err and "exited 0" not in err:
        return fail(err)
    print(json.dumps({"id": mid, "sent": True, "result": res if isinstance(res, dict) else None}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
