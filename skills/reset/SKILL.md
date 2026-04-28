---
description: Reset Veto budget counters. Accepts "task" or "session" as argument. Use when the user runs /veto:reset task or /veto:reset session.
---

The user provided: "$ARGUMENTS"

Run the following shell command and show the output verbatim:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/veto" cmd reset "$ARGUMENTS"
```

Valid arguments are `task` (resets per-task spend) and `session` (resets session counters). If no argument is provided or the argument is invalid, tell the user the valid options.
