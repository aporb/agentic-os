---
name: rebuild-from-teardown
description: Build an original app or page from a saved teardown, show each phase live on the Brain view, test it in a headless browser, then open it in its own window.
version: 1.1.0
trigger:
  - "build me one like"
  - "build me a version of"
  - "rebuild it"
  - "make my own version of"
  - "build something similar to"
integrations:
  - vault-sqlite-fts5
  - headless-chrome
inputs:
  - name: teardown
    description: The teardown to build from (slug or target name). If none exists yet, run the teardown skill first.
    required: true
  - name: scope
    description: 'What to build, e.g. "the notes app with folders, pins and rich text" or "just the scroll effect"'
    required: false
output_artifact: "builds/<slug>/"
frequency: on-demand
pack: cto
---

# Rebuild from teardown

## When to run

The user asks for "one like it" after a teardown, or names a site or app they want their own version of. If `wiki/teardowns/<slug>.md` doesn't exist, run the `teardown` skill first, then come back here.

## Ground rules

- The result is an original build. Own code, own copy, own assets, own name. Never copy source, images, icons, fonts or branding from the target.
- Match features and feel, not pixels.
- Ask before anything that costs money or installs global software.

## Progress on the Brain view

Every build reports its phases to the Console so the user can watch it on the Brain view (`http://127.0.0.1:18443/`). `B` below is:

```bash
"{{REA_NODE}}" "{{AGENTIC_OS_DIR}}/scripts/build-status.mjs"
```

| When | Run |
|------|-----|
| Before scaffolding | `B start <slug> --title "<what you're building>" --from <teardown-slug> --dir "<build dir>"` |
| Each phase starts | `B phase scaffold\|code\|test\|launch "<one short line>"` |
| Something worth showing | `B log "<one short line>"` (e.g. "folders and pins work", "fixed bold toggle") |
| Handed over | `B done --url <url> "<one-line summary>"` |
| Gave up | `B fail "<what broke>"` |

Keep log lines short and concrete. Never log secrets or file contents.

## Steps

1. **Blueprint.** Read the teardown. List the features to build (from The answer and the user's scope), the stack to use (prefer what the teardown found when it's free and sensible) and what to leave out. Confirm the list with the user in one or two sentences when the scope is vague. Then run `B start`.
2. **Scaffold** (`B phase scaffold`) in `<vault>/builds/<slug>/`, or a path the user names. Keep it small: one framework, no accounts, local storage unless the user wants a backend.
3. **Code** (`B phase code`) the features in order of the blueprint. Keep a `README.md` with what it does, how to run it and which teardown it came from.
4. **Test** (`B phase test`) in a headless browser before handing over: load it, exercise each feature on the list, take a screenshot. Fix what fails. Don't hand over a build you haven't run.
5. **Launch** (`B phase launch`). Start it in the background on a free local port and wait until the URL answers. Run `B done --url <url> "<summary>"`.
6. **Open it in its own window**: `B open <url>`. That launches it as a standalone app window (Chrome or Edge `--app` mode, no tabs or address bar), falling back to the default browser. Do this when the user asked you to open it, or right after the build when they're there to see it. If they say "open my <app>" later, start it again from its README, then `B open <url>`.
7. **Report** in two or three spoken sentences: what was built, what was left out, where it lives. Add a line to the teardown note under a `## Builds` heading linking `builds/<slug>/README.md`.

Say what phase you're on when you start each one, the same words the Brain view shows.
