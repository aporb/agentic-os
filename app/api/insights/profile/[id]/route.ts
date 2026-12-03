import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth";
import { getProfileDeepDive } from "@/lib/insights";

/**
 * GET /api/insights/profile/{id}
 *
 * Returns deep dive for a specific profile.
 * Requires the session token (see lib/auth.ts), as do the other authenticated /api routes.
 */
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    const data = getProfileDeepDive(id);
    if (!data) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch (err) {
    console.error("[api/insights/profile]", err);
    return NextResponse.json(
      { error: "Failed to load profile deep dive", detail: String(err) },
      { status: 500 }
    );
  }
}
