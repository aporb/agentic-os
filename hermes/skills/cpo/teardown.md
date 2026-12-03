---
name: teardown
description: Reverse engineer a website or local app with REA and save an evidence-backed teardown to the vault, with live progress in the Console Brain view.
version: 1.0.0
trigger:
  - "reverse engineer"
  - "tear down"
  - "teardown of"
  - "take apart"
  - "how does this site work"
  - "how was this built"
  - "read me the teardown"
integrations:
  - rea-mcp
  - headless-chrome
  - vault-sqlite-fts5
inputs:
  - name: target
    description: A website (domain or URL) or a local app name or path the user is allowed to analyze
    required: true
  - name: question
    description: 'Optional focus, e.g. "how does the scroll animation work"'
    required: false
output_artifact: "wiki/teardowns/<slug>.md"
frequency: on-demand
pack: cpo
---

# Teardown

## When to run

The user says "reverse engineer <thing>", "tear down <thing>" or asks how a site or app was built. Also when they ask you to read a saved teardown back to them.

## Ground rules

- Only analyze software the user is allowed to analyze. Never bypass licensing, logins, paywalls or copy protection.
- A teardown explains structure and technique. It never copies code, assets or branding.
- Say what the evidence shows and what it can't show. Don't invent libraries or versions the facts don't contain.

## Websites

1. Tell the user in one sentence what's happening: "Opening <site> in a clean browser. REA will take it apart while I scroll. About a minute."
2. Run:

   ```bash
   "{{REA_NODE}}" "{{AGENTIC_OS_DIR}}/scripts/teardown.mjs" <url-or-domain> --asked "<what the user said>"
   ```

   It opens a throwaway headless Chrome, lets REA watch while it scrolls, reads the code, snapshots the page, lists everything it loaded, fingerprints the stack and writes `<vault>/wiki/teardowns/<slug>.md` + `<slug>.png`. Progress goes to `~/.hermes/agentic-os/teardown/current.json`; the Console Brain view (`http://127.0.0.1:18443/`) shows each step live. It prints a JSON facts object when done.
3. Open the note. The script pre-fills the summary quote, **The answer** and **How to rebuild it** from the facts. Rewrite those three sections in plain language when the facts support something sharper (a surprising asset, a virtual scroll, a heavy texture). Keep every other section as written.
4. Reply in one or two spoken sentences: what it is, the stack, the one surprise. Say the full teardown is in the vault and on the Brain view.

## Local apps, Electron apps and binaries

Use the REA MCP tools directly (server `rea`) and follow REA's own `reverse-engineer-anything` workflow if it is installed. JavaScript and Electron analysis needs nothing extra; native binaries need a configured provider (Ghidra, Hopper, IDA or Kuna). Write the result to `wiki/teardowns/<slug>.md` with the same sections: summary quote, The answer, Stack, What it loads, How to rebuild it, What the evidence can and can't show, Evidence. Add a line for it to `wiki/teardowns/index.md`.

## Reading a teardown back

When asked to read one, open the note and speak it section by section in short sentences. Skip tables unless asked; summarize them instead.

## Failure modes

- `rea-agents not found`: REA isn't installed next to `{{REA_NODE}}`. Tell the user to run `npm i -g rea-agents` with that Node, or set `rea_node` in `~/.hermes/agentic-os/config.json`.
- `target_not_allowed` or a redirect loop: retry once with the final URL the site redirects to.
- A step shows `warn`: the teardown still saves; say which part is partial.
