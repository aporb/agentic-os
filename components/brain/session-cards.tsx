"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Square, X } from "lucide-react";

export type Step = { at: number; kind: string; text: string };
export type Session = {
  id: string; agent: string; agent_name: string; title: string; dir: string; status: string;
  started: number; ended?: number; steps: Step[]; step_count?: number; summary?: string; error?: string;
  changes?: { files: string[]; count: number; stat: string };
};

const KIND: Record<string, string> = { say: "SAYS", run: "RUN", edit: "EDIT", look: "READ", plan: "PLAN" };
const live = (s: Session) => s.status === "running" || s.status === "starting" || s.status === "stopping";
const RECENT_MS = 10 * 60_000;

export function minutes(s: Session): string {
  const secs = Math.max(1, Math.round(((s.ended ?? Date.now() / 1000) - s.started)));
  return secs < 90 ? `${secs}s` : `${Math.round(secs / 60)} min`;
}

/** One line the assistant says when a session ends. */
export function finishLine(s: Session): string {
  const n = s.changes?.count ?? 0;
  if (s.status === "done") return `${s.agent_name} finished "${s.title}": ${n} file${n === 1 ? "" : "s"} changed.`;
  if (s.status === "stopped") return `Stopped ${s.agent_name} on "${s.title}".`;
  return `${s.agent_name} couldn't finish "${s.title}". ${s.error ?? ""}`.trim();
}

/**
 * Live cards for coding-agent sessions (scripts/agent_session.py) on the Brain view: running ones,
 * plus anything that ended in the last 10 minutes. Announces each session that ends while watched.
 */
export function SessionCards({ auth, panel, mono, accent, onAnnounce, onRunning }: {
  auth: Record<string, string>; panel: string; mono: string; accent: string;
  onAnnounce: (line: string) => void; onRunning: (running: boolean) => void;
}) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const seen = useRef<Map<string, string> | null>(null);
  const anyLive = sessions.some(live);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await fetch("/api/sessions", { headers: auth }).then((x) => x.json()).catch(() => null);
      if (stop || !r?.sessions) return;
      const list = r.sessions as Session[];
      // Announce sessions that were running last time we looked and have now ended.
      if (seen.current) {
        for (const s of list) if (seen.current.get(s.id) && live({ ...s, status: seen.current.get(s.id)! }) && !live(s)) onAnnounce(finishLine(s));
      }
      seen.current = new Map(list.map((s) => [s.id, s.status]));
      setSessions(list);
    };
    void tick();
    const id = setInterval(() => void tick(), anyLive ? 1500 : 6000);
    return () => { stop = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, anyLive]);

  useEffect(() => { onRunning(anyLive); }, [anyLive, onRunning]);

  const shown = sessions
    .filter((s) => !hidden.has(s.id) && (live(s) || Date.now() / 1000 - (s.ended ?? 0) < RECENT_MS / 1000))
    .slice(0, 3);

  const stopSession = (id: string) =>
    fetch(`/api/sessions?stop=${encodeURIComponent(id)}`, { method: "POST", headers: auth }).catch(() => null);

  return (
    <>
      {shown.map((s) => {
        const color = s.status === "failed" ? "#f87171" : s.status === "stopped" ? "#fbbf24" : accent;
        return (
          <div key={s.id} className={`${panel} pointer-events-auto w-[380px] max-w-full p-3`} role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <div className={`${mono} truncate text-[11.5px]`}>
                <span style={{ color }} className="font-bold tracking-[0.15em]">{s.agent_name.toUpperCase()}</span>{" "}
                <span className="text-white/85">{s.title}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {live(s) && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: accent }} />}
                {live(s) && s.status !== "stopping" && (
                  <button onClick={() => void stopSession(s.id)} title="Stop this session" className="text-white/40 hover:text-red-400" aria-label="Stop session">
                    <Square className="h-3 w-3" />
                  </button>
                )}
                <button onClick={() => setHidden((h) => new Set(h).add(s.id))} className="text-white/30 hover:text-white/70" aria-label="Hide"><X className="h-3 w-3" /></button>
              </div>
            </div>
            {live(s) ? (
              <ul className={`${mono} mt-2 space-y-0.5 text-[10.5px] leading-snug`}>
                {s.steps.slice(-5).map((st) => (
                  <li key={`${st.at}-${st.text}`} className="truncate text-white/55">
                    <span className="mr-1.5 font-bold" style={{ color: st.kind === "edit" ? "#fbbf24" : accent }}>{KIND[st.kind] ?? st.kind.toUpperCase()}</span>· {st.text}
                  </li>
                ))}
                {s.steps.length === 0 && <li className="text-white/40">{s.status === "stopping" ? "stopping…" : "starting…"}</li>}
              </ul>
            ) : (
              <p className={`mt-2 line-clamp-3 text-[11px] leading-snug ${s.status === "done" ? "text-white/70" : "text-red-300/90"}`}>
                {s.status === "done" ? s.summary || "Finished." : s.error || s.status}
              </p>
            )}
            <div className={`${mono} mt-2 flex items-center justify-between gap-2 text-[10px] text-white/45`}>
              <span className="truncate">
                {live(s) ? `${s.step_count ?? s.steps.length} steps · ${minutes(s)}` : `${s.status === "done" ? "✓" : s.status} · ${minutes(s)}${s.changes ? ` · ${s.changes.count} file${s.changes.count === 1 ? "" : "s"} changed` : ""}`}
                {" · "}{s.dir.split(/[\\/]/).slice(-1)[0]}
              </span>
              <Link href={`/sessions?id=${s.id}`} className="shrink-0 rounded px-2 py-0.5 font-bold" style={{ background: color, color: "#04120c" }}>Details</Link>
            </div>
          </div>
        );
      })}
    </>
  );
}
