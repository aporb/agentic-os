import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { validateToken } from "@/lib/auth";

/**
 * The daily brief (scripts/daily_brief.py): calendar, email that needs you, overnight work, priorities.
 *   GET  /api/brief    the last saved brief (instant)
 *   POST /api/brief    rebuild it now from Gmail and Calendar (a few seconds)
 */
const FILE = join(homedir(), ".hermes", "agentic-os", "brief.json");
const SCRIPT = join(process.cwd(), "scripts", "daily_brief.py");
const PYTHON = process.env.AGENTIC_OS_PYTHON || (process.platform === "win32" ? "python" : "python3");

function cached() {
  try {
    return JSON.parse(readFileSync(FILE, "utf8"));
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(cached() ?? { none: true });
}

export async function POST(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const out = await new Promise<string>((resolve, reject) =>
      execFile(PYTHON, [SCRIPT], { timeout: 120_000, windowsHide: true, maxBuffer: 8 << 20, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
        (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim().split("\n").pop())) : resolve(stdout))));
    return NextResponse.json(JSON.parse(out));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, ...(cached() ?? {}) }, { status: 500 });
  }
}
