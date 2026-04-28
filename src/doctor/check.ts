import { existsSync, accessSync, readFileSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

export interface DoctorOpts {
  settingsPath?: string;
  dataDir?: string;
  globalConfig?: string;
  modelsPath?: string;
}

export interface DoctorReport {
  checks: CheckResult[];
  allOk: boolean;
}

export function checkNodeVersion(): CheckResult {
  const version = process.version;
  const major = parseInt(version.slice(1).split('.')[0] ?? '0', 10);
  const ok = major >= 20;
  return {
    name: 'Node.js version',
    ok,
    detail: `${version} (>= v20 required)`,
    fix: ok ? undefined : 'Install Node.js 20+ from https://nodejs.org',
  };
}

export function checkDataDir(dir?: string): CheckResult {
  const path = dir ?? join(homedir(), '.veto');
  const ok = existsSync(path);
  return {
    name: 'Data directory',
    ok,
    detail: ok ? path : `${path} not found`,
    fix: ok ? undefined : `mkdir -p ${path}`,
  };
}

// Config is optional — built-in defaults apply when absent.
export function checkGlobalConfig(configPath?: string): CheckResult {
  const path = configPath ?? join(homedir(), '.config', 'veto', 'config.yml');
  const exists = existsSync(path);
  return {
    name: 'Global config',
    ok: true,
    detail: exists ? path : `${path} not found (using built-in defaults)`,
  };
}

export function checkModelsJson(modelsPath: string): CheckResult {
  if (!existsSync(modelsPath)) {
    return {
      name: 'pricing/models.json',
      ok: false,
      detail: `${modelsPath} not found`,
      fix: 'Restore from repo: git checkout pricing/models.json',
    };
  }
  try {
    const obj = JSON.parse(readFileSync(modelsPath, 'utf-8')) as Record<string, unknown>;
    const count = Object.keys(obj).filter(k => !k.startsWith('_')).length;
    return {
      name: 'pricing/models.json',
      ok: true,
      detail: `${modelsPath} (${count} models)`,
    };
  } catch {
    return {
      name: 'pricing/models.json',
      ok: false,
      detail: `${modelsPath} is not valid JSON`,
      fix: 'Restore from repo: git checkout pricing/models.json',
    };
  }
}

export function checkBinExecutable(binPath: string): CheckResult {
  if (!existsSync(binPath)) {
    return {
      name: 'bin/veto executable',
      ok: false,
      detail: `${binPath} not found`,
      fix: 'Run scripts/install.sh',
    };
  }
  try {
    accessSync(binPath, constants.X_OK);
    return { name: 'bin/veto executable', ok: true, detail: binPath };
  } catch {
    return {
      name: 'bin/veto executable',
      ok: false,
      detail: `${binPath} is not executable`,
      fix: `chmod +x ${binPath}`,
    };
  }
}

function readSettingsJson(path: string): Record<string, unknown> {
  try {
    if (!existsSync(path)) return {};
    return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const REQUIRED_HOOK_EVENTS = [
  'SessionStart', 'PreToolUse', 'PostToolUse', 'SubagentStop', 'SessionEnd',
] as const;

export function checkHooksWired(settingsPath?: string): CheckResult {
  const path = settingsPath ?? join(homedir(), '.claude', 'settings.json');
  const settings = readSettingsJson(path);
  const hooks = settings.hooks as
    | Record<string, Array<{ hooks: Array<{ command?: string }> }>>
    | undefined;

  const missing = REQUIRED_HOOK_EVENTS.filter(event => {
    const groups = hooks?.[event] ?? [];
    return !groups.some(g => g.hooks.some(h => h.command?.includes('--safe-mode')));
  });

  const ok = missing.length === 0;
  return {
    name: 'Claude Code hooks',
    ok,
    detail: ok
      ? `All ${REQUIRED_HOOK_EVENTS.length} hooks wired in ${path}`
      : `Missing: ${missing.join(', ')}`,
    fix: ok ? undefined : 'veto install-hooks',
  };
}

export function checkStatusLine(settingsPath?: string): CheckResult {
  const path = settingsPath ?? join(homedir(), '.claude', 'settings.json');
  const settings = readSettingsJson(path);
  const sl = settings.statusLine as { command?: string } | undefined;
  const ok = Boolean(sl?.command?.includes('veto-statusline'));
  return {
    name: 'Status line',
    ok,
    detail: ok ? (sl!.command as string) : 'Not configured',
    fix: ok ? undefined : 'veto install-hooks',
  };
}

export function checkDatabase(dataDir?: string): CheckResult {
  const dir = dataDir ?? join(homedir(), '.veto');
  const dbPath = join(dir, 'usage.db');

  if (!existsSync(dir)) {
    return {
      name: 'Database',
      ok: false,
      detail: `${dir} not found`,
      fix: 'Run scripts/install.sh',
    };
  }
  try {
    accessSync(dir, constants.W_OK);
    return {
      name: 'Database',
      ok: true,
      detail: existsSync(dbPath) ? dbPath : `${dir}/ (writable, DB created on first use)`,
    };
  } catch {
    return {
      name: 'Database',
      ok: false,
      detail: `${dir}/ is not writable`,
      fix: `chmod 755 ${dir}`,
    };
  }
}

export function renderDoctor(report: DoctorReport): string {
  const lines = ['Veto Doctor — installation check', '─'.repeat(38)];
  for (const c of report.checks) {
    lines.push(`${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`);
    if (!c.ok && c.fix) lines.push(`  → ${c.fix}`);
  }
  lines.push('');
  lines.push(report.allOk ? 'Everything looks good!' : 'Some checks failed — see fixes above.');
  return lines.join('\n');
}

export function runDoctor(pluginRoot: string, opts: DoctorOpts = {}): DoctorReport {
  const checks: CheckResult[] = [
    checkNodeVersion(),
    checkDataDir(opts.dataDir),
    checkGlobalConfig(opts.globalConfig),
    checkModelsJson(opts.modelsPath ?? join(pluginRoot, 'pricing', 'models.json')),
    checkBinExecutable(join(pluginRoot, 'bin', 'veto')),
    checkHooksWired(opts.settingsPath),
    checkStatusLine(opts.settingsPath),
    checkDatabase(opts.dataDir),
  ];
  return { checks, allOk: checks.every(c => c.ok) };
}
