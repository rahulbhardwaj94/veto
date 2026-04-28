import { describe, it, expect, beforeEach } from 'vitest';
import {
  mkdtempSync, rmSync, writeFileSync, chmodSync, mkdirSync, existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkNodeVersion,
  checkDataDir,
  checkGlobalConfig,
  checkModelsJson,
  checkBinExecutable,
  checkHooksWired,
  checkStatusLine,
  checkDatabase,
  renderDoctor,
  runDoctor,
} from './check.js';
import { installHooks } from '../install/hooks.js';

function tmp(): string {
  return mkdtempSync(join(tmpdir(), 'veto-doctor-'));
}

describe('checkNodeVersion', () => {
  it('returns ok for the running Node version (must be >= 20 in CI)', () => {
    const result = checkNodeVersion();
    const major = parseInt(process.version.slice(1).split('.')[0] ?? '0', 10);
    expect(result.ok).toBe(major >= 20);
    expect(result.detail).toContain(process.version);
  });
});

describe('checkDataDir', () => {
  it('returns ok when directory exists', () => {
    const dir = tmp();
    const result = checkDataDir(dir);
    expect(result.ok).toBe(true);
    expect(result.detail).toBe(dir);
    rmSync(dir, { recursive: true });
  });

  it('returns failure with fix when directory is absent', () => {
    const result = checkDataDir('/tmp/__veto_nonexistent_abc123__');
    expect(result.ok).toBe(false);
    expect(result.fix).toContain('mkdir');
  });
});

describe('checkGlobalConfig', () => {
  it('always returns ok=true (config is optional)', () => {
    expect(checkGlobalConfig('/tmp/__no_config__.yml').ok).toBe(true);
  });

  it('mentions the path in detail regardless of existence', () => {
    const result = checkGlobalConfig('/tmp/__no_config__.yml');
    expect(result.detail).toContain('/tmp/__no_config__.yml');
  });
});

describe('checkModelsJson', () => {
  it('returns ok for a valid models.json', () => {
    const dir = tmp();
    const path = join(dir, 'models.json');
    writeFileSync(path, JSON.stringify({ 'claude-sonnet-4-6': { input_per_mtok: 3 } }));
    const result = checkModelsJson(path);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('1 models');
    rmSync(dir, { recursive: true });
  });

  it('returns failure when file is absent', () => {
    const result = checkModelsJson('/tmp/__no_models__.json');
    expect(result.ok).toBe(false);
    expect(result.fix).toContain('git checkout');
  });

  it('returns failure when file is invalid JSON', () => {
    const dir = tmp();
    const path = join(dir, 'models.json');
    writeFileSync(path, 'not json {');
    const result = checkModelsJson(path);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('not valid JSON');
    rmSync(dir, { recursive: true });
  });

  it('excludes _comment keys from model count', () => {
    const dir = tmp();
    const path = join(dir, 'models.json');
    writeFileSync(path, JSON.stringify({
      _comment: 'ignore me',
      'claude-haiku-4-5': { input_per_mtok: 1 },
      'claude-sonnet-4-6': { input_per_mtok: 3 },
    }));
    const result = checkModelsJson(path);
    expect(result.detail).toContain('2 models');
    rmSync(dir, { recursive: true });
  });
});

describe('checkBinExecutable', () => {
  it('returns ok for an executable file', () => {
    const dir = tmp();
    const path = join(dir, 'veto');
    writeFileSync(path, '#!/bin/sh\necho ok');
    chmodSync(path, 0o755);
    const result = checkBinExecutable(path);
    expect(result.ok).toBe(true);
    rmSync(dir, { recursive: true });
  });

  it('returns failure for a non-executable file', () => {
    const dir = tmp();
    const path = join(dir, 'veto');
    writeFileSync(path, '#!/bin/sh\necho ok');
    chmodSync(path, 0o644);
    const result = checkBinExecutable(path);
    expect(result.ok).toBe(false);
    expect(result.fix).toContain('chmod +x');
    rmSync(dir, { recursive: true });
  });

  it('returns failure when file is absent', () => {
    const result = checkBinExecutable('/tmp/__no_veto__');
    expect(result.ok).toBe(false);
    expect(result.fix).toContain('install.sh');
  });
});

describe('checkHooksWired', () => {
  let dir: string;
  let settingsPath: string;

  beforeEach(() => {
    dir = tmp();
    settingsPath = join(dir, 'settings.json');
  });

  it('returns ok when all hooks are present', () => {
    installHooks('/opt/veto', settingsPath);
    const result = checkHooksWired(settingsPath);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('5 hooks');
  });

  it('returns failure listing missing events when hooks absent', () => {
    const result = checkHooksWired(settingsPath);
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('Missing:');
    expect(result.fix).toBe('veto install-hooks');
  });
});

describe('checkStatusLine', () => {
  let dir: string;
  let settingsPath: string;

  beforeEach(() => {
    dir = tmp();
    settingsPath = join(dir, 'settings.json');
  });

  it('returns ok when veto-statusline is configured', () => {
    installHooks('/opt/veto', settingsPath);
    const result = checkStatusLine(settingsPath);
    expect(result.ok).toBe(true);
    expect(result.detail).toContain('veto-statusline');
  });

  it('returns failure when statusLine is absent', () => {
    const result = checkStatusLine(settingsPath);
    expect(result.ok).toBe(false);
    expect(result.fix).toBe('veto install-hooks');
  });
});

describe('checkDatabase', () => {
  it('returns ok when data dir exists and is writable', () => {
    const dir = tmp();
    const result = checkDatabase(dir);
    expect(result.ok).toBe(true);
    rmSync(dir, { recursive: true });
  });

  it('returns failure when data dir is absent', () => {
    const result = checkDatabase('/tmp/__veto_no_data_dir__');
    expect(result.ok).toBe(false);
    expect(result.fix).toContain('install.sh');
  });
});

describe('renderDoctor', () => {
  it('shows ✓ for passing checks and ✗ with fix for failures', () => {
    const report = {
      checks: [
        { name: 'Foo', ok: true, detail: 'all good' },
        { name: 'Bar', ok: false, detail: 'broken', fix: 'fix it' },
      ],
      allOk: false,
    };
    const out = renderDoctor(report);
    expect(out).toContain('✓ Foo: all good');
    expect(out).toContain('✗ Bar: broken');
    expect(out).toContain('→ fix it');
    expect(out).toContain('Some checks failed');
  });

  it('shows success message when all checks pass', () => {
    const report = {
      checks: [{ name: 'Node.js version', ok: true, detail: 'v22.0.0' }],
      allOk: true,
    };
    expect(renderDoctor(report)).toContain('Everything looks good!');
  });
});

describe('runDoctor', () => {
  it('returns allOk=false when plugin root has no files', () => {
    const dir = tmp();
    const settingsPath = join(dir, 's.json');
    const report = runDoctor('/nonexistent/plugin', {
      settingsPath,
      dataDir: '/tmp/__veto_no_data__',
    });
    expect(report.allOk).toBe(false);
    expect(report.checks.length).toBe(8);
    rmSync(dir, { recursive: true });
  });

  it('returns allOk=true for a fully configured environment', () => {
    const dir = tmp();
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir);
    const settingsPath = join(dir, 'settings.json');
    const pluginDir = join(dir, 'plugin');
    mkdirSync(join(pluginDir, 'pricing'), { recursive: true });
    mkdirSync(join(pluginDir, 'bin'), { recursive: true });

    const modelsPath = join(pluginDir, 'pricing', 'models.json');
    writeFileSync(modelsPath, JSON.stringify({ 'claude-sonnet-4-6': { input_per_mtok: 3 } }));

    const binPath = join(pluginDir, 'bin', 'veto');
    writeFileSync(binPath, '#!/bin/sh\necho ok');
    chmodSync(binPath, 0o755);

    installHooks(pluginDir, settingsPath);

    const report = runDoctor(pluginDir, {
      settingsPath,
      dataDir,
      globalConfig: join(dir, 'config.yml'), // absent but ok=true by design
      modelsPath,
    });

    expect(report.allOk).toBe(true);
    rmSync(dir, { recursive: true });
  });
});
