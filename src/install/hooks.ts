import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';

interface HookEntry {
  type: string;
  command: string;
}

interface HookGroup {
  hooks: HookEntry[];
}

type HookMap = Record<string, HookGroup[]>;

interface ClaudeSettings {
  hooks?: HookMap;
  statusLine?: { type: string; command: string };
  [key: string]: unknown;
}

const HOOK_DEFS: Record<string, string> = {
  SessionStart: 'hook session-start --safe-mode',
  PreToolUse:   'hook pretool --safe-mode',
  PostToolUse:  'hook posttool --safe-mode',
  SubagentStop: 'hook subagent-stop --safe-mode',
  SessionEnd:   'hook session-end --safe-mode',
};

function defaultSettingsPath(): string {
  return join(homedir(), '.claude', 'settings.json');
}

function readSettings(path: string): ClaudeSettings {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as ClaudeSettings;
  } catch {
    return {};
  }
}

function writeSettings(path: string, settings: ClaudeSettings): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings, null, 2) + '\n', 'utf-8');
}

// A hook command is ours if it calls the veto binary with --safe-mode.
function isVetoHook(command: string): boolean {
  return /[/\\]veto\s/.test(command) && command.includes('--safe-mode');
}

function isVetoStatusline(command: string): boolean {
  return command.includes('veto-statusline');
}

/**
 * Adds (or updates) Veto hook entries in ~/.claude/settings.json.
 * Idempotent: calling twice with the same root is a no-op.
 * If plugin root changes (re-install to a different path), paths are updated.
 */
export function installHooks(pluginRoot: string, settingsPath?: string): void {
  const path = settingsPath ?? defaultSettingsPath();
  const settings = readSettings(path);
  const vetoBin = join(pluginRoot, 'bin', 'veto');
  const statuslineBin = join(pluginRoot, 'bin', 'veto-statusline');

  if (!settings.hooks) settings.hooks = {};

  for (const [event, args] of Object.entries(HOOK_DEFS)) {
    const command = `${vetoBin} ${args}`;
    const groups: HookGroup[] = settings.hooks[event] ?? [];

    const existingIdx = groups.findIndex(g => g.hooks.some(h => isVetoHook(h.command)));

    if (existingIdx === -1) {
      settings.hooks[event] = [...groups, { hooks: [{ type: 'command', command }] }];
    } else {
      // Update path in case plugin root moved
      groups[existingIdx] = {
        ...groups[existingIdx],
        hooks: groups[existingIdx].hooks.map(h =>
          isVetoHook(h.command) ? { ...h, command } : h,
        ),
      };
      settings.hooks[event] = groups;
    }
  }

  if (!settings.statusLine || isVetoStatusline(settings.statusLine.command)) {
    settings.statusLine = { type: 'command', command: statuslineBin };
  }

  writeSettings(path, settings);
}

/**
 * Removes all Veto hook entries from ~/.claude/settings.json.
 * Non-Veto hooks are left untouched.
 */
export function uninstallHooks(settingsPath?: string): void {
  const path = settingsPath ?? defaultSettingsPath();
  if (!existsSync(path)) return;

  const settings = readSettings(path);

  if (settings.hooks) {
    for (const event of Object.keys(settings.hooks)) {
      const filtered = (settings.hooks[event] ?? [])
        .map(g => ({ ...g, hooks: g.hooks.filter(h => !isVetoHook(h.command)) }))
        .filter(g => g.hooks.length > 0);

      if (filtered.length === 0) {
        delete settings.hooks[event];
      } else {
        settings.hooks[event] = filtered;
      }
    }

    if (Object.keys(settings.hooks).length === 0) {
      delete settings.hooks;
    }
  }

  if (settings.statusLine && isVetoStatusline(settings.statusLine.command)) {
    delete settings.statusLine;
  }

  writeSettings(path, settings);
}
