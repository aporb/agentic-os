#!/usr/bin/env node
// Website teardown via REA (Reverse Engineer Anything) + Chrome DevTools Protocol.
// Usage: node teardown.mjs <url> [--asked "what the user said"] [--keep-browser]
// Run it with the Node that has rea-agents installed globally (rea-agents 7 needs
// Node ^22.23.4 || ^24.22.1 || >=26.12.1). Overrides: REA_SCRIPT, REA_NODE, REA_CHROME, REA_CDP_PORT.
//
// Writes:
//   ~/.hermes/agentic-os/teardown/current.json   live step progress (the Console panel polls it)
//   <vault>/wiki/teardowns/<slug>.md + <slug>.png   the teardown note
//   ~/.hermes/agentic-os/teardown/evidence/<slug>-<ts>.json   full REA Evidence bundle
// Prints a JSON facts object on stdout for the agent to write "The answer".

import { spawn, execFile } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = homedir();
const AOS = join(HOME, ".hermes", "agentic-os");
const STATE_DIR = join(AOS, "teardown");
const PROGRESS = join(STATE_DIR, "current.json");
const NODE24 = process.env.REA_NODE || process.execPath;
// Global npm layout: <node dir>/node_modules on Windows, <prefix>/lib/node_modules elsewhere.
const REA = process.env.REA_SCRIPT || [
  join(dirname(NODE24), "node_modules", "rea-agents", "scripts", "rea.mjs"),
  join(dirname(NODE24), "..", "lib", "node_modules", "rea-agents", "scripts", "rea.mjs"),
].find(existsSync);
const CHROME = process.env.REA_CHROME || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find(existsSync);
const PORT = Number(process.env.REA_CDP_PORT || 9334);
const CDP = `http://127.0.0.1:${PORT}`;

const args = process.argv.slice(2);
const rawUrl = args.find((a) => !a.startsWith("--"));
if (!rawUrl) { console.error("usage: teardown.mjs <url> [--asked text] [--keep-browser]"); process.exit(2); }
const target = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
const askedIdx = args.indexOf("--asked");
const asked = askedIdx >= 0 ? args[askedIdx + 1] : `Reverse engineer ${new URL(target).host}`;
const keep = args.includes("--keep-browser");

const aosConfig = (() => {
  try { return JSON.parse(readFileSync(join(AOS, "config.json"), "utf8")); } catch { return {}; }
})();
const vault = (() => {
  let p = process.env.AGENTIC_OS_VAULT || aosConfig.vault_path;
  if (!p) return join(HOME, "Documents", "Second Brain");
  const m = p.match(/^\/([a-z])\/(.*)$/i); // MSYS /c/... -> C:/...
  if (m && process.platform === "win32") p = `${m[1].toUpperCase()}:/${m[2]}`;
  return p;
})();
const AGENT = process.env.AGENTIC_OS_AGENT_NAME || aosConfig.agent_name || "your assistant";
const host = new URL(target).host.replace(/^www\./, "");
const slug = host.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
const noteDir = join(vault, "wiki", "teardowns");
const notePath = join(noteDir, `${slug}.md`);
const stamp = new Date();
const evDir = join(STATE_DIR, "evidence");
const evPath = join(evDir, `${slug}-${stamp.getTime()}.json`);
mkdirSync(evDir, { recursive: true });
mkdirSync(noteDir, { recursive: true });

// ---------- progress (the Console's teardown panel reads this) ----------
const STEPS = [
  "Opening the site in a clean browser",
  "Waiting for it to load",
  "REA is watching while I scroll",
  "REA is reading the code",
  "Taking a snapshot",
  "Listing everything it loaded",
  "Identifying the stack",
  "Writing the teardown",
];
const progress = {
  kind: "teardown", target: host, url: target, via: "REA", asked,
  started: stamp.toISOString(), finished: null, status: "running",
  steps: STEPS.map((label) => ({ label, state: "pending", detail: "" })),
  stack: [], stats: null, note: `wiki/teardowns/${slug}.md`, error: null,
};
const save = () => writeFileSync(PROGRESS, JSON.stringify(progress, null, 2));
const step = (i, state, detail) => {
  progress.steps[i].state = state;
  if (detail !== undefined) progress.steps[i].detail = detail;
  save();
};
save();

// ---------- helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rea = (argv, timeoutMs = 600_000) => new Promise((resolve) => {
  execFile(NODE24, [REA, ...argv, "--json"], { maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs, windowsHide: true },
    (err, stdout, stderr) => {
      let json = null;
      try { json = JSON.parse(stdout); } catch { /* keep null */ }
      resolve({ ok: !err && json && !json.error && !json.code, json, err: err?.message, stderr });
    });
});

class Page {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.events = []; }
  open() {
    return new Promise((res, rej) => {
      this.ws.onopen = res; this.ws.onerror = rej;
      this.ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.id && this.pending.has(d.id)) {
          const { resolve, reject } = this.pending.get(d.id); this.pending.delete(d.id);
          d.error ? reject(new Error(d.error.message)) : resolve(d.result);
        } else if (d.method) this.events.push(d);
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error(`${method} timed out`)); }, 60_000);
    });
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}

const fmtBytes = (n) => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`;

// Signatures: [name, test(src, ctx) -> version string | true | false]
const SIGS = [
  ["Three.js", (s) => (s.match(/REVISION\s*=\s*["'](\d{2,3})(?:dev)?["']/) || [])[1] ? `r${s.match(/REVISION\s*=\s*["'](\d{2,3})/)[1]}` : /THREE\.WebGLRenderer|WebGLRenderer.{0,40}shadowMap/.test(s)],
  ["GSAP", (s) => (s.match(/version\s*:\s*["'](3\.\d+\.\d+)["'][^]{0,200}gsap|gsap[^]{0,400}version\s*:\s*["'](3\.\d+\.\d+)["']/) || []).slice(1).find(Boolean) || /\bgsap\b/.test(s) && /\.to\(|\.timeline\(/.test(s)],
  ["ScrollTrigger", (s) => /ScrollTrigger/.test(s)],
  ["Lenis smooth scroll", (s) => /\blenis\b/i.test(s)],
  ["postprocessing (pmndrs)", (s) => /EffectComposer/.test(s) && /EffectPass|BloomEffect|SMAAEffect|FXAAEffect/.test(s)],
  ["EffectComposer post-processing", (s) => /EffectComposer/.test(s)],
  ["Bloom", (s) => /Bloom(Effect|Pass)/.test(s)],
  ["Depth of field", (s) => /DepthOfField|BokehPass|BokehEffect/.test(s)],
  ["FXAA anti-aliasing", (s) => /FXAA/.test(s)],
  ["SMAA anti-aliasing", (s) => /SMAA/.test(s)],
  ["glTF models (GLTFLoader)", (s) => /GLTFLoader|KHR_materials|\.glb\b/.test(s)],
  ["Draco mesh compression", (s) => /DRACOLoader|draco_decoder/i.test(s)],
  ["KTX2 / Basis textures", (s) => /KTX2Loader|basis_transcoder/i.test(s)],
  ["React", (s, c) => c.globals.react || /react-dom|__SECRET_INTERNALS|createRoot\(/.test(s)],
  ["Next.js", (s, c) => c.globals.next || /\/_next\//.test(c.urls)],
  ["Svelte", (s, c) => c.globals.svelte || /svelte-[a-z0-9]{5,}|\$\$props|SvelteComponent/.test(s)],
  ["SvelteKit", (s, c) => /\/_app\/immutable\//.test(c.urls) || /__sveltekit/.test(s)],
  ["Vue", (s, c) => c.globals.vue || /__VUE__|createApp\(/.test(s)],
  ["Nuxt", (s, c) => c.globals.nuxt || /\/_nuxt\//.test(c.urls)],
  ["Astro", (s, c) => /astro-island|\/_astro\//.test(s + c.urls)],
  ["Angular", (s, c) => c.globals.angular],
  ["jQuery", (s, c) => c.globals.jquery || /jQuery v?\d/.test(s)],
  ["Framer Motion", (s) => /framer-motion|motion\.div/.test(s)],
  ["Framer site", (s, c) => /framerusercontent|framer\.com\/m\//.test(c.urls + s)],
  ["Webflow", (s, c) => c.globals.webflow || /webflow/.test(c.urls)],
  ["WordPress", (s, c) => /wp-content|wp-includes/.test(c.urls)],
  ["Shopify", (s, c) => /cdn\.shopify|Shopify\./.test(c.urls + s)],
  ["Tailwind CSS", (s, c) => c.tailwind],
  ["Lottie", (s) => /lottie|bodymovin/i.test(s)],
  ["PixiJS", (s) => /PIXI\.|pixi\.js/i.test(s)],
  ["Babylon.js", (s) => /BABYLON\./.test(s)],
  ["Spline", (s, c) => /splinetool|spline\.design/.test(s + c.urls)],
  ["Howler audio", (s) => /howler/i.test(s)],
  ["Web Audio", (s) => /AudioContext/.test(s)],
  ["Web Workers", (s) => /new Worker\(/.test(s)],
  ["WebAssembly", (s, c) => /WebAssembly\.instantiate/.test(s) || /\.wasm\b/.test(c.urls)],
  ["Google Tag Manager / Analytics", (s, c) => /googletagmanager|google-analytics/.test(c.urls)],
  ["Vercel", (s, c) => c.server.includes("vercel")],
  ["Cloudflare", (s, c) => c.server.includes("cloudflare")],
  ["Netlify", (s, c) => c.server.includes("netlify")],
];

// ---------- run ----------
let chrome = null;
let page = null;
const profileDir = join(STATE_DIR, `chrome-profile-${process.pid}`);
const out = { url: target, host, asked, note: progress.note, evidence: evPath };

async function main() {
  // 1. clean browser
  step(0, "active");
  if (!REA) throw new Error("rea-agents not found next to this Node; install it (npm i -g rea-agents) or set REA_SCRIPT");
  if (!CHROME) throw new Error("No Chrome/Edge found; set REA_CHROME");
  chrome = spawn(CHROME, [
    "--headless=new", `--remote-debugging-port=${PORT}`, "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profileDir}`, "--window-size=1440,900", "--no-first-run", "--no-default-browser-check",
    "--mute-audio", "about:blank",
  ], { stdio: "ignore", windowsHide: true });
  let ready = false;
  for (let i = 0; i < 40 && !ready; i++) { await sleep(250); ready = await fetch(`${CDP}/json/version`).then((r) => r.ok).catch(() => false); }
  if (!ready) throw new Error("Chrome did not expose CDP");
  const t = await (await fetch(`${CDP}/json/new?about:blank`, { method: "PUT" })).json();
  page = new Page(t.webSocketDebuggerUrl);
  await page.open();
  await page.send("Page.enable");
  await page.send("Network.enable");
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  step(0, "done", "headless Chrome");

  // 2. load
  step(1, "active");
  await page.send("Page.navigate", { url: target });
  const t0 = Date.now();
  while (Date.now() - t0 < 30_000) {
    if (page.events.some((e) => e.method === "Page.loadEventFired")) break;
    await sleep(200);
  }
  await sleep(2500); // let lazy bundles boot
  const finalUrl = await page.eval("location.href");
  const origin = new URL(finalUrl).origin;
  out.final_url = finalUrl;
  step(1, "done", new URL(finalUrl).host);

  // 3. REA watches (passive inspect) while we scroll
  step(2, "active");
  const watch = rea(["inspect-web-page", CDP, t.id, "--allowed-origins", origin, "--observation-ms", "9000",
    "--include-script-sources", "--detail", "complete"], 180_000);
  await sleep(800);
  for (let i = 0; i < 14; i++) {
    await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 450, deltaX: 0, deltaY: 600 });
    await sleep(450);
  }
  const watched = await watch;
  const insp = watched.json?.normalized_result ?? {};
  const arr = (v) => Array.isArray(v) ? v : (v && typeof v === "object" ? Object.values(v) : []);
  const reaScripts = arr(insp.scripts ?? insp.script_sources ?? insp.observations?.scripts);
  const scriptsCaptured = reaScripts.length || null;
  step(2, watched.ok ? "done" : "warn", watched.ok ? `${scriptsCaptured ?? "?"} scripts captured` : "observation partial");

  // 4. REA reads the code (static bundle analysis, full Evidence saved)
  step(3, "active");
  const bundle = await rea(["analyze-web-bundle", CDP, t.id, "--allowed-origins", origin, "--observation-ms", "1500",
    "--detail", "summary", "--evidence_output", evPath], 420_000);
  let routes = [], codeFacts = 0, endpoints = [];
  try {
    const ev = JSON.parse(readFileSync(evPath, "utf8"));
    const rec = ev.records.find((r) => r.operation === "analyze_web_bundle") ?? ev.records[0];
    const nr = rec.normalized_result;
    routes = (nr.observations?.routes ?? []).map((r) => r.value ?? r.route ?? r.path).filter(Boolean);
    endpoints = (nr.observations?.endpoints ?? []).map((e) => e.value ?? e.url).filter(Boolean);
    codeFacts = (nr.inferences ?? []).length;
    out.rea_scripts_analyzed = nr.capture?.scripts_analyzed;
  } catch { /* summary only */ }
  out.routes = routes.slice(0, 20); out.endpoints = endpoints.slice(0, 20);
  step(3, bundle.ok || existsSync(evPath) ? "done" : "warn", `${routes.length} routes · ${codeFacts} code facts`);

  // 5. snapshot (back to top first)
  step(4, "active");
  await page.eval("window.scrollTo(0,0)");
  await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 720, y: 450, deltaX: 0, deltaY: -9000 });
  await sleep(1500);
  const shot = await page.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(noteDir, `${slug}.png`), Buffer.from(shot.data, "base64"));
  step(4, "done", `${slug}.png`);

  // 6. everything it loaded
  step(5, "active");
  const loaded = await page.eval(`(() => {
    const r = performance.getEntriesByType("resource").map(e => ({ u: e.name, t: e.initiatorType, b: e.transferSize || e.encodedBodySize || 0 }));
    const nav = performance.getEntriesByType("navigation")[0];
    const c = document.createElement("canvas");
    const canvases = [...document.querySelectorAll("canvas")];
    return {
      resources: r, doc: nav ? (nav.transferSize || nav.encodedBodySize || 0) : 0,
      dom: document.getElementsByTagName("*").length,
      screens: +(document.documentElement.scrollHeight / innerHeight).toFixed(1),
      img: document.images.length, svg: document.querySelectorAll("svg").length,
      video: document.querySelectorAll("video").length, iframe: document.querySelectorAll("iframe").length,
      canvas: canvases.length,
      webgl: canvases.some(cv => { try { return !!(cv.getContext("webgl2") || cv.getContext("webgl")); } catch { return false; } }),
      title: document.title,
      desc: document.querySelector('meta[name="description"]')?.content || "",
      generator: document.querySelector('meta[name="generator"]')?.content || "",
      globals: {
        react: !!(window.__REACT_DEVTOOLS_GLOBAL_HOOK__?.renderers?.size || document.querySelector("[data-reactroot]")),
        next: !!window.__NEXT_DATA__ || !!window.next, svelte: !!document.querySelector('[class*="svelte-"]') || !!window.__svelte,
        vue: !!window.__VUE__, nuxt: !!window.__NUXT__ || !!window.$nuxt, angular: !!document.querySelector("[ng-version]"),
        jquery: !!window.jQuery, webflow: !!window.Webflow,
      },
      tailwind: [...document.querySelectorAll("[class]")].slice(0, 400).filter(e => /\\b(flex|grid|px-\\d|py-\\d|text-(xs|sm|lg)|bg-[a-z]+-\\d00)\\b/.test(e.className?.baseVal ?? e.className)).length > 25,
      inline: [...document.scripts].filter(s => !s.src).map(s => s.textContent).join("\\n").slice(0, 400000),
    };
  })()`);
  // Resource Timing reports 0 bytes for cross-origin files without
  // Timing-Allow-Origin; fall back to what Chrome itself saw on the wire.
  const urlOf = new Map(), wire = new Map();
  for (const e of page.events) {
    if (e.method === "Network.responseReceived") urlOf.set(e.params.requestId, e.params.response.url);
    else if (e.method === "Network.loadingFinished") {
      const u = urlOf.get(e.params.requestId);
      if (u) wire.set(u, Math.max(wire.get(u) ?? 0, e.params.encodedDataLength || 0));
    }
  }
  for (const r of loaded.resources) if (!r.b && wire.get(r.u)) r.b = wire.get(r.u);
  const byType = {};
  let total = loaded.doc;
  for (const r of loaded.resources) {
    const ext = (r.u.split("?")[0].match(/\.([a-z0-9]{2,5})$/i) || [, r.t])[1].toLowerCase();
    const kind = /^(js|mjs)$/.test(ext) || r.t === "script" ? "scripts"
      : /^(png|jpe?g|webp|avif|gif|svg|ktx2|basis|hdr|exr)$/.test(ext) ? "images/textures"
      : /^(glb|gltf|drc|bin|obj|fbx|usdz)$/.test(ext) ? "3D models"
      : /^(mp3|ogg|wav|m4a|aac)$/.test(ext) ? "audio"
      : /^(mp4|webm|mov)$/.test(ext) ? "video"
      : /^(woff2?|ttf|otf)$/.test(ext) ? "fonts"
      : /^css$/.test(ext) || r.t === "link" ? "styles"
      : r.t === "fetch" || r.t === "xmlhttprequest" ? "fetch/xhr" : "other";
    byType[kind] = byType[kind] || { n: 0, b: 0 };
    byType[kind].n++; byType[kind].b += r.b; total += r.b;
  }
  const heaviest = [...loaded.resources].sort((a, b) => b.b - a.b).slice(0, 8)
    .map((r) => ({ file: r.u.split("?")[0].split("/").slice(-1)[0] || r.u, url: r.u, size: fmtBytes(r.b) }));
  const nScripts = byType.scripts?.n ?? 0;
  progress.stats = { files: loaded.resources.length + 1, total: fmtBytes(total), scripts: nScripts, dom: loaded.dom };
  out.loaded = { requests: loaded.resources.length + 1, total: fmtBytes(total), by_type: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, `${v.n} · ${fmtBytes(v.b)}`])), heaviest };
  out.dom = { elements: loaded.dom, screens_tall: loaded.screens, img: loaded.img, svg: loaded.svg, video: loaded.video, iframe: loaded.iframe, canvas: loaded.canvas, webgl: loaded.webgl };
  out.meta = { title: loaded.title, description: loaded.desc, generator: loaded.generator };
  step(5, "done", `${loaded.resources.length + 1} requests · ${fmtBytes(total)}`);

  // 7. stack fingerprint over captured sources
  step(6, "active");
  const scriptUrls = loaded.resources.filter((r) => r.t === "script" || /\.m?js(\?|$)/.test(r.u)).map((r) => r.u);
  const sources = [loaded.inline];
  for (const s of reaScripts) { const t = s?.source ?? s?.source_text ?? s?.text; if (typeof t === "string") sources.push(t); }
  for (const u of scriptUrls.slice(0, 40)) {
    const txt = await page.eval(`fetch(${JSON.stringify(u)}).then(r => r.text()).catch(() => "")`).catch(() => "");
    if (txt) sources.push(txt.slice(0, 6_000_000));
  }
  const src = sources.join("\n");
  const serverHdr = page.events.filter((e) => e.method === "Network.responseReceived")
    .map((e) => JSON.stringify(e.params.response.headers || {}).toLowerCase()).join(" ");
  const ctx = { globals: loaded.globals, urls: loaded.resources.map((r) => r.u).join(" "), tailwind: loaded.tailwind, server: serverHdr };
  const stack = [];
  for (const [name, test] of SIGS) {
    let v = false;
    try { v = test(src, ctx); } catch { v = false; }
    if (v) stack.push(typeof v === "string" ? `${name} ${v}` : name);
  }
  if (loaded.webgl && !stack.some((s) => /Three|Babylon|Pixi/.test(s))) stack.unshift("WebGL (custom)");
  progress.stack = stack;
  out.stack = stack;
  step(6, "done", stack.slice(0, 3).join(", ") || "no known signatures");

  // 8. write the note
  step(7, "active");
  const d = stamp.toISOString().slice(0, 16).replace("T", " ");
  const tbl = (rows) => rows.map((r) => `| ${r.join(" | ")} |`).join("\n");
  const md = `---
title: "Teardown: ${host}"
type: teardown
target: ${finalUrl}
captured: ${stamp.toISOString()}
tool: REA (rea-agents) via ${AGENT}
status: draft
tags: [teardown, rea, reverse-engineering]
---

# Teardown: ${host}

Site: ${finalUrl} · captured ${d} with REA · via ${AGENT}\\
Asked: ${asked}

![snapshot](./${slug}.png)

> SUMMARY_PENDING

## The answer

ANSWER_PENDING

## Stack

${stack.length ? stack.map((s) => `- ${s}`).join("\n") : "- No known library signatures matched (custom or heavily minified)."}

## What it loads

${out.loaded.requests} requests, ${out.loaded.total} over the wire.

| Kind | Count · size |
|---|---|
${tbl(Object.entries(out.loaded.by_type))}

Heaviest files:

| File | Size |
|---|---|
${tbl(heaviest.map((h) => [`\`${h.file}\``, h.size]))}

## The page itself

| DOM elements | Screens tall | img | svg | video | iframe | canvas | WebGL |
|---|---|---|---|---|---|---|---|
| ${out.dom.elements} | ${out.dom.screens_tall} | ${out.dom.img} | ${out.dom.svg} | ${out.dom.video} | ${out.dom.iframe} | ${out.dom.canvas} | ${out.dom.webgl ? "yes" : "no"} |

${routes.length ? `Routes REA found in the code: ${routes.slice(0, 12).map((r) => `\`${r}\``).join(", ")}` : "No client-side routes recovered."}
${endpoints.length ? `\nEndpoints referenced: ${endpoints.slice(0, 12).map((e) => `\`${e}\``).join(", ")}` : ""}

## How to rebuild it

REBUILD_PENDING

## What the evidence can and can't show

- Observed: network requests, DOM shape, script sources captured by REA over CDP while the page was scrolled in a clean headless Chrome.
- Inferred: library names come from code signatures; versions only where the bundle states them.
- Unknown: server-side behavior, string-built endpoints, anything that only runs after login or interaction beyond scrolling.

## Evidence

- REA Evidence bundle: \`${evPath.replace(/\\/g, "/")}\`
- REA evidence id: ${bundle.json?.summary?.evidence_id ?? watched.json?.evidence_id ?? "n/a"}

Related: [[teardowns/index]]
`;
  // Deterministic first draft of the prose; the agent may rewrite these sections.
  const has = (re) => stack.some((s) => re.test(s));
  const engine = stack.find((s) => /Three\.js|Babylon|PixiJS|Spline|WebGL/.test(s));
  const shell = stack.find((s) => /^(Svelte|SvelteKit|React|Next\.js|Vue|Nuxt|Astro|Angular|Webflow|Framer site|WordPress|Shopify)/.test(s));
  const kinds = Object.entries(byType).sort((a, b) => b[1].b - a[1].b);
  const heavy = kinds[0] ? `${kinds[0][0]} (${fmtBytes(kinds[0][1].b)} of ${fmtBytes(total)})` : "";
  const bs = [...loaded.resources].filter((r) => r.t === "script" || /\.m?js(\?|$)/.test(r.u)).sort((a, b) => b.b - a.b)[0];
  const bigScript = bs ? { file: bs.u.split("?")[0].split("/").pop(), size: fmtBytes(bs.b) } : { file: "n/a", size: "0 B" };
  const appLike = loaded.dom < 80 && loaded.screens <= 1.2;
  const summary = engine
    ? `A ${shell ? shell + "-shelled, " : ""}${has(/ScrollTrigger|Lenis/) ? "scroll-driven " : ""}${engine} scene. Most of the weight is ${heavy}${appLike ? ", with almost no conventional page underneath" : ""}.`
    : `A ${shell ?? "custom"} site. ${loaded.resources.length + 1} requests, ${fmtBytes(total)}; heaviest category is ${heavy}.`;
  const answer = [
    `${host} is ${appLike ? "essentially one canvas app" : "a conventional multi-section page"}. The DOM has ${loaded.dom} elements, ${loaded.screens} screen(s) tall, with ${loaded.img} img, ${loaded.svg} svg, ${loaded.video} video and ${loaded.iframe} iframe.`,
    `It loads ${nScripts} script(s) totalling ${fmtBytes(byType.scripts?.b ?? 0)}; the largest script is \`${bigScript.file}\` (${bigScript.size}).`,
    appLike && has(/ScrollTrigger|Lenis/) ? `The page is one screen tall yet ships scroll tooling, so the "scroll" is likely virtual: wheel/touch input drives a progress value into the scene instead of moving the document.` : "",
    heaviest.some((h) => /scroll/i.test(h.file)) ? `One asset, \`${heaviest.find((h) => /scroll/i.test(h.file)).file}\`, is a dedicated scroll data texture: the animation path is baked into a texture.` : "",
    routes.length ? `Routes ${routes.slice(0, 4).map((r) => `\`${r}\``).join(" and ")} suggest the other pages are states of the same app.` : "",
  ].filter(Boolean).join("\n\n");
  const rebuild = [
    shell ? `- Shell: ${shell}.` : "- Shell: any light framework; the page itself is minimal.",
    engine ? `- Scene: ${engine}${has(/glTF/) ? " with glTF models" : ""}${has(/Draco/) ? " (Draco-compressed)" : ""}${has(/KTX2/) ? " and KTX2/Basis GPU textures" : ""}.` : "",
    has(/postprocessing|EffectComposer/) ? `- Post-processing: ${stack.filter((s) => /Bloom|Depth|FXAA|SMAA/.test(s)).join(", ") || "EffectComposer"}.` : "",
    has(/GSAP|ScrollTrigger|Lenis/) ? `- Motion: ${stack.filter((s) => /GSAP|ScrollTrigger|Lenis/.test(s)).join(" + ")} mapping scroll progress to camera/scene state.` : "",
    has(/Web Audio|Howler/) || byType.audio ? "- Audio: ambient track + UI sounds through Web Audio, muted until the user opts in." : "",
    engine
      ? "- Budget: compress textures to KTX2 and meshes with Draco; lazy-load the 3D bundle behind a tiny entry chunk."
      : `- Budget: the heaviest category is ${heavy}; start there. Split scripts per route and lazy-load below-the-fold media.`,
    "- Build an original version: own copy, own assets, own branding. Use this note for structure and technique only.",
  ].filter(Boolean).join("\n");
  const final = md.replace("SUMMARY_PENDING", summary).replace("ANSWER_PENDING", answer).replace("REBUILD_PENDING", rebuild);
  out.summary = summary;
  writeFileSync(notePath, final);
  // keep an index note so the graph links teardowns together
  const idx = join(noteDir, "index.md");
  const line = `- [[teardowns/${slug}|${host}]] · ${d}`;
  const cur = existsSync(idx) ? readFileSync(idx, "utf8") : `---\ntitle: Teardowns\ntype: hub\ntags: [teardown]\n---\n\n# Teardowns\n\nEvery site or app ${AGENT} has taken apart with REA.\n\n`;
  if (!cur.includes(`[[teardowns/${slug}|`)) writeFileSync(idx, cur.trimEnd() + "\n" + line + "\n");
  step(7, "done", "saved to your vault");
}

const t0 = Date.now();
try {
  await main();
  progress.status = "done";
} catch (e) {
  progress.status = "error";
  progress.error = String(e?.message ?? e);
  const active = progress.steps.findIndex((s) => s.state === "active");
  if (active >= 0) progress.steps[active].state = "error";
  out.error = progress.error;
} finally {
  progress.finished = new Date().toISOString();
  progress.seconds = +((Date.now() - t0) / 1000).toFixed(1);
  out.seconds = progress.seconds;
  save();
  page?.close();
  if (!keep && chrome) {
    try { chrome.kill(); } catch { /* gone */ }
    // Chrome's child processes release the profile a moment after the parent exits.
    for (let i = 0; i < 10 && existsSync(profileDir); i++) {
      await sleep(500);
      try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* still locked */ }
    }
  }
  out.status = progress.status;
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
  process.exit(progress.status === "done" ? 0 : 1);
}
