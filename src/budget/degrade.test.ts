import { describe, it, expect } from 'vitest';
import { degradeInput } from './degrade.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import type { VetoConfig } from '../config/index.js';

function cfg(overrides: Partial<VetoConfig> = {}): VetoConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

// ---------------------------------------------------------------------------
// Read tool — updatedInput limit capping
// ---------------------------------------------------------------------------

describe('degradeInput — Read tool limit', () => {
  it('adds limit=200 when no limit in input', () => {
    const { updatedInput } = degradeInput('Read', { file_path: '/foo.ts' }, cfg(), 1.1);
    expect(updatedInput).toEqual({ file_path: '/foo.ts', limit: 200 });
  });

  it('keeps existing limit when already below 200', () => {
    const { updatedInput } = degradeInput('Read', { file_path: '/foo.ts', limit: 50 }, cfg(), 1.1);
    expect(updatedInput?.limit).toBe(50);
  });

  it('caps existing limit to 200 when above 200', () => {
    const { updatedInput } = degradeInput('Read', { file_path: '/foo.ts', limit: 2000 }, cfg(), 1.1);
    expect(updatedInput?.limit).toBe(200);
  });

  it('preserves all other fields in updatedInput', () => {
    const input = { file_path: '/foo.ts', offset: 10 };
    const { updatedInput } = degradeInput('Read', input, cfg(), 1.1);
    expect(updatedInput?.file_path).toBe('/foo.ts');
    expect(updatedInput?.offset).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Non-Read tools — no updatedInput
// ---------------------------------------------------------------------------

describe('degradeInput — non-Read tools', () => {
  it('Bash returns no updatedInput', () => {
    const { updatedInput } = degradeInput('Bash', { command: 'ls' }, cfg(), 1.1);
    expect(updatedInput).toBeUndefined();
  });

  it('Edit returns no updatedInput', () => {
    const { updatedInput } = degradeInput('Edit', { file_path: '/foo.ts' }, cfg(), 1.1);
    expect(updatedInput).toBeUndefined();
  });

  it('Write returns no updatedInput', () => {
    const { updatedInput } = degradeInput('Write', { file_path: '/foo.ts' }, cfg(), 1.1);
    expect(updatedInput).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// additionalContext
// ---------------------------------------------------------------------------

describe('degradeInput — additionalContext', () => {
  it('always returns a non-empty additionalContext', () => {
    const { additionalContext } = degradeInput('Bash', {}, cfg(), 1.05);
    expect(additionalContext.length).toBeGreaterThan(0);
  });

  it('includes the budget percentage', () => {
    const { additionalContext } = degradeInput('Bash', {}, cfg(), 1.2);
    expect(additionalContext).toContain('120%');
  });

  it('mentions the default model hint when degrade_to not configured', () => {
    const { additionalContext } = degradeInput('Read', {}, cfg(), 1.0);
    expect(additionalContext).toContain('claude-haiku-4-5');
  });

  it('uses config.degrade_to when provided', () => {
    const { additionalContext } = degradeInput(
      'Bash',
      {},
      cfg({ degrade_to: 'claude-haiku-4-5-20251001' }),
      1.0,
    );
    expect(additionalContext).toContain('claude-haiku-4-5-20251001');
  });

  it('Read tool also has additionalContext', () => {
    const { additionalContext } = degradeInput('Read', { file_path: '/a.ts' }, cfg(), 1.5);
    expect(additionalContext).toContain('degrade');
  });
});
