import type { SpendSummary } from '../db/index.js';
import type { VetoConfig } from '../config/index.js';

export interface StatusData {
  sessionId: string;
  session: SpendSummary;
  day: SpendSummary;
  window5h: SpendSummary;
  config: VetoConfig;
}

function progressBar(fraction: number, width = 15): string {
  const filled = Math.min(Math.round(fraction * width), width);
  return '[' + '='.repeat(filled) + '.'.repeat(width - filled) + ']';
}

function budgetLine(label: string, cost: number, limit: number | undefined): string {
  const tag = label.padEnd(7);
  if (!limit) return `  ${tag} $${cost.toFixed(4)} (no limit)`;
  const frac = cost / limit;
  const rawPct = frac * 100;
  const pct = rawPct > 999 ? '>999' : rawPct.toFixed(1);
  return `  ${tag} $${cost.toFixed(4)} / $${limit.toFixed(2)}  ${progressBar(frac)} ${pct}%`;
}

export function renderStatusLine(data: StatusData): string {
  const { session, config } = data;
  const limit = config.budgets.per_session;
  const cost = `$${session.cost_usd.toFixed(4)}`;
  const calls = `${session.event_count} calls`;

  if (!limit) {
    return `veto ${cost}  ${calls}`;
  }

  const frac = session.cost_usd / limit;
  const rawPct = frac * 100;
  const pct = rawPct > 999 ? '>999' : rawPct.toFixed(0);
  const bar = progressBar(frac, 10);
  return `veto ${cost} ${bar} ${pct}%  ${calls}`;
}

export function renderStatus(data: StatusData): string {
  const { session, day, window5h, config } = data;
  const { budgets } = config;

  const lines: string[] = [
    '=== Veto — Spend Status ===',
    '',
    `Session: ${data.sessionId}`,
    '',
    'Budget windows:',
    budgetLine('Session', session.cost_usd, budgets.per_session),
    budgetLine('Day', day.cost_usd, budgets.per_day),
    budgetLine('5h', window5h.cost_usd, budgets.per_5h_window),
    '',
  ];

  if (session.top_tools.length > 0) {
    lines.push('Top tools this session:');
    for (const t of session.top_tools) {
      lines.push(`  ${t.tool_name.padEnd(20)} $${t.cost_usd.toFixed(4)}`);
    }
    lines.push('');
  }

  lines.push(`Tool calls this session: ${session.event_count}`);

  return lines.join('\n');
}
