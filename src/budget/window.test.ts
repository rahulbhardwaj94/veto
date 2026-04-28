import { describe, it, expect } from 'vitest';
import {
  fractionUsed,
  isOverBudget,
  maxFraction,
  mostConstrainedWindow,
  type WindowState,
  type BudgetLimits,
} from './window.js';

const FULL_LIMITS: BudgetLimits = {
  per_task: 2.0,
  per_session: 5.0,
  per_day: 15.0,
  per_5h_window: 8.0,
};

function w(kind: WindowState['kind'], cost_usd: number): WindowState {
  return { kind, key: `test-${kind}`, cost_usd };
}

// ---------------------------------------------------------------------------
// fractionUsed
// ---------------------------------------------------------------------------

describe('fractionUsed — basic arithmetic', () => {
  it('zero spend → 0', () => {
    expect(fractionUsed(w('session', 0), FULL_LIMITS)).toBe(0);
  });

  it('half the session budget → 0.5', () => {
    expect(fractionUsed(w('session', 2.5), FULL_LIMITS)).toBe(0.5);
  });

  it('exactly at session limit → 1.0', () => {
    expect(fractionUsed(w('session', 5.0), FULL_LIMITS)).toBe(1.0);
  });

  it('over session limit → > 1.0', () => {
    expect(fractionUsed(w('session', 6.0), FULL_LIMITS)).toBeCloseTo(1.2, 10);
  });
});

describe('fractionUsed — each window kind maps to the right limit', () => {
  it('task window uses per_task', () => {
    // 1.0 / 2.0 = 0.5
    expect(fractionUsed(w('task', 1.0), FULL_LIMITS)).toBe(0.5);
  });

  it('session window uses per_session', () => {
    // 2.5 / 5.0 = 0.5
    expect(fractionUsed(w('session', 2.5), FULL_LIMITS)).toBe(0.5);
  });

  it('day window uses per_day', () => {
    // 7.5 / 15.0 = 0.5
    expect(fractionUsed(w('day', 7.5), FULL_LIMITS)).toBe(0.5);
  });

  it('5h window uses per_5h_window', () => {
    // 4.0 / 8.0 = 0.5
    expect(fractionUsed(w('5h', 4.0), FULL_LIMITS)).toBe(0.5);
  });
});

describe('fractionUsed — missing limits', () => {
  it('returns 0 when no limits configured at all', () => {
    expect(fractionUsed(w('task', 99), {})).toBe(0);
  });

  it('returns 0 when only per_session is missing', () => {
    expect(fractionUsed(w('session', 99), { per_task: 2.0 })).toBe(0);
  });

  it('returns 0 when only per_task is missing', () => {
    expect(fractionUsed(w('task', 99), { per_session: 5.0 })).toBe(0);
  });

  it('returns 0 when only per_day is missing', () => {
    expect(fractionUsed(w('day', 99), { per_session: 5.0 })).toBe(0);
  });

  it('returns 0 when only per_5h_window is missing', () => {
    expect(fractionUsed(w('5h', 99), { per_session: 5.0 })).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// isOverBudget
// ---------------------------------------------------------------------------

describe('isOverBudget', () => {
  it('just under session limit → false', () => {
    expect(isOverBudget(w('session', 4.99), FULL_LIMITS)).toBe(false);
  });

  it('exactly at session limit → true', () => {
    expect(isOverBudget(w('session', 5.0), FULL_LIMITS)).toBe(true);
  });

  it('above session limit → true', () => {
    expect(isOverBudget(w('session', 10.0), FULL_LIMITS)).toBe(true);
  });

  it('no limit configured → never over budget', () => {
    expect(isOverBudget(w('task', 999), {})).toBe(false);
  });

  it('task at limit → true', () => {
    expect(isOverBudget(w('task', 2.0), FULL_LIMITS)).toBe(true);
  });

  it('day at limit → true', () => {
    expect(isOverBudget(w('day', 15.0), FULL_LIMITS)).toBe(true);
  });

  it('5h at limit → true', () => {
    expect(isOverBudget(w('5h', 8.0), FULL_LIMITS)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// maxFraction
// ---------------------------------------------------------------------------

describe('maxFraction', () => {
  it('empty windows → 0', () => {
    expect(maxFraction([], FULL_LIMITS)).toBe(0);
  });

  it('returns the highest fraction across windows', () => {
    const windows = [
      w('task', 1.0),    // 1.0/2.0 = 0.5
      w('session', 4.0), // 4.0/5.0 = 0.8  ← max
      w('day', 3.0),     // 3.0/15.0 = 0.2
    ];
    expect(maxFraction(windows, FULL_LIMITS)).toBeCloseTo(0.8, 10);
  });

  it('returns 1.0+ when any window is at or over limit', () => {
    const windows = [w('session', 5.0), w('task', 0.5)];
    expect(maxFraction(windows, FULL_LIMITS)).toBeGreaterThanOrEqual(1.0);
  });
});

// ---------------------------------------------------------------------------
// mostConstrainedWindow
// ---------------------------------------------------------------------------

describe('mostConstrainedWindow', () => {
  it('returns null for empty windows', () => {
    expect(mostConstrainedWindow([], FULL_LIMITS)).toBeNull();
  });

  it('returns null when all fractions are 0 (no limits set)', () => {
    expect(mostConstrainedWindow([w('task', 0)], {})).toBeNull();
  });

  it('returns the window closest to its limit', () => {
    const windows = [
      w('task', 0.5),    // 0.5/2.0 = 25%
      w('session', 4.5), // 4.5/5.0 = 90%  ← most constrained
      w('day', 1.0),     // 1.0/15.0 ~= 6.7%
    ];
    const result = mostConstrainedWindow(windows, FULL_LIMITS);
    expect(result?.kind).toBe('session');
  });

  it('returns the over-budget window when one exists', () => {
    const windows = [w('task', 0.5), w('session', 6.0)]; // session is over
    const result = mostConstrainedWindow(windows, FULL_LIMITS);
    expect(result?.kind).toBe('session');
  });
});
