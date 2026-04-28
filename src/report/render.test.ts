import { describe, expect, it } from 'vitest';
import { renderReport } from './render.js';
import type { ReportData } from '../db/index.js';

const NOW = 1_746_000_000_000; // fixed timestamp for deterministic output

function makeReport(overrides: Partial<ReportData> = {}): ReportData {
  return {
    since_ms: NOW - 7 * 24 * 60 * 60 * 1000,
    total_cost_usd: 0,
    total_events: 0,
    sessions: [],
    daily: [],
    top_tools: [],
    ...overrides,
  };
}

describe('renderReport', () => {
  it('renders a header with date range', () => {
    const out = renderReport(makeReport());
    expect(out).toContain('## Veto Spend Report');
    expect(out).toContain('2026-04-');
  });

  it('shows total spend and event count', () => {
    const out = renderReport(makeReport({ total_cost_usd: 1.2345, total_events: 99 }));
    expect(out).toContain('$1.2345');
    expect(out).toContain('99');
  });

  it('shows no-events message when sessions is empty', () => {
    const out = renderReport(makeReport());
    expect(out).toContain('_No events recorded in this period._');
    expect(out).not.toContain('### By Session');
  });

  it('renders session table when there are sessions', () => {
    const out = renderReport(
      makeReport({
        total_cost_usd: 0.05,
        total_events: 3,
        sessions: [
          {
            session_id: 'main-session-abc',
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: '/home/user',
            started_at: NOW - 1000,
            cost_usd: 0.05,
            event_count: 3,
            top_tools: [],
          },
        ],
      }),
    );
    expect(out).toContain('### By Session');
    expect(out).toContain('main-session');
    expect(out).toContain('Main');
    expect(out).toContain('claude-sonnet-4-6');
    expect(out).toContain('$0.0500');
  });

  it('labels subagents with parent reference', () => {
    const out = renderReport(
      makeReport({
        total_cost_usd: 0.10,
        total_events: 5,
        sessions: [
          {
            session_id: 'parent-session-xyz',
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: null,
            started_at: NOW - 2000,
            cost_usd: 0.06,
            event_count: 3,
            top_tools: [],
          },
          {
            session_id: 'child-session-abc',
            parent_session_id: 'parent-session-xyz',
            model: 'claude-haiku-4-5',
            cwd: null,
            started_at: NOW - 1000,
            cost_usd: 0.04,
            event_count: 2,
            top_tools: [],
          },
        ],
      }),
    );
    expect(out).toContain('Subagent of parent-sessi…');
    expect(out).toContain('claude-haiku-4-5');
  });

  it('truncates long session IDs to 12 chars + ellipsis', () => {
    const longId = 'abcdef123456789xyz';
    const out = renderReport(
      makeReport({
        total_events: 1,
        sessions: [
          {
            session_id: longId,
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: null,
            started_at: NOW,
            cost_usd: 0.01,
            event_count: 1,
            top_tools: [],
          },
        ],
      }),
    );
    expect(out).toContain('abcdef123456…');
    expect(out).not.toContain(longId);
  });

  it('renders top tools section', () => {
    const out = renderReport(
      makeReport({
        total_events: 2,
        sessions: [
          {
            session_id: 'sess-1',
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: null,
            started_at: NOW,
            cost_usd: 0.15,
            event_count: 2,
            top_tools: [],
          },
        ],
        top_tools: [
          { tool_name: 'Bash', cost_usd: 0.10 },
          { tool_name: 'Read', cost_usd: 0.05 },
        ],
      }),
    );
    expect(out).toContain('### Top Tools');
    expect(out).toContain('1. **Bash**');
    expect(out).toContain('2. **Read**');
    expect(out).toContain('$0.1000');
  });

  it('omits top tools section when list is empty', () => {
    const out = renderReport(
      makeReport({
        total_events: 1,
        sessions: [
          {
            session_id: 'sess-1',
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: null,
            started_at: NOW,
            cost_usd: 0.01,
            event_count: 1,
            top_tools: [],
          },
        ],
        top_tools: [],
      }),
    );
    expect(out).not.toContain('### Top Tools');
  });

  it('renders daily breakdown table', () => {
    const out = renderReport(
      makeReport({
        total_events: 5,
        sessions: [
          {
            session_id: 'sess-1',
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: null,
            started_at: NOW,
            cost_usd: 0.20,
            event_count: 5,
            top_tools: [],
          },
        ],
        daily: [
          { date: '2026-04-28', cost_usd: 0.12, event_count: 3 },
          { date: '2026-04-27', cost_usd: 0.08, event_count: 2 },
        ],
      }),
    );
    expect(out).toContain('### By Day');
    expect(out).toContain('2026-04-28');
    expect(out).toContain('$0.1200');
    expect(out).toContain('2026-04-27');
  });

  it('omits daily section when empty', () => {
    const out = renderReport(
      makeReport({
        total_events: 1,
        sessions: [
          {
            session_id: 'sess-1',
            parent_session_id: null,
            model: 'claude-sonnet-4-6',
            cwd: null,
            started_at: NOW,
            cost_usd: 0.01,
            event_count: 1,
            top_tools: [],
          },
        ],
        daily: [],
      }),
    );
    expect(out).not.toContain('### By Day');
  });
});
