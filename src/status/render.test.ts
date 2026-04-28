import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/index.js';
import type { SpendSummary } from '../db/index.js';
import { renderStatus, renderStatusLine, type StatusData } from './render.js';

const EMPTY: SpendSummary = { cost_usd: 0, event_count: 0, top_tools: [] };

function makeData(overrides: Partial<StatusData> = {}): StatusData {
  return {
    sessionId: 'test-session-abc',
    session: EMPTY,
    day: EMPTY,
    window5h: EMPTY,
    config: DEFAULT_CONFIG,
    ...overrides,
  };
}

describe('renderStatusLine', () => {
  it('shows cost and call count', () => {
    const out = renderStatusLine(
      makeData({ session: { cost_usd: 0.1234, event_count: 7, top_tools: [] } }),
    );
    expect(out).toContain('$0.1234');
    expect(out).toContain('7 calls');
  });

  it('shows progress bar and percentage when session budget is set', () => {
    const out = renderStatusLine(
      makeData({
        session: { cost_usd: 2.5, event_count: 10, top_tools: [] },
        config: { ...DEFAULT_CONFIG, budgets: { per_session: 5.0 } },
      }),
    );
    expect(out).toContain('50%');
    expect(out).toContain('[');
    expect(out).toContain(']');
  });

  it('omits bar when no per_session budget is set', () => {
    const out = renderStatusLine(
      makeData({ config: { ...DEFAULT_CONFIG, budgets: {} } }),
    );
    expect(out).not.toContain('[');
    expect(out).toContain('$0.0000');
    expect(out).toContain('0 calls');
  });

  it('fits on a single line', () => {
    const out = renderStatusLine(makeData());
    expect(out).not.toContain('\n');
  });

  it('clamps bar fill at 100% when spend exceeds limit', () => {
    const out = renderStatusLine(
      makeData({
        session: { cost_usd: 10, event_count: 1, top_tools: [] },
        config: { ...DEFAULT_CONFIG, budgets: { per_session: 5.0 } },
      }),
    );
    expect(out).toContain('200%');
    expect(out).toContain('[==========]');
  });

  it('caps percentage display at >999 when spend is astronomically over limit', () => {
    // e.g. per_session: 0.01 with $5.68 spent → raw 56800%, should show ">999"
    const out = renderStatusLine(
      makeData({
        session: { cost_usd: 5.6751, event_count: 64, top_tools: [] },
        config: { ...DEFAULT_CONFIG, budgets: { per_session: 0.01 } },
      }),
    );
    expect(out).toContain('>999%');
    expect(out).not.toMatch(/\d{4,}%/); // no 4+ digit percentage
    expect(out).toContain('[==========]');
  });
});

describe('renderStatus', () => {
  it('includes the session id', () => {
    expect(renderStatus(makeData())).toContain('test-session-abc');
  });

  it('shows dollar amounts for all three budget windows', () => {
    const out = renderStatus(
      makeData({
        session: { cost_usd: 0.1234, event_count: 5, top_tools: [] },
        day: { cost_usd: 1.5, event_count: 20, top_tools: [] },
        window5h: { cost_usd: 0.75, event_count: 10, top_tools: [] },
      }),
    );
    expect(out).toContain('$0.1234');
    expect(out).toContain('$1.5000');
    expect(out).toContain('$0.7500');
  });

  it('shows limit and percentage when a budget is configured', () => {
    const out = renderStatus(
      makeData({
        session: { cost_usd: 2.5, event_count: 10, top_tools: [] },
        config: { ...DEFAULT_CONFIG, budgets: { per_session: 5.0 } },
      }),
    );
    expect(out).toContain('$5.00');
    expect(out).toContain('50.0%');
  });

  it('shows "no limit" when a window has no budget configured', () => {
    const out = renderStatus(
      makeData({ config: { ...DEFAULT_CONFIG, budgets: {} } }),
    );
    expect(out).toContain('no limit');
  });

  it('shows top tools when the session has them', () => {
    const out = renderStatus(
      makeData({
        session: {
          cost_usd: 0.15,
          event_count: 3,
          top_tools: [
            { tool_name: 'Bash', cost_usd: 0.10 },
            { tool_name: 'Read', cost_usd: 0.05 },
          ],
        },
      }),
    );
    expect(out).toContain('Top tools');
    expect(out).toContain('Bash');
    expect(out).toContain('$0.1000');
    expect(out).toContain('Read');
  });

  it('omits the top-tools section when the list is empty', () => {
    const out = renderStatus(makeData());
    expect(out).not.toContain('Top tools');
  });

  it('shows the tool call count', () => {
    const out = renderStatus(
      makeData({ session: { cost_usd: 0, event_count: 42, top_tools: [] } }),
    );
    expect(out).toContain('42');
  });

  it('progress bar clamps at 100% fill when fraction exceeds 1', () => {
    // $6 spent against a $5 session limit → 120%, bar must not overflow
    const out = renderStatus(
      makeData({
        session: { cost_usd: 6, event_count: 1, top_tools: [] },
        config: { ...DEFAULT_CONFIG, budgets: { per_session: 5.0 } },
      }),
    );
    expect(out).toContain('120.0%');
    // Bar should be fully filled (15 '=' chars) with no '.' chars after it
    expect(out).toContain('[===============]');
  });

  it('renders a zero-spend session without errors', () => {
    const out = renderStatus(makeData());
    expect(out).toContain('$0.0000');
    expect(out).toContain('Tool calls this session: 0');
  });
});
