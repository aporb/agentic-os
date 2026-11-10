---
name: voice-profile-setup
description: Create a dedicated Hermes profile for a hands-free voice assistant (own wake phrase, persona, TTS voice, model + fallback, model aliases) without touching the user's default profile or messaging bots.
version: 1.0.0
trigger:
  - "set up a voice assistant"
  - "give my assistant a voice"
  - "set up hands-free mode"
  - "wake word setup"
  - "create a voice profile"
inputs:
  - name: profile
    description: Profile id, lowercase alphanumeric (e.g. "atlas"). Also the default wake phrase "hey <profile>".
    required: true
  - name: persona_name
    description: Display name the assistant answers to. User-chosen; never hard-coded in shipped files.
    required: true
  - name: voice
    description: Edge TTS voice id (free). Default en-GB-RyanNeural.
    required: false
  - name: primary
    description: provider/model for the default brain. Default anthropic/claude-opus-5-5.
    required: false
pack: bridge
---

# Voice profile setup

## When to run

Once, when the user wants to talk to their agent out loud. Everything here uses Hermes built-ins (wake word, voice mode, barge-in, TTS, model aliases, fallback providers), so it is configuration, not new code. A separate profile keeps the voice persona, its model and its keys apart from the default profile that serves Telegram and cron.

## Steps

1. **Create the profile by cloning the default.** `hermes profile create <profile> --clone --description "Hands-free voice assistant"`. `--clone` copies config, `.env`, SOUL.md and skills (including the agentic-os packs) but leaves messaging bot tokens behind, so the Telegram bot stays on the default profile.
2. **Write the persona.** Overwrite `<HERMES_HOME>/profiles/<profile>/SOUL.md` with the user's persona: name, tone, humor level, how it addresses the user, and these fixed rules:
   - Speak in short sentences; one or two per turn unless asked for detail.
   - When answering from the vault, name the note and offer the graph link `http://127.0.0.1:18443/graph?focus=<vault path>`.
   - Email is drafts only. Phone calls and anything that spends money need an explicit yes each time.
   Keep the persona in the user's profile only. Never copy it into `hermes/skills/` or UI strings.
3. **Wake phrase.** Use the open-vocabulary engine so any name works with no training:
   `hermes -p <profile> config set wake_word.provider sherpa`
   `hermes -p <profile> config set wake_word.phrase "hey <profile>"`
   `hermes -p <profile> config set wake_word.enabled true`
   If the persona name has a bundled openWakeWord model (e.g. `hey_jarvis`), prefer `provider: openwakeword` with that model; it is more robust than sherpa.
4. **Voice.** `hermes -p <profile> config set tts.provider edge` and `tts.edge.voice <voice>`. ffmpeg on PATH turns replies into Telegram voice bubbles. Barge-in is on by default (`voice.barge_in`); leave it.
5. **Brain.** Set the primary model and an OpenRouter fallback:
   `hermes -p <profile> config set model.provider <provider>` / `model.default <model>`
   `hermes -p <profile> config set fallback_providers '[{"provider":"openrouter","model":"anthropic/claude-sonnet-5-5"}]'`
   Seed aliases for `caio/brain-switch`: `fable`, `opus`, `sonnet`, `haiku` (anthropic), `grok`, `gemini`, `gpt` (openrouter). The user adds keys with `hermes -p <profile> auth add anthropic` / `openrouter`; never write key values yourself.
6. **Optional capabilities**, each only on the user's yes:
   - Google (Calendar, Gmail drafts, Drive, Sheets, Docs): the bundled `google-workspace` skill. The user runs its OAuth setup once with their own Google Cloud client.
   - Phone: `hermes -p <profile> skills install official/productivity/telephony`, then the user saves Twilio + Vapi (or Bland.ai) credentials with the skill's `save-creds`. Paid.
   - Screen + browser: `vision` and `computer_use` toolsets are built in; the desktop app's screen share feeds them.
7. **Verify.** `hermes -p <profile> config get wake_word` and `hermes -p <profile> doctor`. Then start `hermes -p <profile>` and run `/wake status`; it reports a missing STT/TTS dependency or a silent microphone.
8. **Report** the profile id, wake phrase, voice, primary/fallback model, which keys are still missing, and the one command to start it.
