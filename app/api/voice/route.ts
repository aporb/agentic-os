import { NextRequest, NextResponse } from "next/server";
import { validateToken } from "@/lib/auth";
import { MAX_SPEECH_CHARS, speak, voiceStatus } from "@/lib/voice";

/**
 * The assistant's voice: text to speech only, with the voice configured in
 * Hermes. Used to read Console text aloud (teardown summaries, reports) and to
 * speak the voice dock's replies. Turns themselves go through /api/brain/ask.
 *   GET                  → { profile, provider, voice, auto, available }
 *   POST { text }        → audio (mp3/wav) rendered by Hermes' TTS
 */
export async function GET(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(voiceStatus());
}

export async function POST(req: NextRequest) {
  if (!validateToken(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  if (!text.trim()) return NextResponse.json({ error: "text required" }, { status: 400 });
  if (text.length > MAX_SPEECH_CHARS * 4) return NextResponse.json({ error: "text too long" }, { status: 413 });
  try {
    const { audio, type } = await speak(text);
    return new NextResponse(new Uint8Array(audio), { headers: { "content-type": type, "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
