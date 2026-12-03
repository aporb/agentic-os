import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth";
import { getInsights, generateHTMLReport } from "@/lib/insights";

/**
 * GET /api/insights/export
 *
 * Returns a standalone HTML report string.
 * Requires the session token (see lib/auth.ts), as do the other authenticated /api routes.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const data = getInsights();
    const html = generateHTMLReport(data);
    return NextResponse.json({ html, generatedAt: data.timestamp });
  } catch (err) {
    console.error("[api/insights/export]", err);
    return NextResponse.json(
      { error: "Failed to export", detail: String(err) },
      { status: 500 }
    );
  }
}
