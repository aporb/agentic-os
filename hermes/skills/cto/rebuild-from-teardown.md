---
name: rebuild-from-teardown
description: Build an original app or page from a saved teardown, test it in a headless browser, then hand it over with one launch command.
version: 1.0.0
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

## Steps

1. **Blueprint.** Read the teardown. List the features to build (from The answer and the user's scope), the stack to use (prefer what the teardown found when it's free and sensible) and what to leave out. Confirm the list with the user in one or two sentences when the scope is vague.
2. **Scaffold** in `<vault>/builds/<slug>/`, or a path the user names. Keep it small: one framework, no accounts, local storage unless the user wants a backend.
3. **Code** the features in order of the blueprint. Keep a `README.md` with what it does, how to run it and which teardown it came from.
4. **Test** in a headless browser before handing over: load it, exercise each feature on the list, take a screenshot. Fix what fails. Don't hand over a build you haven't run.
5. **Launch.** Start it and give the user the URL, or the one command to start it again. Offer to open it.
6. **Report** in two or three spoken sentences: what was built, what was left out, where it lives. Add a line to the teardown note under a `## Builds` heading linking `builds/<slug>/README.md`.

## Progress

Long builds: say what step you're on when you start each one (scaffold, code, test, launch). The Brain view picks up the teardown; builds are reported in your replies.
