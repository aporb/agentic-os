import { NextRequest, NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import { getOrCreateToken, validateToken } from "@/lib/auth";
import { readProgress, renderTeardown, snapshotPath } from "@/lib/teardowns";

/**
 * Teardown status for the Brain view. Read-only: teardowns are started by the
 * assistant (the `teardown` skill runs scripts/teardown.mjs), not from the Console.
 *   GET                 → live progress of the current/last teardown
 *   GET ?note=<slug>    → rendered teardown note (HTML) for the reader
 *   GET ?img=<slug>&t=<token> → the teardown snapshot PNG (<img> can't send headers)
 */
export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const img = req.nextUrl.searchParams.get("img");
  if (img) {
    const p = snapshotPath(img);
    if (!p) return new NextResponse("not found", { status: 404 });
    return new NextResponse(new Uint8Array(readFileSync(p)), {
      headers: { "content-type": "image/png", "cache-control": "no-store" },
    });
  }

  const note = req.nextUrl.searchParams.get("note");
  if (note) {
    const r = await renderTeardown(note, getOrCreateToken());
    return r ? NextResponse.json(r) : NextResponse.json({ error: "not found" }, { status: 404 });
  }

  return NextResponse.json(readProgress());
}
