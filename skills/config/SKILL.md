---
description: Print Veto's active configuration and which config file it was loaded from. Use when the user runs /veto:config.
---

Run the following shell command and show the output verbatim:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/veto" cmd config
```

The output shows the active budgets, mode, thresholds, and the path of the config file in use (project-level `.claude/veto.yml` takes priority over global `~/.config/veto/config.yml`).
