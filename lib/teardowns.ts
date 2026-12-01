/**
 * Teardowns: REA reports saved by scripts/teardown.mjs into
 * <vault>/wiki/teardowns/<slug>.md (+ <slug>.png), and the live progress file
 * ~/.hermes/agentic-os/teardown/current.json that the Brain view polls.
 * Read-only.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import matter from "gray-matter";
import { remark } from "remark";
import remarkGfm from "remark-gfm";
import remarkHtml from "remark-html";
import { getConfig } from "./config";

export type TeardownStep = { label: string; state: "pending" | "active" | "done" | "warn" | "error"; detail: string };
export type TeardownProgress = {
  status: "none" | "running" | "done" | "error";
  target?: string;
  url?: string;
  via?: string;
  asked?: string;
  started?: string;
  finished?: string;
  seconds?: number;
  note?: string;
  error?: string | null;
  steps?: TeardownStep[];
  stack?: string[];
  stats?: { files: number; total: string; scripts: number; dom?: number } | null;
};
export type TeardownSummary = {
  slug: string;
  title: string;
  target: string;
  captured: string;
  summary: string;
  stack: string[];
  hasSnapshot: boolean;
};

const PROGRESS = join(homedir(), ".hermes", "agentic-os", "teardown", "current.json");

export const safeSlug = (s: string) => s.replace(/[^a-z0-9-]/gi, "").toLowerCase();
export const teardownDir = () => join(getConfig().vault_path, "wiki", "teardowns");

export function readProgress(): TeardownProgress {
  if (!existsSync(PROGRESS)) return { status: "none" };
  try {
    return JSON.parse(readFileSync(PROGRESS, "utf8")) as TeardownProgress;
  } catch {
    return { status: "none" };
  }
}

function sectionList(body: string, heading: string): string[] {
  const m = body.match(new RegExp(`^##\\s+${heading}\\s*\\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, "mi"));
  if (!m) return [];
  return m[1].split("\n").map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
}

export function listTeardowns(): TeardownSummary[] {
  const dir = teardownDir();
  if (!existsSync(dir)) return [];
  const out: TeardownSummary[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".md") || f === "index.md") continue;
    const slug = f.slice(0, -3);
    try {
      const { data, content } = matter(readFileSync(join(dir, f), "utf8"));
      const quote = content.match(/^>\s*(.+)$/m)?.[1] ?? "";
      out.push({
        slug,
        title: String(data.title ?? slug).replace(/^Teardown:\s*/i, ""),
        target: String(data.target ?? ""),
        captured: data.captured ? new Date(data.captured).toISOString() : new Date(statSync(join(dir, f)).mtimeMs).toISOString(),
        summary: quote,
        stack: sectionList(content, "(?:The )?stack"),
        hasSnapshot: existsSync(join(dir, `${slug}.png`)),
      });
    } catch {
      /* skip malformed note */
    }
  }
  return out.sort((a, b) => b.captured.localeCompare(a.captured));
}

/** Rendered HTML for one teardown, with the snapshot and [[wikilinks]] rewritten for the Console. */
export async function renderTeardown(slug: string, token: string): Promise<{ slug: string; title: string; target: string; html: string } | null> {
  const s = safeSlug(slug);
  const p = join(teardownDir(), `${s}.md`);
  if (!existsSync(p)) return null;
  const { data, content } = matter(readFileSync(p, "utf8"));
  const body = content
    .replace(/^#\s+.*$/m, "")
    .replace(/!\[([^\]]*)\]\(\.\/([^)]+)\.png\)/g, (_, alt: string, img: string) => `![${alt}](/api/teardown?img=${safeSlug(img)}&t=${encodeURIComponent(token)})`)
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, t: string, l?: string) => `[${(l ?? t).trim()}](/wiki/${t.trim()})`);
  const html = String(await remark().use(remarkGfm).use(remarkHtml, { sanitize: true }).process(body));
  return {
    slug: s,
    title: String(data.title ?? s).replace(/^Teardown:\s*/i, ""),
    target: String(data.target ?? ""),
    html,
  };
}

export function snapshotPath(slug: string): string | null {
  const p = join(teardownDir(), `${safeSlug(slug)}.png`);
  return existsSync(p) ? p : null;
}
