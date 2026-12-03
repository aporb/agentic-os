---
name: phone-errand
description: Place an outbound AI phone call for a concrete errand (book a table, check a vendor's price, confirm an appointment) or call you with a meeting prep brief, then report back with the outcome.
version: 1.0.0
trigger:
  - "make a phone call"
  - "call the restaurant"
  - "book a reservation by phone"
  - "call and ask for a price"
  - "phone this vendor"
  - "call me before my meeting"
  - "prep call before the meeting"
  - "ring them and confirm"
integrations:
  - telephony                 # official optional Hermes skill: Twilio number + Vapi or Bland.ai calls
  - google-calendar-read
  - vault-sqlite-fts5
inputs:
  - name: goal
    description: What the call must achieve, in one sentence
    required: true
  - name: who
    description: Business or person to call, with their number if you have it
    required: true
  - name: details
    description: Constraints (party size, time window, budget, name for the booking)
    required: false
output_artifact: "wiki/calls/YYYY-MM-DD-[slug].md"
frequency: on-demand
pack: ceo
---

## When to run

Small calls cost you more than their length: finding the number, waiting on hold, repeating your name twice. Hand those off. Also use it the other way round: ten minutes before a meeting that matters, have the agent call you and talk you through the prep while you walk.

## What you'll get

A finished errand and a short written record of what was agreed. For prep calls, a spoken brief built from the meeting-prep skill, on your phone, when you're away from the screen.

## Steps

1. **Check the line is set up.** Run the telephony skill's `diagnose`. If there is no provider or number, stop and tell the user what to set up (see `hermes/bridge/voice-profile-setup.md`, step 6). Never fall back to a personal number.
2. **Pin down the errand.** Restate `goal`, `who`, and `details` in one line. If anything a human caller would need is missing (party size, time, name for the booking), ask now, not mid-call.
3. **Find the number.** Use the number the user gave. Otherwise look it up with web search (ddgr → gogcli → browser) and show the source you used.
4. **Confirm before dialling, every time.** Say: who you will call, the number, and the two or three lines you plan to say. Wait for an explicit yes. A yes covers this one call only.
5. **Call script rules.** Open with: "Hi, this is an AI assistant calling on behalf of <user's first name>." Ask only for what `goal` needs. Accept no payment or deposit commitments, give no card details, and agree to nothing beyond `details`; if the other side asks for those, say the user will call back. End the call politely if the other side asks for a human or seems uncomfortable.
6. **Never** dial emergency numbers, call anyone the user didn't name, or place repeated calls to the same number in a short window.
7. **Prep-call mode.** When the user asks to be called before a meeting: run `ceo/meeting-prep` for that event, compress it to under 90 seconds of speech (who, why it matters, the one ask, one risk), and call the user's own number from `schema/phone.md`. Can be scheduled with `cron-register` for N minutes before calendar events tagged `prep-call`.
8. **Report back.** Summarise the outcome in one or two spoken sentences, then write the call note. Offer the obvious follow-up (for example "add it to your calendar with a reminder?") but don't do it without a yes.
9. **Privacy.** Do not save third-party phone numbers to memory or to the call note. Keep the business name and the outcome only.

## Output format

```markdown
---
type: wiki
title: "Call — Bella Notte — table for 3 at 7pm"
created: YYYY-MM-DD
updated: YYYY-MM-DD
status: draft
sources: [telephony]
tags: [call, errand, ceo]
---

# Call — Bella Notte

- Goal: table for 3 tonight at 7:00 pm under Sam
- Outcome: confirmed. No deposit taken.
- Follow-ups: none requested
- Recording: <provider link, if the provider stores one>
```

## Example output (truncated)

```
Table for three is confirmed at Bella Notte, 7 pm, under your name. No deposit.
Want it on your calendar with a 6:15 reminder?
```
