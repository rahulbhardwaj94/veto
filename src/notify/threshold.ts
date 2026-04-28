import type { VetoConfig } from '../config/index.js';

export interface ThresholdCrossing {
  threshold: number;
  fraction: number;
  cost_usd: number;
  limit_usd: number;
  window_kind: string;
}

export function findCrossedThresholds(
  fraction: number,
  configThresholds: number[],
  alreadyFired: number[],
): number[] {
  return configThresholds.filter((t) => fraction >= t && !alreadyFired.includes(t));
}

export function formatSlackMessage(crossing: ThresholdCrossing): string {
  const pct = Math.round(crossing.threshold * 100);
  const spent = crossing.cost_usd.toFixed(4);
  const limit = crossing.limit_usd.toFixed(2);
  const window = crossing.window_kind === 'session' ? 'session' : `${crossing.window_kind} window`;
  return `🚨 Veto: ${pct}% of ${window} budget used ($${spent} / $${limit})`;
}

export interface WindowSpend {
  kind: string;
  cost_usd: number;
  limit_usd: number;
}

export function buildWindowSpends(
  sessionCost: number,
  dayCost: number,
  cost5h: number,
  config: VetoConfig,
): WindowSpend[] {
  const windows: WindowSpend[] = [];
  if (config.budgets.per_session != null) {
    windows.push({ kind: 'session', cost_usd: sessionCost, limit_usd: config.budgets.per_session });
  }
  if (config.budgets.per_day != null) {
    windows.push({ kind: 'day', cost_usd: dayCost, limit_usd: config.budgets.per_day });
  }
  if (config.budgets.per_5h_window != null) {
    windows.push({ kind: '5h', cost_usd: cost5h, limit_usd: config.budgets.per_5h_window });
  }
  return windows;
}
