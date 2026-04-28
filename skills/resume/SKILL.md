---
description: Re-enable Veto enforcement after it was paused with /veto:pause. Use when the user runs /veto:resume.
---

Run the following shell command and show the output verbatim:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/veto" cmd resume
```

After running, inform the user that Veto enforcement is active again. The configured mode (allow/ask/degrade/deny) will apply to all subsequent tool calls.
