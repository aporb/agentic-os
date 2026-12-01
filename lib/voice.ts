/**
 * The assistant's voice in the Console. Speech is rendered by Hermes' own
 * text_to_speech tool under the profile the Console reports on, so the Console
 * sounds exactly like the assistant does in Hermes voice mode (same provider,
 * same voice, local Piper or otherwise). The Console never picks a voice itself.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { hermesHome, hermesRoot, profileInfo } from "./hermes-profile";

export const MAX_SPEECH_CHARS = 1500;

const SCRIPT = `
import json, sys
sys.stdin.reconfigure(encoding="utf-8")
from tools.tts_tool import text_to_speech_tool
r = text_to_speech_tool(text=sys.stdin.read())
print(r if isinstance(r, str) else json.dumps(r))
`;

function hermesPython(): { python: string; cwd: string } | null {
  const cwd = join(hermesRoot(), "hermes-agent");
  for (const p of [join(cwd, "venv", "Scripts", "python.exe"), join(cwd, "venv", "bin", "python")]) {
    if (existsSync(p)) return { python: p, cwd };
  }
  return null;
}

/** Last switch recorded by scripts/voice_switch.py (the `voice-switch` skill). */
function switchState(): { engine?: string; id?: string; name?: string; local?: boolean } {
  try {
    return JSON.parse(readFileSync(join(homedir(), ".hermes", "agentic-os", "voice.json"), "utf8"));
  } catch {
    return {};
  }
}

const LOCAL_ENGINES = new Set(["piper", "voicestudio", "neutts", "kittentts"]);

export function voiceStatus() {
  const { profile, tts } = profileInfo();
  const s = switchState();
  const same = !!tts.provider && s.engine === tts.provider;
  return {
    profile,
    ...tts,
    // Providers keep the voice under different keys (piper: voice, elevenlabs: voice_id, command: providers.<name>.voice).
    voice: tts.voice ?? (same ? s.id ?? null : null),
    name: same ? s.name ?? null : tts.voice,
    local: tts.provider ? LOCAL_ENGINES.has(tts.provider) : false,
    available: hermesPython() !== null && tts.provider !== null,
  };
}

const MIME: Record<string, string> = { ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".opus": "audio/ogg" };
const cache = new Map<string, { audio: Buffer; type: string }>();

/** Render `text` with the assistant's voice. Throws with a readable message on failure. */
export async function speak(text: string): Promise<{ audio: Buffer; type: string }> {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_SPEECH_CHARS);
  if (!clean) throw new Error("nothing to say");
  const py = hermesPython();
  if (!py) throw new Error("Hermes Python runtime not found");

  const key = createHash("sha1").update(`${hermesHome()}|${voiceStatus().provider}|${voiceStatus().voice}|${clean}`).digest("hex");
  const hit = cache.get(key);
  if (hit) return hit;

  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(py.python, ["-c", SCRIPT], {
      cwd: py.cwd,
      env: { ...process.env, HERMES_HOME: hermesHome(), PYTHONIOENCODING: "utf-8" },
      windowsHide: true,
    });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("speech timed out")); }, 60_000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim().split("\n").pop() || `speech exited ${code}`));
    });
    child.stdin.end(clean, "utf8");
  });

  const line = out.trim().split("\n").reverse().find((l) => l.startsWith("{"));
  const r = line ? (JSON.parse(line) as { success?: boolean; file_path?: string; error?: string }) : null;
  if (!r?.success || !r.file_path || !existsSync(r.file_path)) throw new Error(r?.error ?? "speech failed");

  const result = { audio: readFileSync(r.file_path), type: MIME[extname(r.file_path).toLowerCase()] ?? "audio/mpeg" };
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
