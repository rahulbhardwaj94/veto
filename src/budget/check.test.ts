import { describe, it, expect } from 'vitest';
import { checkBudget } from './check.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import type { VetoConfig } from '../config/index.js';

function cfg(overrides: Partial<VetoConfig> = {}): VetoConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

// DEFAULT_CONFIG has: per_session=5, per_day=15, per_5h_window=8, mode='ask'

describe('checkBudget — allow/degrade modes always pass', () => {
  it('allow mode → allow even when far over budget', () => {
    const result = checkBudget(999, 999, 999, cfg({ mode: 'allow' }));
    expect(result.decision).toBe('allow');
    expect(result.reason).toBe('');
  });

  it('degrade mode → allow (Phase 6 handles input rewriting)', () => {
    const result = checkBudget(999, 999, 999, cfg({ mode: 'degrade' }));
    expect(result.decision).toBe('allow');
  });
});

describe('checkBudget — under budget → always allow', () => {
  it('zero spend → allow in ask mode', () => {
    expect(checkBudget(0, 0, 0, cfg({ mode: 'ask' })).decision).toBe('allow');
  });

  it('just under all limits → allow in deny mode', () => {
    // session=4.99/5, day=14.99/15, 5h=7.99/8
    const result = checkBudget(4.99, 14.99, 7.99, cfg({ mode: 'deny' }));
    expect(result.decision).toBe('allow');
    expect(result.reason).toBe('');
  });
});

describe('checkBudget — session budget exceeded', () => {
  it('ask mode → decision is ask', () => {
    const result = checkBudget(5.5, 5.5, 5.5, cfg({ mode: 'ask' }));
    expect(result.decision).toBe('ask');
  });

  it('deny mode → decision is deny', () => {
    const result = checkBudget(6.0, 6.0, 6.0, cfg({ mode: 'deny' }));
    expect(result.decision).toBe('deny');
  });

  it('reason mentions the session window', () => {
    const result = checkBudget(5.5, 0, 0, cfg({ mode: 'deny' }));
    expect(result.reason).toContain('session');
    expect(result.reason).toContain('$5.5000');
    expect(result.reason).toContain('$5.00');
  });

  it('reason includes percentage', () => {
    const result = checkBudget(5.0, 0, 0, cfg({ mode: 'deny' }));
    expect(result.reason).toContain('100%');
  });

  it('reason says "blocking" for deny mode', () => {
    const result = checkBudget(6.0, 0, 0, cfg({ mode: 'deny' }));
    expect(result.reason).toContain('blocking');
  });

  it('reason says "confirm" for ask mode', () => {
    const result = checkBudget(6.0, 0, 0, cfg({ mode: 'ask' }));
    expect(result.reason).toContain('confirm');
  });
});

describe('checkBudget — day budget exceeded (session under)', () => {
  it('day over limit → deny', () => {
    // session=1/5 (under), day=16/15 (over)
    const result = checkBudget(1.0, 16.0, 0, cfg({ mode: 'deny' }));
    expect(result.decision).toBe('deny');
    expect(result.reason).toContain('day');
    expect(result.reason).toContain('$16.0000');
  });
});

describe('checkBudget — 5h window exceeded', () => {
  it('5h window over limit → ask', () => {
    const result = checkBudget(0, 0, 9.0, cfg({ mode: 'ask' }));
    expect(result.decision).toBe('ask');
    expect(result.reason).toContain('5h window');
    expect(result.reason).toContain('$9.0000');
  });
});

describe('checkBudget — most-violated window is reported', () => {
  it('day at 200% vs session at 120% → day is reported', () => {
    // session=6/5=120%, day=30/15=200%
    const result = checkBudget(6.0, 30.0, 0, cfg({ mode: 'deny' }));
    expect(result.reason).toContain('day');
    expect(result.reason).not.toContain('session budget');
  });
});

describe('checkBudget — no limits configured', () => {
  it('no budgets set → always allow even in deny mode', () => {
    const result = checkBudget(
      9999,
      9999,
      9999,
      cfg({ mode: 'deny', budgets: {} }),
    );
    expect(result.decision).toBe('allow');
  });
});
