---
name: image-video-generation
description: Make images and short videos on request with the Higgsfield API (pay per job, no subscription) and save them locally, including turning a generated or existing photo into a video.
version: 1.0.0
trigger:
  - "generate an image"
  - "make an image of"
  - "make a video of"
  - "turn this into a video"
  - "create a thumbnail"
  - "higgsfield"
integrations:
  - higgsfield-api
inputs:
  - name: prompt
    description: What to make, plus any size, count or starting image
    required: true
output_artifact: "~/Pictures/Agentic OS/Higgsfield/<timestamp>-<prompt>.(jpg|png|mp4)"
frequency: on-demand
pack: cmo
---

## When to run

Thumbnails, ad variations, a hero image for a landing page, a five-second product clip. Paying per job beats another monthly subscription.

## What you'll get

Files saved on this machine (Higgsfield deletes its copies after 7 days), with their paths.

## Steps

`H` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/higgsfield.py"
```

1. **Check the key.** `H check`. If false, tell the user to create a key at https://console.higgsfield.ai (API keys) and add `HF_KEY=<key id>:<key secret>` to the Hermes profile's `.env` themselves. Never ask for the key in chat.
2. **Shape the prompt.** Subject, setting, light, style, framing, in one or two sentences. Pick the aspect from the use: 16:9 thumbnails and web heroes, 9:16 reels and stories, 1:1 social posts.
3. **Confirm the spend once per request.** Every job costs credits; say what you're about to make ("4 images, 16:9, 1080p") and go on a yes. Higgsfield shows prices in its console; don't guess them.
4. **Image.** `H image "<prompt>" --aspect 16:9 --count 4` (`--resolution 720p` is cheaper).
5. **Video.** It starts from an image: `H video "<what moves and how>" --image "<file or https url>" --duration 6`. Use a file from step 4 or one from the photo library (`photo-search`).
6. **Other models.** Any catalog model: `H run <endpoint-id> '<json body>'` with fields from that model's page at https://docs.higgsfield.ai/docs/models.
7. **Report** the saved paths in one line. A job still running after 10 minutes returns its request id; `H status <id>` picks it up later.

## Rules

- No images of real, identifiable people without their consent, and nothing sexual, violent or deceptive (fake news photos, fake endorsements). Higgsfield's filter rejects some prompts (`nsfw`); say so plainly and offer a different prompt.
- Copy what a style does, never a brand's logo or trademark.

## Output format

```
Saved 4 images to Pictures\Agentic OS\Higgsfield (springer spaniel drinking a protein shake in a gym).
```

## Example output (truncated)

```
No Higgsfield key yet. Create one at console.higgsfield.ai → API keys, add HF_KEY=<id>:<secret> to your Hermes .env, and ask again.
```
