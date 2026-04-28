import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  _resetDbCache,
  getFiredThresholds,
  getLatestSessionId,
  getReport,
  getSession,
  getSessionSummary,
  getSince,
  insertEvent,
  linkSubagent,
  openDb,
  recordThresholdFired,
  updateSessionLastLine,
  upsertSession,
  type SessionRecord,
  type ToolEvent,
} from './index.js';

// Use in-memory SQLite for all tests via the env-var hook in openDb()
beforeAll(() => {
  process.env.VETO_DB_PATH = ':memory:';
});

// Each test gets a fresh in-memory DB by resetting the global cache
beforeEach(() => _resetDbCache());
afterEach(() => _resetDbCache());

const BASE: ToolEvent = {
  session_id: 'sess-1',
  tool_name: 'Bash',
  model: 'claude-sonnet-4-6',
  input_tokens: 1_000,
  cached_tokens: 0,
  output_tokens: 500,
  cost_usd: 0.01,
  ts: 1_000_000,
};

// ── openDb ──────────────────────────────────────────────────────────────────

describe('openDb', () => {
  it('creates the events table', () => {
    const db = openDb(':memory:');
    // Would throw if table doesn't exist
    db.prepare('SELECT COUNT(*) FROM events').get();
  });

  it('creates the idx_events_session index', () => {
    const db = openDb(':memory:');
    const row = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='index' AND name='idx_events_session'`)
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('idx_events_session');
  });

  it('returns cached instance on repeated no-path calls', () => {
    const db1 = openDb(); // caches to VETO_DB_PATH = :memory:
    const db2 = openDb(); // returns same cached instance
    expect(db1).toBe(db2);
  });

  it('path argument bypasses the global cache', () => {
    const dbA = openDb(':memory:');
    const dbB = openDb(':memory:');
    // Each explicit :memory: call returns a distinct connection
    expect(dbA).not.toBe(dbB);
  });
});

// ── _resetDbCache ────────────────────────────────────────────────────────────

describe('_resetDbCache', () => {
  it('is safe when cache is already empty', () => {
    expect(() => _resetDbCache()).not.toThrow();
  });

  it('closes and clears the cached connection', () => {
    const db1 = openDb(); // caches
    _resetDbCache();
    const db2 = openDb(); // creates fresh connection
    expect(db1).not.toBe(db2);
  });
});

// ── insertEvent ──────────────────────────────────────────────────────────────

describe('insertEvent', () => {
  it('inserts a row retrievable by session_id', () => {
    const db = openDb(':memory:');
    insertEvent(BASE, db);
    const row = db.prepare('SELECT * FROM events').get() as ToolEvent;
    expect(row.tool_name).toBe('Bash');
    expect(row.cost_usd).toBeCloseTo(0.01);
    expect(row.session_id).toBe('sess-1');
  });

  it('maps undefined optional fields to NULL', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, tool_use_id: undefined, task_id: undefined }, db);
    const row = db.prepare('SELECT * FROM events').get() as {
      tool_use_id: unknown;
      task_id: unknown;
    };
    expect(row.tool_use_id).toBeNull();
    expect(row.task_id).toBeNull();
  });

  it('persists provided optional fields', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, tool_use_id: 'uid-1', task_id: 'task-1' }, db);
    const row = db.prepare('SELECT * FROM events').get() as {
      tool_use_id: string;
      task_id: string;
    };
    expect(row.tool_use_id).toBe('uid-1');
    expect(row.task_id).toBe('task-1');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb(); // populate cache (uses :memory: via env var)
    insertEvent(BASE); // no db arg → uses cache
    const db = openDb();
    const count = (db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;
    expect(count).toBe(1);
  });
});

// ── getSessionSummary ────────────────────────────────────────────────────────

describe('getSessionSummary', () => {
  it('returns zeros and empty tools for an unknown session', () => {
    const db = openDb(':memory:');
    const result = getSessionSummary('no-such-session', db);
    expect(result.cost_usd).toBe(0);
    expect(result.event_count).toBe(0);
    expect(result.top_tools).toEqual([]);
  });

  it('sums cost and counts events for the session', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, cost_usd: 0.01 }, db);
    insertEvent({ ...BASE, cost_usd: 0.02 }, db);
    const result = getSessionSummary('sess-1', db);
    expect(result.cost_usd).toBeCloseTo(0.03);
    expect(result.event_count).toBe(2);
  });

  it('ignores events from other sessions', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, session_id: 'sess-1', cost_usd: 0.05 }, db);
    insertEvent({ ...BASE, session_id: 'sess-2', cost_usd: 0.10 }, db);
    const result = getSessionSummary('sess-1', db);
    expect(result.cost_usd).toBeCloseTo(0.05);
    expect(result.event_count).toBe(1);
  });

  it('returns top 3 tools sorted by cost descending', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, tool_name: 'Read',  cost_usd: 0.01 }, db);
    insertEvent({ ...BASE, tool_name: 'Bash',  cost_usd: 0.05 }, db);
    insertEvent({ ...BASE, tool_name: 'Write', cost_usd: 0.03 }, db);
    insertEvent({ ...BASE, tool_name: 'Edit',  cost_usd: 0.02 }, db);
    const { top_tools } = getSessionSummary('sess-1', db);
    expect(top_tools.length).toBe(3);
    expect(top_tools[0].tool_name).toBe('Bash');
    expect(top_tools[1].tool_name).toBe('Write');
    expect(top_tools[2].tool_name).toBe('Edit');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb(); // populate cache
    insertEvent(BASE);
    const result = getSessionSummary('sess-1');
    expect(result.event_count).toBe(1);
  });
});

// ── getSince ─────────────────────────────────────────────────────────────────

describe('getSince', () => {
  it('returns zeros when no events fall in the time window', () => {
    const db = openDb(':memory:');
    const result = getSince(Date.now() + 100_000, db);
    expect(result.cost_usd).toBe(0);
    expect(result.event_count).toBe(0);
    expect(result.top_tools).toEqual([]);
  });

  it('aggregates only events at or after sinceMs', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, ts: 1000, cost_usd: 0.01 }, db);
    insertEvent({ ...BASE, ts: 2000, cost_usd: 0.02 }, db);
    insertEvent({ ...BASE, ts: 3000, cost_usd: 0.04 }, db);
    const result = getSince(2000, db);
    expect(result.cost_usd).toBeCloseTo(0.06); // ts=2000 and ts=3000
    expect(result.event_count).toBe(2);
  });

  it('returns top tools sorted by cost', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, tool_name: 'Bash', cost_usd: 0.10, ts: 1000 }, db);
    insertEvent({ ...BASE, tool_name: 'Read', cost_usd: 0.05, ts: 1000 }, db);
    const result = getSince(500, db);
    expect(result.top_tools[0].tool_name).toBe('Bash');
    expect(result.top_tools[1].tool_name).toBe('Read');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    insertEvent({ ...BASE, ts: 1000 });
    const result = getSince(500);
    expect(result.event_count).toBe(1);
  });
});

// ── getLatestSessionId ───────────────────────────────────────────────────────

describe('getLatestSessionId', () => {
  it('returns null when no events exist', () => {
    const db = openDb(':memory:');
    expect(getLatestSessionId(db)).toBeNull();
  });

  it('returns the session_id of the most recent event', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, session_id: 'old-sess', ts: 1000 }, db);
    insertEvent({ ...BASE, session_id: 'new-sess', ts: 9999 }, db);
    expect(getLatestSessionId(db)).toBe('new-sess');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    insertEvent(BASE);
    expect(getLatestSessionId()).toBe('sess-1');
  });
});

// ── sessions table ───────────────────────────────────────────────────────────

const BASE_SESSION: SessionRecord = {
  session_id: 'test-session',
  model: 'claude-sonnet-4-6',
  transcript_path: '/tmp/session.jsonl',
  cwd: '/home/user/project',
  started_at: 1_000_000,
  last_line: 0,
};

describe('upsertSession', () => {
  it('inserts a new session record', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    const row = db.prepare('SELECT * FROM sessions WHERE session_id = ?').get('test-session') as SessionRecord;
    expect(row.model).toBe('claude-sonnet-4-6');
    expect(row.transcript_path).toBe('/tmp/session.jsonl');
    expect(row.last_line).toBe(0);
  });

  it('updates model and transcript_path on conflict but preserves last_line', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    // manually advance last_line to simulate progress
    db.prepare('UPDATE sessions SET last_line = 42 WHERE session_id = ?').run('test-session');
    // re-upsert (e.g. session resume) with updated model
    upsertSession({ ...BASE_SESSION, model: 'claude-opus-4-7' }, db);
    const row = db.prepare('SELECT * FROM sessions WHERE session_id = ?').get('test-session') as SessionRecord;
    expect(row.model).toBe('claude-opus-4-7');
    expect(row.last_line).toBe(42); // preserved
  });

  it('handles undefined cwd by storing NULL', () => {
    const db = openDb(':memory:');
    upsertSession({ ...BASE_SESSION, cwd: undefined }, db);
    const row = db.prepare('SELECT cwd FROM sessions WHERE session_id = ?').get('test-session') as { cwd: unknown };
    expect(row.cwd).toBeNull();
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    upsertSession(BASE_SESSION);
    const result = getSession('test-session');
    expect(result?.model).toBe('claude-sonnet-4-6');
  });
});

describe('getSession', () => {
  it('returns null for an unknown session_id', () => {
    const db = openDb(':memory:');
    expect(getSession('no-such-session', db)).toBeNull();
  });

  it('returns the session record for a known session_id', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    const result = getSession('test-session', db);
    expect(result).not.toBeNull();
    expect(result?.session_id).toBe('test-session');
    expect(result?.transcript_path).toBe('/tmp/session.jsonl');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    upsertSession(BASE_SESSION);
    expect(getSession('test-session')).not.toBeNull();
  });
});

describe('updateSessionLastLine', () => {
  it('updates the last_line field for an existing session', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    updateSessionLastLine('test-session', 99, db);
    const row = db.prepare('SELECT last_line FROM sessions WHERE session_id = ?').get('test-session') as { last_line: number };
    expect(row.last_line).toBe(99);
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    upsertSession(BASE_SESSION);
    updateSessionLastLine('test-session', 55);
    const result = getSession('test-session');
    expect(result?.last_line).toBe(55);
  });
});

// ── linkSubagent ─────────────────────────────────────────────────────────────

describe('linkSubagent', () => {
  it('sets parent_session_id on the subagent session', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    upsertSession({ ...BASE_SESSION, session_id: 'child-session' }, db);
    linkSubagent('test-session', 'child-session', db);
    const child = db
      .prepare('SELECT parent_session_id FROM sessions WHERE session_id = ?')
      .get('child-session') as { parent_session_id: string | null };
    expect(child.parent_session_id).toBe('test-session');
  });

  it('does not affect the parent session', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    upsertSession({ ...BASE_SESSION, session_id: 'child-session' }, db);
    linkSubagent('test-session', 'child-session', db);
    const parent = db
      .prepare('SELECT parent_session_id FROM sessions WHERE session_id = ?')
      .get('test-session') as { parent_session_id: string | null };
    expect(parent.parent_session_id).toBeNull();
  });

  it('is idempotent — re-linking produces the same result', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    upsertSession({ ...BASE_SESSION, session_id: 'child-session' }, db);
    linkSubagent('test-session', 'child-session', db);
    linkSubagent('test-session', 'child-session', db);
    const child = db
      .prepare('SELECT parent_session_id FROM sessions WHERE session_id = ?')
      .get('child-session') as { parent_session_id: string | null };
    expect(child.parent_session_id).toBe('test-session');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    upsertSession(BASE_SESSION);
    upsertSession({ ...BASE_SESSION, session_id: 'child-session' });
    linkSubagent('test-session', 'child-session');
    const child = getSession('child-session');
    expect(child?.parent_session_id).toBe('test-session');
  });
});

// ── getReport ────────────────────────────────────────────────────────────────

describe('getReport', () => {
  it('returns zeros and empty arrays when no events in range', () => {
    const db = openDb(':memory:');
    const report = getReport(Date.now() + 100_000, db);
    expect(report.total_cost_usd).toBe(0);
    expect(report.total_events).toBe(0);
    expect(report.sessions).toEqual([]);
    expect(report.daily).toEqual([]);
    expect(report.top_tools).toEqual([]);
  });

  it('sums total cost and events within the time window', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, ts: 1000, cost_usd: 0.05 }, db);
    insertEvent({ ...BASE, ts: 2000, cost_usd: 0.10 }, db);
    const report = getReport(500, db);
    expect(report.total_cost_usd).toBeCloseTo(0.15);
    expect(report.total_events).toBe(2);
  });

  it('excludes events before sinceMs', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, ts: 500, cost_usd: 0.99 }, db);
    insertEvent({ ...BASE, ts: 2000, cost_usd: 0.05 }, db);
    const report = getReport(1000, db);
    expect(report.total_cost_usd).toBeCloseTo(0.05);
    expect(report.total_events).toBe(1);
  });

  it('groups events by session with correct totals', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    insertEvent({ ...BASE, session_id: 'test-session', ts: 1000, cost_usd: 0.03 }, db);
    insertEvent({ ...BASE, session_id: 'test-session', ts: 2000, cost_usd: 0.07 }, db);
    insertEvent({ ...BASE, session_id: 'other-session', ts: 1500, cost_usd: 0.02 }, db);
    const report = getReport(0, db);
    expect(report.sessions.length).toBe(2);
    const main = report.sessions.find((s) => s.session_id === 'test-session');
    expect(main?.cost_usd).toBeCloseTo(0.10);
    expect(main?.event_count).toBe(2);
    expect(main?.model).toBe('claude-sonnet-4-6');
  });

  it('marks subagent sessions with parent_session_id', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    upsertSession({ ...BASE_SESSION, session_id: 'child-session' }, db);
    linkSubagent('test-session', 'child-session', db);
    insertEvent({ ...BASE, session_id: 'test-session', ts: 1000, cost_usd: 0.05 }, db);
    insertEvent({ ...BASE, session_id: 'child-session', ts: 2000, cost_usd: 0.02 }, db);
    const report = getReport(0, db);
    const child = report.sessions.find((s) => s.session_id === 'child-session');
    expect(child?.parent_session_id).toBe('test-session');
  });

  it('returns top tools across all sessions, capped at 5', () => {
    const db = openDb(':memory:');
    const tools = ['Bash', 'Read', 'Edit', 'Write', 'Search', 'Agent'];
    tools.forEach((t, i) =>
      insertEvent({ ...BASE, tool_name: t, cost_usd: (tools.length - i) * 0.01, ts: 1000 }, db),
    );
    const report = getReport(0, db);
    expect(report.top_tools.length).toBe(5);
    expect(report.top_tools[0].tool_name).toBe('Bash');
  });

  it('includes per-session top tools capped at 3', () => {
    const db = openDb(':memory:');
    upsertSession(BASE_SESSION, db);
    insertEvent({ ...BASE, session_id: 'test-session', tool_name: 'Bash',  cost_usd: 0.10, ts: 1000 }, db);
    insertEvent({ ...BASE, session_id: 'test-session', tool_name: 'Read',  cost_usd: 0.06, ts: 1001 }, db);
    insertEvent({ ...BASE, session_id: 'test-session', tool_name: 'Edit',  cost_usd: 0.04, ts: 1002 }, db);
    insertEvent({ ...BASE, session_id: 'test-session', tool_name: 'Write', cost_usd: 0.02, ts: 1003 }, db);
    const report = getReport(0, db);
    const sess = report.sessions.find((s) => s.session_id === 'test-session');
    expect(sess?.top_tools.length).toBe(3);
    expect(sess?.top_tools[0].tool_name).toBe('Bash');
  });

  it('returns sessions ordered by cost descending', () => {
    const db = openDb(':memory:');
    insertEvent({ ...BASE, session_id: 'cheap', cost_usd: 0.01, ts: 1000 }, db);
    insertEvent({ ...BASE, session_id: 'expensive', cost_usd: 0.50, ts: 1001 }, db);
    const report = getReport(0, db);
    expect(report.sessions[0].session_id).toBe('expensive');
    expect(report.sessions[1].session_id).toBe('cheap');
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    insertEvent({ ...BASE, ts: 1000 });
    const report = getReport(0);
    expect(report.total_events).toBe(1);
  });
});

// ── getFiredThresholds / recordThresholdFired ────────────────────────────────

describe('recordThresholdFired', () => {
  it('records a threshold for retrieval', () => {
    const db = openDb(':memory:');
    recordThresholdFired('sess-1', 'session', 0.8, db);
    const fired = getFiredThresholds('sess-1', 'session', db);
    expect(fired).toContain(0.8);
  });

  it('is idempotent — INSERT OR IGNORE prevents duplicates', () => {
    const db = openDb(':memory:');
    recordThresholdFired('sess-1', 'session', 0.8, db);
    recordThresholdFired('sess-1', 'session', 0.8, db);
    const fired = getFiredThresholds('sess-1', 'session', db);
    expect(fired.filter((t) => t === 0.8).length).toBe(1);
  });

  it('allows same threshold for different window kinds', () => {
    const db = openDb(':memory:');
    recordThresholdFired('sess-1', 'session', 0.8, db);
    recordThresholdFired('sess-1', 'day', 0.8, db);
    expect(getFiredThresholds('sess-1', 'session', db)).toContain(0.8);
    expect(getFiredThresholds('sess-1', 'day', db)).toContain(0.8);
  });

  it('uses the global cached DB when no explicit db is passed', () => {
    openDb();
    recordThresholdFired('sess-1', 'session', 0.5);
    const fired = getFiredThresholds('sess-1', 'session');
    expect(fired).toContain(0.5);
  });
});

describe('getFiredThresholds', () => {
  it('returns empty array when nothing has fired', () => {
    const db = openDb(':memory:');
    expect(getFiredThresholds('sess-1', 'session', db)).toEqual([]);
  });

  it('returns only thresholds for the requested session', () => {
    const db = openDb(':memory:');
    recordThresholdFired('sess-1', 'session', 0.5, db);
    recordThresholdFired('sess-2', 'session', 0.8, db);
    const fired = getFiredThresholds('sess-1', 'session', db);
    expect(fired).toContain(0.5);
    expect(fired).not.toContain(0.8);
  });

  it('returns only thresholds for the requested window kind', () => {
    const db = openDb(':memory:');
    recordThresholdFired('sess-1', 'session', 0.5, db);
    recordThresholdFired('sess-1', 'day', 0.8, db);
    expect(getFiredThresholds('sess-1', 'session', db)).toEqual([0.5]);
    expect(getFiredThresholds('sess-1', 'day', db)).toEqual([0.8]);
  });

  it('returns multiple fired thresholds in insertion order', () => {
    const db = openDb(':memory:');
    recordThresholdFired('sess-1', 'session', 0.5, db);
    recordThresholdFired('sess-1', 'session', 0.8, db);
    const fired = getFiredThresholds('sess-1', 'session', db);
    expect(fired).toEqual([0.5, 0.8]);
  });
});
