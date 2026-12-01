/**
 * "Galaxy brain" graph: everything the assistant can reach, as one network.
 *
 * Node types: Router (the assistant itself), Wiki, Concepts, Suites (skill
 * categories), Skills, Tools (built-in toolsets + MCP servers), Teardowns,
 * Notes (journal/sources) and Files. Read-only.
 */

import { statSync } from "node:fs";
import { buildVaultGraph } from "./graph";
import { getConfig } from "./config";
import { profileInfo, profileSkills } from "./hermes-profile";

export type BrainType =
  | "Router" | "Wiki" | "Concepts" | "Suites" | "Skills"
  | "Tools" | "Teardowns" | "Notes" | "Files";

export const BRAIN_TYPES: { type: BrainType; color: string }[] = [
  { type: "Router", color: "#34d399" },
  { type: "Wiki", color: "#f5f5f5" },
  { type: "Concepts", color: "#f5b82e" },
  { type: "Suites", color: "#a78bfa" },
  { type: "Skills", color: "#60a5fa" },
  { type: "Tools", color: "#f472b6" },
  { type: "Teardowns", color: "#fb923c" },
  { type: "Notes", color: "#2dd4a7" },
  { type: "Files", color: "#6b7280" },
];

export type BrainNode = {
  id: string;
  title: string;
  type: BrainType;
  group: string;
  degree: number;
  excerpt: string;
  href?: string;
};
export type BrainLink = { source: string; target: string };
export type Brain = {
  agent: string;
  model: string | null;
  nodes: BrainNode[];
  links: BrainLink[];
  counts: Record<BrainType, number>;
  hubs: { id: string; title: string; degree: number; type: BrainType }[];
};

// Built-in Hermes toolsets the assistant can always call.
const BUILTIN_TOOLS = [
  "terminal", "file", "web_search", "web_extract", "browser", "vision",
  "code_execution", "delegation", "memory", "skills", "cronjob", "todo",
  "session_search", "tts",
];

export function buildBrain(): Brain {
  const agent = getConfig().agent_name || "assistant";
  const info = profileInfo();
  const nodes: BrainNode[] = [];
  const links: BrainLink[] = [];
  const add = (n: Omit<BrainNode, "degree">) => nodes.push({ ...n, degree: 0 });

  const ROUTER = "router:agent";
  add({ id: ROUTER, title: agent, type: "Router", group: "router", excerpt: "The assistant. Every suite and tool routes through here." });

  // Vault notes (wiki/journal/sources) with their real [[wikilink]] edges.
  const vg = buildVaultGraph();
  for (const n of vg.nodes) {
    const isTeardown = n.id.startsWith("wiki/teardowns/");
    const type: BrainType = isTeardown ? "Teardowns"
      : n.zone === "wiki" ? (n.degree >= 3 ? "Concepts" : "Wiki")
      : n.zone === "journal" || n.zone === "sources" ? "Notes" : "Files";
    add({ id: n.id, title: n.title, type, group: n.group, excerpt: n.excerpt, href: n.href });
  }
  links.push(...vg.links);
  const vaultHub = vg.nodes.find((n) => /wiki\/index\.md$/i.test(n.id));
  if (vaultHub) links.push({ source: ROUTER, target: vaultHub.id });
  const tdIndex = vg.nodes.find((n) => n.id === "wiki/teardowns/index.md");
  if (tdIndex) links.push({ source: ROUTER, target: tdIndex.id });

  // Skills grouped into suites.
  const suites = new Map<string, string>();
  const seen = new Set<string>();
  for (const s of profileSkills()) {
    let sid = suites.get(s.suite);
    if (!sid) {
      sid = `suite:${s.suite}`;
      suites.set(s.suite, sid);
      add({ id: sid, title: s.suite.replace(/[-_]/g, " "), type: "Suites", group: s.suite, excerpt: `Skill suite: ${s.suite}` });
      links.push({ source: ROUTER, target: sid });
    }
    const id = `skill:${s.suite}/${s.name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    add({ id, title: s.name, type: "Skills", group: s.suite, excerpt: s.description });
    links.push({ source: sid, target: id });
  }

  // Tools: built-ins plus every MCP server in the profile.
  const tools = [
    ...BUILTIN_TOOLS.map((t) => ({ id: `tool:${t}`, title: t, excerpt: `Built-in toolset: ${t}` })),
    ...info.mcp.filter((m) => m.enabled).map((m) => ({ id: `tool:mcp:${m.name}`, title: `mcp:${m.name}`, excerpt: `MCP server (${m.transport})` })),
  ];
  for (const t of tools) {
    add({ ...t, type: "Tools", group: "tools", href: "/tools" });
    links.push({ source: ROUTER, target: t.id });
  }
  const reaSkill = nodes.find((n) => n.id.endsWith("/reverse-engineer-anything"));
  if (reaSkill && seen.size && nodes.some((n) => n.id === "tool:mcp:rea")) links.push({ source: "tool:mcp:rea", target: reaSkill.id });
  const tdSkill = nodes.find((n) => n.id.endsWith("/teardown") && n.type === "Skills");
  if (tdSkill && tdIndex) links.push({ source: tdSkill.id, target: tdIndex.id });

  // Degrees, counts, hubs.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const valid = links.filter((l) => byId.has(l.source) && byId.has(l.target));
  for (const l of valid) {
    byId.get(l.source)!.degree++;
    byId.get(l.target)!.degree++;
  }
  const counts = Object.fromEntries(BRAIN_TYPES.map((t) => [t.type, 0])) as Record<BrainType, number>;
  for (const n of nodes) counts[n.type]++;
  const hubs = [...nodes]
    .filter((n) => n.type === "Suites" || n.type === "Concepts" || n.type === "Router")
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 8)
    .map(({ id, title, degree, type }) => ({ id, title, degree, type }));

  return { agent, model: info.model, nodes, links: valid, counts, hubs };
}

/** Last-modified check so pages can show "captured" times cheaply. */
export function mtime(p: string): number {
  try { return statSync(p).mtimeMs; } catch { return 0; }
}
