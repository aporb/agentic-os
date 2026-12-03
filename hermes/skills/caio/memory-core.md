---
name: memory-core
description: Pull the user's AI chat history (Claude Code, Codex, ChatGPT exports) into the second brain, save a memory on request ("remember that…"), and answer questions from everything stored.
version: 1.0.0
trigger:
  - "remember that"
  - "save this to memory"
  - "save to memory"
  - "import my chats"
  - "import my chatgpt history"
  - "sync my claude and codex chats"
  - "what do you remember about"
  - "what did I say about"
integrations:
  - vault-sqlite-fts5
  - claude-code
  - codex
inputs:
  - name: request
    description: 'A fact to remember, a source to import ("claude", "codex", "chatgpt <export file>", "all"), or a question about what is stored'
    required: true
output_artifact: "vault: sources/chats/<tool>/*.md (imports), wiki/memories/*.md (saved memories)"
frequency: on-demand
pack: caio
---

## When to run

The context that makes the assistant useful is scattered: decisions made in Claude Code, plans worked out in Codex, years of ChatGPT threads, a fact said out loud in a meeting. This puts it in one place on this machine, where every skill can search it.

## What you'll get

Imported chats become searchable notes in the vault, one per session. A saved memory is a short note you can ask about later ("what's my favourite colour?"). The Console's **Memory** page shows all of it, with a box to save memories and a way to forget them.

## Steps

`M` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/memory.py"
```

1. **Save a memory.** "Remember that the launch moved to March" → `M remember "The launch moved to March." --index`. Keep the user's words; add `--title` when a short label helps and `--tag` for a person or project name. Confirm in one line: "Saved."
2. **Import chats.**
   - `M status` shows the vault, what's already imported and how many sessions each tool has.
   - Claude Code and Codex: `M import all --index` (or `claude` / `codex`). Re-running only rewrites sessions that grew, so it's safe to repeat; `--since YYYY-MM-DD` limits it. The `memory-sync` Hermes cron runs `M sync` every 6 hours, so new chats arrive on their own; install it once with `M --install-cron`, then check it with `hermes cron list`.
   - ChatGPT: the user exports their data (ChatGPT → Settings → Data controls → Export data), then `M import chatgpt "<path to the .zip or conversations.json>" --index`.
   - Report counts in one sentence: "Imported 214 chats: 180 Claude Code, 34 Codex."
3. **Answer from memory.** Search before answering: `M search <key words>` (keyword search, no API key needed). When `OPENROUTER_API_KEY` is set, `python "{{AGENTIC_OS_DIR}}/scripts/search_vectors.py" "<question>"` also finds notes by meaning. Read the top notes. Name the note a fact came from. If nothing matches, say so; never guess.

## Rules

- Imports stay on this machine. Don't send imported chats to any service the user didn't ask for.
- The importer redacts common API-key formats. If you still see a credential in a note, redact it in place and tell the user to rotate it.
- `sources/` is the user's raw material: read it, don't rewrite it. Memories go in `wiki/memories/`.

## Output format

```
Saved. Ask me about it any time.
```

## Example output (truncated)

```
Imported 37 chats (31 Claude Code, 6 Codex) into your vault. Ask me about any of them.
```
