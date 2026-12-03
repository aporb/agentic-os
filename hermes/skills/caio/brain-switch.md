---
name: brain-switch
description: Change which model the assistant thinks with ("switch your brain to Fable", "switch to your local brain", "switch to the uncensored API", "which local model should I run") across four quadrants (cloud or local, standard or uncensored), pick the best local model for this machine, and report what is now active.
version: 1.2.0
trigger:
  - "switch your brain to"
  - "change your model"
  - "use claude"
  - "use grok"
  - "use gemini"
  - "which model are you"
  - "switch to a cheaper model"
  - "go back to your default brain"
  - "switch to your local brain"
  - "switch to your cloud brain"
  - "go local"
  - "use qwen"
  - "use gemma"
  - "switch to the uncensored"
  - "use an abliterated model"
  - "go uncensored"
  - "which local model should I run"
  - "best model for my computer"
integrations:
  - hermes-config
  - ollama
  - abliteration-ai
inputs:
  - name: target
    description: 'Spoken model name or alias (fable, opus, sonnet, haiku, grok, gemini, gpt, default, cheap), "local" or "cloud", a local model name (qwen, gemma 4 12b), "uncensored" (cloud API) or "uncensored local"'
    required: true
output_artifact: "none (changes the active profile's model; nothing written to the vault)"
frequency: on-demand
pack: caio
---

## When to run

Different work wants different models. A long research pass earns the most capable model; a quick calendar question doesn't. Switching should take one sentence, not a trip to a settings screen.

## What you'll get

The next answer comes from the model you asked for, and you hear which one it is. Your default stays one sentence away.

## Steps

1. **List what's available.** Run `hermes config get model_aliases` (and `model.aliases`). These names are the only valid targets. The voice-profile setup bridge seeds: `fable`, `opus`, `sonnet`, `haiku` (Anthropic), `grok`, `gemini`, `gpt` (OpenRouter), and `default`.
2. **Map the spoken name.** Match `target` to an alias, case-insensitive, allowing near-misses from speech-to-text ("fable five", "able 5" → `fable`; "grock" → `grok`). If two aliases fit, ask. If none fit, list the aliases in one sentence.
3. **Check credentials before switching.** The alias's provider needs its key (`ANTHROPIC_API_KEY` for anthropic, `OPENROUTER_API_KEY` for openrouter). Check presence only with `hermes auth list` or `hermes status`; never print or read key values. If the key is missing, say which one and don't switch.
4. **Switch.** Run `hermes config set model.default <model>` and `hermes config set model.provider <provider>` for the active profile (`hermes -p <profile> config set …` when not the default profile). Wake-word sessions start fresh, so the next "hey <name>" uses the new model. For the conversation already open, tell the user they can type `/model <alias>` to hot-swap it now.
5. **Confirm.** One sentence: the model now active, and how to go back ("say 'go back to your default brain'"). `default` restores the profile's configured default from `schema/brains.md` if present, otherwise the value the setup bridge recorded.

## Local brain (Ollama)

A local model runs on this machine through Ollama: no API cost, nothing leaves the machine except tool calls that go online (calendar, web). It is slower and weaker at tool use than the cloud brain, so say so once when switching for agentic work.

`L` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/brain_switch.py"
```

1. **Status.** `L status` prints the active brain, whether Ollama is running and which local models are pulled.
2. **Map the request.**
   - "local brain", "go local" → `L local` (last local model used, else the first pulled).
   - A local model name ("qwen", "gemma 4 12b", "Qwen 3.5 9 billion") → `L local <name>`. Drop words like "billion parameters"; "9 billion" means `9b`. If it says several match, ask which.
   - "cloud brain", "go back", "default brain" while local → `L cloud`. It restores the exact cloud model, provider and endpoint that were active before.
   - A cloud alias while local → `L cloud` first, then the cloud steps above.
3. **Switch.** The script saves the cloud settings, then points the profile at Ollama (`model.provider custom`, `model.base_url http://127.0.0.1:11434/v1`). The first switch to a model creates a `<model>-64k` variant with a 64k context, which Hermes needs for tools; it's a config layer, not a download.
4. **Confirm** in one sentence with the model and size, e.g. "Qwen 3.5, 9 billion parameters, running on this machine." Wake-word sessions pick it up on the next wake; type `/model` to swap an open chat.

Errors are plain sentences (Ollama not running, no models pulled, no match): say them as they are. Pulling a model downloads gigabytes, so ask before running `ollama pull <model>` and name its size.

## Pick the best local model for this machine

`M` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/model_pick.py"
```

1. `M` reads GPU memory, RAM and free disk, checks each candidate's real download size in the Ollama registry, and names two picks: the best standard model and the best uncensored one that run fully on the GPU, plus a bigger option that spills into RAM (works, several times slower).
2. Say both picks in one or two sentences with their download sizes, and which one is already pulled.
3. On a yes, `M pull best` or `M pull uncensored` (or `M pull <tag>`), then `L local <tag>` or `L uncensored local`.

## The four quadrants

| | Standard | Uncensored |
|---|---|---|
| **Cloud** | Opus and the aliases above: the strongest | abliteration.ai: DeepSeek V4.1 Flash (`flash`, default) or GLM-5.3 (`v2`), roughly a fifth of Opus pricing |
| **Local** | `L local`: private, free, slower | `L uncensored local`: an abliterated model, private and free |

Uncensored (abliterated) models have their refusal behaviour removed. They're useful when the standard brain refuses legitimate work (security testing your own systems, frank medical or legal questions, private records); they apply no judgment of their own, so yours has to.

- "Switch to the uncensored API" → `L uncensored` (or `L uncensored v2`). It needs `ABLIT_KEY` in the Hermes profile's `.env`, from https://abliteration.ai/console. Check presence only (`L status` shows `uncensored_api_key`); never ask for the key in chat or print it. If it's missing, say where to add it and stay put.
- "Uncensored and local" → `L uncensored local`. If none is pulled, run `M` and offer the uncensored pick.
- `L cloud` from any quadrant restores the everyday cloud brain.
- Confirm with the quadrant, e.g. "Uncensored, in the cloud: DeepSeek V4.1 Flash. Your words go to abliteration.ai." Say where the words go whenever the brain leaves this machine for a provider other than the usual one.

Rules for the uncensored quadrants: no help harming people, no malware against systems the user doesn't own, nothing illegal. When rebuilding an app from a teardown, copy what it does, never its code, name, logo or assets.

## Output format

Spoken or text reply only:

```
Switched to Claude Fable 5. It takes over from your next wake word; type /model fable to swap this chat now.
```

## Example output (truncated)

```
You asked for "grock": that's grok on OpenRouter. OPENROUTER_API_KEY isn't set for this profile, so I stayed on Opus. Add the key with `hermes auth add openrouter` and ask again.
```
