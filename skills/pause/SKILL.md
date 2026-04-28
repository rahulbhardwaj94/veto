---
description: Pause Veto enforcement for the rest of this session. Veto will keep logging but will not block or ask. Use when the user runs /veto:pause.
---

Run the following shell command and show the output verbatim:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/veto" cmd pause
```

After running, inform the user that Veto enforcement is paused for this session. Logging continues but no blocks or asks will be issued. They can re-enable with `/veto:resume`.
