"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, X } from "lucide-react";
import { useVoice } from "./use-voice";

/**
 * Mic dock: talk to the assistant from any Console page.
 *
 * One pill in the bottom-right corner: a text box and the mic side by side.
 * It vanishes completely when idle and comes back when the pointer nears the
 * corner, on "/" (type) or Alt+M (mic). It stays while you type or a turn is in
 * flight, and the reply card collapses a few seconds after it finishes speaking.
 * Esc dismisses it.
 *
 * The mic is one on/off switch (click, or Alt+M). While it's on it stays open and
 * a turn starts whenever you say the assistant's name ("Celeste, what's on today?"). Any reply opens a short
 * follow-up window where no name is needed. The mic pauses while the assistant
 * thinks and speaks so it never hears itself, and a red dot in the corner shows
 * the mic is live while the dock is hidden. The choice is remembered per browser.
 *
 * Speech-to-text uses the browser's Web Speech API (Chrome/Edge); typing works
 * everywhere. Replies come from Hermes via
 * /api/brain/ask and are spoken with the assistant's configured voice.
 */

// standby = hands-free, waiting to hear the assistant's name.
type Phase = "idle" | "standby" | "listening" | "thinking" | "speaking";
type Turn = { role: "user" | "assistant"; content: string };

// Minimal typing for the vendor-prefixed Web Speech API.
type Rec = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void; abort(): void;
};

function makeRecognizer(): Rec | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!C) return null;
  const r = new C();
  r.lang = "en-US";
  r.interimResults = true;
  r.continuous = false;
  return r;
}

const COLLAPSE_AFTER_MS = 6000;
const FOLLOW_UP_MS = 8000;
const HANDS_FREE_KEY = "aos.voice.handsFree";

function wakeWords(agent: string): { addressed: RegExp; lead: RegExp } {
  const name = agent.toLowerCase().replace(/[^a-z]/g, "");
  const alts = Array.from(new Set([name, name.replace(/e$/, ""), name.replace(/^c/, "s"), name.replace(/^c/, "s").replace(/e$/, "")])).join("|");
  return {
    addressed: new RegExp(`\\b(${alts})\\b`, "i"),
    lead: new RegExp(`^\\s*(?:(?:hey|hi|ok|okay|yo)[\\s,]+)?(?:${alts})\\b[\\s,.!?:-]*`, "i"),
  };
}
const WAKE_ZONE_W = 380; // px from the right edge
const WAKE_ZONE_H = 110; // px from the bottom edge

export function VoiceDock({ token, agent = "Celeste" }: { token: string; agent?: string }) {
  const voice = useVoice(token);
  const [phase, setPhase] = useState<Phase>("idle");
  const [open, setOpen] = useState(false);
  const [awake, setAwake] = useState(false);
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [supported, setSupported] = useState(true);
  const rec = useRef<Rec | null>(null);
  const history = useRef<Turn[]>([]);
  const finalText = useRef("");
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const followUntil = useRef(0);
  const wake = useRef(wakeWords(agent));

  useEffect(() => setSupported(makeRecognizer() !== null), []);
  useEffect(() => {
    try { setHandsFree(localStorage.getItem(HANDS_FREE_KEY) === "1"); } catch { /* storage blocked: mic starts off */ }
  }, []);
  useEffect(() => { wake.current = wakeWords(agent); }, [agent]);

  /** Stop the current recognizer without letting its end handler act. */
  const dropRec = () => { const r = rec.current; rec.current = null; r?.abort(); };

  const clearCollapse = () => { if (collapseTimer.current) clearTimeout(collapseTimer.current); collapseTimer.current = null; };
  const scheduleCollapse = useCallback(() => {
    clearCollapse();
    collapseTimer.current = setTimeout(() => { setOpen(false); setAwake(false); }, COLLAPSE_AFTER_MS);
  }, []);

  const close = useCallback(() => {
    clearCollapse();
    dropRec();
    voice.stop();
    setPhase("idle");
    setOpen(false);
    setAwake(false);
  }, [voice]);

  const ask = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q) { setPhase("idle"); scheduleCollapse(); return; }
    dropRec();
    setHeard(q);
    setReply("");
    setPhase("thinking");
    try {
      const r = await fetch("/api/brain/ask", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: q, history: history.current.slice(-8) }),
      });
      const data = (await r.json().catch(() => ({}))) as { reply?: string; error?: string };
      if (!r.ok || !data.reply) throw new Error(data.error ?? `ask ${r.status}`);
      history.current.push({ role: "user", content: q }, { role: "assistant", content: data.reply });
      setReply(data.reply);
      if (voice.enabled) {
        setPhase("speaking");
        await voice.speak(data.reply);
      } else {
        setPhase("idle");
        scheduleCollapse();
      }
    } catch (e) {
      // A TypeError here means the connection dropped, usually because the Console
      // server restarted mid-turn (the assistant can restart it itself).
      setError(e instanceof TypeError
        ? "Lost the connection to the Console before the reply came back. It may have restarted; ask again."
        : (e as Error).message);
      setPhase("idle");
    }
  }, [token, voice, scheduleCollapse]);

  // Speaking finished: drop back to idle and tuck away.
  useEffect(() => {
    if (phase === "speaking" && !voice.speaking) {
      const t = setTimeout(() => { if (!voice.speaking) { followUntil.current = Date.now() + FOLLOW_UP_MS; setPhase("idle"); scheduleCollapse(); } }, 400);
      return () => clearTimeout(t);
    }
  }, [phase, voice.speaking, scheduleCollapse]);

  const listen = useCallback(() => {
    clearCollapse();
    setError(null);
    voice.stop();
    setOpen(true);
    setAwake(true);
    dropRec();
    const r = makeRecognizer();
    if (!r) { setSupported(false); return; }
    rec.current = r;
    finalText.current = "";
    setHeard("");
    setReply("");
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText.current += res[0].transcript;
        else interim += res[0].transcript;
      }
      setHeard((finalText.current + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") setError(`mic: ${e.error}`);
    };
    r.onend = () => {
      if (rec.current !== r) return;
      rec.current = null;
      void ask(finalText.current);
    };
    setPhase("listening");
    try { r.start(); } catch (e) { setError((e as Error).message); setPhase("idle"); }
  }, [voice, ask]);

  /** Hands-free: keep the mic open and start a turn when the assistant's name is heard. */
  const standby = useCallback(() => {
    dropRec();
    const r = makeRecognizer();
    if (!r) { setSupported(false); setHandsFree(false); return; }
    r.continuous = true;
    r.interimResults = false;
    rec.current = r;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) continue;
        const said = res[0].transcript.trim();
        const named = wake.current.addressed.test(said);
        if (!named && Date.now() > followUntil.current) continue;
        const q = said.replace(wake.current.lead, "").trim();
        clearCollapse();
        setOpen(true);
        setAwake(true);
        if (!q) { listen(); return; } // just the name: listen for the request
        void ask(q);
        return;
      }
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") {
        rec.current = null;
        setHandsFree(false);
        try { localStorage.setItem(HANDS_FREE_KEY, "0"); } catch { /* not remembered */ }
        setError(`Hands-free is off: mic ${e.error.replace(/-/g, " ")}.`);
        setOpen(true);
        setPhase("idle");
      }
    };
    // Browsers end continuous recognition after a stretch of silence; pick it back up.
    r.onend = () => { if (rec.current === r) { rec.current = null; setTimeout(() => setPhase((ph) => (ph === "standby" ? "idle" : ph)), 250); } };
    setPhase("standby");
    try { r.start(); } catch { rec.current = null; }
  }, [ask, listen]);

  // Hands-free on: return to standby whenever nothing else is happening. Off: release the mic.
  useEffect(() => {
    if (handsFree && phase === "idle") standby();
    if (!handsFree && phase === "standby") { dropRec(); setPhase("idle"); }
  }, [handsFree, phase, standby]);

  /** The one mic switch: on = open mic listening for the assistant's name, off = mic released. */
  const toggleMic = useCallback(() => {
    const next = !handsFree;
    try { localStorage.setItem(HANDS_FREE_KEY, next ? "1" : "0"); } catch { /* not remembered; still works */ }
    setHandsFree(next);
    if (next) { setError(null); return; }
    if (phase === "standby" || phase === "listening") { dropRec(); setPhase("idle"); }
  }, [handsFree, phase]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const [focused, setFocused] = useState(false);

  // Alt+M toggles the mic; "/" jumps to the text box; Esc dismisses and hides the dock.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const editing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (e.altKey && (e.key === "m" || e.key === "M")) { e.preventDefault(); toggleMic(); }
      else if (e.key === "/" && !editing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); setAwake(true); inputRef.current?.focus();
      }
      else if (e.key === "Escape" && (open || (phase !== "idle" && phase !== "standby") || focused)) { inputRef.current?.blur(); close(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleMic, close, open, phase, focused]);

  // Wake when the pointer nears the bottom-right corner; vanish again when it leaves.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const near = window.innerWidth - e.clientX < WAKE_ZONE_W && window.innerHeight - e.clientY < WAKE_ZONE_H;
      setAwake((a) => (a === near ? a : near));
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  useEffect(() => () => { clearCollapse(); rec.current?.abort(); }, []);

  const busy = phase !== "idle" && phase !== "standby";
  const visible = awake || busy || open || focused || !!typed;
  const label = { idle: `Talk to ${agent}`, standby: `Listening for "${agent}"`, listening: "Listening…", thinking: "Thinking…", speaking: "Speaking…" }[phase];
  const ring = { idle: "", standby: "", listening: "ring-2 ring-red-400/70", thinking: "animate-pulse ring-2 ring-amber-300/60", speaking: "ring-2 ring-emerald-400/70" }[phase];

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const t = typed.trim();
    if (!t || phase === "thinking") return;
    setTyped("");
    clearCollapse();
    setError(null);
    voice.stop();
    setOpen(true);
    void ask(t);
  };

  return (
    <>
    {handsFree && phase === "standby" && !visible && (
      <span title={`Mic on: listening for "${agent}" (Alt+M to turn off)`} aria-hidden
        className="pointer-events-none fixed bottom-2 right-2 z-50 h-1.5 w-1.5 animate-pulse rounded-full bg-red-400/80" />
    )}
    <div
      className={`dense pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 transition-all duration-300 ${
        visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
      }`}
      aria-live="polite"
    >
      {open && (heard || reply || error || !supported) && (
        <div className={`${visible ? "pointer-events-auto" : ""} w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-elevated,var(--background)))]/95 p-3 text-xs shadow-xl backdrop-blur`}>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono uppercase tracking-wider text-[hsl(var(--fg-dim))]">{label}</span>
            <button onClick={close} title="Close (Esc)" className="text-[hsl(var(--fg-dim))] hover:text-[hsl(var(--fg-secondary))]"><X className="h-3.5 w-3.5" /></button>
          </div>
          {heard && <p className="mb-2 text-[hsl(var(--fg-dim))]">“{heard}”</p>}
          {reply && <p className="leading-relaxed">{reply}</p>}
          {error && <p className="mt-1 text-red-400">{error}</p>}
          {!supported && !heard && !reply && !error && <p className="text-[hsl(var(--fg-dim))]">Mic not supported in this browser. Type instead.</p>}
        </div>
      )}
      <form
        onSubmit={send}
        className={`${visible ? "pointer-events-auto" : ""} flex h-10 items-center gap-1 rounded-full border border-[hsl(var(--border-default))] bg-[hsl(var(--background))]/95 pl-3.5 pr-1 shadow-lg backdrop-blur transition-shadow duration-300 ${ring}`}
      >
        <input
          ref={inputRef}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onFocus={() => { setFocused(true); clearCollapse(); }}
          onBlur={() => setFocused(false)}
          placeholder={phase === "idle" ? `Message ${agent}…` : phase === "standby" ? `Say "${agent}…" or type` : label}
          aria-label={`Type a message to ${agent}`}
          tabIndex={visible ? 0 : -1}
          className={`bg-transparent text-xs outline-none transition-all duration-200 placeholder:text-[hsl(var(--fg-dim))] ${focused || typed ? "w-64" : "w-40"}`}
        />
        {typed.trim() && (
          <button type="submit" disabled={phase === "thinking"} title="Send (Enter)" aria-label="Send"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[hsl(var(--fg-dim))] hover:text-[hsl(var(--fg-secondary))] disabled:opacity-40">
            <Send className="h-3.5 w-3.5" />
          </button>
        )}
        <span className="h-4 w-px bg-[hsl(var(--border-default))]" aria-hidden />
        <button
          type="button"
          onClick={toggleMic}
          title={handsFree ? `Mic on: say "${agent}" to talk. Click to turn off (Alt+M)` : "Mic off. Click to turn on (Alt+M)"}
          aria-label={handsFree ? "Turn mic off" : "Turn mic on"}
          aria-pressed={handsFree}
          tabIndex={visible ? 0 : -1}
          className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[hsl(var(--border-default))]/40 ${
            handsFree ? "text-red-400" : "text-[hsl(var(--fg-dim))]"
          }`}
        >
          {handsFree ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          {handsFree && (phase === "standby" || phase === "listening") && (
            <span aria-hidden className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />
          )}
        </button>
      </form>
    </div>
    </>
  );
}
