import { NextRequest, NextResponse } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { validateToken } from "@/lib/auth";

/**
 * The assistant's live turn, mirrored by the `agentic-os-live` Hermes plugin
 * (hermes/plugins/agentic-os-live) into ~/.hermes/agentic-os/live.json.
 * Read-only: the Console shows what the assistant is doing, it never talks to it.
 */
const LIVE = join(homedir(), ".hermes", "agentic-os", "live.json");

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!existsSync(LIVE)) return NextResponse.json({ state: "idle", installed: false });
  try {
    return NextResponse.json({ ...JSON.parse(readFileSync(LIVE, "utf8")), installed: true });
  } catch {
    return NextResponse.json({ state: "idle", installed: true });
  }
}
