import { createInterface } from 'node:readline';
import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installHooks, uninstallHooks } from './install/hooks.js';
import { runDoctor, renderDoctor } from './doctor/check.js';
import { costUsd, resolveModel } from './pricing/calculate.js';
import {
  openDb,
  insertEvent,
  getSessionSummary,
  getSince,
  getLatestSessionId,
  upsertSession,
  getSession,
  updateSessionLastLine,
  linkSubagent,
  getReport,
  getFiredThresholds,
  recordThresholdFired,
} from './db/index.js';
import { renderReport } from './report/render.js';
import { buildWindowSpends, findCrossedThresholds, formatSlackMessage } from './notify/threshold.js';
import { postSlackWebhook } from './notify/webhook.js';
import { renderStatus } from './status/render.js';
import { loadConfig } from './config/index.js';
import { readUsageSince } from './hooks/transcript.js';
import { checkBudget } from './budget/check.js';
import { degradeInput, type DegradeResult } from './budget/degrade.js';
import { mostConstrainedWindow, isOverBudget, fractionUsed, type WindowState } from './budget/window.js';

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  return new Promise((resolve) => {
    let data = '';
    const rl = createInterface({ input: process.stdin });
    rl.on('line', (line) => {
      data += line + '\n';
    });
    rl.on('close', () => resolve(data));
  });
}

function logError(err: unknown): void {
  try {
    const dir = join(homedir(), '.veto');
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      join(dir, 'error.log'),
      `${new Date().toISOString()} ${String(err)}\n`,
    );
  } catch {
    // ignore log failures — never crash the user's session
  }
}

function parseCalcArgs(args: string[]): {
  model: string;
  input: number;
  output: number;
  cached: number;
} {
  let model = '';
  let input = 0;
  let output = 0;
  let cached = 0;

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--model':
        model = args[++i] ?? '';
        break;
      case '--in':
        input = parseInt(args[++i] ?? '0', 10);
        break;
      case '--out':
        output = parseInt(args[++i] ?? '0', 10);
        break;
      case '--cached':
        cached = parseInt(args[++i] ?? '0', 10);
        break;
    }
  }

  return { model, input, output, cached };
}

function cmdDoctor(): void {
  const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const report = runDoctor(pluginRoot);
  process.stdout.write(renderDoctor(report) + '\n');
  if (!report.allOk) process.exitCode = 1;
}

function cmdReport(): void {
  const db = openDb();
  const sinceMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const data = getReport(sinceMs, db);
  process.stdout.write(renderReport(data) + '\n');
}

function cmdStatus(): void {
  const db = openDb();
  const sessionId =
    process.env.CLAUDE_SESSION_ID ?? getLatestSessionId(db) ?? '(none)';

  if (sessionId === '(none)') {
    process.stdout.write(
      'No data yet — run `veto seed` to populate test data, or start a Claude Code session.\n',
    );
    return;
  }

  const now = Date.now();
  const session = getSessionSummary(sessionId, db);
  const day = getSince(now - 24 * 60 * 60 * 1000, db);
  const window5h = getSince(now - 5 * 60 * 60 * 1000, db);
  const config = loadConfig();

  process.stdout.write(
    renderStatus({ sessionId, session, day, window5h, config }) + '\n',
  );
}

// Realistic demo events seeded for gate verification
const SEED_EVENTS = [
  { tool_name: 'Bash',  model: 'claude-sonnet-4-6', input_tokens: 8_000,  cached_tokens: 2_000, output_tokens: 3_500, cost_usd: 0.0795 },
  { tool_name: 'Read',  model: 'claude-sonnet-4-6', input_tokens: 12_000, cached_tokens: 8_000, output_tokens: 1_200, cost_usd: 0.0564 },
  { tool_name: 'Edit',  model: 'claude-sonnet-4-6', input_tokens: 6_500,  cached_tokens: 4_000, output_tokens: 2_800, cost_usd: 0.0627 },
  { tool_name: 'Bash',  model: 'claude-sonnet-4-6', input_tokens: 4_000,  cached_tokens: 3_500, output_tokens: 900,  cost_usd: 0.0282 },
  { tool_name: 'Write', model: 'claude-sonnet-4-6', input_tokens: 9_000,  cached_tokens: 6_000, output_tokens: 4_100, cost_usd: 0.0963 },
] as const;

function cmdSeed(): void {
  const db = openDb();
  const sessionId = 'seed-demo-session';
  const now = Date.now();

  for (let i = 0; i < SEED_EVENTS.length; i++) {
    const e = SEED_EVENTS[i];
    insertEvent(
      {
        session_id: sessionId,
        tool_use_id: `seed-uid-${i}`,
        tool_name: e.tool_name,
        model: e.model,
        input_tokens: e.input_tokens,
        cached_tokens: e.cached_tokens,
        output_tokens: e.output_tokens,
        cost_usd: e.cost_usd,
        ts: now - (SEED_EVENTS.length - i) * 60_000,
      },
      db,
    );
  }

  const total = SEED_EVENTS.reduce((s, e) => s + e.cost_usd, 0);
  process.stdout.write(
    `Seeded ${SEED_EVENTS.length} events (session: ${sessionId}, total: $${total.toFixed(4)})\n` +
    `Run \`veto status\` to inspect.\n`,
  );
}

interface PreToolPayload {
  session_id: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

function preToolOutput(decision: string, reason?: string, degrade?: DegradeResult): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      ...(reason ? { permissionDecisionReason: reason } : {}),
      ...(degrade?.updatedInput ? { updatedInput: degrade.updatedInput } : {}),
      ...(degrade?.additionalContext ? { additionalContext: degrade.additionalContext } : {}),
    },
  });
}

async function hookPreTool(raw: string): Promise<void> {
  if (!raw.trim()) {
    process.stdout.write(preToolOutput('allow'));
    return;
  }

  const payload = JSON.parse(raw) as PreToolPayload;
  const db = openDb();
  const now = Date.now();

  const session = getSessionSummary(payload.session_id, db);
  const day = getSince(now - 24 * 60 * 60 * 1000, db);
  const window5h = getSince(now - 5 * 60 * 60 * 1000, db);
  const config = loadConfig();

  if (config.mode === 'degrade') {
    const windows: WindowState[] = [
      { kind: 'session', key: 'session', cost_usd: session.cost_usd },
      { kind: 'day',     key: 'day',     cost_usd: day.cost_usd },
      { kind: '5h',      key: '5h',      cost_usd: window5h.cost_usd },
    ];
    const worst = mostConstrainedWindow(windows, config.budgets);
    if (worst && isOverBudget(worst, config.budgets)) {
      const fraction = fractionUsed(worst, config.budgets);
      const result = degradeInput(
        payload.tool_name ?? '',
        payload.tool_input ?? {},
        config,
        fraction,
      );
      logError(
        `DEGRADE ${payload.tool_name ?? 'unknown'}: budget at ${(fraction * 100).toFixed(0)}%` +
        (result.updatedInput ? ` | updatedInput: ${JSON.stringify(result.updatedInput)}` : '') +
        ` | hint: ${config.degrade_to ?? 'claude-haiku-4-5'}`,
      );
      process.stdout.write(preToolOutput('allow', undefined, result));
      return;
    }
    process.stdout.write(preToolOutput('allow'));
    return;
  }

  const { decision, reason } = checkBudget(
    session.cost_usd,
    day.cost_usd,
    window5h.cost_usd,
    config,
  );

  process.stdout.write(preToolOutput(decision, reason || undefined));
}

interface SessionStartPayload {
  session_id: string;
  model?: string;
  transcript_path?: string;
  cwd?: string;
}

interface PostToolPayload {
  session_id: string;
  tool_name?: string;
  tool_use_id?: string;
}

async function hookSessionStart(raw: string): Promise<void> {
  if (!raw.trim()) return;
  const payload = JSON.parse(raw) as SessionStartPayload;
  const transcriptPath = payload.transcript_path ?? '';
  // Seed last_line to current transcript length so we only count future messages,
  // not the entire history of this transcript file.
  const { lastLine } = readUsageSince(transcriptPath, 0);
  upsertSession({
    session_id: payload.session_id,
    model: payload.model ?? 'claude-sonnet-4-6',
    transcript_path: transcriptPath,
    cwd: payload.cwd,
    started_at: Date.now(),
    last_line: lastLine,
  });
}

interface SubagentStopPayload {
  session_id: string;
  subagent_session_id?: string;
}

async function hookSubagentStop(raw: string): Promise<void> {
  if (!raw.trim()) return;
  const payload = JSON.parse(raw) as SubagentStopPayload;
  if (payload.session_id && payload.subagent_session_id) {
    linkSubagent(payload.session_id, payload.subagent_session_id);
  }
}

async function hookPostTool(raw: string): Promise<void> {
  if (!raw.trim()) return;
  const payload = JSON.parse(raw) as PostToolPayload;
  const db = openDb();
  const session = getSession(payload.session_id, db);
  if (!session) return; // no SessionStart seen — skip silently

  const { usage, lastLine } = readUsageSince(session.transcript_path, session.last_line);

  const tokenUsage = {
    input_tokens: usage.input_tokens + usage.cache_creation_input_tokens,
    cached_tokens: usage.cache_read_input_tokens,
    output_tokens: usage.output_tokens,
  };
  const cost = costUsd(tokenUsage, session.model);

  insertEvent(
    {
      session_id: payload.session_id,
      tool_use_id: payload.tool_use_id,
      tool_name: payload.tool_name ?? 'unknown',
      model: session.model,
      input_tokens: tokenUsage.input_tokens,
      cached_tokens: tokenUsage.cached_tokens,
      output_tokens: tokenUsage.output_tokens,
      cost_usd: cost,
      ts: Date.now(),
    },
    db,
  );

  updateSessionLastLine(payload.session_id, lastLine, db);

  // Fire threshold webhooks if any budget fraction just crossed a notify_at level.
  const config = loadConfig();
  if (config.webhooks?.length && config.thresholds.notify_at.length) {
    const now2 = Date.now();
    const sessionSummary = getSessionSummary(payload.session_id, db);
    const daySummary = getSince(now2 - 24 * 60 * 60 * 1000, db);
    const summary5h = getSince(now2 - 5 * 60 * 60 * 1000, db);
    const windows = buildWindowSpends(
      sessionSummary.cost_usd,
      daySummary.cost_usd,
      summary5h.cost_usd,
      config,
    );

    for (const wh of config.webhooks) {
      if (wh.type !== 'slack' || !wh.url_env) continue;
      const url = process.env[wh.url_env];
      if (!url) continue;

      for (const win of windows) {
        const fraction = win.cost_usd / win.limit_usd;
        const fired = getFiredThresholds(payload.session_id, win.kind, db);
        const crossed = findCrossedThresholds(fraction, config.thresholds.notify_at, fired);
        for (const threshold of crossed) {
          recordThresholdFired(payload.session_id, win.kind, threshold, db);
          const msg = formatSlackMessage({
            threshold,
            fraction,
            cost_usd: win.cost_usd,
            limit_usd: win.limit_usd,
            window_kind: win.kind,
          });
          await postSlackWebhook(url, msg).catch((err: unknown) => logError(err));
        }
      }
    }
  }
}

async function main(): Promise<void> {
  const [, , command, subcommand] = process.argv;

  try {
    switch (command) {
      case 'hook': {
        const raw = await readStdin();
        switch (subcommand) {
          case 'pretool':
            await hookPreTool(raw);
            break;
          case 'session-start':
            await hookSessionStart(raw);
            break;
          case 'posttool':
            await hookPostTool(raw);
            break;
          case 'subagent-stop':
            await hookSubagentStop(raw);
            break;
        }
        break;
      }

      case 'calc': {
        const { model, input, output, cached } = parseCalcArgs(process.argv.slice(3));
        if (!model) {
          process.stderr.write(
            'Usage: veto calc --model <name> --in <n> --out <n> [--cached <n>]\n',
          );
          process.exit(1);
        }
        const cost = costUsd(
          { input_tokens: input, cached_tokens: cached, output_tokens: output },
          model,
        );
        process.stdout.write(`$${cost.toFixed(6)}\n`);
        break;
      }

      case 'status':
        cmdStatus();
        break;

      case 'seed':
        cmdSeed();
        break;

      case 'report':
        cmdReport();
        break;

      case 'cmd':
        if (subcommand === 'status') {
          cmdStatus();
        } else if (subcommand === 'report') {
          cmdReport();
        } else if (subcommand === 'doctor') {
          cmdDoctor();
        } else {
          process.stdout.write(`veto cmd: unknown subcommand '${subcommand ?? ''}'\n`);
        }
        break;

      case 'doctor':
        cmdDoctor();
        break;

      case 'install-hooks': {
        const iArgs = process.argv.slice(3);
        let pluginRoot: string | undefined;
        let settingsPath: string | undefined;
        for (let i = 0; i < iArgs.length; i++) {
          if (iArgs[i] === '--plugin-root') pluginRoot = iArgs[++i];
          if (iArgs[i] === '--settings')    settingsPath = iArgs[++i];
        }
        if (!pluginRoot) {
          pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
        }
        installHooks(pluginRoot, settingsPath);
        process.stdout.write(`Veto hooks installed (plugin root: ${pluginRoot})\n`);
        break;
      }

      case 'uninstall-hooks': {
        const uArgs = process.argv.slice(3);
        let uSettingsPath: string | undefined;
        for (let i = 0; i < uArgs.length; i++) {
          if (uArgs[i] === '--settings') uSettingsPath = uArgs[++i];
        }
        uninstallHooks(uSettingsPath);
        process.stdout.write('Veto hooks removed from ~/.claude/settings.json\n');
        break;
      }

      default:
        if (command) {
          process.stderr.write(`veto: unknown command '${command}'\n`);
        } else {
          process.stderr.write('Usage: veto <command> [args]\n');
        }
        process.exit(1);
    }
  } catch (err) {
    logError(err);
    // Safe mode: exit 0 so a Veto crash never blocks the user's session
  }
}

// Re-export for use by CLI helper consumers (e.g. future hooks)
export { resolveModel };

void main();
