import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import yaml from 'js-yaml';

export interface BudgetConfig {
  per_task?: number;
  per_session?: number;
  per_day?: number;
  per_5h_window?: number;
}

export interface WebhookConfig {
  type: 'slack' | 'desktop';
  url_env?: string;
}

export interface AttributionConfig {
  by_subagent: boolean;
  by_tool: boolean;
  by_file: boolean;
}

export interface VetoConfig {
  budgets: BudgetConfig;
  mode: 'allow' | 'ask' | 'degrade' | 'deny';
  degrade_to?: string;
  thresholds: {
    notify_at: number[];
  };
  webhooks?: WebhookConfig[];
  attribution: AttributionConfig;
}

export const DEFAULT_CONFIG: VetoConfig = {
  budgets: {
    per_session: 5.0,
    per_day: 15.0,
    per_5h_window: 8.0,
  },
  mode: 'ask',
  thresholds: {
    notify_at: [0.5, 0.8, 0.95],
  },
  attribution: {
    by_subagent: true,
    by_tool: true,
    by_file: false,
  },
};

function readYaml(path: string): Partial<VetoConfig> {
  try {
    if (!existsSync(path)) return {};
    const raw = readFileSync(path, 'utf-8');
    return (yaml.load(raw) as Partial<VetoConfig>) ?? {};
  } catch {
    return {};
  }
}

function mergeConfig(base: VetoConfig, override: Partial<VetoConfig>): VetoConfig {
  return {
    ...base,
    ...override,
    budgets: { ...base.budgets, ...override.budgets },
    thresholds: override.thresholds ?? base.thresholds,
    attribution: { ...base.attribution, ...override.attribution },
  };
}

/**
 * Loads config by merging, in order of increasing priority:
 *   1. Built-in defaults
 *   2. ~/.config/veto/config.yml  (global)
 *   3. <cwd>/.claude/veto.yml     (project)
 */
export function loadConfig(cwd?: string): VetoConfig {
  const globalPath = join(homedir(), '.config', 'veto', 'config.yml');
  const projectPath = join(cwd ?? process.cwd(), '.claude', 'veto.yml');

  const global = readYaml(globalPath);
  const project = readYaml(projectPath);

  return mergeConfig(mergeConfig(DEFAULT_CONFIG, global), project);
}
