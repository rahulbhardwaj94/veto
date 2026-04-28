import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export interface TokenUsage {
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
}

export interface ModelPricing {
  input_per_mtok: number;
  cached_per_mtok: number;
  output_per_mtok: number;
}

export type ModelsMap = Record<string, ModelPricing>;

const MODELS_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'pricing',
  'models.json',
);

let _cache: ModelsMap | null = null;

export function loadModels(path?: string): ModelsMap {
  if (!path && _cache) return _cache;

  const raw = readFileSync(path ?? MODELS_PATH, 'utf-8');
  const parsed = JSON.parse(raw) as Record<string, unknown>;

  const result: ModelsMap = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      result[k] = v as ModelPricing;
    }
  }

  if (!path) _cache = result;
  return result;
}

/** Test helper — clears the module-level models cache. */
export function _resetModelsCache(): void {
  _cache = null;
}

const OPUS_FALLBACK = 'claude-opus-4-7';

/** Short aliases accepted by the CLI (e.g. "opus" → "claude-opus-4-7"). */
const ALIASES: Record<string, string> = {
  opus: 'claude-opus-4-7',
  sonnet: 'claude-sonnet-4-6',
  haiku: 'claude-haiku-4-5',
};

export function resolveModel(input: string): string {
  return ALIASES[input.toLowerCase()] ?? input;
}

/**
 * Calculates the USD cost for a token usage record.
 * If `models` is omitted, loads pricing/models.json from disk (cached after first load).
 * Unknown models fall back to Opus pricing and write a warning to stderr.
 */
export function costUsd(usage: TokenUsage, model: string, models?: ModelsMap): number {
  const map = models ?? loadModels();
  const resolved = resolveModel(model);
  let pricing = map[resolved];

  if (!pricing) {
    process.stderr.write(`veto: unknown model "${model}", falling back to Opus rate\n`);
    pricing = map[OPUS_FALLBACK] ?? Object.values(map)[0];
  }

  const input = (usage.input_tokens / 1_000_000) * pricing.input_per_mtok;
  const cached = (usage.cached_tokens / 1_000_000) * pricing.cached_per_mtok;
  const output = (usage.output_tokens / 1_000_000) * pricing.output_per_mtok;
  return input + cached + output;
}
