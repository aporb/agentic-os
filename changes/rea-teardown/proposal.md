---
status: draft
source: https://www.youtube.com/watch?v=84CkBM_jF4g
source_title: "I Gave My AI Assistant the Power to Reverse Engineer ANYTHING!" (Zubair Trabzada | AI Workshop, 2026-10-14)
---

# Proposal: Teardown tools + Brain view for Agentic OS

## Why

The source video wires REA (Reverse Engineer Anything, github.com/morluto/rea, MIT, npm `rea-agents`) into a voice assistant. Say "reverse engineer <site or app>", the agent opens the target, REA collects evidence, a teardown report lands in the second brain, and the agent can build an original version from that blueprint. The whole thing runs inside one dark, full-screen "OS" view built around a 3D galaxy of the user's notes.

Agentic OS already has most of the parts: Hermes (voice, browser, Claude), the vault, the `/graph` 3D view, and the `ceo/cpo` skill packs. The gap is REA, a teardown skill pair, a place to read teardowns, and the look.

Sources: **T** = transcript, **F** = storyboard frames (13 sheets). `[CONFIRMED]` both, `[SINGLE: x]` one source.

## What the video shows

### Tools
1. `[CONFIRMED]` "Reverse engineer <website>": opens the site in a clean browser, scrolls it while REA watches network, scripts and the DOM, then writes a teardown (T 02:12, F sheet 2).
2. `[CONFIRMED]` "Reverse engineer <local app>": finds the app, snapshots it, REA picks a playbook and inspects the binary (T 09:15, F sheet 7).
3. `[CONFIRMED]` Teardown report saved to the vault: headline answer, screenshot, **The answer**, **The stack** (libraries + versions), **How the effects work**, **What it loads**, **Rebuild it**, **What the evidence can't show**, **Evidence** (F sheet 4).
4. `[CONFIRMED]` Agent reads the teardown aloud on request (T 03:20).
5. `[CONFIRMED]` "Build me an X similar to Y": uses the saved teardown as the blueprint, scaffold → code → test in a hidden browser → launch. Result is an original app, not a copy (T 13:40, F sheets 10–11).
6. `[SINGLE: description]` Never copies code, assets or branding; never touches licensing or copy protection.

### Look ("the OS")
7. `[CONFIRMED]` Full-screen black canvas with a slowly spinning 3D galaxy of every vault file, colored by group, hub labels, faint links (T 01:21, every sheet).
8. `[SINGLE: frames]` Top-left title + stats, a "Search the brain" box, and a group legend with colored dots and counts.
9. `[SINGLE: frames]` Left control stack: repel / link-length sliders, toggles (hub labels, particle flow, auto orbit, starfield), color presets.
10. `[SINGLE: frames]` Right side: a circular HUD ring (the assistant's status orb) and a column of status rows (model, tools).
11. `[SINGLE: frames]` Bottom-center row of round icon buttons; a caption strip above it with the assistant's last spoken line.
12. `[CONFIRMED]` Floating **Teardown** card: target name, LIVE/DONE pill, monospace checklist of steps with ✓ and timings, then snapshot + key facts + green "Read the full teardown" button (F sheets 2–3, 7).
13. `[SINGLE: frames]` Bottom-left **Build** card: target, scaffold / code / test / launch progress (F sheet 10).
14. `[SINGLE: frames]` "Tool armory" grid of connected tools (F sheet 7, first tile).

## Mapping onto Agentic OS

| # | Feature | Lands in |
|---|---------|----------|
| 1–2 | REA | `rea-agents` MCP server registered in the Hermes profile(s) |
| 1–4 | Teardown skill | `hermes/skills/cpo/teardown.md` writes `<vault>/teardowns/<slug>/teardown.md` + `progress.json` + `snapshot.png` |
| 5 | Rebuild skill | `hermes/skills/cto/rebuild-from-teardown.md` builds into `<vault>/builds/<slug>/`, tests in a headless browser, reports a launch command |
| 3 | Reading teardowns | Console `/teardowns` (list) and `/teardowns/[slug]` (report) |
| 7–13 | The look | Console `/brain`: full-screen galaxy HUD reusing `lib/graph.ts`, plus live Teardown and Build cards that poll `progress.json` |
| 14 | Tool armory | Console `/tools`: Hermes MCP servers + skill packs as cards |

## Conventions this must respect (AGENTS.md / CLAUDE.md)

- No named characters in shipped code. The persona name comes from the user's own Hermes profile at runtime; shipped UI says "Agentic OS" and generic labels. No "AI Workshop OS" branding.
- Hermes mutations go through bridge skills or the user's own commands.
- Analysis only on software the user may analyze. Builds are original: no copied code, assets or branding.
- No chat surface in the Next.js app (see Open questions).

## Decisions

- `[RESOLVED: user]` Node: REA runs on a Node that satisfies rea-agents 7 (`rea_node` in config.json); the Console and Hermes keep their own Node.
- `[RESOLVED: user]` Brain view is status only: live Teardown card, HUD ring state, caption of the last result. No input box; the user talks to the assistant by voice or in Hermes.
- `[RESOLVED: user]` Brain view is the home screen (`/`). The old dashboard moved to `/today`; `/brain` redirects home.

## What shipped

| Area | Files |
|------|-------|
| Brain home | `app/page.tsx`, `components/brain/brain-view.tsx`, `lib/brain.ts`, `app/brain/page.tsx` (redirect), `types-three.d.ts` |
| Hermes profile reader | `lib/hermes-profile.ts` (profile from `HERMES_PROFILE` / `hermes_profile`; model, MCP servers, skills) |
| Teardowns | `scripts/teardown.mjs`, `lib/teardowns.ts`, `app/api/teardown/route.ts` (read-only), `app/teardowns/` list + reader, shared `.teardown-report` styles |
| Tool armory | `app/tools/page.tsx` |
| Skills | `cpo/teardown`, `cto/rebuild-from-teardown`; `register_hermes_skills.py` fills `{{AGENTIC_OS_DIR}}` / `{{REA_NODE}}` |
| Config | `hermes_profile`, `rea_node` (env `HERMES_PROFILE`, `REA_NODE`) |

Verified: `stripe.com` asked of the assistant in plain words; the Brain view picked up the run on its own, showed all eight steps live, then the snapshot, stack and caption (77 s). The assistant rewrote the drafted sections from the facts and flagged inferences.

Not verified: `rebuild-from-teardown` end to end (a build takes 10+ minutes); native-app teardowns (need a Ghidra/Hopper/IDA provider).
