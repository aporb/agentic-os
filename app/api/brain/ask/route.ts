import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth";
import { hermes } from "@/lib/hermes";

/** Command bar → Hermes. One short spoken-style reply back for the caption strip. */
export async function POST(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { text, history } = (await req.json()) as { text?: string; history?: unknown };
  if (!text?.trim()) return NextResponse.json({ error: "empty" }, { status: 400 });
  // Short rolling context from the mic dock so follow-ups ("and the other one?") make sense.
  const turns = Array.isArray(history)
    ? history
        .filter((t): t is { role: "user" | "assistant"; content: string } =>
          !!t && (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
        .slice(-8)
        .map((t) => ({ role: t.role, content: t.content.slice(0, 2000) }))
    : [];
  try {
    const reply = await hermes().chat(text.trim(), {
      history: turns,
      systemPrompt:
        "You are being addressed from the Brain view command bar of the Agentic OS Console. " +
        "Reply in one to three short plain-text sentences, no markdown. " +
        "For 'reverse engineer <site>' requests, use the teardown skill; its live progress shows on screen.",
    });
    return NextResponse.json({ reply });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
