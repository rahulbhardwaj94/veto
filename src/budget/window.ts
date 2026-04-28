export type WindowKind = 'session' | 'task' | 'day' | '5h';

export interface BudgetLimits {
  per_task?: number;
  per_session?: number;
  per_day?: number;
  per_5h_window?: number;
}

export interface WindowState {
  kind: WindowKind;
  key: string;
  cost_usd: number;
}

function limitForKind(kind: WindowKind, limits: BudgetLimits): number | undefined {
  switch (kind) {
    case 'session':
      return limits.per_session;
    case 'task':
      return limits.per_task;
    case 'day':
      return limits.per_day;
    case '5h':
      return limits.per_5h_window;
  }
}

/**
 * Returns a 0–∞ fraction of how much of the budget has been consumed.
 * Returns 0 when no limit is configured for the given window kind.
 * A return value >= 1.0 means the budget is exhausted.
 */
export function fractionUsed(window: WindowState, limits: BudgetLimits): number {
  const limit = limitForKind(window.kind, limits);
  if (!limit) return 0;
  return window.cost_usd / limit;
}

/** Returns true when spend has reached or exceeded the configured limit. */
export function isOverBudget(window: WindowState, limits: BudgetLimits): boolean {
  return fractionUsed(window, limits) >= 1.0;
}

/**
 * Returns the most constrained (lowest) fraction across all window kinds.
 * Useful for determining the overall system status.
 */
export function maxFraction(windows: WindowState[], limits: BudgetLimits): number {
  if (windows.length === 0) return 0;
  return Math.max(...windows.map((w) => fractionUsed(w, limits)));
}

/**
 * Determines which window kind is closest to its limit.
 * Returns null when no limits are configured.
 */
export function mostConstrainedWindow(
  windows: WindowState[],
  limits: BudgetLimits,
): WindowState | null {
  let max = -1;
  let result: WindowState | null = null;
  for (const w of windows) {
    const f = fractionUsed(w, limits);
    if (f > max) {
      max = f;
      result = w;
    }
  }
  return max > 0 ? result : null;
}
