---
name: connect-tools
description: Give the assistant the same tool connections the user already set up in Claude Desktop, Claude Code, Codex or Cursor in one step, and use Zapier as the connection layer for any app without its own connector (Skool, YouTube, Microsoft and thousands more).
version: 1.0.0
trigger:
  - "connect my tools"
  - "use my claude connections"
  - "import my mcp servers"
  - "what are you connected to"
  - "connect zapier"
  - "connect to"
integrations:
  - hermes-mcp
  - zapier
inputs:
  - name: request
    description: '"scan", a server name to import, "all", or an app to connect (e.g. "Skool", "YouTube")'
    required: false
output_artifact: "none (adds entries under mcp_servers in the Hermes profile config)"
frequency: on-demand
pack: caio
---

## When to run

Connections set up once in Claude or Codex shouldn't have to be rebuilt for the assistant. And an app with no connector of its own is usually one Zapier action away.

## What you'll get

The assistant can use the same tools as your other AI apps, plus any app Zapier reaches, from voice or the Console.

## Steps

`C` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/connections.py"
```

1. **Scan.** `C scan` lists every MCP server found in Claude Desktop, Claude Code, Codex and Cursor, and whether Hermes already has it. Summarise in one sentence: "You have 6 connections elsewhere; I have 2 of them."
2. **Import.** On a yes: `C import <name>` or `C import all`. Secrets are copied file to file; never print them. Each import runs `hermes mcp test`; report the ones that fail with the reason. OAuth servers need `hermes mcp login <name>` once, which opens a browser for the user to sign in.
3. **Zapier, for everything else.** When the app has no connector:
   1. The user opens https://mcp.zapier.com, creates an MCP server, and adds the actions they want (e.g. "Skool: send DM", "YouTube: list videos"). Fewer, specific actions work better than everything.
   2. They copy the server URL Zapier shows.
   3. If the URL carries no key (OAuth sign-in): `hermes mcp add zapier --url <url> --auth oauth`, then `hermes mcp login zapier`. If the URL contains a key or token, the user runs that `hermes mcp add` command in their own terminal so the key never passes through chat.
   4. `hermes mcp test zapier`, then try one read-only action to prove it.
4. **New tools take effect** in the next session (next wake word, or `/reset` in chat).

## Rules

- Import only what the user approved. Some servers (shells, file systems, browsers) can act widely; name what each one can do before importing it.
- Never print, read out or paste env values, headers or URLs that contain keys.
- Prefer read-only actions until the user asks for ones that send or change things.

## Output format

```
Imported 3 connections from Claude Desktop (Notion, Linear, GitHub); all three pass. Notion needs a one-time sign-in: run hermes mcp login notion.
```

## Example output (truncated)

```
Skool has no connector of its own. Add a "Skool" action to a Zapier MCP server at mcp.zapier.com, copy its URL, and I'll connect it.
```
