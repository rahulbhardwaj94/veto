import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openDb, getSessionSummary, getSince, getLatestSessionId } from './db/index.js';
import { loadConfig } from './config/index.js';
import { renderStatusLine } from './status/render.js';

function logError(err: unknown): void {
  try {
    const dir = join(homedir(), '.veto');
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      join(dir, 'error.log'),
      `${new Date().toISOString()} [statusline] ${String(err)}\n`,
    );
  } catch {
    // ignore
  }
}

async function main(): Promise<void> {
  try {
    const db = openDb();
    const sessionId = process.env.CLAUDE_SESSION_ID ?? getLatestSessionId(db);

    if (!sessionId) {
      process.stdout.write('veto —\n');
      return;
    }

    const now = Date.now();
    const session = getSessionSummary(sessionId, db);
    const day = getSince(now - 24 * 60 * 60 * 1000, db);
    const window5h = getSince(now - 5 * 60 * 60 * 1000, db);
    const config = loadConfig();

    process.stdout.write(
      renderStatusLine({ sessionId, session, day, window5h, config }) + '\n',
    );
  } catch (err) {
    logError(err);
    process.stdout.write('veto —\n');
  }
}

void main();
