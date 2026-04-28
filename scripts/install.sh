#!/bin/sh
# Veto install script.
# Usage: scripts/install.sh
# Installs dependencies, builds TypeScript, creates ~/.veto/, seeds global config,
# and wires Claude Code hooks.
set -e

PLUGIN_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PLUGIN_ROOT"

# ── Prerequisites ─────────────────────────────────────────────────────────────
command -v node >/dev/null 2>&1 || {
  echo "Error: node not found. Install Node.js 20+ from https://nodejs.org" >&2
  exit 1
}

NODE_MAJOR=$(node --version | sed 's/v\([0-9]*\).*/\1/')
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js 20+ required (found $(node --version))." >&2
  exit 1
fi

echo "Installing Veto from ${PLUGIN_ROOT} ..."

# ── Dependencies + build ──────────────────────────────────────────────────────
echo "  [1/4] Installing dependencies..."
npm install --silent

echo "  [2/4] Building TypeScript..."
npm run build --silent

# ── Data directory ────────────────────────────────────────────────────────────
mkdir -p "$HOME/.veto"

# ── Default global config ─────────────────────────────────────────────────────
echo "  [3/4] Configuring..."
CONFIG_DIR="$HOME/.config/veto"
CONFIG_FILE="$CONFIG_DIR/config.yml"
if [ ! -f "$CONFIG_FILE" ]; then
  mkdir -p "$CONFIG_DIR"
  cp "$PLUGIN_ROOT/config.example.yml" "$CONFIG_FILE"
  echo "        Created default config: $CONFIG_FILE"
else
  echo "        Config already exists: $CONFIG_FILE (untouched)"
fi

# ── Executable permissions ────────────────────────────────────────────────────
chmod +x "$PLUGIN_ROOT/bin/veto" "$PLUGIN_ROOT/bin/veto-statusline"

# ── Wire Claude Code hooks ────────────────────────────────────────────────────
echo "  [4/4] Wiring Claude Code hooks..."
node "$PLUGIN_ROOT/dist/cli.js" install-hooks --plugin-root "$PLUGIN_ROOT"

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo "Veto installed successfully!"
echo ""
echo "  Data dir : ~/.veto/"
echo "  Config   : $CONFIG_FILE"
echo "  Budgets  : \$5/session · \$15/day · \$8/5h  (edit config to change)"
echo ""
echo "Restart Claude Code to activate hooks and the status line."
echo ""
echo "Quick start:"
echo "  veto status   — current session spend vs budgets"
echo "  veto report   — 7-day summary by tool and subagent"
echo ""
