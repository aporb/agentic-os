"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Crosshair, ExternalLink, Square, Volume2, VolumeX, X } from "lucide-react";
import type { Brain, BrainNode, BrainType } from "@/lib/brain";
import { speakableFromHtml, useVoice } from "@/components/voice/use-voice";
import { SessionCards } from "@/components/brain/session-cards";

// 3d-force-graph's chainable instance is loosely typed; keep it local.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FG = any;
type SimNode = BrainNode & { x?: number; y?: number; z?: number };
type SimLink = { source: string | SimNode; target: string | SimNode };
type Step = { label: string; state: "pending" | "active" | "done" | "warn" | "error"; detail: string };
type Teardown = {
  status: "none" | "running" | "done" | "error";
  target?: string; via?: string; seconds?: number; note?: string; error?: string | null;
  steps?: Step[]; stack?: string[]; stats?: { files: number; total: string; scripts: number } | null;
  started?: string;
};

const THEMES = [
  { name: "emerald", accent: "#34d399", glow: "rgba(52,211,153,0.35)" },
  { name: "violet", accent: "#a78bfa", glow: "rgba(167,139,250,0.35)" },
  { name: "lime", accent: "#84cc16", glow: "rgba(132,204,22,0.35)" },
  { name: "cyan", accent: "#38bdf8", glow: "rgba(56,189,248,0.35)" },
];
const LINKS = [
  ["Today", "/today"], ["Skills", "/skills"], ["Wiki", "/wiki"], ["Teardowns", "/teardowns"],
  ["Tools", "/tools"], ["Journal", "/journal"], ["Sources", "/sources"], ["Settings", "/settings"],
] as const;
type BuildPhase = "scaffold" | "code" | "test" | "launch";
type Build = {
  status: "none" | "running" | "done" | "error";
  slug?: string; title?: string; from?: string | null; dir?: string | null; url?: string | null;
  phase?: BuildPhase; done?: BuildPhase[]; error?: string | null; summary?: string | null;
  started?: string; seconds?: number; opened?: number;
  log?: { who: string; text: string; at: number }[];
};
const BUILD_PHASES: BuildPhase[] = ["scaffold", "code", "test", "launch"];
type LiveState = "listening" | "thinking" | "working" | "speaking" | "idle";
type Live = {
  state?: LiveState; heard?: string; said?: string; tool?: string | null; focus?: string | null;
  model?: string; platform?: string; at?: number; turn_started?: number; speak_until?: number; installed?: boolean;
};

/** Map the plugin's focus hint (vault path, "skill:<name>", "mcp:<server>") onto a Brain node id. */
function resolveFocus(f: string, nodes: BrainNode[]): string | null {
  if (f.startsWith("skill:")) {
    const name = f.slice(6);
    return nodes.find((n) => n.type === "Skills" && n.id.endsWith(`/${name}`))?.id ?? null;
  }
  if (f.startsWith("mcp:")) return nodes.find((n) => n.id === `tool:mcp:${f.slice(4)}`)?.id ?? null;
  const p = f.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  const exact = nodes.find((n) => n.id.toLowerCase() === p);
  if (exact) return exact.id;
  const base = p.split("/").pop()!.replace(/\.md$/, "");
  return nodes.find((n) => n.id.toLowerCase().endsWith(`/${base}.md`))?.id
    ?? nodes.find((n) => n.title.toLowerCase() === base.replace(/[-_]/g, " "))?.id ?? null;
}

/** Each brain gets its own skin: index into THEMES by model family. */
function themeForModel(model: string): number {
  const m = model.toLowerCase();
  if (m.includes("fable")) return 1;
  if (m.includes("grok") || m.includes("gemini")) return 2;
  if (m.includes("sonnet") || m.includes("haiku") || m.includes("gpt")) return 3;
  return 0;
}

const idOf = (e: string | SimNode) => (typeof e === "string" ? e : e.id);
const mono = "font-[family-name:var(--font-mono)]";

export function BrainView({
  brain, types, token, focus,
}: {
  brain: Brain;
  types: { type: BrainType; color: string }[];
  token: string;
  focus: string | null;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<FG>(null);
  const selRef = useRef<string | null>(focus);
  const hiddenRef = useRef<Set<BrainType>>(new Set());
  const [selected, setSelected] = useState<string | null>(focus);
  const [hidden, setHidden] = useState<Set<BrainType>>(new Set());
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [repel, setRepel] = useState(60);
  const [linkLen, setLinkLen] = useState(40);
  const [display, setDisplay] = useState({ particles: true, rotate: true, stars: true });
  const [theme, setTheme] = useState(0);
  const [colorMode, setColorMode] = useState<"type" | "heat">("type");
  const [ringMode, setRingMode] = useState<"RING" | "CUBE" | "FACE">("RING");
  const [td, setTd] = useState<Teardown>({ status: "none" });
  const [tdOpen, setTdOpen] = useState(false);
  const [report, setReport] = useState<{ slug: string; html: string } | null>(null);
  const [caption, setCaption] = useState("");
  const [ready, setReady] = useState(false);
  const voice = useVoice(token);

  const auth = useMemo(() => ({ authorization: `Bearer ${token}` }), [token]);
  const colorOf = useMemo(() => new Map(types.map((t) => [t.type, t.color])), [types]);
  const byId = useMemo(() => new Map(brain.nodes.map((n) => [n.id, n])), [brain.nodes]);
  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of brain.links) {
      (m.get(l.source) ?? m.set(l.source, new Set()).get(l.source)!).add(l.target);
      (m.get(l.target) ?? m.set(l.target, new Set()).get(l.target)!).add(l.source);
    }
    return m;
  }, [brain.links]);
  const maxDeg = useMemo(() => Math.max(1, ...brain.nodes.map((n) => n.degree)), [brain.nodes]);
  const accent = THEMES[theme].accent;

  // ---------- scene ----------
  useEffect(() => {
    let disposed = false;
    let ro: ResizeObserver | null = null;
    import("3d-force-graph").then(({ default: ForceGraph3D }) => {
      if (disposed || !mountRef.current) return;
      const el = mountRef.current;
      const fg: FG = new ForceGraph3D(el, { controlType: "orbit" });
      fgRef.current = fg;
      fg.backgroundColor("#05070a")
        .width(el.clientWidth).height(el.clientHeight)
        .showNavInfo(false)
        .nodeId("id")
        .nodeLabel((n: SimNode) => `<div style="font:11px monospace;background:#0b0f14ee;border:1px solid #1f2a33;padding:4px 6px;border-radius:4px;color:#e5e7eb">${n.title}<br/><span style="color:#6b7280">${n.type} · ${n.degree} links</span></div>`)
        .nodeVal((n: SimNode) => (n.type === "Router" ? 40 : 1 + Math.sqrt(n.degree) * 3))
        .nodeVisibility((n: SimNode) => !hiddenRef.current.has(n.type))
        .linkVisibility((l: SimLink) => {
          const a = byId.get(idOf(l.source)); const b = byId.get(idOf(l.target));
          return !!a && !!b && !hiddenRef.current.has(a.type) && !hiddenRef.current.has(b.type);
        })
        .nodeOpacity(0.92)
        .linkOpacity(0.45)
        .linkDirectionalParticleWidth(1.4)
        .onNodeClick((n: SimNode) => select(n.id))
        .onBackgroundClick(() => select(null, false))
        .cooldownTicks(160)
        .graphData({ nodes: brain.nodes.map((n) => ({ ...n })), links: brain.links.map((l) => ({ ...l })) });
      setReady(true);
      let first = true;
      fg.onEngineStop(() => {
        if (!first) return;
        first = false;
        if (selRef.current) flyTo(selRef.current); else fg.zoomToFit(800, 60);
      });
      ro = new ResizeObserver(() => fg.width(el.clientWidth).height(el.clientHeight));
      ro.observe(el);
    });
    return () => { disposed = true; ro?.disconnect(); fgRef.current?._destructor?.(); fgRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brain]);

  // Paint: colors, highlight, particles, theme.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    selRef.current = selected;
    hiddenRef.current = hidden;
    const lit = (id: string) => !selected || id === selected || neighbors.get(selected)?.has(id);
    const heat = (d: number) => {
      const t = Math.sqrt(d / maxDeg);
      return `hsl(${Math.round(220 - 200 * t)}, 85%, ${Math.round(45 + 15 * t)}%)`;
    };
    fg.nodeColor((n: SimNode) => !lit(n.id) ? "rgba(90,100,110,0.18)"
      : n.type === "Router" ? accent
      : colorMode === "heat" ? heat(n.degree) : colorOf.get(n.type) ?? "#888")
      .linkColor((l: SimLink) => {
        const hot = selected && (idOf(l.source) === selected || idOf(l.target) === selected);
        return hot ? accent : "rgba(52,211,153,0.55)";
      })
      .linkWidth((l: SimLink) => (selected && (idOf(l.source) === selected || idOf(l.target) === selected) ? 1.4 : 0.4))
      .linkDirectionalParticles((l: SimLink) => {
        if (!display.particles) return 0;
        const hot = selected && (idOf(l.source) === selected || idOf(l.target) === selected);
        return hot ? 3 : idOf(l.source) === "router:agent" ? 1 : 0;
      })
      .linkDirectionalParticleColor(() => accent)
      .nodeVisibility(fg.nodeVisibility())
      .linkVisibility(fg.linkVisibility());
    const url = new URL(window.location.href);
    if (selected) url.searchParams.set("focus", selected); else url.searchParams.delete("focus");
    window.history.replaceState(null, "", url);
  }, [selected, hidden, colorMode, accent, display.particles, neighbors, colorOf, maxDeg, ready]);

  // Forces.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.d3Force("charge")?.strength(-repel);
    fg.d3Force("link")?.distance(linkLen);
    fg.d3ReheatSimulation();
  }, [repel, linkLen, ready]);

  // Auto-rotate.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || !display.rotate) return;
    let a = 0, raf = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const spin = () => {
      if (!selRef.current) {
        const p = fg.cameraPosition();
        const r = Math.hypot(p.x, p.z) || 600;
        a = Math.atan2(p.z, p.x) + 0.0012;
        fg.cameraPosition({ x: r * Math.cos(a), y: p.y, z: r * Math.sin(a) });
      }
      raf = requestAnimationFrame(spin);
    };
    raf = requestAnimationFrame(spin);
    return () => cancelAnimationFrame(raf);
  }, [display.rotate, ready]);

  // Starfield.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    let stars: unknown = null;
    if (display.stars) {
      import("three").then((THREE) => {
        const g = new THREE.BufferGeometry();
        const pts = new Float32Array(3000 * 3);
        for (let i = 0; i < pts.length; i++) pts[i] = (Math.random() - 0.5) * 6000;
        g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
        const s = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8899aa, size: 1.6, sizeAttenuation: true, transparent: true, opacity: 0.6 }));
        fg.scene().add(s);
        stars = s;
      });
    }
    return () => { if (stars) fg.scene().remove(stars); };
  }, [display.stars, ready]);

  const flyTo = useCallback((id: string) => {
    const fg = fgRef.current;
    const n = fg && (fg.graphData().nodes as SimNode[]).find((x) => x.id === id);
    if (!n || n.x === undefined) return;
    const len = Math.hypot(n.x, n.y ?? 0, n.z ?? 0) || 1;
    const r = 1 + 110 / len;
    fg.cameraPosition({ x: n.x * r, y: (n.y ?? 0) * r, z: (n.z ?? 0) * r }, n, 1200);
  }, []);
  const select = useCallback((id: string | null, fly = true) => {
    setSelected(id);
    if (id && fly) flyTo(id);
  }, [flyTo]);

  // ---------- teardown polling ----------
  const poll = useCallback(async () => {
    const r = await fetch("/api/teardown", { headers: auth }).then((x) => x.json()).catch(() => null);
    if (!r) return;
    setTd(r as Teardown);
    return r as Teardown;
  }, [auth]);
  useEffect(() => { void poll(); }, [poll]);
  useEffect(() => {
    if (td.status !== "running") return;
    setTdOpen(true);
    const id = setInterval(() => void poll(), 1200);
    return () => clearInterval(id);
  }, [td.status, poll]);

  const openReport = async () => {
    const slug = td.note?.split("/").pop()?.replace(/\.md$/, "");
    if (!slug) return;
    const r = await fetch(`/api/teardown?note=${slug}`, { headers: auth }).then((x) => x.json());
    if (r.html) setReport(r);
  };

  // Teardowns are started by the assistant (voice or Hermes); this view only
  // watches. Poll slowly while idle so a new run shows up on its own.
  useEffect(() => {
    if (td.status === "running") return;
    const id = setInterval(() => void poll(), 5000);
    return () => clearInterval(id);
  }, [td.status, poll]);

  // Finished teardown → caption summary once.
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (td.status === "done" && td.started && announced.current !== td.started) {
      if (announced.current !== null) {
        const line = `${td.target} is taken apart. ${td.stack?.slice(0, 4).join(", ") || "No known libraries"}; ${td.stats?.files ?? "?"} files, ${td.stats?.total ?? "?"}. The full teardown is in your vault.`;
        setCaption(line);
        if (voice.enabled) void voice.speak(line.replace(/(\d+(?:\.\d+)?) MB/g, "$1 megabytes").replace(/(\d+) KB/g, "$1 kilobytes"));
      }
      announced.current = td.started;
    } else if (td.status === "running" && announced.current === null) {
      announced.current = "";
    }
    // Speak only on the transition to done; voice state changes must not re-announce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [td]);

  // ---------- active voice (voice-switch skill changes it in Hermes) ----------
  const [voiceInfo, setVoiceInfo] = useState<{ provider?: string | null; name?: string | null; local?: boolean } | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await fetch("/api/voice", { headers: auth }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!stop && r) setVoiceInfo(r);
    };
    void tick();
    const id = setInterval(() => void tick(), 5000);
    return () => { stop = true; clearInterval(id); };
  }, [auth]);
  const voiceLabel = voiceInfo?.provider
    ? `${voiceInfo.local ? "LOCAL" : "CLOUD"} VOICE · ${(voiceInfo.name || voiceInfo.provider).replace(/^en_[A-Z]{2}-|-(low|medium|high)$/g, "").toUpperCase()}`
    : null;

  // ---------- build polling (rebuild-from-teardown → scripts/build-status.mjs) ----------
  const [build, setBuild] = useState<Build>({ status: "none" });
  const [buildOpen, setBuildOpen] = useState(false);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await fetch("/api/build", { headers: auth }).then((x) => x.json()).catch(() => null);
      if (!stop && r) setBuild(r as Build);
    };
    void tick();
    const id = setInterval(() => void tick(), build.status === "running" ? 1500 : 5000);
    return () => { stop = true; clearInterval(id); };
  }, [auth, build.status]);
  useEffect(() => { if (build.status === "running") setBuildOpen(true); }, [build.status, build.started]);

  // ---------- coding-agent sessions (scripts/agent_session.py) ----------
  const [coding, setCoding] = useState(false);
  const announceSession = useCallback((line: string) => {
    setCaption(line);
    if (voice.enabled) void voice.speak(line);
  }, [voice]);

  // ---------- daily brief (scripts/daily_brief.py) ----------
  // First visit of the day: show the brief's headline as the caption (no autoplay). The Brief button reads it aloud.
  const [briefBusy, setBriefBusy] = useState(false);
  const loadBrief = useCallback(async (fresh: boolean): Promise<string | null> => {
    const get = () => fetch("/api/brief", { headers: auth }).then((r) => r.json()).catch(() => null);
    let b = await get();
    const stale = !b?.headline || b.date !== new Date().toLocaleDateString("en-CA") || Date.now() - new Date(b.generated).getTime() > 30 * 60_000;
    if (fresh || stale) b = await fetch("/api/brief", { method: "POST", headers: auth }).then((r) => r.json()).catch(() => b);
    return b?.headline ?? null;
  }, [auth]);
  useEffect(() => {
    const key = "aos.brief.greeted";
    const today = new Date().toLocaleDateString("en-CA");
    let greeted: string | null = null;
    try { greeted = localStorage.getItem(key); } catch { /* storage blocked */ }
    if (greeted === today) return;
    void loadBrief(false).then((h) => {
      if (!h) return;
      setCaption(h);
      try { localStorage.setItem(key, today); } catch { /* not remembered */ }
    });
  }, [loadBrief]);
  const briefNow = async () => {
    setBriefBusy(true);
    const h = await loadBrief(false);
    setBriefBusy(false);
    if (!h) return;
    setCaption(h);
    void voice.speak(h);
  };

  // Finished build → caption once (not on page load).
  const buildAnnounced = useRef<string | null>(null);
  useEffect(() => {
    if (build.status === "done" && build.started && buildAnnounced.current !== build.started) {
      if (buildAnnounced.current !== null) {
        const mins = build.seconds ? Math.max(1, Math.round(build.seconds / 60)) : 0;
        const line = `Built and tested ${build.title}${mins ? ` in ${mins} minute${mins === 1 ? "" : "s"}` : ""}.${build.url ? " It's running now." : ""}`;
        setCaption(line);
        if (voice.enabled) void voice.speak(line);
      }
      buildAnnounced.current = build.started;
    } else if (build.status !== "none" && buildAnnounced.current === null) {
      buildAnnounced.current = build.status === "done" ? (build.started ?? "") : "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build]);

  // ---------- live turn mirror (agentic-os-live Hermes plugin) ----------
  const [live, setLive] = useState<Live>({ state: "idle" });
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const r = await fetch("/api/live", { headers: auth }).then((x) => x.json()).catch(() => null);
      if (!stop && r) setLive(r as Live);
    };
    void tick();
    const id = setInterval(() => void tick(), 1000);
    return () => { stop = true; clearInterval(id); };
  }, [auth]);

  const now = Date.now();
  const liveAge = live.at ? now - live.at : Infinity;
  const liveState: LiveState =
    live.state === "speaking" ? (live.speak_until && now < live.speak_until ? "speaking" : "idle")
    : live.state && live.state !== "idle" && liveAge < 120_000 ? live.state : "idle";
  const turnFresh = !!live.turn_started && now - live.turn_started < 180_000;

  // Fly to whatever the assistant is reading or citing.
  const lastFocus = useRef<string | null>(null);
  useEffect(() => {
    const f = live.focus;
    if (!f || f === lastFocus.current || !turnFresh) return;
    lastFocus.current = f;
    const id = resolveFocus(f, brain.nodes);
    if (id) select(id);
  }, [live.focus, turnFresh, brain.nodes, select]);

  // New brain, new skin: reskin when the model family changes mid-session.
  const lastModel = useRef<string | null>(null);
  useEffect(() => {
    const m = live.model;
    if (!m) return;
    if (lastModel.current !== null && lastModel.current !== m) setTheme(themeForModel(m));
    lastModel.current = m;
  }, [live.model]);

  const runSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim().toLowerCase();
    if (!q) return;
    const hit = brain.nodes.find((n) => n.title.toLowerCase() === q)
      ?? brain.nodes.find((n) => n.title.toLowerCase().includes(q))
      ?? brain.nodes.find((n) => n.excerpt.toLowerCase().includes(q));
    if (hit) select(hit.id);
  };

  const sel = selected ? byId.get(selected) : undefined;
  const linked = sel ? [...(neighbors.get(sel.id) ?? [])].map((id) => byId.get(id)!).filter(Boolean).slice(0, 40) : [];
  const ringState = voice.speaking ? "SPEAKING"
    : liveState !== "idle" ? liveState.toUpperCase()
    : td.status === "running" ? "WORKING" : build.status === "running" ? "BUILDING" : coding ? "CODING" : caption ? "REPORTING" : "IDLE";
  const rawModel = live.model ?? brain.model ?? "no model";
  // Ollama tags look like "qwen3.5:9b-64k" or "huihui_ai/qwen3.5-abliterated:9b-64k"; cloud ids don't carry a ":size".
  const localBrain = /^[\w./-]+:[\w.]+(-64k)?$/i.test(rawModel);
  const uncensored = /abliterat|uncensor/i.test(rawModel);
  const modelLabel = localBrain
    ? `${rawModel.replace(/-64k$/i, "").replace(/^[\w-]+\//, "").replace(/-abliterated/i, "").replace(":", " ").toUpperCase()} · LOCAL${uncensored ? " · UNCENSORED" : ""}`
    : /^abliterated-model/i.test(rawModel)
      ? `${{ "abliterated-model-large-flash": "DEEPSEEK V4.1 FLASH", "abliterated-model-large-v2": "GLM-5.3" }[rawModel.toLowerCase()] ?? "ABLITERATED"} · UNCENSORED`
      : rawModel.replace(/^[a-z-]+\//, "").replace(/^claude-/, "").replace(/-(\d)-(\d)$/, " $1.$2").toUpperCase();

  const panel = "rounded-lg border border-white/[0.06] bg-[#0b0f14]/85 backdrop-blur-md";
  const label = `${mono} text-[10px] uppercase tracking-[0.18em] text-white/35`;

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-[#05070a] text-white/90 dense">
      <div ref={mountRef} className="absolute inset-0" aria-label="3D brain graph" />
      {!ready && (
        <div className={`pointer-events-none absolute inset-0 flex items-center justify-center ${mono} text-[11px] text-white/40`}>
          laying out {brain.nodes.length} nodes…
        </div>
      )}

      {/* LEFT: brain inspector */}
      <aside className={`absolute bottom-3 left-3 top-3 flex transition-transform ${collapsed ? "-translate-x-[268px]" : ""}`}>
        <div className={`${panel} flex w-[260px] flex-col gap-3 overflow-y-auto p-3`}>
          <div>
            <div className={`${mono} text-[13px] font-bold tracking-wide`}>{brain.agent.toUpperCase()} OS</div>
            <div className={`${mono} text-[10px] text-white/40`}>{brain.nodes.length} nodes · {brain.links.length} connections</div>
            <nav className={`${mono} mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px]`} aria-label="Console pages">
              {LINKS.map(([label, href]) => (
                <Link key={href} href={href} className="text-white/45 hover:text-white" >{label}</Link>
              ))}
            </nav>
          </div>
          <form onSubmit={runSearch}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the brain…"
              className="w-full rounded border border-white/10 bg-black/40 px-2 py-1.5 text-xs outline-none placeholder:text-white/30" />
          </form>

          <section>
            <div className={label}>Inspector</div>
            <div className="mt-1.5 rounded border border-white/[0.06] bg-black/30 p-2.5 text-[11px] leading-relaxed text-white/50">
              {sel ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: colorOf.get(sel.type) }} />
                    <span className={`${mono} text-[9px] uppercase text-white/40`}>{sel.type} · {sel.degree} links</span>
                  </div>
                  <div className="text-[13px] font-semibold text-white/90">{sel.title}</div>
                  {sel.excerpt && <p className="line-clamp-5">{sel.excerpt}</p>}
                  {sel.href && <Link href={sel.href} className="inline-flex items-center gap-1" style={{ color: accent }}>Read note <ExternalLink className="h-3 w-3" /></Link>}
                  {linked.length > 0 && (
                    <ul className="max-h-36 space-y-0.5 overflow-y-auto pt-1">
                      {linked.map((n) => (
                        <li key={n.id}>
                          <button onClick={() => select(n.id)} className="flex w-full items-center gap-1.5 truncate text-left hover:text-white">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colorOf.get(n.type) }} />{n.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <>Click a node to focus it — only that node and its connections light up, and you can read its note here.</>
              )}
            </div>
          </section>

          <section>
            <div className={label}>Top hubs</div>
            <ul className="mt-1.5 space-y-0.5 rounded border border-white/[0.06] bg-black/30 p-2">
              {brain.hubs.map((h) => (
                <li key={h.id}>
                  <button onClick={() => select(h.id)} className="flex w-full items-center justify-between gap-2 py-0.5 text-left text-[12px] hover:text-white">
                    <span className="flex items-center gap-2 truncate">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: h.type === "Router" ? accent : colorOf.get(h.type) }} />
                      {h.title}
                    </span>
                    <span className={`${mono} text-[10px] text-white/35`}>{h.degree}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className={label}>Forces</div>
            <div className="mt-1.5 space-y-2 rounded border border-white/[0.06] bg-black/30 p-2.5 text-[12px]">
              {([["Repel", repel, setRepel, 10, 200], ["Link length", linkLen, setLinkLen, 10, 150]] as const).map(([n, v, set, lo, hi]) => (
                <label key={n} className="flex items-center justify-between gap-3">
                  <span className="text-white/60">{n}</span>
                  <input type="range" min={lo} max={hi} value={v} onChange={(e) => set(Number(e.target.value))} style={{ accentColor: accent }} className="w-28" />
                </label>
              ))}
            </div>
          </section>

          <section>
            <div className={label}>Display</div>
            <div className="mt-1.5 space-y-1.5 rounded border border-white/[0.06] bg-black/30 p-2.5 text-[12px]">
              {([["particles", "Particle flow"], ["rotate", "Auto-rotate"], ["stars", "Starfield"]] as const).map(([k, n]) => (
                <label key={k} className="flex items-center justify-between">
                  <span className="text-white/60">{n}</span>
                  <input type="checkbox" checked={display[k]} onChange={(e) => setDisplay((d) => ({ ...d, [k]: e.target.checked }))} style={{ accentColor: accent }} />
                </label>
              ))}
            </div>
          </section>

          <section>
            <div className={label}>Theme</div>
            <div className="mt-1.5 rounded border border-white/[0.06] bg-black/30 p-2.5">
              <div className="flex gap-1.5">
                {THEMES.map((t, i) => (
                  <button key={t.name} onClick={() => setTheme(i)} aria-label={t.name}
                    className={`h-7 flex-1 rounded ${i === theme ? "ring-2 ring-white/60" : ""}`}
                    style={{ background: `linear-gradient(135deg, #0b0f14 45%, ${t.accent} 46%)` }} />
                ))}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                {(["type", "heat"] as const).map((m) => (
                  <button key={m} onClick={() => setColorMode(m)} className="rounded py-1"
                    style={colorMode === m ? { background: accent, color: "#04120c", fontWeight: 600 } : { background: "rgba(255,255,255,0.05)" }}>
                    {m === "type" ? "By type" : "Heatmap"}
                  </button>
                ))}
              </div>
            </div>
          </section>
          <div className={`${mono} mt-auto text-[9px] leading-relaxed text-white/25`}>drag = orbit · scroll = zoom · click = focus</div>
        </div>
        <button onClick={() => setCollapsed((c) => !c)} className={`${panel} ml-2 h-7 w-7 self-start`} aria-label="Toggle panel">
          {collapsed ? <ChevronRight className="mx-auto h-3.5 w-3.5" /> : <ChevronLeft className="mx-auto h-3.5 w-3.5" />}
        </button>
      </aside>

      {/* TOP CENTER: fit / quick actions */}
      <div className={`${panel} absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1 px-1.5 py-1`}>
        <button onClick={() => { setSelected(null); fgRef.current?.zoomToFit(800, 60); }} className={`${mono} flex items-center gap-1 rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/5`}>
          <Crosshair className="h-3 w-3" /> Fit
        </button>
        <button onClick={() => select("router:agent")} className={`${mono} rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/5`}>Core</button>
        {td.status !== "none" && (
          <button onClick={() => setTdOpen((o) => !o)} className={`${mono} rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/5`}>Teardown</button>
        )}
        {build.status !== "none" && (
          <button onClick={() => setBuildOpen((o) => !o)} className={`${mono} rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/5`}>Build</button>
        )}
        <button onClick={() => void briefNow()} disabled={briefBusy} title="Hear today's brief"
          className={`${mono} rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/5 disabled:opacity-50`}>{briefBusy ? "Brief…" : "Brief"}</button>
      </div>

      <div className="pointer-events-none absolute top-14 flex w-[460px] max-w-[calc(100vw-24px)] flex-col gap-2 transition-all" style={{ left: collapsed ? 56 : 300 }}>
      {/* TEARDOWN PANEL */}
      {tdOpen && td.status !== "none" && (
        <div className={`${panel} pointer-events-auto p-3.5`}>
          <div className="flex items-center justify-between">
            <div className={`${mono} text-[12px]`}>
              <span style={{ color: accent }} className="font-bold tracking-[0.15em]">TEARDOWN</span>{" "}
              <span className="text-white/90">{td.target}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`${mono} rounded px-1.5 py-0.5 text-[9px] font-bold`} style={{ background: accent, color: "#04120c" }}>via REA</span>
              <button onClick={() => setTdOpen(false)} className={`${mono} rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-white/60`}>Close</button>
            </div>
          </div>

          {td.status === "running" || td.status === "error" ? (
            <ul className={`${mono} mt-3 space-y-1 text-[11.5px]`}>
              {td.steps?.map((s) => (
                <li key={s.label} className="flex items-center justify-between gap-3">
                  <span className={`flex items-center gap-2 ${s.state === "pending" ? "text-white/25" : s.state === "active" ? "font-bold text-white" : "text-white/80"}`}>
                    <span className="w-3 text-center" style={{ color: s.state === "error" ? "#f87171" : accent }}>
                      {s.state === "done" ? "✓" : s.state === "active" ? <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: accent }} /> : s.state === "error" ? "✕" : s.state === "warn" ? "!" : "·"}
                    </span>
                    {s.label}
                  </span>
                  <span className="truncate text-[10px] text-white/35">{s.detail}</span>
                </li>
              ))}
              {td.error && <li className="pt-1 text-[10px] text-red-400">{td.error}</li>}
            </ul>
          ) : (
            <div className="mt-2">
              <div className={`${mono} text-[11px] text-white/60`}>✓ Taken apart in {td.seconds}s · {td.steps?.length} steps</div>
              <div className="relative mt-2 h-32 overflow-hidden rounded border border-white/10 bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/teardown?img=${td.note?.split("/").pop()?.replace(/\.md$/, "")}&t=${encodeURIComponent(token)}&v=${encodeURIComponent(td.started ?? "")}`} alt="" className="h-full w-full object-cover opacity-90" />
              </div>
              <div className={`${label} mt-2.5`}>Stack</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {td.stack?.map((s) => (
                  <span key={s} className={`${mono} rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-white/75`}>{s}</span>
                ))}
              </div>
              <div className={`${mono} mt-2 text-[10px] text-white/50`}>
                <b className="text-white/80">{td.stats?.files}</b> files · {td.stats?.total} · <b className="text-white/80">{td.stats?.scripts}</b> scripts{" "}
                <span style={{ color: accent }}>✓ saved to your vault</span>
              </div>
              <button onClick={() => void openReport()} className={`${mono} mt-2.5 w-full rounded py-1.5 text-[12px] font-bold`} style={{ background: accent, color: "#04120c" }}>
                Read the full teardown
              </button>
            </div>
          )}
        </div>
      )}

      {/* BUILD CARD */}
      {buildOpen && build.status !== "none" && (
        <div className={`${panel} pointer-events-auto w-[380px] max-w-full p-3`} role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <div className={`${mono} truncate text-[11.5px]`}>
              <span style={{ color: accent }} className="font-bold tracking-[0.15em]">BUILD</span>{" "}
              <span className="text-white/85">{build.title}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {build.status === "running" && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: accent }} />}
              <button onClick={() => setBuildOpen(false)} className="text-white/30 hover:text-white/70" aria-label="Close build"><X className="h-3 w-3" /></button>
            </div>
          </div>
          <ul className={`${mono} mt-2 space-y-0.5 text-[10.5px] leading-snug`}>
            {(build.log ?? []).slice(-5).map((l) => (
              <li key={`${l.at}-${l.text}`} className="truncate text-white/55">
                <span className="mr-1.5 font-bold" style={{ color: l.who === "agent" ? accent : "#fbbf24" }}>
                  {(l.who === "agent" ? brain.agent : l.who).toUpperCase()}
                </span>· {l.text}
              </li>
            ))}
            {build.error && <li className="text-red-400">{build.error}</li>}
          </ul>
          <div className="mt-2.5 grid grid-cols-4 gap-1">
            {BUILD_PHASES.map((p) => {
              const isDone = build.done?.includes(p);
              const active = build.status === "running" && build.phase === p;
              const failed = build.status === "error" && build.phase === p;
              return (
                <div key={p} className={`${mono} rounded border py-1 text-center text-[9px] tracking-[0.12em]`}
                  style={active ? { borderColor: accent, color: accent, background: "rgba(255,255,255,0.04)" }
                    : failed ? { borderColor: "#f87171", color: "#f87171" }
                    : isDone ? { borderColor: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.7)" }
                    : { borderColor: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.25)" }}>
                  {isDone ? "✓ " : ""}{p.toUpperCase()}
                </div>
              );
            })}
          </div>
          {build.status === "done" && (
            <div className={`${mono} mt-2 flex items-center justify-between gap-2 text-[10px] text-white/50`}>
              <span className="truncate">✓ built{build.seconds ? ` in ${Math.max(1, Math.round(build.seconds / 60))} min` : ""}{build.dir ? ` · ${build.dir.split(/[\\/]/).slice(-2).join("/")}` : ""}</span>
              {build.url && (
                <a href={build.url} target="_blank" rel="noreferrer" className="shrink-0 rounded px-2 py-0.5 font-bold" style={{ background: accent, color: "#04120c" }}>Open app</a>
              )}
            </div>
          )}
        </div>
      )}

      {/* CODING-AGENT SESSIONS */}
      <SessionCards auth={auth} panel={panel} mono={mono} accent={accent} onAnnounce={announceSession} onRunning={setCoding} />
      </div>

      {/* RIGHT: filter + ring + modes */}
      <div className="absolute right-3 top-3 flex flex-col items-end gap-3">
        <div className={`${panel} w-[150px] p-2.5`}>
          <div className={label}>Filter</div>
          <ul className="mt-1.5 space-y-0.5">
            {types.map(({ type, color }) => (
              <li key={type}>
                <button onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(type)) n.delete(type); else n.add(type); return n; })}
                  className={`flex w-full items-center justify-between text-[11px] ${hidden.has(type) ? "opacity-30" : ""}`}>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: type === "Router" ? accent : color }} />{type}
                  </span>
                  <span className={`${mono} text-[9px] text-white/35`}>{brain.counts[type]}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

      <div className="flex flex-col items-center gap-2 self-center pt-[max(0px,calc(50vh-300px))]">
        <Ring accent={accent} glow={THEMES[theme].glow} name={brain.agent} mode={ringMode} active={ringState !== "IDLE"} />
        <div className="flex gap-1.5">
          <span className={`${mono} rounded-full border px-2 py-0.5 text-[9px] font-bold`} style={{ borderColor: accent, color: accent }}>● {ringState}</span>
          <span className={`${mono} rounded-full border border-white/15 px-2 py-0.5 text-[9px] text-white/60`}>● {modelLabel}</span>
          <button onClick={voice.toggle} title={voice.enabled ? `Mute ${brain.agent}` : `Let ${brain.agent} speak`}
            className={`${mono} inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px]`}
            style={voice.enabled ? { borderColor: accent, color: accent } : { borderColor: "rgba(255,255,255,0.15)", color: "rgba(255,255,255,0.4)" }}>
            {voice.enabled ? <Volume2 className="h-2.5 w-2.5" /> : <VolumeX className="h-2.5 w-2.5" />}VOICE
          </button>
        </div>
        {voiceLabel && <div className={`${mono} max-w-[220px] truncate text-center text-[9px] text-white/40`} title="Change it by voice: “switch to your local voice”">♪ {voiceLabel}</div>}
        {voice.error && <div className={`${mono} max-w-[180px] text-center text-[9px] text-red-300/70`}>voice: {voice.error}</div>}
        <div className="flex gap-1">
          {(["RING", "CUBE", "FACE"] as const).map((m) => (
            <button key={m} onClick={() => setRingMode(m)} className={`${mono} rounded-full px-2 py-0.5 text-[8px]`}
              style={ringMode === m ? { border: `1px solid ${accent}`, color: accent } : { color: "rgba(255,255,255,0.4)" }}>{m}</button>
          ))}
        </div>
        {td.status === "running" && <div className={`${mono} max-w-[150px] text-center text-[9px] text-white/45`}>● REA is taking {td.target} apart…</div>}
        {liveState === "working" && live.tool && <div className={`${mono} max-w-[170px] truncate text-center text-[9px] text-white/45`}>● using {live.tool}</div>}
      </div>
      </div>

      {/* BOTTOM: status caption (no input: talk to the assistant by voice or in Hermes) */}
      <div className="absolute bottom-4 left-1/2 flex w-[min(560px,92vw)] -translate-x-1/2 flex-col items-center gap-2">
        {turnFresh && (live.heard || live.said) ? (
          <div className={`${panel} w-full space-y-1 px-4 py-2.5 text-[13px] leading-snug`} role="status" aria-live="polite">
            {live.heard && <div className="text-white/50"><span className={`${mono} mr-2 text-[9px] tracking-[0.15em] text-white/30`}>YOU</span>{live.heard}</div>}
            {live.said ? (
              <div className="text-white/85"><span className={`${mono} mr-2 text-[9px] tracking-[0.15em]`} style={{ color: accent }}>{brain.agent.toUpperCase()}</span>{live.said}</div>
            ) : (
              <div className={`${mono} text-[10px] text-white/40`}>{liveState === "working" && live.tool ? `working: ${live.tool}…` : "thinking…"}</div>
            )}
          </div>
        ) : caption ? (
          <div className={`${panel} relative w-full px-4 py-2.5 text-[13px] leading-snug text-white/85`} role="status">
            {caption}
            <button onClick={() => { setCaption(""); voice.stop(); }} className="absolute right-1.5 top-1.5 text-white/30 hover:text-white/70" aria-label="Dismiss"><X className="h-3 w-3" /></button>
          </div>
        ) : (
          <div className={`${mono} rounded-full border border-white/[0.06] bg-[#0b0f14]/70 px-3 py-1 text-[10px] text-white/35`}>
            {live.installed ? `say “hey ${brain.agent.toLowerCase()}” to wake ${brain.agent}` : <>say &ldquo;reverse engineer &lt;site&gt;&rdquo; to {brain.agent}</>}
          </div>
        )}
      </div>

      {/* REPORT READER */}
      {report && (
        <div className="absolute inset-0 z-50 flex justify-center bg-black/60 p-6 backdrop-blur-sm" onClick={() => setReport(null)}>
          <div className={`${panel} flex h-full w-[min(680px,95vw)] flex-col`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <div className={`${mono} text-[12px]`}>
                <span style={{ color: accent }} className="font-bold tracking-[0.15em]">TEARDOWN</span> {td.target}
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => (voice.speaking ? voice.stop() : void voice.speak(speakableFromHtml(report.html)))}
                  className={`${mono} inline-flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[10px] text-white/70`}>
                  {voice.speaking ? <Square className="h-2.5 w-2.5" /> : <Volume2 className="h-2.5 w-2.5" />}{voice.speaking ? "Stop" : "Read aloud"}
                </button>
                <Link href={`/teardowns/${report.slug}`} className={`${mono} rounded border border-white/10 px-2 py-0.5 text-[10px] text-white/70`}>Open full page</Link>
                <button onClick={() => setReport(null)} className={`${mono} rounded border border-white/10 px-2 py-0.5 text-[10px] text-white/70`}>Close</button>
              </div>
            </div>
            <article className="teardown-report flex-1 overflow-y-auto px-5 py-4" style={{ "--td-accent": accent } as React.CSSProperties} dangerouslySetInnerHTML={{ __html: report.html }} />
          </div>
        </div>
      )}
    </div>
  );
}

/** The assistant's HUD ring. Pure SVG + CSS animation; letters come from the configured agent name. */
function Ring({ accent, glow, name, mode, active }: { accent: string; glow: string; name: string; mode: string; active: boolean }) {
  // Strip dots/spaces first so a name saved as "C.E.L.E.S.T.E." doesn't render as "C...E...".
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, "").split("").join(".") + ".";
  const ticks = Array.from({ length: 60 }, (_, i) => i);
  return (
    <div className="relative h-[136px] w-[136px]" style={{ filter: `drop-shadow(0 0 14px ${glow})` }}>
      <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" style={{ animation: `spin ${active ? 8 : 24}s linear infinite` }}>
        {ticks.map((i) => {
          const a = (i / 60) * Math.PI * 2;
          const r1 = 94, r2 = i % 5 === 0 ? 84 : 89;
          return <line key={i} x1={100 + r1 * Math.cos(a)} y1={100 + r1 * Math.sin(a)} x2={100 + r2 * Math.cos(a)} y2={100 + r2 * Math.sin(a)} stroke={accent} strokeOpacity={0.7} strokeWidth={1.2} />;
        })}
      </svg>
      <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" style={{ animation: `spin ${active ? 5 : 14}s linear infinite reverse` }}>
        <circle cx="100" cy="100" r="76" fill="none" stroke={accent} strokeOpacity={0.25} strokeWidth="6" />
        <circle cx="100" cy="100" r="76" fill="none" stroke="#f5b82e" strokeWidth="6" strokeDasharray="90 388" strokeLinecap="round" />
        <circle cx="100" cy="100" r="76" fill="none" stroke={accent} strokeWidth="6" strokeDasharray="60 418" strokeDashoffset="-200" strokeLinecap="round" />
      </svg>
      <div className="absolute inset-[30%] flex items-center justify-center rounded-full"
        style={{ background: `radial-gradient(circle, ${accent}55 0%, ${accent}22 55%, transparent 72%)`, border: `1.5px solid ${accent}`, animation: active ? "pulse 1.6s ease-in-out infinite" : undefined }}>
        {mode === "FACE" ? (
          <span className="text-[22px]">◉‿◉</span>
        ) : mode === "CUBE" ? (
          <span className="h-6 w-6 border-2" style={{ borderColor: accent, transform: "rotate(45deg)", animation: "spin 4s linear infinite" }} />
        ) : (
          <span className="font-[family-name:var(--font-mono)] text-[9px] font-bold tracking-[0.2em]" style={{ color: "#d1fae5" }}>{letters}</span>
        )}
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg) } } @keyframes pulse { 50% { opacity: .65 } }`}</style>
    </div>
  );
}
