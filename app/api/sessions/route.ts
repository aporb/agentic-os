import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { validateToken } from "@/lib/auth";

/**
 * Coding-agent sessions (Claude Code / Codex) run by scripts/agent_session.py.
 *   GET  /api/sessions              recent sessions, newest first (live state files)
 *   GET  /api/sessions?id=…         one session with all its steps
 *   POST /api/sessions              { agent, dir, task, title? }  start one
 *   POST /api/sessions?stop=…       stop a running one
 */
const DIR = join(homedir(), ".hermes", "agentic-os", "sessions");
const SCRIPT = join(process.cwd(), "scripts", "agent_session.py");
const PYTHON = process.env.AGENTIC_OS_PYTHON || (process.platform === "win32" ? "python" : "python3");
const ID = /^[a-z0-9-]{6,40}$/;

function run(args: string[], timeout = 30_000): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(PYTHON, [SCRIPT, ...args], { timeout, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
      (err, out, errOut) => (err ? reject(new Error((errOut || err.message).trim().split("\n").pop())) : resolve(out))));
}

function read(id: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(join(DIR, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    if (!ID.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
    const s = read(id);
    return s ? NextResponse.json(s) : NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (!existsSync(DIR)) return NextResponse.json({ sessions: [] });
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({ f, t: statSync(join(DIR, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 30);
  const sessions = files
    .map(({ f }) => read(f.replace(/\.json$/, "")))
    .filter(Boolean)
    .map((s) => {
      const x = s as Record<string, unknown> & { steps?: unknown[] };
      return { ...x, steps: (x.steps ?? []).slice(-6) };
    });
  return NextResponse.json({ sessions });
}

export async function POST(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stop = req.nextUrl.searchParams.get("stop");
  try {
    if (stop) {
      if (!ID.test(stop)) return NextResponse.json({ error: "bad id" }, { status: 400 });
      return NextResponse.json(JSON.parse(await run(["stop", stop], 40_000)));
    }
    const { agent, dir, task, title } = (await req.json().catch(() => ({}))) as { agent?: string; dir?: string; task?: string; title?: string };
    if (agent !== "codex" && agent !== "claude") return NextResponse.json({ error: "Pick Codex or Claude Code." }, { status: 400 });
    if (!task?.trim()) return NextResponse.json({ error: "Say what the agent should do." }, { status: 400 });
    if (!dir?.trim() || !existsSync(dir.trim())) return NextResponse.json({ error: "That folder doesn't exist." }, { status: 400 });
    const args = ["start", "--agent", agent, "--dir", dir.trim(), task.trim().slice(0, 8000)];
    if (title?.trim()) args.push("--title", title.trim().slice(0, 100));
    return NextResponse.json(JSON.parse(await run(args)));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
