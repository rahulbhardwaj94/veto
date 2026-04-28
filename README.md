# Veto

> Hard caps on Claude Code spend. Block runaway sessions before the bill arrives.

[![tests](https://img.shields.io/badge/tests-220%20passing-brightgreen)](#build-from-source)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<!-- HERO SCREENSHOT GOES HERE -->
<!-- Capture: a real session showing Veto blocking a tool call with a dollar amount visible.
     Recommended size: 1200x600, dark terminal theme. Place at docs/hero.png -->
<!-- ![Veto blocking a runaway session](docs/hero.png) -->

---

## Why

On March 31, 2026, Anthropic publicly admitted Claude Code users were hitting usage limits faster than expected. The April Pro-plan tightening was reverted within 24 hours after backlash. The pattern is familiar: agent gets stuck in a loop, you step away to grab coffee, you come back to a depleted quota or a $40 surprise.

Claude Code's own `/cost` command shows what you've already spent. `ccusage` and `claude-token-lens` are read-only dashboards. `claude-bumper-lanes` blocks at a threshold — but it counts lines of code edited, which isn't what Anthropic charges you for.

**Veto meters tokens and dollars, attributes spend to the subagent and tool that caused it, and can hard-stop a session before it goes off the rails.**

---

## What it catches

Real scenarios from real sessions:

- **Subagent loops.** A spawned agent re-reading the same module 12 times. Veto blocks at the budget line and tells you which subagent it was.
- **Oversized reads.** A `Read` of an 800KB log file when an `Agent` summary would have done. Veto's `degrade` mode rewrites the call to hint Haiku.
- **Quota cliffs.** Hitting the rolling 5-hour limit at 4:55pm with a deadline at 5pm. Veto warns at 80% so you can finish the task you're on instead of starting a new one you won't finish.
- **Surprise bills on the API plan.** A debug session that should have cost $0.50 burning through $8 of Opus tokens. Veto's per-session budget catches it at $5.

> 💡 *[Headline number / personal anecdote goes here once you have it from self-dogfooding. Example: "Last Tuesday a misconfigured agent burned ₹340 in 4 minutes. Veto caught the next one at ₹40 and asked me first. That's why I built it."]*

---

## What it looks like

The status line shows live spend against your tightest active budget:

<!-- STATUS LINE SCREENSHOT — capture three states (green/amber/red) and composite -->
<!-- ![Status line in green, amber, and red states](docs/statusline.png) -->

`/veto:status` mid-session:

<!-- STATUS COMMAND SCREENSHOT -->
<!-- ![veto:status output](docs/status-command.png) -->

`/veto:report` for a 7-day breakdown by subagent and tool:

<!-- REPORT SCREENSHOT -->
<!-- ![veto:report output showing per-subagent breakdown](docs/report.png) -->

When you cross a budget threshold and you're in `ask` mode, Claude Code surfaces a confirmation prompt with Veto's reason attached. In `deny` mode, the tool call is blocked outright.

---

## Install

Requires **Node.js 20+** and **Claude Code**.

```bash
git clone https://github.com/rahulbhardwaj/veto ~/.claude-plugins/veto
~/.claude-plugins/veto/scripts/install.sh
```

The script:

1. Runs `npm install` and compiles TypeScript
2. Creates `~/.veto/` (data) and `~/.config/veto/config.yml` (default config)
3. Wires hooks and the status line into `~/.claude/settings.json`

Restart Claude Code, then verify:

```
/veto:doctor
```

To remove:

```bash
~/.claude-plugins/veto/scripts/uninstall.sh
```

---

## Configure

Veto merges config in priority order: built-in defaults → `~/.config/veto/config.yml` (global) → `.claude/veto.yml` (per-project, highest priority).

```yaml
# .claude/veto.yml
budgets:
  per_session: 5.00      # USD — resets on session start or /clear
  per_day: 15.00         # rolling 24-hour window
  per_5h_window: 8.00    # rolling 5-hour window (matches Anthropic's quota window)

mode: ask                # allow | ask | deny | degrade

thresholds:
  notify_at: [0.5, 0.8, 0.95]   # webhook fires at 50%, 80%, 95%

attribution:
  by_subagent: true
  by_tool: true
  by_file: false
```

Remove any budget key to disable that limit. Set `mode: allow` to track spend without ever blocking.

### Modes

| Mode | What happens at the limit |
|---|---|
| `allow` | Track and display spend; never block |
| `ask` | Returns `permissionDecision: ask` — Claude shows a confirmation prompt |
| `deny` | Hard-block with a reason message |
| `degrade` | Rewrites `Read` calls to hint a cheaper model (default: Haiku) |

---

## Slash commands

| Command | What it does |
|---|---|
| `/veto:status` | Current session spend, active budgets, top cost contributors |
| `/veto:report` | 7-day Markdown spend report broken down by tool and subagent |
| `/veto:why` | Explain the most recent block or ask decision |
| `/veto:reset task` \| `/veto:reset session` | Reset a budget counter |
| `/veto:pause` \| `/veto:resume` | Toggle enforcement for the rest of this session |
| `/veto:config` | Print active config and which file it came from |
| `/veto:doctor` | Run installation health checks |

---

## Webhooks

Get a Slack message when spend crosses a threshold:

```yaml
webhooks:
  - type: slack
    url_env: VETO_SLACK_WEBHOOK_URL   # name of env var holding the URL
thresholds:
  notify_at: [0.8]
```

```bash
export VETO_SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
```

Each threshold fires at most once per session per budget window. No spam.

---

## Comparison

| Tool | Tracks | Can block? | Attribution |
|---|---|---|---|
| `ccusage` / `claude-token-lens` | Tokens (read-only dashboard) | No | Session-level |
| `claude-bumper-lanes` | Lines of code edited | Yes | None |
| **Veto** | **Tokens + dollars** | **Yes (ask / deny / degrade)** | **Per subagent + per tool** |

If you've used the others: Veto isn't trying to replace dashboards. Run `ccusage` for historical analysis, run Veto for live enforcement. They coexist fine.

---

## How it works

Veto is a Claude Code plugin that wires into the [hooks system](https://code.claude.com/docs/en/hooks):

| Hook | What Veto does |
|---|---|
| `SessionStart` | Opens or resumes the session record, seeds the transcript cursor |
| `PreToolUse` | Checks projected spend against budgets; returns `allow`, `ask`, `deny`, or rewrites the input under `degrade` mode |
| `PostToolUse` | Reads new transcript lines, computes token cost, logs to SQLite |
| `SubagentStop` | Links a spawned agent session to its parent for per-subagent attribution |
| `SessionEnd` | Finalizes the session record, fires any pending webhooks |

A local SQLite database at `~/.veto/usage.db` stores every event. **No data leaves your machine.** No telemetry, no login, no credit card.

### Pricing math

Edit `pricing/models.json` to update rates without recompiling. Verified against [Anthropic's pricing page](https://platform.claude.com/docs/en/about-claude/pricing) on 2026-04-27:

| Model | Input / MTok | Cache hit / MTok | Output / MTok |
|---|---|---|---|
| `claude-opus-4-7` | $5.00 | $0.50 | $25.00 |
| `claude-sonnet-4-6` | $3.00 | $0.30 | $15.00 |
| `claude-haiku-4-5` | $1.00 | $0.10 | $5.00 |

---

## CLI

The `veto` binary works standalone for scripting and CI:

```bash
veto calc --model claude-sonnet-4-6 --in 50000 --cached 20000 --out 8000
veto status
veto report
veto doctor              # exits 1 if any check fails — wire into CI if you want
veto install-hooks       # idempotent
veto uninstall-hooks
```

---

## Build from source

```bash
git clone https://github.com/rahulbhardwaj/veto
cd veto
npm install        # also compiles via the "prepare" hook
npm test           # 220 tests across 12 files
npm run coverage   # coverage report
```

---

## License

MIT. Built by [@rahulbhardwaj](https://github.com/rahulbhardwaj). Issues and PRs welcome.

If Veto saved you a surprise bill, a star on GitHub is the cheapest way to say thanks.