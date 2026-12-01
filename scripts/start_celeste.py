"""Start, stop, or restart the Celeste stack: Hermes gateway (8642) and Console (18443).

Usage:
  python start_celeste.py            start anything not already up (default)
  python start_celeste.py stop       kill whatever holds 8642 / 18443
  python start_celeste.py restart    stop, then start
  python start_celeste.py stop console   (or: gateway) target one service

A port held by a process that no longer answers HTTP (a zombie) is cleared
automatically on start. Kills use ctypes TerminateProcess on the port holder
and its child tree, because taskkill/Stop-Process fail on these node zombies.
"""
import ctypes
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser

HERMES = os.path.join(os.environ["LOCALAPPDATA"], "hermes")
VENV = os.path.join(HERMES, "hermes-agent", "venv", "Scripts")
NODE = os.path.join(HERMES, "node", "node.exe")
CONSOLE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # the repo this script lives in
LOGS = os.path.join(HERMES, "profiles", "jarvis", "logs")
DETACHED = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
NO_WINDOW = 0x08000000

SERVICES = {
    "gateway": (8642, [os.path.join(VENV, "hermes.exe"), "-p", "jarvis", "gateway", "run", "--accept-hooks"], None),
    "console": (18443, [NODE, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "18443"], CONSOLE),
}


def listening(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def responsive(port: int) -> bool:
    """True if something on the port answers HTTP at all (any status code)."""
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=15)
        return True
    except urllib.error.HTTPError:
        return True
    except Exception:
        return False


def port_pids(port: int) -> set[int]:
    out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True,
                         creationflags=NO_WINDOW).stdout
    pids = set()
    for line in out.splitlines():
        m = re.match(rf"\s*TCP\s+\S+:{port}\s+\S+\s+LISTENING\s+(\d+)", line)
        if m and m.group(1) != "0":
            pids.add(int(m.group(1)))
    return pids


def child_tree(root: int) -> list[int]:
    """root plus all descendants, children first, via a Toolhelp snapshot."""
    class PE(ctypes.Structure):
        _fields_ = [("dwSize", ctypes.c_ulong), ("cntUsage", ctypes.c_ulong),
                    ("th32ProcessID", ctypes.c_ulong), ("th32DefaultHeapID", ctypes.c_void_p),
                    ("th32ModuleID", ctypes.c_ulong), ("cntThreads", ctypes.c_ulong),
                    ("th32ParentProcessID", ctypes.c_ulong), ("pcPriClassBase", ctypes.c_long),
                    ("dwFlags", ctypes.c_ulong), ("szExeFile", ctypes.c_char * 260)]
    k32 = ctypes.windll.kernel32
    k32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    snap = k32.CreateToolhelp32Snapshot(0x2, 0)
    parents: dict[int, list[int]] = {}
    pe = PE()
    pe.dwSize = ctypes.sizeof(PE)
    ok = k32.Process32First(ctypes.c_void_p(snap), ctypes.byref(pe))
    while ok:
        parents.setdefault(pe.th32ParentProcessID, []).append(pe.th32ProcessID)
        ok = k32.Process32Next(ctypes.c_void_p(snap), ctypes.byref(pe))
    k32.CloseHandle(ctypes.c_void_p(snap))
    order: list[int] = []

    def walk(pid: int, seen: set[int]) -> None:
        for c in parents.get(pid, []):
            if c not in seen and c != pid:
                seen.add(c)
                walk(c, seen)
        order.append(pid)

    walk(root, {root})
    return order


def terminate(pid: int) -> bool:
    k32 = ctypes.windll.kernel32
    k32.OpenProcess.restype = ctypes.c_void_p
    h = k32.OpenProcess(0x0001 | 0x00100000, False, pid)  # PROCESS_TERMINATE | SYNCHRONIZE
    if not h:
        h = k32.OpenProcess(0x1F0FFF, False, pid)  # PROCESS_ALL_ACCESS fallback
    if not h:
        return False
    ok = bool(k32.TerminateProcess(ctypes.c_void_p(h), 1))
    k32.WaitForSingleObject(ctypes.c_void_p(h), 5000)
    k32.CloseHandle(ctypes.c_void_p(h))
    return ok


def free_port(name: str, port: int) -> bool:
    for attempt in range(3):
        pids = port_pids(port)
        if not pids:
            return True
        for pid in pids:
            for p in child_tree(pid):
                terminate(p)
            print(f"{name:15} killed pid {pid} (and children) on {port}")
        time.sleep(1.5)
    left = port_pids(port)
    if left:
        print(f"{name:15} STILL HELD by {sorted(left)} on {port}; try running this as Administrator")
    return not left


def stop(names: list[str]) -> None:
    for n in names:
        free_port(n, SERVICES[n][0])


def start(names: list[str]) -> None:
    os.makedirs(LOGS, exist_ok=True)
    for n in names:
        port, cmd, cwd = SERVICES[n]
        if listening(port):
            if responsive(port):
                print(f"{n:15} already up on {port}")
                continue
            print(f"{n:15} port {port} held but not answering: clearing zombie")
            if not free_port(n, port):
                continue
        log = open(os.path.join(LOGS, f"celeste-{n}.log"), "w")
        subprocess.Popen(cmd, cwd=cwd, stdout=log, stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL, creationflags=DETACHED)
        print(f"{n:15} starting on {port}")
    ports = [SERVICES[n][0] for n in names]
    deadline = time.time() + 120
    while time.time() < deadline and not all(listening(p) for p in ports):
        time.sleep(1)
    for n in names:
        port = SERVICES[n][0]
        print(f"{n:15} {'ready' if listening(port) else 'NOT READY (see logs in ' + LOGS + ')'}")


def open_app_window(url: str = "http://127.0.0.1:18443/") -> None:
    """Open the Console in its own app window (no tabs, no address bar), Edge or Chrome."""
    roots = [os.environ.get(k, "") for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    candidates = [os.path.join(r, *p) for r in roots if r for p in (
        ("Microsoft", "Edge", "Application", "msedge.exe"),
        ("Google", "Chrome", "Application", "chrome.exe"),
    )]
    for exe in candidates:
        if os.path.exists(exe):
            subprocess.Popen([exe, f"--app={url}", "--window-size=1440,900"], creationflags=DETACHED)
            return
    webbrowser.open(url)


def main() -> None:
    args = [a.lower() for a in sys.argv[1:]]
    action = args[0] if args and args[0] in ("start", "stop", "restart", "app") else "start"
    names = [a for a in args if a in SERVICES] or list(SERVICES)
    if action == "app":  # desktop shortcut: bring everything up, then open the app window
        start(list(SERVICES))
        if listening(18443):
            open_app_window()
        return
    if action in ("stop", "restart"):
        stop(names)
    if action in ("start", "restart"):
        start(names)
        if action == "start" and "console" in names and listening(18443):
            webbrowser.open("http://127.0.0.1:18443/")


if __name__ == "__main__":
    main()
