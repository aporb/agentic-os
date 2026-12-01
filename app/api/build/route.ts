import { NextRequest, NextResponse } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { validateToken } from "@/lib/auth";

/**
 * Progress of the assistant's current or last build, written by
 * scripts/build-status.mjs (used by the `rebuild-from-teardown` skill) into
 * ~/.hermes/agentic-os/build/current.json. Read-only: builds are started by the
 * assistant, never from the Console.
 */
const BUILD = join(homedir(), ".hermes", "agentic-os", "build", "current.json");

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!existsSync(BUILD)) return NextResponse.json({ status: "none" });
  try {
    return NextResponse.json(JSON.parse(readFileSync(BUILD, "utf8")));
  } catch {
    return NextResponse.json({ status: "none" });
  }
}
