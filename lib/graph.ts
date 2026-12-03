/**
 * Builds a node/link graph of the vault from [[wikilinks]] and relative
 * markdown links. Read-only: it never writes to the vault.
 *
 * Node ids are vault-relative paths with forward slashes ("wiki/acme.md"),
 * so they are stable across platforms and usable in /graph?focus=<id>.
 */

import { listFiles, type VaultFile } from "./vault";

export type GraphNode = {
  id: string;
  title: string;
  zone: string;
  group: string;
  tags: string[];
  status?: string;
  degree: number;
  excerpt: string;
  href: string;
};

export type GraphLink = { source: string; target: string };

export type VaultGraph = {
  nodes: GraphNode[];
  links: GraphLink[];
  hubs: { id: string; title: string; degree: number }[];
  groups: { name: string; count: number }[];
};

const WIKILINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const MDLINK = /\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/g;

function slash(p: string): string {
  return p.replace(/\\/g, "/");
}

function stem(p: string): string {
  const base = p.split("/").pop() ?? p;
  return base.replace(/\.md$/i, "").toLowerCase();
}

function excerptOf(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$/gm, " ")
    .replace(/^\s*-{3,}\s*$/gm, " ")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

function groupOf(zone: string, parts: string[]): string {
  // wiki/<folder>/note.md → "<folder>", mirrors how people organise a second brain
  if (zone === "wiki" && parts.length > 2) return parts[1];
  return zone;
}

export function buildVaultGraph(): VaultGraph {
  const files: VaultFile[] = listFiles().filter((f) => slash(f.path).includes("/"));

  // Lookup tables for resolving link targets the way Obsidian does:
  // full path, path without extension, bare file name, and title.
  const byKey = new Map<string, string>();
  for (const f of files) {
    const id = slash(f.path);
    const noExt = id.replace(/\.md$/i, "").toLowerCase();
    byKey.set(id.toLowerCase(), id);
    byKey.set(noExt, id);
    if (!byKey.has(stem(id))) byKey.set(stem(id), id);
    const t = f.title.toLowerCase();
    if (!byKey.has(t)) byKey.set(t, id);
  }

  const resolve = (raw: string, from: string): string | undefined => {
    const target = slash(raw.trim()).replace(/^\.\//, "");
    const lower = target.toLowerCase();
    if (byKey.has(lower)) return byKey.get(lower);
    if (byKey.has(lower.replace(/\.md$/, ""))) return byKey.get(lower.replace(/\.md$/, ""));
    // relative markdown link: resolve against the linking file's folder
    const dir = from.split("/").slice(0, -1);
    for (const seg of target.split("/")) {
      if (seg === "..") dir.pop();
      else if (seg !== ".") dir.push(seg);
    }
    const rel = dir.join("/").toLowerCase();
    return byKey.get(rel) ?? byKey.get(stem(target));
  };

  const seen = new Set<string>();
  const links: GraphLink[] = [];
  const degree = new Map<string, number>();

  for (const f of files) {
    const from = slash(f.path);
    const targets = new Set<string>();
    for (const m of f.body.matchAll(WIKILINK)) {
      const t = resolve(m[1], from);
      if (t) targets.add(t);
    }
    for (const m of f.body.matchAll(MDLINK)) {
      if (/^[a-z]+:\/\//i.test(m[1])) continue;
      const t = resolve(m[1], from);
      if (t) targets.add(t);
    }
    for (const to of targets) {
      if (to === from) continue;
      const key = from < to ? `${from}\u0000${to}` : `${to}\u0000${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ source: from, target: to });
      degree.set(from, (degree.get(from) ?? 0) + 1);
      degree.set(to, (degree.get(to) ?? 0) + 1);
    }
  }

  const nodes: GraphNode[] = files.map((f) => {
    const id = slash(f.path);
    const parts = id.split("/");
    const zone = f.zone === "other" ? parts[0] : f.zone;
    return {
      id,
      title: f.title === f.path ? stem(id).replace(/[-_]/g, " ") : f.title,
      zone,
      group: groupOf(zone, parts),
      tags: f.tags,
      status: f.status,
      degree: degree.get(id) ?? 0,
      excerpt: excerptOf(f.body),
      href: `/wiki/${id.replace(/^wiki\//, "").replace(/\.md$/i, "")}`,
    };
  });

  const groupCounts = new Map<string, number>();
  for (const n of nodes) groupCounts.set(n.group, (groupCounts.get(n.group) ?? 0) + 1);

  return {
    nodes,
    links,
    hubs: [...nodes]
      .filter((n) => n.degree > 0)
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 8)
      .map(({ id, title, degree }) => ({ id, title, degree })),
    groups: [...groupCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
  };
}
