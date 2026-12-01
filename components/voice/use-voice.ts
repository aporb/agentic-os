"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const KEY = "aos.voice.enabled";

/** Plays text in the assistant's voice via /api/voice. One clip at a time. */
export function useVoice(token: string) {
  const [enabled, setEnabled] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v !== null) setEnabled(v === "1");
    } catch { /* storage blocked: keep default */ }
  }, []);

  const stop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    setSpeaking(false);
  }, []);

  const toggle = useCallback(() => {
    setEnabled((on) => {
      try { localStorage.setItem(KEY, on ? "0" : "1"); } catch { /* ignore */ }
      if (on) stop();
      return !on;
    });
  }, [stop]);

  const speak = useCallback(async (text: string) => {
    stop();
    setError(null);
    setSpeaking(true);
    try {
      const r = await fetch("/api/voice", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ text }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `voice ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      const a = new Audio(url);
      audio.current = a;
      a.onended = a.onerror = () => { URL.revokeObjectURL(url); if (audio.current === a) stop(); };
      await a.play();
    } catch (e) {
      setError((e as Error).message);
      setSpeaking(false);
    }
  }, [token, stop]);

  useEffect(() => stop, [stop]);
  return { enabled, toggle, speak, stop, speaking, error };
}

/** Plain text worth reading aloud from a rendered teardown: the summary quote, then "The answer". */
export function speakableFromHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const parts: string[] = [];
  const quote = doc.querySelector("blockquote")?.textContent?.trim();
  if (quote) parts.push(quote);
  const answer = [...doc.querySelectorAll("h2")].find((h) => /answer/i.test(h.textContent ?? ""));
  for (let n = answer?.nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) {
    parts.push(n.textContent?.trim() ?? "");
  }
  const text = parts.filter(Boolean).join(" ");
  return text || (doc.body.textContent ?? "").trim().slice(0, 1200);
}
