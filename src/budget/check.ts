import { isOverBudget, mostConstrainedWindow, type WindowState } from './window.js';
import type { VetoConfig } from '../config/index.js';

export interface BudgetCheckResult {
  decision: 'allow' | 'ask' | 'deny';
  reason: string;
}

function limitLabel(kind: WindowState['kind']): string {
  return kind === '5h' ? '5h window' : kind;
}

function limitValue(kind: WindowState['kind'], config: VetoConfig): number | undefined {
  switch (kind) {
    case 'session': return config.budgets.per_session;
    case 'day':     return config.budgets.per_day;
    case '5h':      return config.budgets.per_5h_window;
    case 'task':    return config.budgets.per_task;
  }
}

/**
 * Checks whether the current spend warrants blocking or prompting the next
 * tool call, based on the configured mode and budget limits.
 *
 * Returns `allow` when:
 *   - mode is "allow" or "degrade" (degrade is handled in Phase 6), OR
 *   - no budget window is exceeded.
 *
 * Returns `ask` or `deny` (matching the config mode) when any window is over budget.
 */
export function checkBudget(
  sessionCost: number,
  dayCost: number,
  window5hCost: number,
  config: VetoConfig,
): BudgetCheckResult {
  if (config.mode === 'allow' || config.mode === 'degrade') {
    return { decision: 'allow', reason: '' };
  }

  const windows: WindowState[] = [
    { kind: 'session', key: 'session', cost_usd: sessionCost },
    { kind: 'day',     key: 'day',     cost_usd: dayCost },
    { kind: '5h',      key: '5h',      cost_usd: window5hCost },
  ];

  const worst = mostConstrainedWindow(windows, config.budgets);
  if (!worst || !isOverBudget(worst, config.budgets)) {
    return { decision: 'allow', reason: '' };
  }

  const limit = limitValue(worst.kind, config)!;
  const pct = ((worst.cost_usd / limit) * 100).toFixed(0);
  const label = limitLabel(worst.kind);
  const decision = config.mode as 'ask' | 'deny';
  const action = decision === 'deny' ? 'blocking this tool call' : 'confirm to proceed';
  const reason =
    `Veto: ${label} budget exceeded` +
    ` ($${worst.cost_usd.toFixed(4)} of $${limit.toFixed(2)}, ${pct}%)` +
    ` — ${action}.`;

  return { decision, reason };
}
