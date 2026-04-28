import type { VetoConfig } from '../config/index.js';

export interface DegradeResult {
  updatedInput?: Record<string, unknown>;
  additionalContext: string;
}

const READ_LINE_LIMIT = 200;

/**
 * Rewrites a tool's input for degrade mode:
 *   - Read: caps line limit to READ_LINE_LIMIT to reduce token ingestion.
 *   - All tools: injects additionalContext telling Claude to switch to a
 *     cheaper model and keep responses brief.
 */
export function degradeInput(
  toolName: string,
  toolInput: Record<string, unknown>,
  config: VetoConfig,
  fraction: number,
): DegradeResult {
  const pct = (fraction * 100).toFixed(0);
  const model = config.degrade_to ?? 'claude-haiku-4-5';
  const additionalContext =
    `Veto degrade mode (budget at ${pct}%): switch to ${model} for remaining calls. Keep responses brief.`;

  if (toolName === 'Read') {
    const existing = typeof toolInput.limit === 'number' ? toolInput.limit : Infinity;
    const limit = Math.min(existing, READ_LINE_LIMIT);
    return { updatedInput: { ...toolInput, limit }, additionalContext };
  }

  return { additionalContext };
}
