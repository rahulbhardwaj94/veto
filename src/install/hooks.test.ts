import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installHooks, uninstallHooks } from './hooks.js';

function tmp(): string {
  return mkdtempSync(join(tmpdir(), 'veto-install-'));
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
}

const PLUGIN_ROOT = '/opt/veto';
const VETO_BIN = `${PLUGIN_ROOT}/bin/veto`;
const STATUSLINE_BIN = `${PLUGIN_ROOT}/bin/veto-statusline`;

const HOOK_EVENTS = ['SessionStart', 'PreToolUse', 'PostToolUse', 'SubagentStop', 'SessionEnd'];

describe('installHooks', () => {
  let dir: string;
  let settingsPath: string;

  beforeEach(() => {
    dir = tmp();
    settingsPath = join(dir, 'settings.json');
  });

  it('creates settings file with all hooks and statusLine when absent', () => {
    installHooks(PLUGIN_ROOT, settingsPath);

    expect(existsSync(settingsPath)).toBe(true);
    const s = readJson(settingsPath) as {
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
      statusLine: { type: string; command: string };
    };

    for (const event of HOOK_EVENTS) {
      expect(s.hooks[event]).toBeDefined();
      const cmd = s.hooks[event][0].hooks[0].command;
      expect(cmd).toContain(VETO_BIN);
      expect(cmd).toContain('--safe-mode');
    }

    expect(s.statusLine.command).toBe(STATUSLINE_BIN);
    expect(s.statusLine.type).toBe('command');
  });

  it('is idempotent — second call does not add duplicate entries', () => {
    installHooks(PLUGIN_ROOT, settingsPath);
    installHooks(PLUGIN_ROOT, settingsPath);

    const s = readJson(settingsPath) as {
      hooks: Record<string, unknown[]>;
    };

    for (const event of HOOK_EVENTS) {
      expect(s.hooks[event]).toHaveLength(1);
    }
  });

  it('updates hook paths when plugin root changes on re-install', () => {
    installHooks(PLUGIN_ROOT, settingsPath);
    installHooks('/new/path/veto', settingsPath);

    const s = readJson(settingsPath) as {
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
      statusLine: { command: string };
    };

    for (const event of HOOK_EVENTS) {
      const cmd = s.hooks[event][0].hooks[0].command;
      expect(cmd).toContain('/new/path/veto/bin/veto');
      expect(cmd).not.toContain(PLUGIN_ROOT);
    }

    expect(s.statusLine.command).toBe('/new/path/veto/bin/veto-statusline');
  });

  it('merges with existing non-veto hooks without touching them', () => {
    const existing = {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: '/usr/local/bin/other-hook' }] }],
      },
    };
    writeFileSync(settingsPath, JSON.stringify(existing));

    installHooks(PLUGIN_ROOT, settingsPath);

    const s = readJson(settingsPath) as {
      hooks: { PreToolUse: Array<{ hooks: Array<{ command: string }> }> };
    };

    expect(s.hooks.PreToolUse).toHaveLength(2);
    expect(s.hooks.PreToolUse[0].hooks[0].command).toBe('/usr/local/bin/other-hook');
    expect(s.hooks.PreToolUse[1].hooks[0].command).toContain(VETO_BIN);
  });

  it('does not overwrite a non-veto statusLine', () => {
    const existing = { statusLine: { type: 'command', command: '/usr/bin/my-statusline' } };
    writeFileSync(settingsPath, JSON.stringify(existing));

    installHooks(PLUGIN_ROOT, settingsPath);

    const s = readJson(settingsPath) as { statusLine: { command: string } };
    expect(s.statusLine.command).toBe('/usr/bin/my-statusline');
  });

  it('updates an existing veto statusLine path on re-install', () => {
    const existing = {
      statusLine: { type: 'command', command: '/old/veto/bin/veto-statusline' },
    };
    writeFileSync(settingsPath, JSON.stringify(existing));

    installHooks(PLUGIN_ROOT, settingsPath);

    const s = readJson(settingsPath) as { statusLine: { command: string } };
    expect(s.statusLine.command).toBe(STATUSLINE_BIN);
  });

  it('creates parent directory if it does not exist', () => {
    const deepPath = join(dir, 'nested', 'dir', 'settings.json');
    installHooks(PLUGIN_ROOT, deepPath);
    expect(existsSync(deepPath)).toBe(true);
  });
});

describe('uninstallHooks', () => {
  let dir: string;
  let settingsPath: string;

  beforeEach(() => {
    dir = tmp();
    settingsPath = join(dir, 'settings.json');
  });

  it('removes all veto hooks from settings', () => {
    installHooks(PLUGIN_ROOT, settingsPath);
    uninstallHooks(settingsPath);

    const s = readJson(settingsPath) as { hooks?: unknown };
    expect(s.hooks).toBeUndefined();
  });

  it('removes veto statusLine', () => {
    installHooks(PLUGIN_ROOT, settingsPath);
    uninstallHooks(settingsPath);

    const s = readJson(settingsPath) as { statusLine?: unknown };
    expect(s.statusLine).toBeUndefined();
  });

  it('preserves non-veto hooks', () => {
    const existing = {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: '/usr/local/bin/other' }] }],
      },
    };
    writeFileSync(settingsPath, JSON.stringify(existing));
    installHooks(PLUGIN_ROOT, settingsPath);
    uninstallHooks(settingsPath);

    const s = readJson(settingsPath) as {
      hooks: { PreToolUse: Array<{ hooks: Array<{ command: string }> }> };
    };
    expect(s.hooks.PreToolUse).toHaveLength(1);
    expect(s.hooks.PreToolUse[0].hooks[0].command).toBe('/usr/local/bin/other');
  });

  it('preserves non-veto statusLine', () => {
    const existing = { statusLine: { type: 'command', command: '/usr/bin/my-statusline' } };
    writeFileSync(settingsPath, JSON.stringify(existing));
    uninstallHooks(settingsPath);

    const s = readJson(settingsPath) as { statusLine: { command: string } };
    expect(s.statusLine.command).toBe('/usr/bin/my-statusline');
  });

  it('no-ops gracefully when settings file is absent', () => {
    expect(() => uninstallHooks(settingsPath)).not.toThrow();
  });

  it('cleans up the hooks key when all veto hooks are removed and no others remain', () => {
    installHooks(PLUGIN_ROOT, settingsPath);
    uninstallHooks(settingsPath);

    const s = readJson(settingsPath);
    expect('hooks' in s).toBe(false);
  });
});
