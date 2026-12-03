---
name: voice-switch
description: Change the voice the assistant speaks with ("switch to your local voice", "switch your voice to <clone>", "sound like a narrator", "back to your normal voice") across local Piper voices, local Voice Studio clones, the Fish Audio voice library and the ElevenLabs cloud voice.
version: 1.1.0
trigger:
  - "switch to your local voice"
  - "switch your voice to"
  - "change your voice"
  - "use my voice"
  - "back to your normal voice"
  - "switch back to your cloud voice"
  - "what voices do you have"
  - "which voice is this"
  - "find a voice"
  - "search the voice library"
integrations:
  - hermes-config
  - voicestudio
  - piper
  - elevenlabs
  - fishaudio
inputs:
  - name: target
    description: '"local", "cloud", or a voice name (a Piper voice like "amy", or the name of a Voice Studio clone)'
    required: true
output_artifact: "none (changes the active profile's TTS settings; state in ~/.hermes/agentic-os/voice.json)"
frequency: on-demand
pack: caio
---

## When to run

The user wants to hear a different voice: free and local instead of the paid cloud voice, a voice they cloned, or back to the usual one. Switching takes one sentence.

## What you'll get

Your next reply is spoken in the new voice. "Switch back" restores exactly the voice that was active before.

## Engines

| Engine | Where it runs | Cost | Needs |
|--------|---------------|------|-------|
| `voicestudio` | this machine | free | Voice Studio app open (https://github.com/debpalash/VoiceStudio); clones made in the app from a 5–15 second clean clip |
| `piper` | this machine | free | a downloaded Piper voice |
| `elevenlabs` | cloud | paid per character | `ELEVENLABS_API_KEY` in the Hermes profile |
| `fishaudio` | cloud | paid per character, cheaper | `FISH_API_KEY` in the Hermes profile (https://fish.audio → Developer → API keys); large public voice library |

## Steps

`V` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/voice_switch.py"
```

1. **See what's there.** `V status` prints the active voice, whether Voice Studio is running, its clones, the Piper voices and whether the cloud key exists. Use it to answer "what voices do you have" in one sentence.
2. **Map the request.**
   - "local voice" → `V local` (last local voice used; otherwise the first Voice Studio clone, then Piper).
   - "cloud voice", "normal voice", "switch back" → `V cloud` when the active voice is local.
   - A name ("Jarvis", "my clone", "amy") → `V set <name>`. Speech-to-text near-misses are fine; the script matches loosely. If it says several voices match, ask which. With a Fish Audio key, a name that isn't saved yet is looked up in the Fish Audio library and the top-rated match is used and saved.
   - "Find me a voice like…" → `V search <words>`, read out the top three titles, then `V set <title>` on their pick.
3. **Switch** with that command. It prints JSON with `engine`, `voice` and `local`. Errors are plain sentences: say them as they are (Voice Studio not open, no cloud key, no such voice).
4. **Confirm in the new voice.** Reply with one short line, e.g. "How do I sound? This is my local voice." The reply after a switch is the proof, so keep it short.

## Rules

- Only clone voices the user owns or has permission to use. If they ask to clone someone else's voice, say so and don't help without that permission.
- Never print, read or move API keys. Presence checks only.
- Voice Studio's default model weights are non-commercial (CC-BY-NC). Mention it once if the user plans to use a cloned voice in paid work.
- Fish Audio library voices that imitate real people or film characters are fine for the user's own assistant; don't use them in anything published or sold.
- Fish Audio voices take emotion tags in the text, e.g. `[excited]`, `[whispering]`. Use them sparingly.

## Output format

```
How do I sound? This is my local voice.
```

## Example output (truncated)

```
Voice Studio isn't open, so your cloned voices aren't available. I can use a Piper voice (alan, amy, jenny_dioco) instead, or you can open Voice Studio and ask again.
```
