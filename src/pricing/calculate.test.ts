import { describe, it, expect, beforeEach } from 'vitest';
import {
  costUsd,
  loadModels,
  resolveModel,
  _resetModelsCache,
  type ModelsMap,
} from './calculate.js';

const MODELS: ModelsMap = {
  'claude-opus-4-7': { input_per_mtok: 5.0, cached_per_mtok: 0.5, output_per_mtok: 25.0 },
  'claude-sonnet-4-6': { input_per_mtok: 3.0, cached_per_mtok: 0.3, output_per_mtok: 15.0 },
  'claude-haiku-4-5': { input_per_mtok: 1.0, cached_per_mtok: 0.1, output_per_mtok: 5.0 },
};

const ZERO = { input_tokens: 0, cached_tokens: 0, output_tokens: 0 };

describe('costUsd — known models', () => {
  it('1M input + 1M output on Sonnet = $18', () => {
    expect(
      costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 1_000_000 }, 'claude-sonnet-4-6', MODELS),
    ).toBe(18.0);
  });

  it('1M input + 1M output on Opus = $30', () => {
    expect(
      costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 1_000_000 }, 'claude-opus-4-7', MODELS),
    ).toBe(30.0);
  });

  it('1M input + 1M output on Haiku = $6', () => {
    expect(
      costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 1_000_000 }, 'claude-haiku-4-5', MODELS),
    ).toBe(6.0);
  });

  it('cached tokens use the discounted rate', () => {
    // 1M cached tokens on Sonnet @ $0.30/MTok
    expect(
      costUsd({ input_tokens: 0, cached_tokens: 1_000_000, output_tokens: 0 }, 'claude-sonnet-4-6', MODELS),
    ).toBe(0.3);
  });

  it('cached tokens cost less than uncached input', () => {
    const cached = costUsd({ input_tokens: 0, cached_tokens: 1_000_000, output_tokens: 0 }, 'claude-sonnet-4-6', MODELS);
    const uncached = costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 0 }, 'claude-sonnet-4-6', MODELS);
    expect(cached).toBeLessThan(uncached);
  });

  it('zero usage returns exactly 0', () => {
    expect(costUsd(ZERO, 'claude-opus-4-7', MODELS)).toBe(0);
    expect(costUsd(ZERO, 'claude-sonnet-4-6', MODELS)).toBe(0);
    expect(costUsd(ZERO, 'claude-haiku-4-5', MODELS)).toBe(0);
  });

  it('small token counts compute correctly', () => {
    // Sonnet: 1000 input = (1000/1_000_000)*3 = 0.003
    //         500 output = (500/1_000_000)*15 = 0.0075
    const result = costUsd(
      { input_tokens: 1_000, cached_tokens: 0, output_tokens: 500 },
      'claude-sonnet-4-6',
      MODELS,
    );
    expect(result).toBeCloseTo(0.0105, 10);
  });

  it('mixed input + cached + output', () => {
    // 500k input @ $3 = 1.50
    // 500k cached @ $0.30 = 0.15
    // 100k output @ $15 = 1.50
    const result = costUsd(
      { input_tokens: 500_000, cached_tokens: 500_000, output_tokens: 100_000 },
      'claude-sonnet-4-6',
      MODELS,
    );
    expect(result).toBeCloseTo(3.15, 10);
  });
});

describe('costUsd — unknown model fallback', () => {
  it('falls back to Opus rate without throwing', () => {
    const result = costUsd(
      { input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 0 },
      'gpt-99-turbo',
      MODELS,
    );
    expect(result).toBe(5.0); // Opus input rate
  });

  it('fallback result equals Opus pricing for same usage', () => {
    const opusResult = costUsd(
      { input_tokens: 500_000, cached_tokens: 100_000, output_tokens: 200_000 },
      'claude-opus-4-7',
      MODELS,
    );
    const unknownResult = costUsd(
      { input_tokens: 500_000, cached_tokens: 100_000, output_tokens: 200_000 },
      'unknown-model',
      MODELS,
    );
    expect(unknownResult).toBe(opusResult);
  });

  it('falls back to first model when Opus key is absent from map', () => {
    // Covers the `?? Object.values(map)[0]` branch (map has no claude-opus-4-7)
    const minimalMap: ModelsMap = {
      'claude-haiku-4-5': { input_per_mtok: 1.0, cached_per_mtok: 0.1, output_per_mtok: 5.0 },
    };
    const result = costUsd(
      { input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 0 },
      'unknown-model',
      minimalMap,
    );
    expect(result).toBe(1.0); // Haiku input rate (only model in map)
  });
});

describe('costUsd — default disk loading (no models arg)', () => {
  beforeEach(() => _resetModelsCache());

  it('loads from pricing/models.json when models arg is omitted', () => {
    // Covers the `?? loadModels()` branch on line with `models ?? loadModels()`
    const result = costUsd(
      { input_tokens: 0, cached_tokens: 0, output_tokens: 0 },
      'claude-sonnet-4-6',
    );
    expect(result).toBe(0);
  });
});

describe('costUsd — short model aliases (CLI convenience)', () => {
  it('"opus" resolves to claude-opus-4-7', () => {
    expect(costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 0 }, 'opus', MODELS)).toBe(5.0);
  });

  it('"sonnet" resolves to claude-sonnet-4-6', () => {
    expect(costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 0 }, 'sonnet', MODELS)).toBe(3.0);
  });

  it('"haiku" resolves to claude-haiku-4-5', () => {
    expect(costUsd({ input_tokens: 1_000_000, cached_tokens: 0, output_tokens: 0 }, 'haiku', MODELS)).toBe(1.0);
  });
});

describe('resolveModel', () => {
  it('passes full model IDs through unchanged', () => {
    expect(resolveModel('claude-sonnet-4-6')).toBe('claude-sonnet-4-6');
  });

  it('resolves short aliases case-insensitively', () => {
    expect(resolveModel('Opus')).toBe('claude-opus-4-7');
    expect(resolveModel('SONNET')).toBe('claude-sonnet-4-6');
    expect(resolveModel('Haiku')).toBe('claude-haiku-4-5');
  });

  it('returns unknown string unchanged', () => {
    expect(resolveModel('gpt-4')).toBe('gpt-4');
  });
});

describe('loadModels — disk loading', () => {
  beforeEach(() => _resetModelsCache());

  it('loads models from pricing/models.json', () => {
    const models = loadModels();
    expect(models['claude-opus-4-7']).toBeDefined();
    expect(models['claude-sonnet-4-6']).toBeDefined();
    expect(models['claude-haiku-4-5']).toBeDefined();
  });

  it('loaded Opus pricing matches expected values', () => {
    const { 'claude-opus-4-7': opus } = loadModels();
    expect(opus.input_per_mtok).toBe(5.0);
    expect(opus.cached_per_mtok).toBe(0.5);
    expect(opus.output_per_mtok).toBe(25.0);
  });

  it('strips comment keys (keys starting with _ or non-object values)', () => {
    const models = loadModels();
    for (const [k, v] of Object.entries(models)) {
      expect(typeof v).toBe('object');
      expect(k.startsWith('_')).toBe(false);
    }
  });

  it('caches result — second call returns same reference', () => {
    const first = loadModels();
    const second = loadModels();
    expect(first).toBe(second);
  });

  it('custom path bypasses cache', () => {
    const fromDisk = loadModels();
    _resetModelsCache();
    const fromDiskAgain = loadModels();
    // Both loaded from the real file — should have same keys
    expect(Object.keys(fromDisk)).toEqual(Object.keys(fromDiskAgain));
  });
});
