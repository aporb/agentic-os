---
status: draft
source: https://www.youtube.com/watch?v=Acw0NtkyNtM
source_title: "I Built JARVIS with Claude Code (INSANE Results!)" — Zubair Trabzada | AI Workshop, 2026-08-23
---

# Proposal: Voice assistant layer for Agentic OS

## Why

The source video demos a voice-first personal assistant ("JARVIS") sitting on top of a second brain. Agentic OS already has the second brain (vault + vault.db), the skill packs, and Hermes as runtime. Hermes v0.21.3 on this machine already ships most of the assistant plumbing the video shows (wake word, STT, TTS, voice mode, vision, computer use, browser control, MCP connectors, Telegram). The gap is wiring, persona, and a few skills, not a new app.

**What the video is and isn't.** It is a product demo plus an upsell. No build steps are shown. The only build material on screen is two prompts from a free "V1 Starter Pack" PDF (V1 of 6). Phone calls, invoices, Telegram and Google tools arrived in V2–V6, which are not shown. So this spec is a *feature list to rebuild our own way*, not a procedure to copy.

## Reconciled feature spec

Sources: **T** = transcript (auto-captions), **F** = keyframes (40 frames). Labels: `[CONFIRMED]` both, `[SINGLE: x]` one source, `[CONFLICT]` disagree.

### Core
1. `[CONFIRMED]` Voice in / voice out conversation with a butler persona and dry humor ("sir", jokes about the calendar).
2. `[CONFIRMED]` Hands-free mode: toggle, continuous listening, wakes on the word "Jarvis", answers, goes back to listening. T 01:21, F 01:14 tooltip *"Hands-free mode — just say 'Jarvis…'"*.
3. `[SINGLE: description]` Barge-in (interrupt while it speaks). F 08:01 shows "feel free to cut me off".
4. `[CONFIRMED]` Brain switching by voice: "switch your brain to Fable 5". Default brain Anthropic API; OpenRouter for other models (Grok, Gemini). UI skin/color changes per model.
   - `[CONFLICT]` Default model: T says "Opus 5"; F shows badge "OPUS-5" then "FABLE-5" after the switch. Not really a conflict — the demo switched mid-video. Resolution: default is configurable.
5. `[CONFIRMED]` Answers from the second brain with sources: searches local notes/files, focuses the matching note (F 02:04 "Free Skool Community", 15 connections).
6. `[SINGLE: frames + description]` 3D knowledge-graph view of the notes ("531 notes · 1940 connections"), with search, inspector, hub list, force sliders, filters. Graph flies to the note it is answering from.

### Integrations
7. `[CONFIRMED]` Calendar Q&A ("any meetings tomorrow?") via Google Calendar.
8. `[CONFIRMED]` Gmail: read unread mail; write **drafts only, never send** — user reviews and sends (T 07:29, F 07:35).
9. `[CONFIRMED]` Telegram as a second channel, text in, **voice-note replies** out.
10. `[CONFIRMED]` Invoice workflow: "create a $2,500 invoice for <lead> for <service> and email a payment reminder". Looks the lead up in a Leads sheet, pulls service description from the matching vault folder, renders in the user's existing invoice format, saves PDF + Google Doc to Drive, returns links, drafts the reminder email.
    - `[SINGLE: frames]` Leads sheet columns: Date, Name, Company, Service, Quoted, Status, Follow-up, Phone, Email.
    - `[SINGLE: frames]` Invoice numbering bug in the demo (heading INV-…-005, sub-line -006, Telegram -007). Our version must allocate numbers once, from one counter.
11. `[CONFIRMED]` Tool hub of MCP connectors (F 04:33 "Tool armory": Gmail, Calendar, GitHub, Sheets, Drive, Docs connected; Zapier, Canva, Notion, Figma, Airtable, Stripe… available; "Add your own tool (any MCP URL)").
12. `[CONFIRMED]` Screen share: user shares a tab, assistant describes what it sees (F 08:24).
13. `[SINGLE: transcript]` Browser actions on the shared screen (fill forms). Not demonstrated.
14. `[CONFIRMED]` Outbound phone calls from a dedicated number: book reservations, check vendor prices, report back with transcript + recording. Telephony provider not shown.
15. `[SINGLE: transcript]` Pre-meeting prep phone call ("call me before a meeting with a prep").
16. `[SINGLE: frames + description]` Daily morning briefing toggle (bell icon) from Gmail + Calendar.
17. `[SINGLE: description]` Live web research by voice ("Jarvis, research…").
18. `[SINGLE: frames]` "Inbox" panel of finished background jobs (call results, findings) with "Got it" acknowledgements.

### Explicitly not in the video
Build steps, API key setup, telephony provider, voice-clone service, MCP config, Telegram bot setup, V2–V6 prompts.

## Mapping onto Agentic OS

| # | Feature | Where it lands | Already exists? |
|---|---------|----------------|-----------------|
| 1 | Persona + humor | `~/.hermes/persona.md` (user-owned) | Persona system exists |
| 2–3 | Wake word, hands-free, barge-in | Hermes voice mode + `wake_word` | Hermes built-in (`tools/voice_mode.py`, `wake_word.py`) |
| 4 | Brain switching | Hermes `model` / `fallback` + OpenRouter | Hermes built-in; needs keys |
| 5 | Answer from brain | vault.db search (FTS + vectors) | Exists (`scripts/search_vectors.py`) |
| 6 | 3D graph | New Console surface `/graph` | **New** |
| 7–8, 11 | Calendar, Gmail, Drive, Sheets | Hermes MCP connectors | Hermes built-in; needs OAuth |
| 9 | Telegram + voice notes | Hermes gateway + TTS delivery | Telegram connected; TTS needs config |
| 10 | Invoice | New skill `cfo/invoice-draft` + `cro` lead lookup | **New skill** |
| 12–13 | Screen vision, browser | Hermes `vision_tools`, `browser_tool`, `computer_use` | Hermes built-in |
| 14–15 | Phone calls | Telephony MCP (e.g. Twilio/Vapi) | **New, paid** |
| 16 | Morning briefing | `ceo/daily-standup` + cron | Mostly exists |
| 17 | Voice research | `lib/search.ts` cascade | Exists |
| 18 | Inbox of finished jobs | Today screen activity feed | Partial |

## Conventions this has to respect (from AGENTS.md)

- **No chat surface in the Next.js app.** Voice conversation lives in Hermes (CLI/TUI/dashboard/Telegram), not a new React chat page. The one exception is the voice dock (see "Follow-up: Console voice dock" below): one text box and mic that send a single turn and show a single reply.
- **No named-character mascots in shipped code.** "JARVIS" goes in the user's own `persona.md` and wake word, never in shipped skills or UI strings.
- **Hermes mutations go through bridge skills.** Model switches, cron registration, connector installs are bridge skills, not new Next.js write paths.
- **No paid search APIs.** Research stays on ddgr → gogcli → browser.
- **Email: drafts only.** Matches the video and the "explicit approval to send" rule.

## Decisions

- `[RESOLVED: user]` Scope: all four groups. Voice + persona + brain, Google tools + invoices, 3D graph page, phone calls.
- `[RESOLVED: user]` Persona name lives only in the user's local Hermes profile (`profiles/jarvis/SOUL.md`, wake phrase). Shipped files stay generic.
- `[RESOLVED: user]` Brain: Claude (Anthropic) by default, OpenRouter as fallback and for Grok / Gemini / GPT aliases.
- `[RESOLVED]` Default model mismatch in the video (Opus 5 vs Fable 5): not a conflict. The demo switched models mid-video, so the default stays configurable.
- `[RESOLVED]` Invoice numbering: allocate once from a ledger, verify every occurrence (the demo's PDF had three different numbers).

## What shipped (this change)

| Area | Files |
|------|-------|
| Graph surface | `app/graph/page.tsx`, `components/graph/graph-view.tsx`, `lib/graph.ts`, nav entry; deps `3d-force-graph@1.80.1`, `three@0.186.1` |
| Vault path fix | `lib/config.ts` normalises Git-Bash paths (`/c/Users/…`) written by `install.sh` on Windows. Before this, the vault resolved to `C:\c\Users\…` and looked empty |
| Skills | `cfo/invoice-draft`, `ceo/phone-errand`, `caio/brain-switch` |
| Bridge | `hermes/bridge/voice-profile-setup.md`; `skill-register` now calls `scripts/register_hermes_skills.py` |
| Hermes registration | `scripts/register_hermes_skills.py` mirrors flat pack files into `<HERMES_HOME>/skills/agentic-os-skills/<name>/SKILL.md`, the layout Hermes actually loads, honouring vault overrides |

Local machine setup (not in the repo): Hermes profile `jarvis` cloned from default (no bot tokens). Wake word `hey_jarvis` (openWakeWord), Edge TTS `en-GB-RyanNeural`, `anthropic/claude-opus-5-5` with OpenRouter fallback, model aliases, official `telephony` skill, all 63 pack skills registered in both profiles.

## Still needs the user

- API keys: `hermes -p jarvis auth add anthropic` and `… auth add openrouter`.
- Google OAuth for the `google-workspace` skill (own Google Cloud client), then `schema/invoicing.md` in the vault.
- Telephony: Twilio number + Vapi or Bland.ai credentials (paid).
- Restart the Console (`npm run build && npm start`) to serve `/graph`.

## Follow-up: live HUD mirror (shipped)

The two items previously left out are now built without a chat surface. A Hermes plugin observes the turn and the Console only displays it:

| Piece | Files |
|------|-------|
| Hermes plugin `agentic-os-live` (hooks `pre_transcription`, `pre_llm_call`, `pre_tool_call`, `post_llm_call`, `agent_loop_stopped`) writes `~/.hermes/agentic-os/live.json`: state, heard, said, tool, focus, model | `hermes/plugins/agentic-os-live/` |
| Install alongside skills (`hermes -p <profile> plugins enable agentic-os-live` once) | `scripts/register_hermes_skills.py` |
| Read-only `GET /api/live` | `app/api/live/route.ts` |
| Brain HUD: ring LISTENING / THINKING / WORKING / SPEAKING, YOU / assistant captions, "using <tool>", flies to the vault note, skill or MCP server in focus, reskins when the model family changes | `components/brain/brain-view.tsx` |

Verified with real `hermes -p <profile> -z` turns: states thinking → working (search_files, read_file) → speaking, focus resolved to `wiki/teardowns/<slug>.md`, HUD flew to the node and showed captions.

## Follow-up: build progress and app windows (shipped)

From the REA video ("I Gave My AI Assistant the Power to Reverse Engineer ANYTHING!", https://www.youtube.com/watch?v=84CkBM_jF4g). Its teardown, read-aloud and rebuild skills already existed (`cpo/teardown`, `cto/rebuild-from-teardown`), so no new skills were added. Two gaps closed:

| Piece | Files |
|------|-------|
| `start / phase / log / done / fail` writes `~/.hermes/agentic-os/build/current.json`; `open <url>` launches the build in its own Chrome/Edge `--app` window | `scripts/build-status.mjs` |
| Read-only `GET /api/build` | `app/api/build/route.ts` |
| Brain HUD build card: last log lines, SCAFFOLD / CODE / TEST / LAUNCH phases, Open app, BUILDING ring state, spoken caption when done | `components/brain/brain-view.tsx` |
| Skill reports each phase and opens the finished build in its own window | `hermes/skills/cto/rebuild-from-teardown.md` (v1.1.0) |

## Follow-up: local brain and local voices (shipped)

From "I Stopped Paying for AI APIs… and Built This Jarvis Instead" (https://www.youtube.com/watch?v=BgpRjk4Yoqk). Second-brain lookup, calendar tools and REA teardowns already existed. New:

| Piece | Files |
|------|-------|
| Local brain: switch to a pulled Ollama model by name and back to the exact cloud model; creates a 64k-context variant Hermes needs for tools | `scripts/brain_switch.py`, `hermes/skills/caio/brain-switch.md` (v1.1.0) |
| Voice switching across Voice Studio clones (local), Piper (local) and ElevenLabs (cloud), with "switch back" | `scripts/voice_switch.py`, new skill `hermes/skills/caio/voice-switch.md` |
| Voice Studio as a Hermes command TTS provider (its ElevenLabs-compatible API on 127.0.0.1:3900) | `scripts/voicestudio_tts.py` |
| HUD: active voice chip (LOCAL / CLOUD VOICE · name), model chip marks local models | `components/brain/brain-view.tsx`, `lib/voice.ts` |

Installs left to the user: Ollama plus a tool-capable model (`ollama pull qwen3.5:9b`, ~7.6 GB), Voice Studio (AGPL app; default voice weights CC-BY-NC).

## Follow-up: Console voice dock (shipped)

Superseded the earlier "no in-Console microphone" decision. AGENTS.md and CLAUDE.md now name the dock as the single allowed exception to the no-chat-surface rule, and it must stay that small (no threads, no history page).

| Piece | Files |
|------|-------|
| Dock on every Console page: one text box and a mic toggle (click or Alt+M), hides when idle, Esc dismisses | `components/voice/voice-dock.tsx` |
| Hands-free: while the mic is on, a turn starts when you say the assistant's name; a short follow-up window needs no name; the mic pauses while the assistant thinks and speaks | `components/voice/voice-dock.tsx` |
| Speech-to-text via the browser's Web Speech API (Chrome/Edge); typing works everywhere | `components/voice/voice-dock.tsx` |
| One turn to Hermes | `app/api/brain/ask/route.ts` |
| Reply spoken in the configured voice | `app/api/voice/route.ts`, `components/voice/use-voice.ts` |

Hermes voice mode with the wake phrase still works on its own outside the Console.
