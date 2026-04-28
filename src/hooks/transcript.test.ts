import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readUsageSince, type RawUsage } from './transcript.js';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'veto-transcript-'));
  file = join(dir, 'session.jsonl');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function assistantLine(usage: Partial<RawUsage>): string {
  return JSON.stringify({ type: 'assistant', message: { role: 'assistant', usage } });
}

function write(lines: string[]): void {
  writeFileSync(file, lines.join('\n') + '\n');
}

describe('readUsageSince', () => {
  it('returns zero usage when file does not exist', () => {
    const { usage, lastLine } = readUsageSince('/nonexistent/path.jsonl', 0);
    expect(usage.input_tokens).toBe(0);
    expect(usage.output_tokens).toBe(0);
    expect(lastLine).toBe(0);
  });

  it('returns zero usage and lastLine 0 for effectively empty file', () => {
    write([]);
    const { usage, lastLine } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(0);
    expect(lastLine).toBe(0);
  });

  it('returns zero usage when there are no assistant messages', () => {
    write([
      JSON.stringify({ type: 'user', message: { role: 'user', content: [] } }),
      JSON.stringify({ type: 'queue-operation' }),
    ]);
    const { usage } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(0);
    expect(usage.output_tokens).toBe(0);
  });

  it('extracts all four usage fields from one assistant message', () => {
    write([
      assistantLine({
        input_tokens: 1_000,
        cache_creation_input_tokens: 200,
        cache_read_input_tokens: 500,
        output_tokens: 300,
      }),
    ]);
    const { usage, lastLine } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(1_000);
    expect(usage.cache_creation_input_tokens).toBe(200);
    expect(usage.cache_read_input_tokens).toBe(500);
    expect(usage.output_tokens).toBe(300);
    expect(lastLine).toBe(1);
  });

  it('sums usage across multiple assistant messages', () => {
    write([
      assistantLine({ input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }),
      JSON.stringify({ type: 'user' }),
      assistantLine({ input_tokens: 200, output_tokens: 100, cache_creation_input_tokens: 50, cache_read_input_tokens: 25 }),
    ]);
    const { usage } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(300);
    expect(usage.output_tokens).toBe(150);
    expect(usage.cache_creation_input_tokens).toBe(50);
    expect(usage.cache_read_input_tokens).toBe(25);
  });

  it('only reads lines at or after fromLine', () => {
    write([
      assistantLine({ input_tokens: 9_999, output_tokens: 9_999, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }),
      JSON.stringify({ type: 'user' }),
      assistantLine({ input_tokens: 200, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }),
    ]);
    // skip the first 2 lines (index 0 and 1)
    const { usage, lastLine } = readUsageSince(file, 2);
    expect(usage.input_tokens).toBe(200);
    expect(usage.output_tokens).toBe(100);
    expect(lastLine).toBe(3);
  });

  it('skips malformed JSON lines without throwing', () => {
    writeFileSync(
      file,
      [
        'not-json',
        assistantLine({ input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }),
        '{broken',
      ].join('\n') + '\n',
    );
    const { usage } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(100);
  });

  it('handles assistant message with no usage field', () => {
    writeFileSync(file, JSON.stringify({ type: 'assistant', message: { content: [] } }) + '\n');
    const { usage } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(0);
  });

  it('defaults missing usage sub-fields to 0', () => {
    writeFileSync(
      file,
      JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 77 } } }) + '\n',
    );
    const { usage } = readUsageSince(file, 0);
    expect(usage.input_tokens).toBe(77);
    expect(usage.output_tokens).toBe(0);
    expect(usage.cache_read_input_tokens).toBe(0);
    expect(usage.cache_creation_input_tokens).toBe(0);
  });

  it('returns correct lastLine reflecting total non-blank lines', () => {
    write(['line1', 'line2', 'line3']);
    const { lastLine } = readUsageSince(file, 0);
    expect(lastLine).toBe(3);
  });
});
