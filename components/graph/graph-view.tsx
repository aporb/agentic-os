"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Crosshair, ExternalLink, Tags } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import type { GraphNode, VaultGraph } from "@/lib/graph";

// Categorical palette for groups. Mid-luminance so nodes read on both the
// light and dark page backgrounds; assigned in group-size order.
const PALETTE = [
  "#7c6cf0", "#2fa37a", "#e08a2e", "#3b8fd9", "#d6517a",
  "#9a8b3a", "#4fb3bf", "#b46ad6", "#c2603f", "#6f8f4f",
];

type SimNode = GraphNode & { x?: number; y?: number; z?: number };
type SimLink = { source: string | SimNode; target: string | SimNode };
// 3d-force-graph's instance API is chainable and loosely typed; keep it local.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FG = any;

function cssHsl(varName: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  const m = v.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  return m ? `hsl(${m[1]}, ${m[2]}%, ${m[3]}%)` : fallback;
}

function idOf(end: string | SimNode): string {
  return typeof end === "string" ? end : end.id;
}

export function GraphView({
  graph,
  focus,
  initialQuery,
}: {
  graph: VaultGraph;
  focus: string | null;
  initialQuery: string;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<FG>(null);
  const selectedRef = useRef<string | null>(null);
  const [selected, setSelected] = useState<string | null>(focus);
  const [query, setQuery] = useState(initialQuery);
  const [labels, setLabels] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const colorFor = useMemo(() => {
    const map = new Map(graph.groups.map((g, i) => [g.name, PALETTE[i % PALETTE.length]]));
    return (group: string) => map.get(group) ?? "#888888";
  }, [graph.groups]);

  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of graph.links) {
      if (!m.has(l.source)) m.set(l.source, new Set());
      if (!m.has(l.target)) m.set(l.target, new Set());
      m.get(l.source)!.add(l.target);
      m.get(l.target)!.add(l.source);
    }
    return m;
  }, [graph.links]);

  const flyTo = useCallback((id: string) => {
    const fg = fgRef.current;
    if (!fg) return;
    const node = (fg.graphData().nodes as SimNode[]).find((n) => n.id === id);
    if (!node || node.x === undefined) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dist = 90;
    const len = Math.hypot(node.x, node.y ?? 0, node.z ?? 0) || 1;
    const r = 1 + dist / len;
    fg.cameraPosition(
      { x: node.x * r, y: (node.y ?? 0) * r, z: (node.z ?? 0) * r },
      { x: node.x, y: node.y, z: node.z },
      reduce ? 0 : 1200,
    );
  }, []);

  const select = useCallback(
    (id: string | null, fly = true) => {
      setSelected(id);
      if (id && fly) flyTo(id);
    },
    [flyTo],
  );

  // Create the 3D scene once.
  useEffect(() => {
    let disposed = false;
    let resize: ResizeObserver | null = null;
    let themeObs: MutationObserver | null = null;

    import("3d-force-graph")
      .then(({ default: ForceGraph3D }) => {
        if (disposed || !mountRef.current) return;
        const el = mountRef.current;
        const fg: FG = new ForceGraph3D(el, { controlType: "orbit" });
        fgRef.current = fg;

        const isLit = (n: SimNode) => {
          const s = selectedRef.current;
          return !s || n.id === s || neighbors.get(s)?.has(n.id);
        };

        fg.backgroundColor(cssHsl("--bg-page", "#0d0f12"))
          .width(el.clientWidth)
          .height(el.clientHeight)
          .showNavInfo(false)
          .nodeId("id")
          .nodeLabel((n: SimNode) => `${n.title} · ${n.group}`)
          .nodeVal((n: SimNode) => 1 + n.degree * 1.5)
          .nodeColor((n: SimNode) => (isLit(n) ? colorFor(n.group) : "rgba(128,128,128,0.25)"))
          .nodeOpacity(0.95)
          .linkColor((l: SimLink) => {
            const s = selectedRef.current;
            const hot = s && (idOf(l.source) === s || idOf(l.target) === s);
            return hot ? cssHsl("--accent-base", "#7c6cf0") : cssHsl("--fg-dim", "#777");
          })
          .linkOpacity(0.35)
          .linkWidth((l: SimLink) => {
            const s = selectedRef.current;
            return s && (idOf(l.source) === s || idOf(l.target) === s) ? 1.2 : 0.3;
          })
          .linkDirectionalParticles((l: SimLink) => {
            const s = selectedRef.current;
            return s && (idOf(l.source) === s || idOf(l.target) === s) ? 2 : 0;
          })
          .linkDirectionalParticleWidth(1.5)
          .onNodeClick((n: SimNode) => select(n.id))
          .onBackgroundClick(() => select(null, false))
          .cooldownTicks(120)
          .graphData({
            nodes: graph.nodes.map((n) => ({ ...n })),
            links: graph.links.map((l) => ({ ...l })),
          });

        setReady(true);
        let first = true;
        fg.onEngineStop(() => {
          if (!first) return;
          first = false;
          if (selectedRef.current) flyTo(selectedRef.current);
          else fg.zoomToFit(600, 40);
        });

        resize = new ResizeObserver(() => fg.width(el.clientWidth).height(el.clientHeight));
        resize.observe(el);

        // Follow the light/dark toggle.
        themeObs = new MutationObserver(() => {
          fg.backgroundColor(cssHsl("--bg-page", "#0d0f12"));
          fg.linkColor(fg.linkColor());
        });
        themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
      })
      .catch((err) => setError(String(err?.message ?? err)));

    return () => {
      disposed = true;
      resize?.disconnect();
      themeObs?.disconnect();
      fgRef.current?._destructor?.();
      fgRef.current = null;
    };
    // The scene is built once per graph payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  // Re-paint highlight when the selection changes.
  useEffect(() => {
    selectedRef.current = selected;
    const fg = fgRef.current;
    if (!fg) return;
    fg.nodeColor(fg.nodeColor())
      .linkColor(fg.linkColor())
      .linkWidth(fg.linkWidth())
      .linkDirectionalParticles(fg.linkDirectionalParticles());
    const url = new URL(window.location.href);
    if (selected) url.searchParams.set("focus", selected);
    else url.searchParams.delete("focus");
    window.history.replaceState(null, "", url);
  }, [selected]);

  const runSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = query.trim().toLowerCase();
    if (!q) return;
    const hit =
      graph.nodes.find((n) => n.title.toLowerCase() === q) ??
      graph.nodes.find((n) => n.title.toLowerCase().includes(q)) ??
      graph.nodes.find((n) => n.tags.some((t) => t.toLowerCase().includes(q))) ??
      graph.nodes.find((n) => n.excerpt.toLowerCase().includes(q));
    if (hit) select(hit.id);
  };

  // Honour ?q= on first load once the layout has settled.
  useEffect(() => {
    if (ready && initialQuery && !focus) runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const sel = selected ? nodeById.get(selected) : undefined;
  const linked = sel
    ? [...(neighbors.get(sel.id) ?? [])].map((id) => nodeById.get(id)!).filter(Boolean)
    : [];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
      <Card className="relative overflow-hidden p-0">
        <form onSubmit={runSearch} className="dense absolute left-3 right-3 top-3 z-10 flex gap-2 sm:right-auto sm:w-80">
          <label className="flex flex-1 items-center gap-2 rounded border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-surface)/0.9)] px-2 backdrop-blur">
            <Search className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--fg-dim))]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the brain…"
              aria-label="Search notes"
              className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-[hsl(var(--fg-dim))]"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setSelected(null);
              fgRef.current?.zoomToFit(600, 40);
            }}
            className="flex h-9 items-center gap-1 rounded border border-[hsl(var(--border-default))] bg-[hsl(var(--bg-surface)/0.9)] px-2.5 text-xs text-[hsl(var(--fg-secondary))] backdrop-blur hover:text-[hsl(var(--fg-primary))]"
            title="Fit everything in view"
          >
            <Crosshair className="h-3.5 w-3.5" /> Fit
          </button>
        </form>

        <div ref={mountRef} className="h-[60vh] min-h-[360px] w-full lg:h-[72vh]" aria-label="3D graph of vault notes" />

        {!ready && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-[11px] text-[hsl(var(--fg-dim))]">
            laying out {graph.nodes.length} notes…
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[hsl(var(--status-err))]">
            The 3D view could not start ({error}). WebGL may be disabled in this browser.
          </div>
        )}
      </Card>

      <div className="flex flex-col gap-4">
        <Card className="p-4">
          <span className="label-uppercase">Inspector</span>
          {sel ? (
            <div className="mt-2 space-y-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorFor(sel.group) }} />
                <span className="font-mono text-[10px] uppercase tracking-wider text-[hsl(var(--fg-dim))]">
                  {sel.group} · {sel.degree} links{sel.status ? ` · ${sel.status}` : ""}
                </span>
              </div>
              <h2 className="text-base font-semibold leading-snug">{sel.title}</h2>
              {sel.excerpt && <p className="text-sm text-[hsl(var(--fg-secondary))]">{sel.excerpt}…</p>}
              {sel.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px] text-[hsl(var(--fg-dim))]">
                  <Tags className="h-3 w-3" />
                  {sel.tags.map((t) => (
                    <span key={t} className="rounded bg-[hsl(var(--bg-elevated))] px-1.5 py-0.5 font-mono">{t}</span>
                  ))}
                </div>
              )}
              <Link href={sel.href} className="inline-flex items-center gap-1 text-sm text-[hsl(var(--accent-base))] hover:underline">
                Read full note <ExternalLink className="h-3 w-3" />
              </Link>
              {linked.length > 0 && (
                <div className="pt-2">
                  <span className="label-uppercase">Connected</span>
                  <ul className="dense mt-1 max-h-48 space-y-0.5 overflow-y-auto">
                    {linked.map((n) => (
                      <li key={n.id}>
                        <button onClick={() => select(n.id)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-[hsl(var(--bg-elevated))]">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colorFor(n.group) }} />
                          <span className="truncate">{n.title}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-2 text-sm text-[hsl(var(--fg-secondary))]">
              Click a node, search, or open <span className="font-mono text-xs">/graph?focus=wiki/note.md</span> to
              jump straight to a note.
            </p>
          )}
        </Card>

        {graph.hubs.length > 0 && (
          <Card className="p-4">
            <span className="label-uppercase">Top hubs</span>
            <ul className="dense mt-1 space-y-0.5">
              {graph.hubs.map((h) => (
                <li key={h.id}>
                  <button
                    onClick={() => select(h.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-[hsl(var(--bg-elevated))]",
                      selected === h.id && "bg-[hsl(var(--bg-elevated))]",
                    )}
                  >
                    <span className="truncate">{h.title}</span>
                    <span className="font-mono text-[10px] text-[hsl(var(--fg-dim))]">{h.degree}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="label-uppercase">Groups</span>
            <label className="dense flex items-center gap-1.5 text-[11px] text-[hsl(var(--fg-dim))]">
              <input type="checkbox" checked={labels} onChange={(e) => {
                setLabels(e.target.checked);
                fgRef.current?.nodeLabel(e.target.checked ? (n: SimNode) => `${n.title} · ${n.group}` : () => "");
              }} />
              hover labels
            </label>
          </div>
          <ul className="dense mt-2 flex flex-wrap gap-x-3 gap-y-1">
            {graph.groups.map((g) => (
              <li key={g.name} className="flex items-center gap-1.5 text-xs text-[hsl(var(--fg-secondary))]">
                <span className="h-2 w-2 rounded-full" style={{ background: colorFor(g.name) }} />
                {g.name} <span className="font-mono text-[10px] text-[hsl(var(--fg-dim))]">{g.count}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
