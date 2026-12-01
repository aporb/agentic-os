#!/usr/bin/env python3
"""Pick the best local model this machine can run, and pull it.

Used by the `brain-switch` skill. Reads GPU memory, RAM and free disk, checks the
real download size of each candidate in the Ollama registry, and names two picks:
the best standard model and the best uncensored (abliterated) one. Standard library only.

  python model_pick.py                  recommendation (human-readable)
  python model_pick.py --json           same, as JSON
  python model_pick.py pull best        pull the standard pick
  python model_pick.py pull uncensored  pull the uncensored pick
  python model_pick.py pull <tag>       pull any tag, e.g. qwen3.5:27b

"Fits" means the whole model plus a 64k context sits in GPU memory (fast). "Spills"
means part of it runs from system RAM: it works, several times slower.
Every candidate supports tool calling, which Hermes needs.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import ctypes
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

GB = 1024 ** 3
OLLAMA = (os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/")
if not OLLAMA.startswith("http"):
    OLLAMA = f"http://{OLLAMA}"
REGISTRY = "https://registry.ollama.ai/v2"

# Best first within each list. Tool-capable families only (Hermes runs on tool calls).
STANDARD = ["qwen3.5:122b", "qwen3.8:27b", "qwen3.5:27b", "qwen3.5:35b", "qwen3.5:9b", "qwen3.5:4b", "qwen3.5:2b"]
UNCENSORED = ["huihui_ai/qwen3.8-abliterated:27b", "huihui_ai/qwen3.5-abliterated:27b", "huihui_ai/qwen3-abliterated:32b",
              "huihui_ai/qwen3.5-abliterated:9b", "huihui_ai/qwen3-abliterated:14b", "huihui_ai/qwen3-abliterated:8b",
              "huihui_ai/qwen3.5-abliterated:4b"]
CTX_OVERHEAD = 1.5 * GB  # 64k KV cache + runtime; measured ~1.1 GB on qwen3.5:9b


# -- hardware ------------------------------------------------------------------

def ram_bytes() -> int:
    if sys.platform == "win32":
        class MS(ctypes.Structure):
            _fields_ = [("len", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong),
                        ("avail", ctypes.c_ulonglong), ("pt", ctypes.c_ulonglong), ("pa", ctypes.c_ulonglong),
                        ("vt", ctypes.c_ulonglong), ("va", ctypes.c_ulonglong), ("ve", ctypes.c_ulonglong)]
        m = MS()
        m.len = ctypes.sizeof(MS)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
        return int(m.total)
    if sys.platform == "darwin":
        return int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True).stdout.strip() or 0)
    return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")


def gpus() -> list[dict]:
    """[{name, vram}] for discrete GPUs. Apple silicon reports unified memory (~75% usable)."""
    out: list[dict] = []
    if shutil.which("nvidia-smi"):
        r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True)
        for line in r.stdout.splitlines():
            name, _, mib = line.rpartition(",")
            if mib.strip().isdigit():
                out.append({"name": name.strip(), "vram": int(mib) * 1024 * 1024})
        if out:
            return out
    if sys.platform == "win32":
        import winreg
        key = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
        try:
            root = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key)
        except OSError:
            return out
        for i in range(32):
            try:
                with winreg.OpenKey(root, f"{i:04d}") as k:
                    name = winreg.QueryValueEx(k, "DriverDesc")[0]
                    vram = winreg.QueryValueEx(k, "HardwareInformation.qwMemorySize")[0]
                    if isinstance(vram, bytes):
                        vram = int.from_bytes(vram, "little")
                    if vram > GB:  # skip virtual / basic display adapters
                        out.append({"name": name, "vram": int(vram)})
            except OSError:
                continue
    elif sys.platform == "darwin" and platform.machine() == "arm64":
        out.append({"name": "Apple silicon (unified memory)", "vram": int(ram_bytes() * 0.75)})
    else:
        for card in Path("/sys/class/drm").glob("card*/device/mem_info_vram_total"):
            try:
                out.append({"name": card.parent.parent.name, "vram": int(card.read_text().strip())})
            except (OSError, ValueError):
                pass
    return out


def models_dir() -> Path:
    return Path(os.environ.get("OLLAMA_MODELS") or Path.home() / ".ollama" / "models")


def free_disk() -> int:
    d = models_dir()
    while not d.exists() and d != d.parent:
        d = d.parent
    return shutil.disk_usage(d).free


# -- registry ------------------------------------------------------------------

def size_of(tag: str) -> int | None:
    name, _, ver = tag.partition(":")
    repo = name if "/" in name else f"library/{name}"
    req = urllib.request.Request(f"{REGISTRY}/{repo}/manifests/{ver or 'latest'}",
                                 headers={"Accept": "application/vnd.docker.distribution.manifest.v2+json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            m = json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError):
        return None
    return sum(l.get("size", 0) for l in m.get("layers", [])) or None


def pulled() -> set[str] | None:
    try:
        with urllib.request.urlopen(f"{OLLAMA}/api/tags", timeout=4) as r:
            return {m["name"] for m in json.loads(r.read().decode("utf-8")).get("models", [])}
    except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError):
        return None


# -- recommendation ------------------------------------------------------------

def gb(n: float) -> str:
    return f"{n / GB:.1f} GB"


def rate(tags: list[str], sizes: dict, vram: int, ram: int, disk: int, have: set[str]) -> list[dict]:
    rows = []
    for t in tags:
        s = sizes.get(t)
        if not s:
            continue
        need = s * 1.05 + CTX_OVERHEAD
        fit = "fits" if need <= vram else "spills" if need <= vram + ram * 0.5 else "too big"
        rows.append({"tag": t, "download": round(s / GB, 1), "needs": round(need / GB, 1), "fit": fit,
                     "pulled": t in have or f"{t}-64k" in have, "disk_ok": s < disk - 5 * GB})
    return rows


def pick(rows: list[dict]) -> dict:
    fast = next((r for r in rows if r["fit"] == "fits" and (r["disk_ok"] or r["pulled"])), None)
    big = next((r for r in rows if r["fit"] == "spills" and (r["disk_ok"] or r["pulled"])), None)
    if fast and big and rows.index(big) > rows.index(fast):
        big = None  # the fast pick is already the better model
    return {"best": fast, "bigger_but_slow": big}


def recommend() -> dict:
    cards = gpus()
    vram = max((g["vram"] for g in cards), default=0)
    ram, disk = ram_bytes(), free_disk()
    with cf.ThreadPoolExecutor(8) as ex:
        sizes = dict(zip(STANDARD + UNCENSORED, ex.map(size_of, STANDARD + UNCENSORED)))
    have = pulled()
    std, unc = rate(STANDARD, sizes, vram, ram, disk, have or set()), rate(UNCENSORED, sizes, vram, ram, disk, have or set())
    return {"gpu": [{"name": g["name"], "vram_gb": round(g["vram"] / GB, 1)} for g in cards],
            "ram_gb": round(ram / GB, 1), "free_disk_gb": round(disk / GB, 1), "ollama": "up" if have is not None else "not running",
            "standard": pick(std), "uncensored": pick(unc), "candidates": {"standard": std, "uncensored": unc},
            "registry_reachable": any(sizes.values())}


def describe(r: dict) -> str:
    gpu = ", ".join(f"{g['name']} ({g['vram_gb']} GB)" for g in r["gpu"]) or "no dedicated GPU found (CPU only)"
    lines = [f"Machine: {gpu}; {r['ram_gb']} GB RAM; {r['free_disk_gb']} GB free disk. Ollama {r['ollama']}.", ""]
    if not r["registry_reachable"]:
        return "\n".join(lines + ["Can't reach the Ollama registry to check model sizes. Check the connection and try again."])
    for label, key in (("Best local model", "standard"), ("Best uncensored local model", "uncensored")):
        p = r[key]
        b = p["best"]
        lines.append(f"{label}: " + (f"{b['tag']} ({b['download']} GB download, runs fully on the GPU)"
                                       + (" [already pulled]" if b["pulled"] else "") if b else "nothing fits in GPU memory"))
        if p["bigger_but_slow"]:
            s = p["bigger_but_slow"]
            lines.append(f"  Bigger option: {s['tag']} ({s['download']} GB) spills into system RAM, several times slower.")
    return "\n".join(lines)


def pull(tag: str) -> int:
    print(f"Pulling {tag} ...", flush=True)
    req = urllib.request.Request(f"{OLLAMA}/api/pull", data=json.dumps({"model": tag}).encode(),
                                 headers={"content-type": "application/json"}, method="POST")
    last = ""
    try:
        with urllib.request.urlopen(req, timeout=None) as r:
            for raw in r:
                ev = json.loads(raw.decode("utf-8", "replace") or "{}")
                if ev.get("error"):
                    print(f"Pull failed: {ev['error']}", file=sys.stderr)
                    return 1
                st = ev.get("status", "")
                if ev.get("total") and ev.get("completed"):
                    pct = int(ev["completed"] * 100 / ev["total"])
                    st = f"{st} {pct}%"
                    if pct % 10:
                        continue
                if st != last:
                    print(st, flush=True)
                    last = st
    except (urllib.error.URLError, ConnectionError) as e:
        print(f"Ollama is not running ({e}). Start it, or install it from https://ollama.com.", file=sys.stderr)
        return 3
    print(json.dumps({"pulled": tag, "next": f'brain_switch.py local "{tag}"'}))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", nargs="?", default="recommend", choices=["recommend", "pull"])
    ap.add_argument("target", nargs="?", help="best | uncensored | <ollama tag>")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.action == "recommend":
        r = recommend()
        print(json.dumps(r, indent=2) if a.json else describe(r))
        return 0
    target = (a.target or "best").strip()
    if target in ("best", "standard", "uncensored", "abliterated"):
        r = recommend()
        b = r["uncensored" if target in ("uncensored", "abliterated") else "standard"]["best"]
        if not b:
            print("Nothing in the list fits this machine's GPU memory. Name a tag to pull it anyway.", file=sys.stderr)
            return 5
        target = b["tag"]
    if not re.fullmatch(r"[\w./-]+(:[\w.-]+)?", target):
        print(f"'{target}' isn't an Ollama tag.", file=sys.stderr)
        return 2
    return pull(target)


if __name__ == "__main__":
    sys.exit(main())
