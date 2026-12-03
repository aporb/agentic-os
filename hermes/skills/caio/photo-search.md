---
name: photo-search
description: Find any photo on this machine by what's in it ("the whiteboard from the offsite", "burger shots") by captioning photos once with a local vision model, then searching the captions.
version: 1.0.0
trigger:
  - "find the photo"
  - "find a picture of"
  - "search my photos"
  - "index my photos"
  - "where is that screenshot"
integrations:
  - ollama
  - sqlite-fts5
inputs:
  - name: request
    description: 'What the photo shows ("dog on a beach"), or "index" with optional folders'
    required: true
output_artifact: "none (index at ~/.hermes/agentic-os/photos.db; results on the Console's Library page)"
frequency: on-demand
pack: caio
---

## When to run

File names like `IMG_0042.jpg` say nothing. This finds a photo by its content, entirely on this machine.

## What you'll get

The matching photos with their captions and paths, and the same results on the Console's **Library** page.

## Steps

`P` below is:

```bash
python "{{AGENTIC_OS_DIR}}/scripts/photo_index.py"
```

1. **Search.** `P search <words>` (content words: objects, places, colours, visible text). Give the top three as "name: caption" and point to the Library page for the rest. If nothing matches, try one synonym, then say so.
2. **Index.** `P status` shows how many are indexed. `P index` captions new photos in Pictures, OneDrive Pictures, Desktop and Downloads; `P index "<folder>"` for others. Each photo takes from a few seconds to a couple of minutes on the local model, so for more than about 50 new photos, say how long it will take and run it in the background (`--limit N` for a first batch).
3. Online-only OneDrive files are skipped because they aren't on disk; the user can mark the folder "Always keep on this device" to include them.

## Rules

- Captions come from a local model through Ollama. Never send photos to a cloud service for indexing.
- Show file paths only to the user on this machine.

## Output format

```
Found 4. Best: IMG_0042.jpg, a double cheeseburger on a wooden board. All of them are on the Library page.
```

## Example output (truncated)

```
Nothing indexed yet. Indexing 120 photos takes about 20 minutes on your GPU. Start now in the background?
```
