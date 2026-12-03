#!/usr/bin/env python3
"""Connect Hermes' Google Workspace skill with only the access you choose.

Hermes' own setup (skills/productivity/google-workspace/scripts/setup.py) always asks
Google for Gmail, Calendar, Drive, Docs, Sheets and Contacts. This runs that same
setup with a narrower scope list, so the consent screen asks only for what you picked.
Hermes' API wrapper uses whatever scopes the saved token has, so nothing else changes.

Run it with Hermes' Python (it has the Google libraries) and HERMES_HOME set to the
profile, e.g. the assistant's profile:

  python google_connect.py auth-url  [--services email,calendar]   print the Google sign-in link
  python google_connect.py auth-code "<redirected URL or code>"     finish sign-in, save the token
  python google_connect.py check                                    AUTHENTICATED or not
  python google_connect.py revoke                                   sign out and delete the token

Services: email (read, send, label), calendar, drive, docs, sheets, contacts.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

SERVICES = {
    "email": ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send",
              "https://www.googleapis.com/auth/gmail.modify"],
    "calendar": ["https://www.googleapis.com/auth/calendar"],
    "drive": ["https://www.googleapis.com/auth/drive"],
    "docs": ["https://www.googleapis.com/auth/documents"],
    "sheets": ["https://www.googleapis.com/auth/spreadsheets"],
    "contacts": ["https://www.googleapis.com/auth/contacts.readonly"],
}


def hermes_setup():
    roots = [Path(os.environ.get("LOCALAPPDATA", "")) / "hermes" / "hermes-agent", Path.home() / ".hermes" / "hermes-agent"]
    for r in roots:
        d = r / "skills" / "productivity" / "google-workspace" / "scripts"
        if (d / "setup.py").exists():
            sys.path.insert(0, str(d))
            import setup  # Hermes' module; paths come from HERMES_HOME
            return setup
    raise SystemExit("Hermes' google-workspace skill isn't installed.")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["auth-url", "auth-code", "check", "revoke"])
    ap.add_argument("code", nargs="?")
    ap.add_argument("--services", default="email,calendar")
    a = ap.parse_args()
    if not os.environ.get("HERMES_HOME"):
        print("Set HERMES_HOME to the Hermes profile folder first.", file=sys.stderr)
        return 2
    wanted = [s.strip() for s in a.services.split(",") if s.strip()]
    unknown = [s for s in wanted if s not in SERVICES]
    if unknown:
        print(f"Unknown service(s): {', '.join(unknown)}. Choose from {', '.join(SERVICES)}.", file=sys.stderr)
        return 2
    setup = hermes_setup()
    setup.SCOPES = [s for svc in wanted for s in SERVICES[svc]]
    if a.action == "auth-url":
        setup.get_auth_url()
    elif a.action == "auth-code":
        if not a.code:
            print("Paste the full redirected URL (or the code) as the argument.", file=sys.stderr)
            return 2
        setup.exchange_auth_code(a.code)
    elif a.action == "check":
        return 0 if setup.check_auth() else 1
    else:
        setup.revoke()
    return 0


if __name__ == "__main__":
    sys.exit(main())
