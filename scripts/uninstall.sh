#!/bin/sh
# Veto uninstall script.
# Usage: scripts/uninstall.sh
# Removes Claude Code hook registrations and optionally deletes ~/.veto/ data.
set -e

PLUGIN_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PLUGIN_ROOT"

echo "Uninstalling Veto..."

# Remove hook registrations from ~/.claude/settings.json
if [ -f "$PLUGIN_ROOT/dist/cli.js" ]; then
  node "$PLUGIN_ROOT/dist/cli.js" uninstall-hooks
else
  echo "Note: dist/ not built — skipping hook removal. Remove hooks manually from ~/.claude/settings.json."
fi

# Offer to delete spend data
printf "\nDelete spend data at ~/.veto/ ? [y/N] "
read -r REPLY
if [ "$REPLY" = "y" ] || [ "$REPLY" = "Y" ]; then
  rm -rf "$HOME/.veto"
  echo "Deleted ~/.veto/"
else
  echo "Kept ~/.veto/ (delete manually if desired)"
fi

echo ""
echo "Veto uninstalled. Restart Claude Code to deactivate hooks."
