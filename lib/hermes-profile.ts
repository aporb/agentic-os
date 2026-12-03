/**
 * Read-only view of the Hermes profile the Console reports on: its folder,
 * active model, MCP servers and installed skills.
 *
 * Profile resolution: HERMES_PROFILE env → `hermes_profile` in config.json →
 * the default profile. HERMES_HOME (or %LOCALAPPDATA%\hermes / ~/.hermes) is
 * the root; named profiles live under <root>/profiles/<name>.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import matter from "gray-matter";
import { getConfig } from "./config";

export type McpServer = { name: string; transport: string; enabled: boolean };
export type ProfileSkill = { name: string; suite: string; description: string; path: string };
export type ProfileInfo = {
  profile: string;
  home: string;
  model: string | null;
  provider: string | null;
  mcp: McpServer[];
  /** Spoken replies: Hermes `tts.provider`, that provider's voice, and `voice.auto_tts`. */
  tts: { provider: string | null; voice: string | null; auto: boolean };
};

export function hermesRoot(): string {
  if (process.env.HERMES_HOME) {
    // A profile's HERMES_HOME (<root>/profiles/<name>) is not the install root.
    const m = process.env.HERMES_HOME.replace(/[\\/]+$/, "").match(/^(.*)[\\/]profiles[\\/][^\\/]+$/);
    return m ? m[1] : process.env.HERMES_HOME;
  }
  const local = process.env.LOCALAPPDATA;
  if (local && existsSync(join(local, "hermes"))) return join(local, "hermes");
  return join(homedir(), ".hermes");
}

export function profileName(): string {
  return process.env.HERMES_PROFILE || getConfig().hermes_profile || "default";
}

export function hermesHome(): string {
  const root = hermesRoot();
  const name = profileName();
  if (name === "default") return root;
  const p = join(root, "profiles", name);
  return existsSync(p) ? p : root;
}

/**
 * One value from the active profile's .env (server-side only; never send it to the browser).
 * Used for the gateway's API_SERVER_KEY so the Console can talk to its own local Hermes.
 */
export function profileEnv(name: string): string | null {
  try {
    for (const line of readFileSync(join(hermesHome(), ".env"), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && m[1] === name && m[2]) return m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {
    /* no .env */
  }
  return null;
}

function readYaml(path: string): Record<string, unknown> {
  try {
    // gray-matter already ships a YAML parser; wrap the file as front matter.
    return matter(`---\n${readFileSync(path, "utf8")}\n---\n`).data as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function profileInfo(): ProfileInfo {
  const home = hermesHome();
  const cfg = readYaml(join(home, "config.yaml"));
  const model = (cfg.model ?? {}) as { default?: string; provider?: string };
  const servers = (cfg.mcp_servers ?? {}) as Record<string, { command?: string; url?: string; enabled?: boolean }>;
  const mcp = Object.entries(servers).map(([name, s]) => ({
    name,
    transport: s.url ? "http" : "stdio",
    enabled: s.enabled !== false,
  }));
  const tts = (cfg.tts ?? {}) as Record<string, unknown>;
  const provider = typeof tts.provider === "string" ? tts.provider : null;
  const section = (provider ? tts[provider] : null) as { voice?: string } | null;
  return {
    tts: {
      provider,
      voice: section?.voice ?? null,
      auto: ((cfg.voice ?? {}) as { auto_tts?: boolean }).auto_tts === true,
    },
    profile: profileName(),
    home,
    model: model.default ?? null,
    provider: model.provider ?? null,
    mcp,
  };
}

function field(raw: string, key: string): string {
  const m = raw.match(new RegExp(`^${key}:\\s*["']?(.+?)["']?\\s*$`, "m"));
  return m ? m[1] : "";
}

/** Walk <home>/skills/<category>/<skill>/SKILL.md (and flat <pack>/<name>.md). */
export function profileSkills(): ProfileSkill[] {
  const out: ProfileSkill[] = [];
  const root = join(hermesHome(), "skills");
  if (!existsSync(root)) return out;
  const skip = new Set(["references", "scripts", "templates", "assets", "node_modules"]);
  const walk = (dir: string, suite: string, depth: number) => {
    if (depth > 4) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        const skillMd = join(p, "SKILL.md");
        if (existsSync(skillMd)) {
          const raw = readFileSync(skillMd, "utf8").slice(0, 2000);
          out.push({ name: field(raw, "name") || e.name, suite, description: field(raw, "description"), path: skillMd });
        } else if (!skip.has(e.name)) {
          walk(p, depth === 0 ? e.name : suite, depth + 1);
        }
      } else if (depth > 0 && e.name.endsWith(".md") && !/^(README|_|DESCRIPTION)/i.test(e.name)) {
        const raw = readFileSync(p, "utf8").slice(0, 2000);
        const name = field(raw, "name");
        if (name) out.push({ name, suite, description: field(raw, "description"), path: p });
      }
    }
  };
  walk(root, "skills", 0);
  return out;
}
