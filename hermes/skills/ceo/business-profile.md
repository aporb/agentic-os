---
name: business-profile
description: Interview the founder and write the two context files every other skill leans on, a business profile (offer, customers, channels, numbers, goals) and a life profile (focus, schedule, preferences), then keep them current.
version: 1.0.0
trigger:
  - "set up my business profile"
  - "interview me"
  - "learn about my business"
  - "update my profile"
  - "build my life profile"
  - "what do you know about my business"
integrations:
  - vault-sqlite-fts5
inputs:
  - name: profile
    description: '"business", "life" or "both" (default both)'
    required: false
output_artifact: "vault: wiki/profile/business.md and wiki/profile/life.md"
frequency: once, then monthly or when something big changes
pack: ceo
---

## When to run

Every brief, draft and decision is better when the assistant knows who the customers are, what the offer costs, and what the quarter is for. Ten minutes of questions once saves re-explaining it in every chat.

## What you'll get

Two short files in the vault that every skill can read: `wiki/profile/business.md` and `wiki/profile/life.md`.

## Steps

1. **Check what exists.** Read `wiki/profile/business.md` and `wiki/profile/life.md` if present, and search the vault (`memory-core`) for facts already known. Don't ask what you can already answer; confirm it instead ("You sell X to Y at Z, still right?").
2. **Interview, one question at a time.** Short questions, plain words. Accept rough answers; follow up only where the answer is vague in a way that matters. Stop at about 12 questions per profile.
   - Business: what you sell and the price; who buys (role, company size, the problem they pay to fix); where customers come from; current monthly revenue and customers; costs and runway; the main competitor and why people choose you; this quarter's top 3 goals with numbers; what you will not do.
   - Life: what you want this year beyond the business; working hours and best focus time; time zone; people who matter for scheduling (partner, kids, co-founder); how you like updates (short or detailed, voice or text); topics to keep private.
3. **Write the files.** Use the template below. Facts only, in the user's words where possible; mark anything inferred with "(assumed)". Keep each under one page.
4. **Read it back** in three sentences and ask "Anything wrong or missing?" Apply corrections.

## Rules

- Private by default: the files stay in the vault. Don't send them anywhere.
- No money or health detail beyond what the user volunteers.
- Update, don't duplicate: edit the existing file and bump `updated:`.

## Output format

```markdown
---
type: profile
profile: business
updated: 2026-12-01
---

# Business profile

**Offer:** …
**Customers:** …
**Channels:** …
**Numbers:** revenue …, customers …, runway …
**Competition:** …
**This quarter:** 1. … 2. … 3. …
**Won't do:** …
```

## Example output (truncated)

```
You run a $49/month scheduling tool for independent physios, mostly found through Instagram, at $8k MRR with 9 months of runway. This quarter is about 200 paying clinics, a referral programme, and cutting churn under 4%. Anything wrong or missing?
```
