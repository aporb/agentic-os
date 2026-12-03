"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, ExternalLink, Loader2, MailOpen, Mail as MailIcon, RefreshCw, Send, Sparkles, Star } from "lucide-react";

type Item = { id: string; from: string; address: string; subject: string; date: string; snippet: string; unread: boolean; starred: boolean; category: string };
type Full = Item & { to: string; body: string; body_missing: boolean };

const VIEWS = [
  { key: "needs", label: "Needs you" },
  { key: "unread", label: "All unread" },
  { key: "inbox", label: "Last 14 days" },
  { key: "starred", label: "Starred" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const card = "rounded-lg border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-surface,var(--background)))]";
const dim = "text-[hsl(var(--fg-dim))]";
const btn = "inline-flex h-8 items-center gap-1.5 rounded-md border border-[hsl(var(--border-default))] px-2.5 text-xs hover:border-[hsl(var(--border-strong))] disabled:opacity-40";

function when(d: string): string {
  const t = new Date(d);
  if (isNaN(t.getTime())) return "";
  return t.toDateString() === new Date().toDateString()
    ? t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : t.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function InboxView({ token, agent }: { token: string; agent: string }) {
  const [view, setView] = useState<View>("needs");
  const [items, setItems] = useState<Item[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msg, setMsg] = useState<Full | null>(null);
  const [instruction, setInstruction] = useState("");
  const [draft, setDraft] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

  // Only the latest request may update the list (switching tabs mid-load must not let an older view win).
  const latest = useRef(0);
  const load = useCallback(async (v: View) => {
    const mine = ++latest.current;
    setLoading(true);
    setError(null);
    setItems(null);
    try {
      const r = await fetch(`/api/inbox?view=${v}`, { headers });
      const d = await r.json();
      if (mine !== latest.current) return;
      if (!r.ok) throw new Error(d.error ?? "couldn't load mail");
      setItems(d.items);
    } catch (e) {
      if (mine !== latest.current) return;
      setError((e as Error).message);
      setItems([]);
    } finally {
      if (mine === latest.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => { void load(view); }, [view, load]);

  useEffect(() => {
    setMsg(null); setDraft(""); setInstruction(""); setConfirmSend(false);
    if (!openId) return;
    fetch(`/api/inbox?id=${openId}`, { headers }).then((r) => r.json()).then((d) => (d.error ? setError(d.error) : setMsg(d))).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(null), 4000); };

  const act = async (what: "archive" | "read" | "unread" | "star" | "unstar") => {
    if (!msg) return;
    const r = await fetch("/api/inbox", { method: "POST", headers, body: JSON.stringify({ op: "act", id: msg.id, what }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setError(d.error ?? "that didn't work"); return; }
    const patch = (x: Item) => x.id !== msg.id ? x : { ...x, unread: what === "unread" ? true : what === "read" ? false : x.unread, starred: what === "star" ? true : what === "unstar" ? false : x.starred };
    if (what === "archive") {
      setItems((list) => (list ?? []).filter((x) => x.id !== msg.id));
      setOpenId(null);
      flash("Archived.");
    } else {
      setItems((list) => (list ?? []).map(patch));
      setMsg((m) => (m ? (patch(m) as Full) : m));
    }
  };

  const makeDraft = async () => {
    if (!msg) return;
    setDrafting(true);
    setError(null);
    try {
      const r = await fetch("/api/inbox", { method: "POST", headers, body: JSON.stringify({ op: "draft", id: msg.id, instruction }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "couldn't draft");
      setDraft(d.draft);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDrafting(false);
    }
  };

  const send = async () => {
    if (!msg || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const r = await fetch("/api/inbox", { method: "POST", headers, body: JSON.stringify({ op: "send", id: msg.id, body: draft }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "couldn't send");
      setDraft("");
      setInstruction("");
      flash(`Reply sent to ${msg.from}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
      setConfirmSend(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-md border border-[hsl(var(--border-default))] p-0.5 text-xs">
          {VIEWS.map((v) => (
            <button key={v.key} onClick={() => { setView(v.key); setOpenId(null); }} aria-pressed={view === v.key}
              className={`rounded px-2.5 py-1 ${view === v.key ? "bg-sky-500/15 text-sky-600 dark:text-sky-300" : dim}`}>{v.label}</button>
          ))}
        </div>
        <button onClick={() => void load(view)} className={btn} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh
        </button>
      </div>

      {notice && <p className="text-sm text-emerald-500">{notice}</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_1fr]">
        <section className="space-y-1.5">
          {items === null && <p className={`text-sm ${dim}`}>Loading…</p>}
          {items?.length === 0 && !error && (
            <p className={`text-sm ${dim}`}>
              {view === "needs" ? "Nothing in your primary inbox needs you. Promotions and updates are under All unread." : "Nothing here."}
            </p>
          )}
          {items?.map((m) => (
            <button key={m.id} onClick={() => setOpenId(m.id)}
              className={`${card} block w-full p-2.5 text-left ${openId === m.id ? "border-sky-400/60" : "hover:border-sky-400/30"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`truncate text-sm ${m.unread ? "font-semibold" : ""}`}>{m.from}</span>
                <span className={`shrink-0 font-mono text-[10px] ${dim}`}>{m.starred ? "★ " : ""}{when(m.date)}</span>
              </div>
              <p className={`truncate text-xs ${m.unread ? "" : dim}`}>{m.subject}</p>
              <p className={`line-clamp-1 text-[11px] ${dim}`}>{m.snippet}</p>
            </button>
          ))}
        </section>

        <section>
          {!openId ? (
            <p className={`text-sm ${dim}`}>Pick a message.</p>
          ) : !msg ? (
            <p className={`flex items-center gap-1.5 text-sm ${dim}`}><Loader2 className="h-3.5 w-3.5 animate-spin" /> Opening…</p>
          ) : (
            <div className={`${card} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold leading-snug">{msg.subject}</h2>
                  <p className={`mt-0.5 text-xs ${dim}`}>{msg.from} &lt;{msg.address}&gt; · {new Date(msg.date).toLocaleString()}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => void act("archive")} className={btn} title="Archive"><Archive className="h-3.5 w-3.5" /> Archive</button>
                  <button onClick={() => void act(msg.unread ? "read" : "unread")} className={btn}>
                    {msg.unread ? <MailOpen className="h-3.5 w-3.5" /> : <MailIcon className="h-3.5 w-3.5" />} {msg.unread ? "Mark read" : "Mark unread"}
                  </button>
                  <button onClick={() => void act(msg.starred ? "unstar" : "star")} className={btn} aria-pressed={msg.starred}>
                    <Star className={`h-3.5 w-3.5 ${msg.starred ? "fill-amber-400 text-amber-400" : ""}`} /> {msg.starred ? "Starred" : "Star"}
                  </button>
                  <a href={`https://mail.google.com/mail/u/0/#inbox/${msg.id}`} target="_blank" rel="noreferrer" className={btn}><ExternalLink className="h-3.5 w-3.5" /> Gmail</a>
                </div>
              </div>

              <div className="mt-3 max-h-[46vh] overflow-auto whitespace-pre-wrap rounded-md bg-[hsl(var(--bg-inset))] p-3 text-sm leading-relaxed">
                {msg.body_missing ? <span className={dim}>{msg.snippet}… <br /><br />This one is formatted mail; open it in Gmail to see all of it.</span> : msg.body}
              </div>

              <div className="mt-4 border-t border-[hsl(var(--border-default))] pt-3">
                <p className="mb-2 text-sm font-medium">Reply</p>
                <div className="flex flex-wrap gap-2">
                  <input value={instruction} onChange={(e) => setInstruction(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void makeDraft(); } }}
                    placeholder={`What should it say? e.g. "Thursday works, keep it short" (optional)`}
                    className="min-w-[220px] flex-1 rounded-md border border-[hsl(var(--border-default))] bg-transparent px-3 py-1.5 text-sm outline-none placeholder:text-[hsl(var(--fg-dim))]" />
                  <button onClick={() => void makeDraft()} disabled={drafting} className={`${btn} bg-sky-500/15 text-sky-700 dark:text-sky-200`}>
                    {drafting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} {drafting ? `${agent} is writing…` : `Draft with ${agent}`}
                  </button>
                </div>
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8}
                  placeholder="Write a reply, or let your assistant draft one. You can edit it before sending."
                  className="mt-2 w-full resize-y rounded-md border border-[hsl(var(--border-default))] bg-transparent px-3 py-2 text-sm outline-none placeholder:text-[hsl(var(--fg-dim))] focus:border-sky-400/60" />
                <div className="mt-2 flex items-center justify-end gap-2">
                  {confirmSend ? (
                    <>
                      <span className="text-xs">Send this reply to {msg.address}?</span>
                      <button onClick={() => void send()} disabled={sending} className={`${btn} border-emerald-500/50 bg-emerald-500/15`}>
                        {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Yes, send
                      </button>
                      <button onClick={() => setConfirmSend(false)} className={`px-2 text-xs ${dim}`}>Not yet</button>
                    </>
                  ) : (
                    <button onClick={() => setConfirmSend(true)} disabled={!draft.trim()} className={`${btn} border-emerald-500/50`}>
                      <Send className="h-3.5 w-3.5" /> Send
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
