import type { ReportData } from '../db/index.js';

function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 12)}…` : id;
}

function fmtDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function fmtUsd(n: number): string {
  return `$${n.toFixed(4)}`;
}

export function renderReport(data: ReportData): string {
  const lines: string[] = [];

  lines.push(`## Veto Spend Report — ${fmtDate(data.since_ms)} to ${fmtDate(Date.now())}`);
  lines.push('');
  lines.push(
    `**Total spend:** ${fmtUsd(data.total_cost_usd)}  |  **Events:** ${data.total_events}`,
  );
  lines.push('');

  if (data.sessions.length === 0) {
    lines.push('_No events recorded in this period._');
    return lines.join('\n');
  }

  lines.push('### By Session');
  lines.push('');
  lines.push('| Session | Type | Model | Events | Cost |');
  lines.push('|---------|------|-------|--------|------|');

  for (const s of data.sessions) {
    const type = s.parent_session_id
      ? `Subagent of ${shortId(s.parent_session_id)}`
      : 'Main';
    lines.push(
      `| ${shortId(s.session_id)} | ${type} | ${s.model} | ${s.event_count} | ${fmtUsd(s.cost_usd)} |`,
    );
  }
  lines.push('');

  if (data.top_tools.length > 0) {
    lines.push('### Top Tools');
    lines.push('');
    for (let i = 0; i < data.top_tools.length; i++) {
      const t = data.top_tools[i];
      lines.push(`${i + 1}. **${t.tool_name}** — ${fmtUsd(t.cost_usd)}`);
    }
    lines.push('');
  }

  if (data.daily.length > 0) {
    lines.push('### By Day');
    lines.push('');
    lines.push('| Date | Events | Cost |');
    lines.push('|------|--------|------|');
    for (const d of data.daily) {
      lines.push(`| ${d.date} | ${d.event_count} | ${fmtUsd(d.cost_usd)} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
