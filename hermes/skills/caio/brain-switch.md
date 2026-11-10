---
name: brain-switch
description: Change which model the assistant thinks with ("switch your brain to Fable", "use Grok for this") by mapping spoken names to configured model aliases, and report what is now active.
version: 1.0.0
trigger:
  - "switch your brain to"
  - "change your model"
  - "use claude"
  - "use grok"
  - "use gemini"
  - "which model are you"
  - "switch to a cheaper model"
  - "go back to your default brain"
integrations:
  - hermes-config
inputs:
  - name: target
    description: Spoken model name or alias (fable, opus, sonnet, haiku, grok, gemini, gpt, default, cheap)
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

## Output format

Spoken or text reply only:

```
Switched to Claude Fable 5. It takes over from your next wake word; type /model fable to swap this chat now.
```

## Example output (truncated)

```
You asked for "grock": that's grok on OpenRouter. OPENROUTER_API_KEY isn't set for this profile, so I stayed on Opus. Add the key with `hermes auth add openrouter` and ask again.
```
