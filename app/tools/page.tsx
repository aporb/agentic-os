import Link from "next/link";
import { Plug, Sparkles, Wrench } from "lucide-react";
import { profileInfo, profileSkills } from "@/lib/hermes-profile";

export const dynamic = "force-dynamic";

const BUILTIN: [string, string][] = [
  ["terminal", "Run commands on this machine"],
  ["file", "Read and write files"],
  ["browser", "Drive a real browser"],
  ["vision", "Look at screenshots and images"],
  ["web_search", "Search the web"],
  ["web_extract", "Read a page as text"],
  ["code_execution", "Run code in a sandbox"],
  ["delegation", "Hand work to sub-agents"],
  ["memory", "Remember facts across sessions"],
  ["cronjob", "Schedule recurring runs"],
  ["tts", "Speak replies out loud"],
  ["session_search", "Search past conversations"],
];

/** "Tool armory": what the assistant can reach, read from its Hermes profile. Read-only. */
export default function ToolsPage() {
  const info = profileInfo();
  const skills = profileSkills();
  const suites = [...skills.reduce((m, s) => m.set(s.suite, (m.get(s.suite) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]);

  const card = "rounded-lg border border-white/10 bg-[#0b0f14] p-3";
  const h2 = "mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-white/45";

  return (
    <div className="min-h-full bg-[#05070a] px-4 py-6 text-white/85">
      <div className="container mx-auto max-w-5xl space-y-8">
        <header>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-white">
            <Wrench className="h-5 w-5 text-emerald-400" /> Tools
          </h1>
          <p className="mt-1 text-sm text-white/50">
            Everything your assistant can reach from the{" "}
            <span className="font-mono text-white/75">{info.profile}</span> Hermes profile
            {info.model && <> · brain <span className="font-mono text-white/75">{info.model}</span></>}.
            Add MCP servers with <code className="font-mono text-xs text-white/70">hermes mcp add</code>.
          </p>
        </header>

        <section>
          <h2 className={h2}><Plug className="h-3.5 w-3.5" /> Connected (MCP) · {info.mcp.length}</h2>
          {info.mcp.length === 0 ? (
            <p className="text-sm text-white/45">No MCP servers yet.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {info.mcp.map((m) => (
                <li key={m.name} className={`${card} flex items-start justify-between gap-2`}>
                  <div>
                    <div className="font-mono text-sm font-bold text-white">{m.name}</div>
                    <div className="mt-0.5 text-xs text-white/45">
                      {m.name === "rea" ? "Reverse Engineer Anything: teardowns of sites and apps" : `MCP server · ${m.transport}`}
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[9px] font-bold ${m.enabled ? "bg-emerald-400 text-[#04120c]" : "border border-white/15 text-white/40"}`}>
                    {m.enabled ? "CONNECTED" : "OFF"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className={h2}><Wrench className="h-3.5 w-3.5" /> Built in · {BUILTIN.length}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {BUILTIN.map(([name, what]) => (
              <li key={name} className={card}>
                <div className="font-mono text-[13px] text-white">{name}</div>
                <div className="mt-0.5 text-xs text-white/45">{what}</div>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className={h2}><Sparkles className="h-3.5 w-3.5" /> Skill suites · {skills.length} skills</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {suites.map(([suite, n]) => (
              <li key={suite} className={`${card} flex items-center justify-between`}>
                <span className="font-mono text-[13px] text-white">{suite.replace(/[-_]/g, " ")}</span>
                <span className="font-mono text-[11px] text-white/40">{n}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-white/40">
            Agentic OS packs are in <Link href="/skills" className="text-emerald-400 hover:underline">Skills</Link>.
          </p>
        </section>
      </div>
    </div>
  );
}
