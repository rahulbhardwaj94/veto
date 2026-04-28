# Veto — Project Context for Claude

This file is auto-loaded by Claude Code. It contains everything needed to continue building Veto without re-pasting the PRD.

---

## What this is

**Veto** is a Claude Code plugin that acts as a cost circuit breaker. It meters every tool call, tracks cumulative spend against configurable budgets, and can hard-stop the session before the bill arrives.

- Plugin name (namespace): `veto` → slash commands are `/veto:status`, `/veto:report`, etc.
- Tagline: *"Bumper-lanes for tokens and dollars, not lines of code."*
- Data dir: `~/.veto/` (usage.db, error.log)
- Config: `.claude/veto.yml` (project) overrides `~/.config/veto/config.yml` (global)

---

## Stack (locked — do not change)

- TypeScript + Node 20 + **npm** (never pnpm)
- ESM throughout (`"type": "module"`, `"module": "NodeNext"`)
- better-sqlite3 for local persistence (no Redis, no external services)
- js-yaml for config parsing
- vitest for tests, ESLint 9 flat config, Prettier

---

## Current build phase

**Phase 0 complete.** Gates passed: `npm run build` ✓, `npm test` ✓
**Phase 1 complete.** Gates passed: 50 tests, 100% coverage (stmts/branches/funcs/lines) on `src/pricing/` and `src/budget/`. `veto calc` CLI works.
**Phase 2 complete.** Gates passed: `veto status` shows seeded data, 100 tests.
**Phase 3 complete.** Gates passed: real spend visible via SessionStart + PostToolUse hooks.
**Phase 4 complete.** Gates passed: 105 tests, `bin/veto-statusline` shows live spend + budget bar.
**Phase 5 complete.** Gates passed: 119 tests, pretool hook returns deny/ask with reason when over budget.
**Phase 6 complete.** Gates passed: 131 tests, degrade mode rewrites Read input + logs model hint.
**Phase 7 complete.** Gates passed: 154 tests, `veto report` shows per-subagent breakdown, SubagentStop hook links sessions.
**Phase 8 complete.** Gates passed: 184 tests, threshold_events table, Slack webhook fires at 80% budget, idempotent.
**Phase 9 complete.** Gates passed: 198 tests, `scripts/install.sh` wires hooks + config in <2 min, `veto install-hooks` / `veto uninstall-hooks` are idempotent.
**Phase 10 complete.** Gates passed: 220 tests, `veto doctor` runs 8 health checks (exits 0/1), `/veto:doctor` skill wired, README rewritten for launch.

**All 10 phases complete — project is ready to ship.**

---

## Build phases (abbreviated)

| Phase | Goal | Gate |
|-------|------|------|
| 0 ✅ | Repo skeleton | `npm build` + `npm test` pass |
| 1 ✅ | `src/pricing/calculate.ts` + `src/budget/window.ts` with tests | 100% coverage on pricing/ and budget/ |
| 2 ✅ | SQLite event log + read-only `/veto:status` | `veto status` shows seeded data |
| 3 ✅ | SessionStart + PostToolUse hooks (allow-only) | Real spend visible in a real session |
| 4 ✅ | Status line (`bin/veto-statusline`) | Live updates in session |
| 5 ✅ | PreToolUse decisions (ask/deny) | Low budget triggers a block with reason |
| 6 ✅ | Degrade mode (`updatedInput` rewriting) | Read rerouted to Haiku in logs |
| 7 ✅ | Subagent attribution + `/veto:report` | Report shows per-subagent breakdown |
| 8 ✅ | Webhooks + thresholds | Slack fires at 80% threshold |
| 9 ✅ | Plugin packaging + install story | Fresh install in <2 min |
| 10 ✅ | Polish for launch | README + GIFs + doctor command |

**Rule: stop at the end of each phase and ask the user to verify before moving on.**

---

## File layout

```
.claude-plugin/plugin.json   plugin manifest (name: "veto")
hooks/hooks.json             hook registrations (SessionStart, Pre/PostToolUse, SubagentStop, SessionEnd)
skills/{status,report,reset,pause,resume,config,why}/SKILL.md
bin/veto                     shell script → dist/cli.js
bin/veto-statusline          shell script → dist/statusline.js
src/cli.ts                   entry point dispatcher
src/statusline.ts            status line entry point
src/pricing/calculate.ts     costUsd() — Phase 1 implements
src/budget/window.ts         fractionUsed() — Phase 1 implements
src/config/index.ts          VetoConfig type + loadConfig()
pricing/models.json          editable price table (NOT compiled — runtime file)
```

---

## Key architectural decisions

- `bin/veto` is a shell script: `exec node "${PLUGIN_ROOT}/dist/cli.js" "$@"`
- `pricing/models.json` lives at plugin root, not in `src/` — users edit it directly
- Hook commands always pass `--safe-mode`: any throw → exit 0 → logs to `~/.veto/error.log`
- `CLAUDE_PLUGIN_ROOT` env var is set by Claude Code in hook context; bin script falls back to `$(dirname $0)/..` for direct invocation

---

## Verified pricing (2026-04-27)

Source: https://platform.claude.com/docs/en/about-claude/pricing

| Model | Input/MTok | Cache hit/MTok | Output/MTok |
|-------|-----------|----------------|-------------|
| claude-opus-4-7 | $5.00 | $0.50 | $25.00 |
| claude-sonnet-4-6 | $3.00 | $0.30 | $15.00 |
| claude-haiku-4-5 | $1.00 | $0.10 | $5.00 |

**Note:** PRD had wrong Haiku prices ($0.80/$0.08/$4) — those are Haiku 3.5. models.json has the correct values.

---

## Pricing math (locked per PRD §5.3)

```ts
export function costUsd(usage: TokenUsage, model: string): number {
  const p = MODELS[model]; // throws if unknown → log + fallback to Opus rate
  return (usage.input_tokens / 1_000_000) * p.input_per_mtok
       + (usage.cached_tokens / 1_000_000) * p.cached_per_mtok
       + (usage.output_tokens / 1_000_000) * p.output_per_mtok;
}
```

---

## Hook JSON schema (from official docs)

**PreToolUse output** (stdout, exit 0):
```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "allow|deny|ask|defer",
    "permissionDecisionReason": "string",
    "updatedInput": {},
    "additionalContext": "string"
  }
}
```

**PostToolUse input fields** (stdin):
- `session_id`, `tool_name`, `tool_input`, `tool_response`, `tool_use_id`, `duration_ms`

**SessionStart input fields**: `session_id`, `transcript_path`, `cwd`, `source` (startup|resume|clear|compact), `model`

---

## Slash commands (locked per PRD §3.5)

`/veto:status`, `/veto:report`, `/veto:reset [task|session]`, `/veto:pause`, `/veto:resume`, `/veto:config`, `/veto:why`

Phase 10 adds: `/veto:doctor`

---

## Phase 1 spec

Implement and fully test:

1. `src/pricing/calculate.ts` — `costUsd(usage, model, models?)` with:
   - known model → correct math
   - unknown model → log warning, fall back to Opus rate
   - zero usage → 0
   - cached token discount math
   - Load `models` from `pricing/models.json` at runtime (use `readFileSync` + `JSON.parse`)

2. `src/budget/window.ts` — `fractionUsed(window, limits)` and `isOverBudget()` with:
   - per_task, per_session, per_day, per_5h rolling window accounting
   - returns 0 when no limit configured for that kind

3. CLI: `veto calc --model <name> --in <n> --out <n> [--cached <n>]` prints a dollar amount

Gate: `npm test` passes with 100% statement coverage on `src/pricing/` and `src/budget/`.
