#!/usr/bin/env python3
"""Install Agentic OS as a desktop app on Windows: Desktop and Start Menu shortcuts.

  python install_app.py            create (or refresh) both shortcuts
  python install_app.py remove     delete them

The shortcut runs `start_celeste.py app` without a console window: it starts the
Hermes gateway and the Console if they aren't running, then opens the Console in
its own app window. The icon is drawn by the Console (/app-icon/256), so the
Console must be running when you install. Standard library only.
"""
from __future__ import annotations

import os
import struct
import subprocess
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAME = "Agentic OS"
ICON = Path.home() / ".hermes" / "agentic-os" / "agentic-os.ico"
CONSOLE = "http://127.0.0.1:18443"


def shortcut_paths() -> list[Path]:
    desktop = Path(subprocess.run(["powershell", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
                                  capture_output=True, text=True).stdout.strip() or Path.home() / "Desktop")
    start_menu = Path(os.environ["APPDATA"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs"
    return [desktop / f"{NAME}.lnk", start_menu / f"{NAME}.lnk"]


def write_icon() -> None:
    """Wrap the Console's PNG icons in a .ico container (PNG-in-ICO, Vista+)."""
    images = []
    for px in (256, 64, 48, 32, 16):
        with urllib.request.urlopen(f"{CONSOLE}/app-icon/{px}", timeout=20) as r:
            images.append((px, r.read()))
    head = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries, blobs = b"", b""
    for px, png in images:
        dim = 0 if px >= 256 else px
        entries += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(png), offset + len(blobs))
        blobs += png
    ICON.parent.mkdir(parents=True, exist_ok=True)
    ICON.write_bytes(head + entries + blobs)


def make_shortcut(lnk: Path) -> None:
    pyw = Path(sys.executable).with_name("pythonw.exe")
    target = pyw if pyw.exists() else Path(sys.executable)
    ps = (
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:AOS_LNK);"
        "$s.TargetPath=$env:AOS_TARGET;$s.Arguments=$env:AOS_ARGS;$s.WorkingDirectory=$env:AOS_DIR;"
        "$s.IconLocation=$env:AOS_ICON;$s.Description='Open Agentic OS';$s.Save()"
    )
    env = dict(os.environ, AOS_LNK=str(lnk), AOS_TARGET=str(target), AOS_ARGS=f'"{HERE / "start_celeste.py"}" app',
               AOS_DIR=str(HERE.parent), AOS_ICON=f"{ICON},0")
    lnk.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], env=env, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"Couldn't create {lnk}: {r.stderr.strip()}")


def main() -> int:
    if sys.platform != "win32":
        print("Windows only. On macOS/Linux, open the Console in Chrome or Edge and use Install app.", file=sys.stderr)
        return 2
    links = shortcut_paths()
    if sys.argv[1:2] == ["remove"]:
        for lnk in links:
            lnk.unlink(missing_ok=True)
        print("Removed the Agentic OS shortcuts.")
        return 0
    try:
        write_icon()
    except OSError as e:
        print(f"The Console isn't answering on {CONSOLE} ({e}). Start it first: python scripts/start_celeste.py", file=sys.stderr)
        return 3
    for lnk in links:
        make_shortcut(lnk)
    print("Installed: " + " and ".join(str(l) for l in links))
    return 0


if __name__ == "__main__":
    sys.exit(main())
