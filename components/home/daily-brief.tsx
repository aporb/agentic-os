"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bot, CalendarDays, Loader2, Mail, RefreshCw, Square, Target, Volume2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useVoice } from "@/components/voice/use-voice";

type Event = { summary: string; start: string; end: string; all_day: boolean; time: string; location: string; link: string };
type Mail = { id: string; from: string; subject: string; snippet: string; date: string };
export type Brief = {
  generated: string; date: string; headline: string;
  calendar: { ok: boolean; error: string | null; today: Event[]; next: Event | null; tomorrow: Event[] };
  email: { ok: boolean; error: string | null; count: number; items: Mail[] };
  overnight: { sessions: { title: string; agent: string; status: string; changed: number | null }[]; memory: string | null };
  priorities: { profile: boolean; items: string[] };
  none?: boolean; error?: string;
};

const STALE_MS = 30 * 60_000;
const dim = "text-[hsl(var(--fg-dim))]";
const isStale = (b: Brief | null) =>
  !b || b.none || b.date !== new Date().toLocaleDateString("en-CA") || Date.now() - new Date(b.generated).getTime() > STALE_MS;

function Section({ icon: Icon, title, children }: { icon: typeof Mail; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 flex items-center gap-1.5 label-uppercase"><Icon className="h-3.5 w-3.5" /> {title}</p>
      {children}
    </div>
  );
}

export function DailyBrief({ token }: { token: string }) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const voice = useVoice(token);
  const headers = { authorization: `Bearer ${token}` };

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/brief", { method: "POST", headers });
      const d = await r.json();
      if (d.headline) setBrief(d);
      setError(r.ok ? null : d.error ?? "couldn't refresh");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    (async () => {
      const d = await fetch("/api/brief", { headers }).then((r) => r.json()).catch(() => null);
      if (d?.headline) setBrief(d);
      if (isStale(d)) void refresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = Date.now();
  const nextStart = brief?.calendar.next ? new Date(brief.calendar.next.start).getTime() : null;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <span className="label-uppercase">Daily brief</span>
          <p className="mt-1.5 text-lg leading-snug">{brief?.headline ?? (loading ? "Putting your brief together…" : "No brief yet.")}</p>
          {brief && (
            <p className={`mt-1 font-mono text-[11px] ${dim}`}>
              Updated {new Date(brief.generated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              {loading ? " · refreshing…" : ""}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {brief && (
            <button onClick={() => (voice.speaking ? voice.stop() : void voice.speak(brief.headline))}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[hsl(var(--border-default))] px-3 text-xs hover:border-[hsl(var(--border-strong))]">
              {voice.speaking ? <Square className="h-3 w-3" /> : <Volume2 className="h-3.5 w-3.5" />} {voice.speaking ? "Stop" : "Read aloud"}
            </button>
          )}
          <button onClick={() => void refresh()} disabled={loading} title="Rebuild from Gmail and Calendar"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[hsl(var(--border-default))] px-3 text-xs hover:border-[hsl(var(--border-strong))] disabled:opacity-50">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      {brief && (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          <Section icon={CalendarDays} title="Today">
            {!brief.calendar.ok ? <p className={`text-sm ${dim}`}>{brief.calendar.error}</p>
              : brief.calendar.today.length === 0 ? <p className={`text-sm ${dim}`}>Nothing scheduled.</p>
              : (
                <ul className="space-y-1.5">
                  {brief.calendar.today.map((e) => {
                    const past = !e.all_day && new Date(e.end).getTime() < now;
                    const next = nextStart !== null && e.start === brief.calendar.next?.start && e.summary === brief.calendar.next?.summary;
                    return (
                      <li key={e.start + e.summary} className={`text-sm ${past ? "opacity-45" : ""}`}>
                        <span className={`mr-2 font-mono text-[11px] ${next ? "text-emerald-400" : dim}`}>{e.time}</span>
                        <a href={e.link} target="_blank" rel="noreferrer" className="hover:underline">{e.summary}</a>
                        {next && <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">next</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            {brief.calendar.ok && brief.calendar.tomorrow.length > 0 && (
              <p className={`mt-2 text-xs ${dim}`}>Tomorrow: {brief.calendar.tomorrow.map((e) => `${e.time.split(" – ")[0]} ${e.summary}`).join(" · ")}</p>
            )}
          </Section>

          <Section icon={Mail} title="Needs you">
            {!brief.email.ok ? <p className={`text-sm ${dim}`}>{brief.email.error}</p>
              : brief.email.items.length === 0 ? <p className={`text-sm ${dim}`}>Primary inbox clear (last 2 days).</p>
              : (
                <ul className="space-y-2">
                  {brief.email.items.slice(0, 5).map((m) => (
                    <li key={m.id} className="text-sm">
                      <a href={`https://mail.google.com/mail/u/0/#inbox/${m.id}`} target="_blank" rel="noreferrer" className="hover:underline">
                        <span className="font-medium">{m.from}</span> · {m.subject}
                      </a>
                      {m.snippet && <p className={`line-clamp-1 text-xs ${dim}`}>{m.snippet}</p>}
                    </li>
                  ))}
                  {brief.email.count > 5 && <li className={`text-xs ${dim}`}>+ {brief.email.count - 5} more unread</li>}
                </ul>
              )}
          </Section>

          <Section icon={Bot} title="Overnight">
            {brief.overnight.sessions.length === 0 && !brief.overnight.memory ? <p className={`text-sm ${dim}`}>Nothing ran.</p> : (
              <ul className="space-y-1.5 text-sm">
                {brief.overnight.sessions.map((s) => (
                  <li key={s.title + s.status}>
                    <Link href="/sessions" className="hover:underline">{s.agent} {s.status === "done" ? "finished" : s.status} {s.title}</Link>
                    {s.changed ? <span className={`ml-1 text-xs ${dim}`}>· {s.changed} changed</span> : null}
                  </li>
                ))}
                {brief.overnight.memory && <li className={dim}><Link href="/memory" className="hover:underline">{brief.overnight.memory}</Link></li>}
              </ul>
            )}
          </Section>

          <Section icon={Target} title="This quarter">
            {brief.priorities.items.length > 0 ? (
              <ol className="list-decimal space-y-1 pl-4 text-sm">{brief.priorities.items.map((p) => <li key={p}>{p}</li>)}</ol>
            ) : (
              <p className={`text-sm ${dim}`}>
                {brief.priorities.profile ? "Add “This quarter” goals to your business profile." : "No priorities yet. Say “interview me” to your assistant to set them."}
              </p>
            )}
          </Section>
        </div>
      )}
    </Card>
  );
}
