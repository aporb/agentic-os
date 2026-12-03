"use client";

import { Square, Volume2 } from "lucide-react";
import { speakableFromHtml, useVoice } from "./use-voice";

/** "Read aloud" in the assistant's voice. Pass plain `text`, or `html` to read a teardown's summary and answer. */
export function SpeakButton({ token, text, html, label = "Read aloud", className }: {
  token: string; text?: string; html?: string; label?: string; className?: string;
}) {
  const v = useVoice(token);
  const go = () => {
    if (v.speaking) return v.stop();
    const t = text ?? (html ? speakableFromHtml(html) : "");
    if (t) void v.speak(t);
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={go} className={className ?? "inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs hover:bg-muted"}>
        {v.speaking ? <Square className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
        {v.speaking ? "Stop" : label}
      </button>
      {v.error && <span className="text-xs text-destructive">{v.error}</span>}
    </span>
  );
}
