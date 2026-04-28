import { describe, expect, it } from 'vitest';
import {
  buildWindowSpends,
  findCrossedThresholds,
  formatSlackMessage,
  type ThresholdCrossing,
} from './threshold.js';
import { DEFAULT_CONFIG } from '../config/index.js';

// ── findCrossedThresholds ────────────────────────────────────────────────────

describe('findCrossedThresholds', () => {
  const thresholds = [0.5, 0.8, 0.95];

  it('returns empty array when fraction is below all thresholds', () => {
    expect(findCrossedThresholds(0.3, thresholds, [])).toEqual([]);
  });

  it('returns thresholds that fraction meets or exceeds', () => {
    expect(findCrossedThresholds(0.85, thresholds, [])).toEqual([0.5, 0.8]);
  });

  it('returns all thresholds when fraction is 1.0', () => {
    expect(findCrossedThresholds(1.0, thresholds, [])).toEqual([0.5, 0.8, 0.95]);
  });

  it('excludes thresholds already fired', () => {
    expect(findCrossedThresholds(0.85, thresholds, [0.5])).toEqual([0.8]);
  });

  it('returns empty when all crossed thresholds have already fired', () => {
    expect(findCrossedThresholds(0.85, thresholds, [0.5, 0.8])).toEqual([]);
  });

  it('returns exact threshold when fraction equals it precisely', () => {
    expect(findCrossedThresholds(0.8, thresholds, [])).toEqual([0.5, 0.8]);
  });

  it('handles empty thresholds config', () => {
    expect(findCrossedThresholds(0.99, [], [])).toEqual([]);
  });

  it('handles empty alreadyFired when fraction crosses one threshold', () => {
    expect(findCrossedThresholds(0.51, thresholds, [])).toEqual([0.5]);
  });
});

// ── formatSlackMessage ───────────────────────────────────────────────────────

describe('formatSlackMessage', () => {
  const base: ThresholdCrossing = {
    threshold: 0.8,
    fraction: 0.82,
    cost_usd: 4.1,
    limit_usd: 5.0,
    window_kind: 'session',
  };

  it('includes the threshold percentage', () => {
    expect(formatSlackMessage(base)).toContain('80%');
  });

  it('includes spent and limit amounts', () => {
    const msg = formatSlackMessage(base);
    expect(msg).toContain('$4.1000');
    expect(msg).toContain('$5.00');
  });

  it('labels session window correctly', () => {
    expect(formatSlackMessage(base)).toContain('session budget');
  });

  it('labels day window correctly', () => {
    const msg = formatSlackMessage({ ...base, window_kind: 'day' });
    expect(msg).toContain('day window');
  });

  it('labels 5h window correctly', () => {
    const msg = formatSlackMessage({ ...base, window_kind: '5h' });
    expect(msg).toContain('5h window');
  });

  it('includes the alert emoji', () => {
    expect(formatSlackMessage(base)).toContain('🚨');
  });

  it('rounds threshold percentage correctly for 0.95', () => {
    const msg = formatSlackMessage({ ...base, threshold: 0.95 });
    expect(msg).toContain('95%');
  });
});

// ── buildWindowSpends ────────────────────────────────────────────────────────

describe('buildWindowSpends', () => {
  it('returns a window for each configured budget', () => {
    const windows = buildWindowSpends(1.0, 5.0, 2.0, DEFAULT_CONFIG);
    expect(windows.map((w) => w.kind)).toEqual(['session', 'day', '5h']);
  });

  it('skips windows whose budget is not configured', () => {
    const config = { ...DEFAULT_CONFIG, budgets: { per_session: 5.0 } };
    const windows = buildWindowSpends(1.0, 5.0, 2.0, config);
    expect(windows.length).toBe(1);
    expect(windows[0].kind).toBe('session');
  });

  it('sets correct cost_usd and limit_usd per window', () => {
    const windows = buildWindowSpends(1.5, 8.0, 3.0, DEFAULT_CONFIG);
    const session = windows.find((w) => w.kind === 'session')!;
    expect(session.cost_usd).toBe(1.5);
    expect(session.limit_usd).toBe(5.0);
    const day = windows.find((w) => w.kind === 'day')!;
    expect(day.cost_usd).toBe(8.0);
    expect(day.limit_usd).toBe(15.0);
  });

  it('returns empty array when no budgets are configured', () => {
    const config = { ...DEFAULT_CONFIG, budgets: {} };
    expect(buildWindowSpends(1.0, 1.0, 1.0, config)).toEqual([]);
  });
});
