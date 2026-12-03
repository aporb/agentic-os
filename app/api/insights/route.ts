import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth";
import { getInsights } from "@/lib/insights";

/**
 * GET /api/insights
 *
 * Returns live multi-profile dashboard data with deep intelligence.
 * Requires the session token (see lib/auth.ts), as do the other authenticated /api routes.
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const data = getInsights();
    return NextResponse.json(data);
  } catch (err) {
    console.error("[api/insights]", err);
    return NextResponse.json(
      { error: "Failed to load insights", detail: String(err) },
      { status: 500 }
    );
  }
}
