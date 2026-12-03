#!/usr/bin/env node
// Build progress for the Console Brain view, and an app-window launcher.
// Used by the `rebuild-from-teardown` skill. No dependencies; any Node 18+.
//
//   node build-status.mjs start <slug> --title "a notes app like Apple Notes" [--from <teardown-slug>] [--dir <path>]
//   node build-status.mjs phase <scaffold|code|test|launch> ["what is happening"]
//   node build-status.mjs log "what is happening"
//   node build-status.mjs done [--url http://localhost:5173] [--dir <path>] ["one-line summary"]
//   node build-status.mjs fail "what went wrong"
//   node build-status.mjs open <http(s) url>     open the build in its own app window
//
// Writes ~/.hermes/agentic-os/build/current.json (the Brain view polls it read-only).

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR = join(homedir(), ".hermes", "agentic-os", "build");
const FILE = join(DIR, "current.json");
const PHASES = ["scaffold", "code", "test", "launch"];
const MAX_LOG = 40;

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = rest[i + 1];
  rest.splice(i, 2);
  return v;
};

function read() {
  try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return null; }
}
function write(s) {
  mkdirSync(DIR, { recursive: true });
  s.at = Date.now();
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, FILE);
}
function log(s, text, who = "builder") {
  if (!text) return;
  s.log = [...(s.log ?? []), { who, text: String(text).slice(0, 200), at: Date.now() }].slice(-MAX_LOG);
}
function current() {
  const s = read();
  if (!s) { console.error("no build in progress; run: build-status.mjs start <slug> --title ..."); process.exit(1); }
  return s;
}
function die(msg) { console.error(msg); process.exit(2); }

function appBrowser() {
  if (process.env.AOS_APP_BROWSER) return process.env.AOS_APP_BROWSER;
  const pf = process.env.ProgramFiles || "C:/Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)";
  const local = process.env.LOCALAPPDATA || "";
  return [
    join(pf, "Google/Chrome/Application/chrome.exe"),
    join(pf86, "Google/Chrome/Application/chrome.exe"),
    local && join(local, "Google/Chrome/Application/chrome.exe"),
    join(pf86, "Microsoft/Edge/Application/msedge.exe"),
    join(pf, "Microsoft/Edge/Application/msedge.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ].find((p) => p && existsSync(p));
}

function openWindow(url) {
  let u;
  try { u = new URL(url); } catch { die(`not a URL: ${url}`); }
  if (!/^https?:$/.test(u.protocol)) die("only http(s) URLs can be opened");
  const browser = appBrowser();
  if (browser) {
    // --app gives the build its own window with no tabs or address bar.
    spawn(browser, [`--app=${u.href}`, "--new-window", "--window-size=1280,820"], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", u.href], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } else {
    spawn(process.platform === "darwin" ? "open" : "xdg-open", [u.href], { detached: true, stdio: "ignore" }).unref();
  }
  const s = read();
  if (s && (s.url === u.href || !s.url)) {
    s.opened = Date.now();
    log(s, `opened ${u.host} in its own window`);
    write(s);
  }
  console.log(JSON.stringify({ opened: u.href, window: browser ? "app" : "default-browser" }));
}

switch (cmd) {
  case "start": {
    const title = flag("title");
    const from = flag("from");
    const dir = flag("dir");
    const slug = (rest[0] || "").replace(/[^a-z0-9-]/gi, "").toLowerCase();
    if (!slug) die("usage: build-status.mjs start <slug> --title \"...\" [--from <teardown>] [--dir <path>]");
    const s = {
      status: "running", slug, title: title || slug, from: from || null, dir: dir || null,
      started: new Date().toISOString(), phase: "scaffold", phases: PHASES, done: [], url: null, error: null, log: [],
    };
    log(s, from ? `blueprint: teardown ${from}` : "blueprint ready", "agent");
    write(s);
    break;
  }
  case "phase": {
    const s = current();
    const p = (rest[0] || "").toLowerCase();
    if (!PHASES.includes(p)) die(`phase must be one of ${PHASES.join(", ")}`);
    s.done = PHASES.slice(0, PHASES.indexOf(p));
    s.phase = p;
    s.status = "running";
    log(s, rest.slice(1).join(" ") || p);
    write(s);
    break;
  }
  case "log": {
    const s = current();
    log(s, rest.join(" "));
    write(s);
    break;
  }
  case "done": {
    const s = current();
    const url = flag("url");
    const dir = flag("dir");
    s.status = "done";
    s.done = PHASES;
    s.phase = "launch";
    s.url = url || s.url;
    s.dir = dir || s.dir;
    s.finished = new Date().toISOString();
    s.seconds = Math.round((Date.parse(s.finished) - Date.parse(s.started)) / 1000);
    s.summary = rest.join(" ") || null;
    log(s, s.summary || "built and tested", "agent");
    write(s);
    break;
  }
  case "fail": {
    const s = current();
    s.status = "error";
    s.error = rest.join(" ") || "build failed";
    log(s, s.error);
    write(s);
    break;
  }
  case "open": {
    if (!rest[0]) die("usage: build-status.mjs open <http(s) url>");
    openWindow(rest[0]);
    break;
  }
  default:
    die("usage: build-status.mjs <start|phase|log|done|fail|open> ...  (see the header of this file)");
}
