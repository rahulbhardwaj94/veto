import { existsSync, readFileSync } from 'node:fs';

export interface RawUsage {
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}

export interface TranscriptResult {
  usage: RawUsage;
  lastLine: number;
}

const ZERO: RawUsage = {
  input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens: 0,
};

/**
 * Reads a Claude Code transcript JSONL file and sums usage from all
 * assistant messages starting at `fromLine` (0-indexed, exclusive of blanks).
 * Returns the new line count as `lastLine` for use as the next watermark.
 */
export function readUsageSince(path: string, fromLine: number): TranscriptResult {
  if (!existsSync(path)) {
    return { usage: { ...ZERO }, lastLine: fromLine };
  }

  const text = readFileSync(path, 'utf-8');
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  const usage: RawUsage = { ...ZERO };

  for (let i = fromLine; i < lines.length; i++) {
    try {
      const obj = JSON.parse(lines[i]) as Record<string, unknown>;
      if (obj.type !== 'assistant') continue;

      const msg = obj.message as Record<string, unknown> | undefined;
      const u = msg?.usage as Partial<RawUsage> | undefined;
      if (!u) continue;

      usage.input_tokens += u.input_tokens ?? 0;
      usage.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0;
      usage.cache_read_input_tokens += u.cache_read_input_tokens ?? 0;
      usage.output_tokens += u.output_tokens ?? 0;
    } catch {
      // skip malformed lines silently
    }
  }

  return { usage, lastLine: lines.length };
}
