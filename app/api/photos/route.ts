import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { validateToken } from "@/lib/auth";

/**
 * Magic photo search for the Library page, backed by scripts/photo_index.py
 * (captions written by a local vision model). Read-only.
 *   GET /api/photos?q=burger        matches, best first
 *   GET /api/photos?img=<id>        the image file itself
 *   GET /api/photos                 index status
 */
const SCRIPT = join(process.cwd(), "scripts", "photo_index.py");
const PYTHON = process.env.AGENTIC_OS_PYTHON || (process.platform === "win32" ? "python" : "python3");
const MIME: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp",
};

function run(args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(PYTHON, [SCRIPT, ...args], { timeout: 20_000, windowsHide: true, maxBuffer: 8 << 20 }, (err, out, errOut) =>
      err ? reject(new Error((errOut || err.message).trim().split("\n").pop())) : resolve(out)));
}

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  try {
    const img = sp.get("img");
    if (img) {
      if (!/^\d+$/.test(img)) return NextResponse.json({ error: "bad id" }, { status: 400 });
      const path = (await run(["path", img])).trim();
      const type = MIME[extname(path).toLowerCase()];
      if (!type || !existsSync(path) || statSync(path).size > 30 << 20) return NextResponse.json({ error: "not found" }, { status: 404 });
      return new NextResponse(readFileSync(path), { headers: { "content-type": type, "cache-control": "private, max-age=3600" } });
    }
    const q = (sp.get("q") ?? "").slice(0, 200);
    if (q.trim()) return NextResponse.json({ results: JSON.parse(await run(["search", q, "--json", "-n", "60"])) });
    return NextResponse.json(JSON.parse(await run(["status", "--json"])));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
