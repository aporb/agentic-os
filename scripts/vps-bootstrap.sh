#!/usr/bin/env bash
# Prepare a fresh Ubuntu VPS (24.04+) to run Agentic OS around the clock, reachable
# only over your Tailscale network. Used by the `remote-access` skill.
#
#   curl -fsSL <raw url of this file> -o vps-bootstrap.sh   # or paste it into the provider's web console
#   sudo bash vps-bootstrap.sh [--with-ollama] [--repo <git url>] [--user <name>]
#
# What it does, in order (safe to re-run):
#   1. apt update + upgrade, base packages (git, jq, python3, curl, ufw)
#   2. Node.js 22 (NodeSource)
#   3. Tailscale, then `tailscale up --ssh` (prints a login link: open it on your laptop or phone)
#   4. Firewall: everything closed on the public interface except SSH; all open on tailscale0
#   5. Optional: Ollama for local models (--with-ollama; a GPU-less VPS runs small models slowly)
#   6. Clones Agentic OS for the chosen user and prints the remaining steps
#
# It never touches API keys. Add those afterwards in the Hermes profile's .env over Tailscale SSH.

set -euo pipefail

REPO="https://github.com/aporb/agentic-os.git"
WITH_OLLAMA=0
APP_USER="${SUDO_USER:-root}"

while [ $# -gt 0 ]; do
  case "$1" in
    --with-ollama) WITH_OLLAMA=1 ;;
    --repo) REPO="$2"; shift ;;
    --user) APP_USER="$2"; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo bash $0)." >&2; exit 1; }
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || echo "! Not Ubuntu ($PRETTY_NAME). Continuing, but only Ubuntu is tested." >&2

step() { printf '\n\033[36m▸\033[0m %s\n' "$1"; }
ok()   { printf '\033[32m✓\033[0m %s\n' "$1"; }

step "System update"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get install -y -q git jq curl ca-certificates python3 python3-venv python3-pip ufw
ok "packages up to date"

step "Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi
ok "node $(node -v)"

step "Tailscale"
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
if ! tailscale status >/dev/null 2>&1; then
  echo "Open the link below on your laptop or phone and sign in to your Tailscale account:"
  tailscale up --ssh
fi
TS_NAME="$(tailscale status --json | jq -r '.Self.DNSName' | sed 's/\.$//')"
ok "on your tailnet as $TS_NAME"

step "Firewall"
ufw allow in on tailscale0 >/dev/null
ufw allow OpenSSH >/dev/null
ufw --force default deny incoming >/dev/null
ufw --force enable >/dev/null
ok "public ports closed except SSH; Tailscale open"

if [ "$WITH_OLLAMA" -eq 1 ]; then
  step "Ollama"
  command -v ollama >/dev/null || curl -fsSL https://ollama.com/install.sh | sh
  ok "ollama $(ollama --version 2>/dev/null | awk '{print $NF}')"
fi

step "Agentic OS"
HOME_DIR="$(getent passwd "$APP_USER" | cut -d: -f6)"
APP_DIR="$HOME_DIR/agentic-os"
if [ -d "$APP_DIR/.git" ]; then
  sudo -u "$APP_USER" git -C "$APP_DIR" pull --ff-only || true
else
  sudo -u "$APP_USER" git clone "$REPO" "$APP_DIR"
fi
ok "code at $APP_DIR"

cat <<EOF

Server ready. From your laptop (with Tailscale running), finish with:

  ssh $APP_USER@$TS_NAME
  # 1. Install Hermes Agent: https://github.com/NousResearch/hermes-agent (follow its Linux install)
  # 2. Add your API keys to the Hermes profile's .env (never paste them into a chat)
  # 3. Install the Console:   bash ~/agentic-os/hermes/install.sh
  # 4. Publish it on your tailnet only:
  sudo tailscale serve --bg 18443

Then open https://$TS_NAME/?t=<token> from any device on your tailnet
(the token is in ~/.hermes/agentic-os/token on the server).
EOF
