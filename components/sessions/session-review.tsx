"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, GitCommitHorizontal, Loader2, Undo2 } from "lucide-react";

type FileDiff = { file: string; state: "added" | "modified" | "deleted"; preexisting: boolean; adds: number; dels: number; diff: string; truncated: boolean };
export type Review = { action?: "committed" | "discarded"; sha?: string; at?: number; restored?: number; reverted?: number; removed?: number };
export type Reviewable = {
  id: string; title: string; agent_name: string; summary?: string; status: string; git?: boolean;
  changes?: { files: string[]; count: number; preexisting?: string[] }; review?: Review;
};

const dim = "text-[hsl(var(--fg-dim))]";
const STATE: Record<string, string> = { added: "text-emerald-400", modified: "text-amber-300", deleted: "text-red-400" };

function suggestMessage(s: Reviewable): string {
  const title = s.title.replace(/[.…]+$/, "");
  const body = (s.summary ?? "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
  return `${title.charAt(0).toUpperCase()}${title.slice(1)}\n\n${body}\n\nWritten by a ${s.agent_name} session from Agentic OS.`.trim();
}

function DiffBlock({ text }: { text: string }) {
  return (
    <pre className="max-h-[420px] overflow-auto rounded-md border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-inset))] p-2 font-mono text-[11px] leading-[1.45]">
      {text.split("\n").filter((l) => !/^(diff --git|index |--- |\+\+\+ |new file mode)/.test(l)).map((l, i) => (
        <div key={i} className={
          l.startsWith("+") ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
          : l.startsWith("-") ? "bg-red-500/15 text-red-800 dark:text-red-300"
          : l.startsWith("@@") ? "text-cyan-700 dark:text-cyan-400/80"
          : "text-[hsl(var(--fg-secondary))]"}>
          {l || " "}
        </div>
      ))}
    </pre>
  );
}

export function SessionReview({ session, headers, onDone }: { session: Reviewable; headers: Record<string, string>; onDone: () => void }) {
  const [files, setFiles] = useState<FileDiff[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState(() => suggestMessage(session));
  const [busy, setBusy] = useState<"commit" | "discard" | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = session.review?.action;

  useEffect(() => {
    if (done || !session.git || !session.changes?.count) return;
    fetch(`/api/sessions?id=${encodeURIComponent(session.id)}&diff=1`, { headers })
      .then((r) => r.json())
      .then((d) => { if (d.files) { setFiles(d.files); if (d.files.length <= 3) setOpen(new Set(d.files.map((f: FileDiff) => f.file))); } else setError(d.error); })
      .catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, done]);

  const act = async (kind: "commit" | "discard") => {
    setBusy(kind);
    setError(null);
    try {
      const r = await fetch(`/api/sessions?${kind}=${encodeURIComponent(session.id)}`, {
        method: "POST", headers: { ...headers, "content-type": "application/json" },
        body: kind === "commit" ? JSON.stringify({ message }) : undefined,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? `${kind} failed`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      setConfirmDiscard(false);
    }
  };

  if (done === "committed") {
    return <p className="mt-3 rounded-md bg-emerald-500/10 p-3 text-sm">Committed as <code className="font-mono">{session.review?.sha}</code>. Not pushed.</p>;
  }
  if (done === "discarded") {
    const r = session.review!;
    return (
      <p className="mt-3 rounded-md bg-amber-500/10 p-3 text-sm">
        Discarded. {[r.restored ? `${r.restored} restored to your earlier edits` : "", r.reverted ? `${r.reverted} reverted to the last commit` : "", r.removed ? `${r.removed} new file${r.removed === 1 ? "" : "s"} removed` : ""].filter(Boolean).join(", ")}.
      </p>
    );
  }
  if (!session.git) return <p className={`mt-3 text-xs ${dim}`}>This folder isn&apos;t a git repository, so review the files directly.</p>;
  if (!session.changes?.count) return null;

  const pre = session.changes.preexisting ?? [];

  return (
    <div className="mt-4 rounded-lg border border-[hsl(var(--border-default))] p-3">
      <p className="mb-2 text-sm font-semibold">Review</p>

      {!files && !error && <p className={`flex items-center gap-1.5 text-xs ${dim}`}><Loader2 className="h-3 w-3 animate-spin" /> Loading changes…</p>}
      {files && (
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li key={f.file}>
              <button onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(f.file)) n.delete(f.file); else n.add(f.file); return n; })}
                className="flex w-full items-center gap-2 text-left text-xs">
                {open.has(f.file) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                <span className="font-mono">{f.file}</span>
                <span className={`font-mono text-[10px] ${STATE[f.state]}`}>{f.state}</span>
                <span className="font-mono text-[10px]"><span className="text-emerald-400">+{f.adds}</span> <span className="text-red-400">−{f.dels}</span></span>
                {f.preexisting && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300" title="This file already had your own uncommitted edits before the session">had your edits</span>}
              </button>
              {open.has(f.file) && <div className="mt-1.5"><DiffBlock text={f.diff} />{f.truncated && <p className={`text-[10px] ${dim}`}>Diff cut at 200 KB.</p>}</div>}
            </li>
          ))}
        </ul>
      )}

      <label className={`mt-3 block text-[11px] ${dim}`} htmlFor={`msg-${session.id}`}>Commit message</label>
      <textarea id={`msg-${session.id}`} value={message} onChange={(e) => setMessage(e.target.value)} rows={4}
        className="mt-1 w-full resize-y rounded-md border border-[hsl(var(--border-default))] bg-transparent px-2.5 py-2 font-mono text-xs outline-none focus:border-emerald-400/60" />
      {pre.length > 0 && (
        <p className="mt-1.5 text-[11px] text-amber-300/90">
          {pre.length === 1 ? `${pre[0]} already had your own uncommitted edits.` : `${pre.length} files already had your own uncommitted edits.`} Commit includes them; Discard puts them back the way you left them.
        </p>
      )}

      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {confirmDiscard ? (
          <>
            <span className="text-xs">Undo this session&apos;s changes to {session.changes.count} file{session.changes.count === 1 ? "" : "s"}?</span>
            <button onClick={() => void act("discard")} disabled={!!busy} className="flex items-center gap-1.5 rounded-md bg-red-500/20 px-3 py-1.5 text-xs text-red-200 hover:bg-red-500/30">
              {busy === "discard" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />} Yes, discard
            </button>
            <button onClick={() => setConfirmDiscard(false)} className={`px-2 text-xs ${dim}`}>Keep</button>
          </>
        ) : (
          <>
            <button onClick={() => setConfirmDiscard(true)} disabled={!!busy}
              className="flex items-center gap-1.5 rounded-md border border-[hsl(var(--border-default))] px-3 py-1.5 text-xs hover:border-red-400/50 hover:text-red-300">
              <Undo2 className="h-3 w-3" /> Discard
            </button>
            <button onClick={() => void act("commit")} disabled={!!busy || !message.trim()}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40">
              {busy === "commit" ? <Loader2 className="h-3 w-3 animate-spin" /> : <GitCommitHorizontal className="h-3.5 w-3.5" />} Commit {session.changes.count} file{session.changes.count === 1 ? "" : "s"}
            </button>
          </>
        )}
      </div>
      <p className={`mt-2 text-right text-[10px] ${dim}`}>Commits locally only. Nothing is pushed.</p>
    </div>
  );
}
