---
name: agent-sessions
description: Hand a coding task to Claude Code or Codex in the background ("have Codex add dark mode to the Preview page"), let the user watch it on the Brain view, and report back in one sentence when it ends.
version: 1.0.0
trigger:
  - "have codex"
  - "have claude code"
  - "ask codex to"
  - "start a codex session"
  - "start a claude code session"
  - "get an agent to build"
  - "how is the coding session going"
  - "stop the coding session"
integrations:
  - codex
  - claude-code
inputs:
  - name: task
    description: What the agent should build or fix, in plain words
    required: true
  - name: agent
    description: '"codex" (default) or "claude"'
    required: false
  - name: folder
    description: The project folder to work in (default {{AGENTIC_OS_DIR}}, this OS)
    required: false
output_artifact: "uncommitted changes in the folder; session record in ~/.hermes/agentic-os/sessions/"
frequency: on-demand
pack: cto
---

## When to run

The user wants code written or fixed and doesn't want to sit in an editor: a feature for this OS, a bug in a client project, a quick prototype. You coordinate; the coding agent does the work in the background.

## What you'll get

A live card on the Brain view showing each step. When it ends, one spoken line: what changed and whether it checked its work. Changes stay uncommitted for review.

## Steps

`S` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/agent_session.py"
```

1. **Shape the task.** One clear paragraph: the goal, where in the project, and how to check it ("make sure `npm run typecheck` passes"). Add what the user said about constraints. Don't invent requirements.
2. **Pick the agent and folder.** Codex unless the user names Claude Code. Folder: the one the user names, else `{{AGENTIC_OS_DIR}}` for work on this OS. `S agents` shows what's installed.
3. **Start it.** `S start --agent codex --dir "<folder>" --title "<3-6 word title>" "<task>"`. Confirm in one line: "Codex is on it. Watch it on the Brain view."
4. **Progress on request.** `S list` and `S status <id>`; answer with the latest step and how long it's been running.
5. **Stop on request.** `S stop <id>`.
6. **When it ends** (the Brain view announces it), give the result in one or two sentences from the session's `summary` and `changes`: files changed, and whether it ran its check. If it failed, say the `error` as it is. Claude Code may need a one-time sign-in for command-line use; the error says how.
7. **Next step is the user's.** Offer to show the diff (`git diff` in the folder) or start a follow-up session. Don't commit or push for them unless they ask.

## Rules

- One folder per session, and only folders the user named or this OS. Never point an agent at the home folder or a system folder.
- Agents run sandboxed and are told not to commit, push, deploy or delete data. Don't remove those rules from the task.
- No more than two sessions running at once on this machine.

## Output format

```
Codex finished "Preview dark mode": 2 files changed, typecheck passes. Want to see the diff?
```

## Example output (truncated)

```
Codex is on it: adding a dark-mode toggle to the Preview page. I'll tell you when it's done.
```
