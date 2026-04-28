---
description: Run a Veto installation health check — verifies Node version, data directory, config file, models.json, Claude Code hook wiring, status line, and database access. Use when the user runs /veto:doctor or reports that hooks are not working.
---

Run the following shell command and show the output verbatim:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/veto" doctor
```

If the command exits with a non-zero status, each failing check line starts with ✗ and includes a `→` fix suggestion. Walk the user through each fix in order.

If the command is not found or exits with an error before producing output, tell the user:
- `bin/veto` may not be executable — run `chmod +x bin/veto`
- TypeScript may not be compiled — run `npm run build` inside the plugin directory
- Then re-run `/veto:doctor`
