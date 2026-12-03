---
name: morning-brief
description: Give the user their day in a few spoken sentences ("brief me", "what's on today") from their Google Calendar, the email in their primary inbox that needs them, what agent sessions and syncs did overnight, and their quarter's priorities.
version: 1.0.0
trigger:
  - "brief me"
  - "morning brief"
  - "daily brief"
  - "what's on today"
  - "what's my day look like"
  - "anything i need to know"
  - "what did i miss"
integrations:
  - google-workspace
  - vault-sqlite-fts5
inputs:
  - name: focus
    description: 'Optional: "calendar", "email" or "overnight" to answer just that part'
    required: false
output_artifact: "~/.hermes/agentic-os/brief.json (also shown on the Console's Today page and Brain view)"
frequency: daily at 6:30 (scheduled refresh) and on-demand
pack: ceo
---

## When to run

The first thing in the day, or after a long stretch heads-down. One look at the day replaces opening the calendar, the inbox and every tool that ran overnight.

## What you'll get

Three to five spoken sentences: what's next on the calendar, what email needs you, what finished overnight, and the quarter's top priority when one is set. The full version is on the Console's Today page.

## Steps

`B` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/daily_brief.py"
```

1. **Build it.** `B --text` rebuilds from Gmail and Calendar (a few seconds) and prints the brief. `B --cached --text` is instant when the 6:30 refresh already ran today and the user just wants it again.
2. **Say the headline**, the first line, as it is. Add one sentence from the rest only if it matters: a meeting in the next hour, an email from a person (not a newsletter), a session that failed.
3. **Focus requests.** "What's on my calendar?" → the Today line. "Any email I need to deal with?" → the Email line. "What happened overnight?" → sessions and memory sync.
4. **If Google isn't connected,** the brief says so. Offer to connect it (Hermes' `google-workspace` skill, Gmail and Calendar only via `scripts/google_connect.py`).
5. **Follow-ups are separate requests:** reading an email in full, drafting a reply, moving a meeting. Use `google-workspace` for those and confirm before sending or changing anything.

## Rules

- Read-only. The brief never sends, archives or changes anything.
- "Needs you" is unread mail in the primary inbox from the last two days. Don't read out promotions or newsletters.
- Keep spoken briefs under 20 seconds.

## Output format

```
Good morning. 3 events today; next is Investor call at 10 AM. 2 unread in your primary inbox; latest from Sarah Kim: Contract redlines. Codex finished Preview dark mode.
```

## Example output (truncated)

```
Good afternoon. Your event today is done. Inbox clear. Codex finished Preview recent addresses.
```
