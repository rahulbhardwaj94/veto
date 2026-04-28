---
description: Generate a Markdown spend report for the last 7 days, suitable for a manager email. Use when the user runs /veto:report.
---

Run the following shell command and show the output verbatim:

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/veto" cmd report
```

If the command fails, tell the user that Veto is not yet initialized and they should check their install with `/veto:doctor`.
