import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { validateToken } from "@/lib/auth";

/**
 * The Memory page's backend, a thin wrapper over scripts/memory.py.
 *   GET    /api/memory              latest memories and chats, profile and sync state
 *   GET    /api/memory?q=pricing    keyword search across the whole vault
 *   POST   /api/memory              { text, title?, tags? }  save a memory, then re-index
 *   DELETE /api/memory?path=…       forget one saved memory (wiki/memories/ only), then re-index
 */
const SCRIPT = join(process.cwd(), "scripts", "memory.py");
const PYTHON = process.env.AGENTIC_OS_PYTHON || (process.platform === "win32" ? "python" : "python3");

function run(args: string[], timeout = 20_000, input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(PYTHON, [SCRIPT, ...args], { timeout, windowsHide: true, maxBuffer: 16 << 20, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
      (err, out, errOut) => (err ? reject(new Error((errOut || err.message).trim().split("\n").pop())) : resolve(out)));
    if (input !== undefined && child.stdin) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

const fail = (e: unknown, status = 500) => NextResponse.json({ error: (e as Error).message }, { status });

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 200).trim();
    if (q) return NextResponse.json({ results: JSON.parse(await run(["search", q])) });
    return NextResponse.json(JSON.parse(await run(["recent"])));
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { text, title, tags } = (await req.json().catch(() => ({}))) as { text?: string; title?: string; tags?: string[] };
  const body = (text ?? "").trim();
  if (!body) return NextResponse.json({ error: "Nothing to remember." }, { status: 400 });
  if (body.length > 20_000) return NextResponse.json({ error: "That's too long for one memory; save it as a wiki note instead." }, { status: 400 });
  const args = ["remember", "--stdin", "--index"];
  if (title?.trim()) args.push("--title", title.trim().slice(0, 120));
  for (const t of (tags ?? []).slice(0, 8)) {
    const tag = t.toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (tag) args.push("--tag", tag);
  }
  try {
    return NextResponse.json(JSON.parse((await run(args, 120_000, body)).trim().split("\n")[0]));
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const path = req.nextUrl.searchParams.get("path") ?? "";
  if (!/^wiki\/memories\/[^/\\]+\.md$/.test(path)) return NextResponse.json({ error: "Only saved memories can be forgotten." }, { status: 400 });
  try {
    return NextResponse.json(JSON.parse((await run(["forget", path, "--index"], 120_000)).trim().split("\n").pop() ?? "{}"));
  } catch (e) {
    return fail(e, 400);
  }
}
