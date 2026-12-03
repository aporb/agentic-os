---
name: remote-access
description: Reach the Console and the assistant from your phone or another computer over a private Tailscale network, either from this machine or from an always-on VPS that keeps running with your laptop shut.
version: 1.0.0
trigger:
  - "open my console on my phone"
  - "access this from anywhere"
  - "set up remote access"
  - "run this on a server"
  - "keep it running when my laptop is closed"
  - "set up a vps"
  - "connect with tailscale"
integrations:
  - tailscale
  - bash-ssh
inputs:
  - name: where
    description: '"this machine" (reach it from other devices while it is on) or "vps" (always on, runs on a rented server)'
    required: false
output_artifact: "none (prints a private tailnet URL)"
frequency: on-demand
pack: cto
---

## When to run

The system lives on one desk. You want it from a coffee shop, from your phone, or running while the laptop is shut. Tailscale gives every device you own a private network; nothing is exposed to the public internet.

## What you'll get

A private address like `https://desk.your-tailnet.ts.net` that opens the Console on any device signed into your Tailscale account, and nowhere else.

## Pick the path

| Path | Good for | Cost |
|------|----------|------|
| **This machine** | Phone or laptop access while this computer is on | free |
| **VPS** | Always on, survives a closed laptop | a small server, ~2 vCPU / 8 GB RAM; local models there are small and slow without a GPU, so pair it with a cloud brain |

Ask which one if the request doesn't say. Recommend "this machine" first when the computer is a desktop that stays on.

## Steps: this machine

1. **Check Tailscale.** `tailscale status`. If the command is missing, ask before installing: Windows `winget install --id Tailscale.Tailscale -e`, macOS `brew install --cask tailscale`, Linux `curl -fsSL https://tailscale.com/install.sh | sh`. The user signs in themselves in the window or link it opens.
2. **Publish the Console on the tailnet only.** `tailscale serve --bg 18443`. The Console stays bound to 127.0.0.1; Tailscale proxies it with HTTPS. Never use `tailscale funnel`, which opens it to the whole internet.
3. **Give the address.** `tailscale serve status` shows the `https://<machine>.<tailnet>.ts.net` URL. The Console needs its session token: tell the user to open `<url>/?t=<token>`, where the token is in `~/.hermes/agentic-os/token`. Say where the token lives rather than reading it into a chat that leaves the machine.
4. **Phone.** Install Tailscale on the phone, sign into the same account, open the URL.

To stop: `tailscale serve --https=443 off`.

## Steps: VPS

1. **Rent a server.** Any provider with Ubuntu 24.04 or later; 2 vCPU / 8 GB RAM is plenty for the Console plus a cloud brain. Pick the region with the lowest latency to the user. Don't buy anything for the user; they sign up and pay themselves.
2. **Bootstrap.** In the provider's web console (or SSH as root), copy `{{AGENTIC_OS_DIR}}/scripts/vps-bootstrap.sh` over (paste it, or download it from the user's repo) and run `sudo bash vps-bootstrap.sh` (add `--with-ollama` for local models). It updates the system, installs Node 22 and Tailscale, prints a Tailscale login link for the user to open, closes every public port except SSH, and clones Agentic OS.
3. **Finish over Tailscale SSH.** `ssh <user>@<server>.<tailnet>.ts.net`, install Hermes Agent per its docs, have the user add API keys to the profile's `.env` themselves, run `bash ~/agentic-os/hermes/install.sh`, then `sudo tailscale serve --bg 18443`.
4. **Confirm** with the URL and one line on what keeps running: crons, the gateway, and the Console stay up with the laptop shut.

## Rules

- Tailnet only. Never `tailscale funnel`, never open port 18443 publicly, never bind the Console to 0.0.0.0.
- Keys never travel through chat. The user pastes them into `.env` on the server.
- The VPS bootstrap pipes vendor install scripts (NodeSource, Tailscale, and Ollama with `--with-ollama`) from the internet into `bash`/`sh` as root. They are not version-pinned. Read `{{AGENTIC_OS_DIR}}/scripts/vps-bootstrap.sh` before running it.
- Ask before installing Tailscale or anything else on this machine.

## Output format

```
Done. Open https://desk.tail1234.ts.net/?t=<your token> on any device signed into Tailscale. The token is in ~/.hermes/agentic-os/token.
```

## Example output (truncated)

```
Tailscale isn't installed here. Want me to install it with winget? You'll sign in yourself in the window that opens.
```
