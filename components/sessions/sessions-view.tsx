"use client";

import { useCallback, useEffect, useState } from "react";
import { FileCode2, Loader2, Play, Square } from "lucide-react";
import type { Session } from "@/components/brain/session-cards";
import { minutes } from "@/components/brain/session-cards";

const card = "rounded-lg border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-surface,var(--background)))]";
const dim = "text-[hsl(var(--fg-dim))]";
const KIND: Record<string, string> = { say: "says", run: "runs", edit: "edits", look: "reads", plan: "plan" };
const STATUS: Record<string, string> = {
  running: "text-emerald-400", starting: "text-emerald-400", stopping: "text-amber-400",
  done: "text-emerald-300", failed: "text-red-400", stopped: "text-amber-300",
};
const live = (s: Session) => ["running", "starting", "stopping"].includes(s.status);
const DIR_KEY = "aos.sessions.dir";

function when(ts: number): string {
  return new Date(ts * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function SessionsView({ token, defaultDir, initialId }: { token: string; defaultDir: string; initialId: string | null }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [openId, setOpenId] = useState<string | null>(initialId);
  const [detail, setDetail] = useState<Session | null>(null);
  const [agent, setAgent] = useState<"codex" | "claude">("codex");
  const [dir, setDir] = useState(defaultDir);
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const anyLive = sessions.some(live);

  useEffect(() => {
    try { const d = localStorage.getItem(DIR_KEY); if (d) setDir(d); } catch { /* default folder */ }
  }, []);

  const load = useCallback(async () => {
    const r = await fetch("/api/sessions", { headers }).then((x) => x.json()).catch(() => null);
    if (r?.sessions) setSessions(r.sessions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), anyLive ? 2000 : 8000);
    return () => clearInterval(id);
  }, [load, anyLive]);

  const selected = openId ?? sessions[0]?.id ?? null;
  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    let stop = false;
    const tick = async () => {
      const r = await fetch(`/api/sessions?id=${encodeURIComponent(selected)}`, { headers }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!stop && r) setDetail(r);
    };
    void tick();
    const id = setInterval(() => void tick(), 2000);
    return () => { stop = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, token]);

  const start = async () => {
    if (!task.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/sessions", { method: "POST", headers, body: JSON.stringify({ agent, dir, task }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "couldn't start");
      try { localStorage.setItem(DIR_KEY, dir); } catch { /* not remembered */ }
      setTask("");
      setOpenId(d.id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const stop = async (id: string) => {
    await fetch(`/api/sessions?stop=${encodeURIComponent(id)}`, { method: "POST", headers }).catch(() => null);
    await load();
  };

  return (
    <div className="space-y-5">
      {/* New session */}
      <div className={`${card} p-3`}>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-[hsl(var(--border-default))] p-0.5 text-xs">
            {(["codex", "claude"] as const).map((a) => (
              <button key={a} onClick={() => setAgent(a)} aria-pressed={agent === a}
                className={`rounded px-2.5 py-1 ${agent === a ? "bg-emerald-500/15 text-emerald-300" : dim}`}>
                {a === "codex" ? "Codex" : "Claude Code"}
              </button>
            ))}
          </div>
          <input value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Folder the agent works in" title="Folder the agent works in"
            className="min-w-[240px] flex-1 rounded-md border border-[hsl(var(--border-default))] bg-transparent px-2.5 py-1 font-mono text-xs outline-none" />
        </div>
        <textarea value={task} onChange={(e) => setTask(e.target.value)} rows={3}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void start(); } }}
          placeholder="What should it do? e.g. “Add a dark-mode toggle to the Preview page and make sure typecheck passes.”"
          className="w-full resize-y rounded-md border border-[hsl(var(--border-default))] bg-transparent px-3 py-2 text-sm outline-none placeholder:text-[hsl(var(--fg-dim))] focus:border-emerald-400/60" />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className={`text-[11px] ${dim}`}>It edits files in that folder and leaves changes uncommitted. Nothing is pushed.</p>
          <button onClick={() => void start()} disabled={!task.trim() || busy}
            className="flex items-center gap-1.5 rounded-md bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Start session <span className={`font-mono ${dim}`}>Ctrl+Enter</span>
          </button>
        </div>
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
      </div>

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        {/* List */}
        <section className="space-y-2">
          {sessions.length === 0 && <p className={`text-sm ${dim}`}>No sessions yet.</p>}
          {sessions.map((s) => (
            <button key={s.id} onClick={() => setOpenId(s.id)}
              className={`${card} block w-full p-3 text-left ${selected === s.id ? "border-emerald-400/50" : "hover:border-emerald-400/30"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{s.title}</span>
                <span className={`shrink-0 font-mono text-[10px] ${STATUS[s.status] ?? dim}`}>{live(s) ? "● " : ""}{s.status}</span>
              </div>
              <p className={`mt-1 font-mono text-[10px] ${dim}`}>
                {s.agent_name} · {when(s.started)} · {minutes(s)}{s.changes ? ` · ${s.changes.count} changed` : ""}
              </p>
            </button>
          ))}
        </section>

        {/* Detail */}
        <section>
          {detail ? (
            <div className={`${card} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">{detail.title}</h2>
                  <p className={`mt-0.5 font-mono text-[11px] ${dim}`}>{detail.agent_name} · {detail.dir} · {when(detail.started)} · {minutes(detail)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-xs ${STATUS[detail.status] ?? dim}`}>{detail.status}</span>
                  {live(detail) && detail.status !== "stopping" && (
                    <button onClick={() => void stop(detail.id)} className="flex items-center gap-1 rounded-md border border-red-400/40 px-2 py-1 text-xs text-red-300 hover:bg-red-500/10">
                      <Square className="h-3 w-3" /> Stop
                    </button>
                  )}
                </div>
              </div>

              {(detail as Session & { task?: string }).task && (
                <p className="mt-3 whitespace-pre-wrap rounded-md bg-black/20 p-2.5 text-xs">{(detail as Session & { task?: string }).task}</p>
              )}

              {!live(detail) && (detail.summary || detail.error) && (
                <div className={`mt-3 rounded-md p-3 text-sm ${detail.status === "done" ? "bg-emerald-500/10" : "bg-red-500/10 text-red-200"}`}>
                  {detail.status === "done" ? detail.summary : detail.error}
                </div>
              )}

              {detail.changes && detail.changes.count > 0 && (
                <div className="mt-3">
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-medium"><FileCode2 className="h-3.5 w-3.5" /> {detail.changes.count} file{detail.changes.count === 1 ? "" : "s"} changed {detail.changes.stat && <span className={dim}>· {detail.changes.stat}</span>}</p>
                  <ul className={`font-mono text-[11px] ${dim}`}>{detail.changes.files.slice(0, 40).map((f) => <li key={f}>{f}</li>)}</ul>
                  <p className={`mt-1 text-[11px] ${dim}`}>Review with <code>git diff</code> in that folder before committing.</p>
                </div>
              )}

              <h3 className="mb-1.5 mt-4 text-xs font-semibold uppercase tracking-wider text-[hsl(var(--fg-dim))]">Steps</h3>
              <ol className="space-y-1">
                {detail.steps.map((st) => (
                  <li key={`${st.at}-${st.text}`} className="flex gap-2 text-xs">
                    <span className={`w-12 shrink-0 font-mono text-[10px] ${st.kind === "edit" ? "text-amber-400" : "text-emerald-400"}`}>{KIND[st.kind] ?? st.kind}</span>
                    <span className="break-words">{st.text}</span>
                  </li>
                ))}
                {detail.steps.length === 0 && <li className={`text-xs ${dim}`}>{live(detail) ? "Starting…" : "No steps recorded."}</li>}
              </ol>
            </div>
          ) : (
            <p className={`text-sm ${dim}`}>Start a session, or pick one from the list.</p>
          )}
        </section>
      </div>
    </div>
  );
}
