import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { validateToken } from "@/lib/auth";
import { hermes } from "@/lib/hermes";

/**
 * Inbox (scripts/inbox.py over Hermes' Gmail access) plus reply drafts from the assistant.
 *   GET  /api/inbox?view=needs|unread|inbox|starred     message list
 *   GET  /api/inbox?id=…                                one message with its text body
 *   POST /api/inbox { op: "act", id, what }             archive | read | unread | star | unstar
 *   POST /api/inbox { op: "draft", id, instruction? }   the assistant drafts a reply (nothing is sent)
 *   POST /api/inbox { op: "send", id, body }            sends the reply; only called after the user presses Send
 */
const SCRIPT = join(process.cwd(), "scripts", "inbox.py");
const PYTHON = process.env.AGENTIC_OS_PYTHON || (process.platform === "win32" ? "python" : "python3");
const ID = /^[0-9a-f]{8,40}$/;
const VIEWS = new Set(["needs", "unread", "inbox", "starred"]);
const WHAT = new Set(["archive", "read", "unread", "star", "unstar"]);

function run(args: string[], input?: string, timeout = 60_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(PYTHON, [SCRIPT, ...args], { timeout, windowsHide: true, maxBuffer: 16 << 20, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
      (err, out, errOut) => (err ? reject(new Error((errOut || err.message).trim().split("\n").pop())) : resolve(out)));
    if (input !== undefined) { child.stdin?.end(input, "utf8"); }
  });
}

const fail = (e: unknown, status = 502) => NextResponse.json({ error: (e as Error).message }, { status });

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  try {
    const id = sp.get("id");
    if (id) {
      if (!ID.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
      return NextResponse.json(JSON.parse(await run(["get", id])));
    }
    const view = sp.get("view") ?? "needs";
    if (!VIEWS.has(view)) return NextResponse.json({ error: "bad view" }, { status: 400 });
    return NextResponse.json(JSON.parse(await run(["list", "--view", view, "--max", "40"])));
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { op?: string; id?: string; what?: string; instruction?: string; body?: string };
  if (!b.id || !ID.test(b.id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  try {
    if (b.op === "act") {
      if (!b.what || !WHAT.has(b.what)) return NextResponse.json({ error: "bad action" }, { status: 400 });
      return NextResponse.json(JSON.parse(await run(["act", b.id, b.what])));
    }
    if (b.op === "send") {
      const body = (b.body ?? "").trim();
      if (!body) return NextResponse.json({ error: "The reply is empty." }, { status: 400 });
      return NextResponse.json(JSON.parse(await run(["reply", b.id], body.slice(0, 20_000))));
    }
    if (b.op === "draft") {
      const m = JSON.parse(await run(["get", b.id])) as { from: string; address: string; subject: string; date: string; body: string; snippet: string; body_missing: boolean };
      const text = (m.body_missing ? m.snippet : m.body).slice(0, 8000);
      const ask = [
        `Draft my reply to this email.`,
        b.instruction?.trim() ? `What I want to say: ${b.instruction.trim().slice(0, 1000)}` : `Write the reply you'd recommend; keep it short.`,
        ``,
        `From: ${m.from} <${m.address}>`,
        `Subject: ${m.subject}`,
        `Date: ${m.date}`,
        ``,
        text,
      ].join("\n");
      const draft = await hermes().chat(ask, {
        systemPrompt:
          "You draft email replies for the user, in their voice: plain, direct, warm, no corporate filler. " +
          "Return only the reply body as plain text: no subject line, no quoted original, no markdown, no notes to the user. " +
          "Use what you know about the user and their business (memory, profile) when it helps. " +
          "Never invent facts, prices, dates or commitments; leave a clear [placeholder] instead. Sign off with the user's first name if you know it.",
      });
      return NextResponse.json({ draft: draft.trim() });
    }
    return NextResponse.json({ error: "unknown op" }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
