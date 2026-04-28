import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface ToolEvent {
  session_id: string;
  tool_use_id?: string;
  tool_name: string;
  model: string;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  cost_usd: number;
  ts: number;
  task_id?: string;
}

export interface TopTool {
  tool_name: string;
  cost_usd: number;
}

export interface SpendSummary {
  cost_usd: number;
  event_count: number;
  top_tools: TopTool[];
}

export interface SessionRecord {
  session_id: string;
  model: string;
  transcript_path: string;
  cwd?: string;
  started_at: number;
  last_line: number;
  parent_session_id?: string | null;
}

export interface SessionReport {
  session_id: string;
  parent_session_id: string | null;
  model: string;
  cwd: string | null;
  started_at: number;
  cost_usd: number;
  event_count: number;
  top_tools: TopTool[];
}

export interface DailySpend {
  date: string;
  cost_usd: number;
  event_count: number;
}

export interface ReportData {
  since_ms: number;
  total_cost_usd: number;
  total_events: number;
  sessions: SessionReport[];
  daily: DailySpend[];
  top_tools: TopTool[];
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS sessions (
    session_id        TEXT    PRIMARY KEY,
    model             TEXT    NOT NULL,
    transcript_path   TEXT    NOT NULL DEFAULT '',
    cwd               TEXT,
    started_at        INTEGER NOT NULL,
    last_line         INTEGER NOT NULL DEFAULT 0,
    parent_session_id TEXT
  );

  CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  TEXT    NOT NULL,
    tool_use_id TEXT,
    tool_name   TEXT    NOT NULL,
    model       TEXT    NOT NULL,
    input_tokens  INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd    REAL    NOT NULL DEFAULT 0,
    ts          INTEGER NOT NULL,
    task_id     TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);
  CREATE INDEX IF NOT EXISTS idx_events_ts      ON events(ts);

  CREATE TABLE IF NOT EXISTS threshold_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  TEXT    NOT NULL,
    window_kind TEXT    NOT NULL,
    threshold   REAL    NOT NULL,
    fired_at    INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_threshold_unique
    ON threshold_events(session_id, window_kind, threshold);
`;

let _db: Database.Database | null = null;

export function _resetDbCache(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}

function defaultDbPath(): string {
  const override = process.env.VETO_DB_PATH;
  if (override) return override;
  const dir = join(homedir(), '.veto');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'usage.db');
}

// Adds columns introduced after the initial schema without breaking existing DBs.
function runMigrations(db: Database.Database): void {
  const cols = db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'parent_session_id')) {
    db.exec('ALTER TABLE sessions ADD COLUMN parent_session_id TEXT');
  }
  // Always ensure index exists — safe for fresh installs and post-migration.
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_parent ON sessions(parent_session_id)');
  // Phase 8: threshold_events may not exist on DBs created before this version.
  db.exec(`
    CREATE TABLE IF NOT EXISTS threshold_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id  TEXT    NOT NULL,
      window_kind TEXT    NOT NULL,
      threshold   REAL    NOT NULL,
      fired_at    INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_threshold_unique
      ON threshold_events(session_id, window_kind, threshold);
  `);
}

export function openDb(path?: string): Database.Database {
  if (!path && _db) return _db;
  const db = new Database(path ?? defaultDbPath());
  db.exec(SCHEMA);
  runMigrations(db);
  if (!path) _db = db;
  return db;
}

export function insertEvent(event: ToolEvent, db?: Database.Database): void {
  const conn = db ?? openDb();
  conn
    .prepare(
      `INSERT INTO events
         (session_id, tool_use_id, tool_name, model,
          input_tokens, cached_tokens, output_tokens, cost_usd, ts, task_id)
       VALUES
         (@session_id, @tool_use_id, @tool_name, @model,
          @input_tokens, @cached_tokens, @output_tokens, @cost_usd, @ts, @task_id)`,
    )
    .run({
      ...event,
      tool_use_id: event.tool_use_id ?? null,
      task_id: event.task_id ?? null,
    });
}

export function getSessionSummary(sessionId: string, db?: Database.Database): SpendSummary {
  const conn = db ?? openDb();

  const row = conn
    .prepare(
      `SELECT COALESCE(SUM(cost_usd), 0) AS cost_usd, COUNT(*) AS event_count
       FROM events WHERE session_id = ?`,
    )
    .get(sessionId) as { cost_usd: number; event_count: number };

  const top_tools = conn
    .prepare(
      `SELECT tool_name, SUM(cost_usd) AS cost_usd
       FROM events WHERE session_id = ?
       GROUP BY tool_name ORDER BY cost_usd DESC LIMIT 3`,
    )
    .all(sessionId) as TopTool[];

  return { ...row, top_tools };
}

export function getSince(sinceMs: number, db?: Database.Database): SpendSummary {
  const conn = db ?? openDb();

  const row = conn
    .prepare(
      `SELECT COALESCE(SUM(cost_usd), 0) AS cost_usd, COUNT(*) AS event_count
       FROM events WHERE ts >= ?`,
    )
    .get(sinceMs) as { cost_usd: number; event_count: number };

  const top_tools = conn
    .prepare(
      `SELECT tool_name, SUM(cost_usd) AS cost_usd
       FROM events WHERE ts >= ?
       GROUP BY tool_name ORDER BY cost_usd DESC LIMIT 3`,
    )
    .all(sinceMs) as TopTool[];

  return { ...row, top_tools };
}

export function getLatestSessionId(db?: Database.Database): string | null {
  const conn = db ?? openDb();
  const row = conn
    .prepare(`SELECT session_id FROM events ORDER BY ts DESC LIMIT 1`)
    .get() as { session_id: string } | undefined;
  return row?.session_id ?? null;
}

export function upsertSession(record: SessionRecord, db?: Database.Database): void {
  const conn = db ?? openDb();
  conn
    .prepare(
      `INSERT INTO sessions (session_id, model, transcript_path, cwd, started_at, last_line, parent_session_id)
       VALUES (@session_id, @model, @transcript_path, @cwd, @started_at, @last_line, @parent_session_id)
       ON CONFLICT(session_id) DO UPDATE SET
         model           = excluded.model,
         transcript_path = excluded.transcript_path,
         cwd             = excluded.cwd`,
    )
    .run({ ...record, cwd: record.cwd ?? null, parent_session_id: record.parent_session_id ?? null });
}

export function getSession(sessionId: string, db?: Database.Database): SessionRecord | null {
  const conn = db ?? openDb();
  const row = conn
    .prepare(`SELECT * FROM sessions WHERE session_id = ?`)
    .get(sessionId) as SessionRecord | undefined;
  return row ?? null;
}

export function updateSessionLastLine(
  sessionId: string,
  lastLine: number,
  db?: Database.Database,
): void {
  const conn = db ?? openDb();
  conn
    .prepare(`UPDATE sessions SET last_line = ? WHERE session_id = ?`)
    .run(lastLine, sessionId);
}

export function linkSubagent(
  parentSessionId: string,
  subagentSessionId: string,
  db?: Database.Database,
): void {
  const conn = db ?? openDb();
  conn
    .prepare(`UPDATE sessions SET parent_session_id = ? WHERE session_id = ?`)
    .run(parentSessionId, subagentSessionId);
}

export function getReport(sinceMs: number, db?: Database.Database): ReportData {
  const conn = db ?? openDb();

  const total = conn
    .prepare(
      `SELECT COALESCE(SUM(cost_usd), 0) AS cost_usd, COUNT(*) AS event_count
       FROM events WHERE ts >= ?`,
    )
    .get(sinceMs) as { cost_usd: number; event_count: number };

  const top_tools = conn
    .prepare(
      `SELECT tool_name, SUM(cost_usd) AS cost_usd
       FROM events WHERE ts >= ?
       GROUP BY tool_name ORDER BY cost_usd DESC LIMIT 5`,
    )
    .all(sinceMs) as TopTool[];

  const sessionRows = conn
    .prepare(
      `SELECT e.session_id,
              COALESCE(SUM(e.cost_usd), 0) AS cost_usd,
              COUNT(*) AS event_count,
              s.model, s.cwd, s.started_at, s.parent_session_id
       FROM events e
       LEFT JOIN sessions s ON s.session_id = e.session_id
       WHERE e.ts >= ?
       GROUP BY e.session_id
       ORDER BY cost_usd DESC`,
    )
    .all(sinceMs) as Array<{
      session_id: string;
      parent_session_id: string | null;
      model: string | null;
      cwd: string | null;
      started_at: number | null;
      cost_usd: number;
      event_count: number;
    }>;

  const sessions: SessionReport[] = sessionRows.map((row) => {
    const tools = conn
      .prepare(
        `SELECT tool_name, SUM(cost_usd) AS cost_usd
         FROM events WHERE session_id = ? AND ts >= ?
         GROUP BY tool_name ORDER BY cost_usd DESC LIMIT 3`,
      )
      .all(row.session_id, sinceMs) as TopTool[];

    return {
      session_id: row.session_id,
      parent_session_id: row.parent_session_id ?? null,
      model: row.model ?? 'unknown',
      cwd: row.cwd ?? null,
      started_at: row.started_at ?? sinceMs,
      cost_usd: row.cost_usd,
      event_count: row.event_count,
      top_tools: tools,
    };
  });

  const daily = conn
    .prepare(
      `SELECT date(ts / 1000, 'unixepoch') AS date,
              SUM(cost_usd) AS cost_usd,
              COUNT(*) AS event_count
       FROM events WHERE ts >= ?
       GROUP BY date ORDER BY date DESC`,
    )
    .all(sinceMs) as DailySpend[];

  return {
    since_ms: sinceMs,
    total_cost_usd: total.cost_usd,
    total_events: total.event_count,
    sessions,
    daily,
    top_tools,
  };
}

export function getFiredThresholds(
  sessionId: string,
  windowKind: string,
  db?: Database.Database,
): number[] {
  const conn = db ?? openDb();
  const rows = conn
    .prepare(
      `SELECT threshold FROM threshold_events
       WHERE session_id = ? AND window_kind = ?`,
    )
    .all(sessionId, windowKind) as { threshold: number }[];
  return rows.map((r) => r.threshold);
}

export function recordThresholdFired(
  sessionId: string,
  windowKind: string,
  threshold: number,
  db?: Database.Database,
): void {
  const conn = db ?? openDb();
  conn
    .prepare(
      `INSERT OR IGNORE INTO threshold_events (session_id, window_kind, threshold, fired_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(sessionId, windowKind, threshold, Date.now());
}
