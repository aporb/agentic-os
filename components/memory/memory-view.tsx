"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loader2, MessagesSquare, RefreshCw, Search, Sparkles, Trash2, UserRound } from "lucide-react";

type Note = { path: string; title: string; date: string; source: string; turns: string; tags: string; preview: string; mtime: number };
type Overview = {
  vault: string; memories: Note[]; memory_count: number; chats: Note[]; chat_counts: Record<string, number>;
  profile: { business: boolean; life: boolean }; sync: { last_run?: string; last_change?: string; last_summary?: string }; indexed: boolean;
};
type Hit = { path: string; title: string; snippet: string };

const card = "rounded-lg border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-surface,var(--background)))]";
const dim = "text-[hsl(var(--fg-dim))]";
const noteHref = (p: string) => `/wiki/${p.replace(/\.md$/, "")}`;
const TOOL: Record<string, string> = { claude: "Claude Code", codex: "Codex", chatgpt: "ChatGPT" };

function ago(iso?: string): string {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** FTS snippets mark matches as [word]; show them highlighted. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]\n]{1,60}\])/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\[[^\]]+\]$/.test(p) ? <mark key={i} className="rounded bg-violet-400/25 px-0.5 text-inherit">{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>)}
    </>
  );
}

export function MemoryView({ token }: { token: string }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/memory", { headers });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? `memory ${r.status}`);
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const term = q.trim();
    if (!term) { setHits(null); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/memory?q=${encodeURIComponent(term)}`, { headers }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      setHits(r?.ok ? d.results : []);
      if (!r?.ok) setError(d.error ?? "search failed");
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(null), 3500); };

  const save = async () => {
    const body = text.trim();
    if (!body || saving) return;
    setSaving(true);
    try {
      const r = await fetch("/api/memory", {
        method: "POST", headers,
        body: JSON.stringify({ text: body, tags: tags.split(/[,\s]+/).filter(Boolean) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "save failed");
      setText("");
      setTags("");
      flash("Saved. Ask your assistant about it any time.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const forget = async (path: string) => {
    setConfirm(null);
    const r = await fetch(`/api/memory?path=${encodeURIComponent(path)}`, { method: "DELETE", headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setError(d.error ?? "couldn't forget that");
    else { flash("Forgotten."); await load(); }
  };

  const chatTotal = data ? Object.values(data.chat_counts).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="space-y-5">
      {/* At a glance */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={`${card} p-3`}>
          <p className={`text-[11px] uppercase tracking-wider ${dim}`}>Saved memories</p>
          <p className="mt-1 text-2xl font-semibold">{data?.memory_count ?? "–"}</p>
        </div>
        <div className={`${card} p-3`}>
          <p className={`text-[11px] uppercase tracking-wider ${dim}`}>Imported chats</p>
          <p className="mt-1 text-2xl font-semibold">{data ? chatTotal : "–"}</p>
          {data && chatTotal > 0 && (
            <p className={`mt-0.5 text-xs ${dim}`}>{Object.entries(data.chat_counts).map(([k, n]) => `${n} ${TOOL[k] ?? k}`).join(" · ")}</p>
          )}
        </div>
        <div className={`${card} p-3`}>
          <p className={`text-[11px] uppercase tracking-wider ${dim}`}>Profile</p>
          {data && (data.profile.business || data.profile.life) ? (
            <div className="mt-1 flex gap-3 text-sm">
              {(["business", "life"] as const).map((k) => data.profile[k] ? (
                <Link key={k} href={noteHref(`wiki/profile/${k}.md`)} className="underline-offset-2 hover:underline">{k === "business" ? "Business" : "Life"}</Link>
              ) : <span key={k} className={dim}>{k === "business" ? "Business" : "Life"}: not yet</span>)}
            </div>
          ) : (
            <p className={`mt-1 text-sm ${dim}`}>Not set up. Say <span className="text-[hsl(var(--fg-secondary,inherit))]">&quot;interview me&quot;</span> to your assistant.</p>
          )}
        </div>
        <div className={`${card} p-3`}>
          <p className={`flex items-center justify-between text-[11px] uppercase tracking-wider ${dim}`}>
            Chat sync
            <button onClick={() => void load()} title="Refresh" className="hover:text-[hsl(var(--fg-secondary,inherit))]"><RefreshCw className="h-3 w-3" /></button>
          </p>
          <p className="mt-1 text-sm">Last run {ago(data?.sync.last_run)}</p>
          <p className={`mt-0.5 text-xs ${dim}`}>Every 6 hours. {data?.sync.last_change ? `New chats ${ago(data.sync.last_change)}.` : ""}</p>
        </div>
      </div>

      {/* Remember something */}
      <div className={`${card} p-3`}>
        <label className="mb-2 flex items-center gap-2 text-sm font-medium"><Sparkles className="h-4 w-4 text-violet-400" /> Remember something</label>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }}
          rows={3}
          placeholder="A fact, a decision, something from a meeting or an article. e.g. “Our biggest customer renews in March and wants SSO.”"
          className="w-full resize-y rounded-md border border-[hsl(var(--border-default))] bg-transparent px-3 py-2 text-sm outline-none placeholder:text-[hsl(var(--fg-dim))] focus:border-violet-400/60"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tags (optional): acme, pricing"
            className="min-w-[200px] flex-1 rounded-md border border-[hsl(var(--border-default))] bg-transparent px-3 py-1.5 text-xs outline-none placeholder:text-[hsl(var(--fg-dim))]" />
          <button onClick={() => void save()} disabled={!text.trim() || saving}
            className="flex items-center gap-1.5 rounded-md bg-violet-500/20 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/30 disabled:opacity-40">
            {saving && <Loader2 className="h-3 w-3 animate-spin" />} Save to memory <span className={`font-mono ${dim}`}>Ctrl+Enter</span>
          </button>
        </div>
      </div>

      {notice && <p className="text-sm text-emerald-400">{notice}</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}

      {/* Search */}
      <label className={`${card} flex items-center gap-2 px-3 py-2`}>
        <Search className={`h-4 w-4 ${dim}`} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search everything you've saved and every imported chat"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-[hsl(var(--fg-dim))]" />
      </label>

      {hits ? (
        <div className="space-y-2">
          {hits.length === 0 && <p className={`text-sm ${dim}`}>Nothing matches &quot;{q}&quot;.</p>}
          {hits.map((h) => (
            <Link key={h.path} href={noteHref(h.path)} className={`${card} block p-3 hover:border-violet-400/50`}>
              <p className="text-sm font-medium">{h.title}</p>
              <p className={`mt-1 line-clamp-2 text-xs ${dim}`}><Snippet text={h.snippet} /></p>
              <p className={`mt-1 font-mono text-[10px] ${dim}`}>{h.path}</p>
            </Link>
          ))}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <section>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-violet-400" /> Saved memories</h2>
            {data && data.memories.length === 0 && (
              <p className={`text-sm ${dim}`}>Nothing saved yet. Use the box above, or say &quot;remember that…&quot; to your assistant.</p>
            )}
            <div className="space-y-2">
              {data?.memories.map((m) => (
                <div key={m.path} className={`${card} group p-3`}>
                  <div className="flex items-start justify-between gap-2">
                    <Link href={noteHref(m.path)} className="text-sm font-medium hover:underline">{m.title}</Link>
                    {confirm === m.path ? (
                      <span className="flex shrink-0 items-center gap-1 text-xs">
                        <button onClick={() => void forget(m.path)} className="rounded bg-red-500/20 px-2 py-0.5 text-red-300">Forget</button>
                        <button onClick={() => setConfirm(null)} className={`px-1 ${dim}`}>Keep</button>
                      </span>
                    ) : (
                      <button onClick={() => setConfirm(m.path)} title="Forget this memory"
                        className={`shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 ${dim} hover:text-red-400`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className={`mt-1 line-clamp-3 text-xs ${dim}`}>{m.preview}</p>
                  <p className={`mt-1 font-mono text-[10px] ${dim}`}>{m.date}</p>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold"><MessagesSquare className="h-4 w-4 text-cyan-400" /> Recent chats</h2>
            {data && data.chats.length === 0 && (
              <p className={`text-sm ${dim}`}>No chats imported yet. Say &quot;import my chats&quot; to your assistant.</p>
            )}
            <div className="space-y-2">
              {data?.chats.map((c) => (
                <Link key={c.path} href={noteHref(c.path)} className={`${card} block p-3 hover:border-cyan-400/50`}>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">{TOOL[c.source] ?? c.source}</span>
                    <span className="truncate text-sm font-medium">{c.title}</span>
                  </div>
                  <p className={`mt-1 line-clamp-2 text-xs ${dim}`}>{c.preview}</p>
                  <p className={`mt-1 font-mono text-[10px] ${dim}`}>{c.date}{c.turns ? ` · ${c.turns} messages` : ""}</p>
                </Link>
              ))}
            </div>
          </section>
        </div>
      )}

      {data && (
        <p className={`flex items-center gap-1.5 text-[11px] ${dim}`}>
          <UserRound className="h-3 w-3" /> Vault: <span className="font-mono">{data.vault}</span>
        </p>
      )}
    </div>
  );
}
