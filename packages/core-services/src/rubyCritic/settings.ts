import type { RfeQualityConfig } from "../configLoader.js";
import {
  defaultRubyCriticStateRoot,
  parseRubyCriticEnabled,
  parseRubyCriticPath,
  parseRubyCriticRequired,
  parseRubyCriticTimeoutMs,
} from "../runtime.js";
import {
  DEFAULT_RUBYCRITIC_EXECUTABLE,
  DEFAULT_RUBYCRITIC_TIMEOUT_MS,
} from "./constants.js";

export interface RubyCriticSettings {
  enabled: boolean;
  required: boolean;
  timeoutMs: number;
  executable: string;
  stateRoot: string;
  excludedPaths: string[];
}

export interface RubyCriticSettingsOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_RUBYCRITIC_TIMEOUT_MS;
}

/**
 * Merge `.rfe.yml` RubyCritic options with RFE_RUBYCRITIC_* environment overrides.
 * Required mode always implies enabled so a deployment cannot require a provider it never runs.
 * The executable comes from the operator's environment or the default, never from repository config.
 */
export function resolveRubyCriticSettings(
  config: RfeQualityConfig,
  options: RubyCriticSettingsOptions = {},
): RubyCriticSettings {
  const env = options.env ?? process.env;
  const required = parseRubyCriticRequired(env.RFE_RUBYCRITIC_REQUIRED)
    ?? config.rubycriticRequired
    ?? false;
  const enabledOverride = parseRubyCriticEnabled(env.RFE_RUBYCRITIC_ENABLED);
  const enabled = required || (enabledOverride ?? config.rubycriticEnabled ?? false);
  const timeoutMs = parseRubyCriticTimeoutMs(env.RFE_RUBYCRITIC_TIMEOUT_MS)
    ?? normalizeTimeout(config.rubycriticTimeoutMs);
  const executable = parseRubyCriticPath(env.RFE_RUBYCRITIC_PATH) ?? DEFAULT_RUBYCRITIC_EXECUTABLE;
  return {
    enabled,
    required,
    timeoutMs,
    executable,
    stateRoot: defaultRubyCriticStateRoot(env, options.home),
    excludedPaths: config.excludedPaths,
  };
}
