---
name: inbox
description: Go through the user's Gmail with them by voice or chat ("anything in my inbox I need to deal with?", "reply to Sarah saying Thursday works", "archive the newsletters"), drafting replies they approve before anything is sent.
version: 1.0.0
trigger:
  - "check my inbox"
  - "anything in my inbox"
  - "what emails need me"
  - "reply to"
  - "draft a reply"
  - "archive that email"
  - "star that email"
integrations:
  - google-workspace
inputs:
  - name: request
    description: What to check, who to reply to and what to say, or what to archive or star
    required: true
output_artifact: "none (Gmail changes only after the user confirms; the Console's Inbox page shows the same mail)"
frequency: on-demand
pack: ceo
---

## When to run

Email is where coordination overhead piles up. Most of it is a two-line reply or an archive; this clears it in a conversation instead of a tab.

## What you'll get

The mail that needs you, read out briefly; replies drafted in your voice that you approve; archive and star by name. The Console's **Inbox** page shows the same thing with a draft button.

## Steps

`I` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/inbox.py"
```

1. **What needs me.** `I list` (primary inbox, unread). Say the count and the top three as "sender: subject". If it's empty, say so and offer `I list --view unread` (promotions and updates included).
2. **Read one.** Match the sender or subject the user names to an `id` from the list, then `I get <id>`. Summarise in one or two sentences; read it out in full only if asked. For formatted mail with no text body (`body_missing`), summarise the snippet and offer the Gmail link.
3. **Reply.** Draft in the user's voice from what they said ("Thursday works"), short and plain, no corporate filler, using memory and the business profile for context. Never invent dates, prices or commitments; ask instead. Read the draft back and ask "Send it?". Only on a clear yes: `echo "<reply>" | I reply <id>`. Then say "Sent to <name>."
4. **Archive, read, star.** `I act <id> archive|read|unread|star|unstar`. Archiving several at once ("archive the newsletters"): list the ones you'll archive, get a yes, then act on each.

## Rules

- Never send without an explicit yes to that exact draft in this conversation. "Draft a reply" is not permission to send.
- Never forward mail or add recipients; replies go to the original sender only.
- Don't read promotions and newsletters aloud unless asked.

## Output format

```
Two need you: Sarah Kim about the contract redlines, and Stripe about a failed payout. Want me to draft a reply to Sarah?
```

## Example output (truncated)

```
Here's the draft: "Hi Sarah, Thursday works. I'll send the signed copy by noon. Dejerion". Send it?
```
