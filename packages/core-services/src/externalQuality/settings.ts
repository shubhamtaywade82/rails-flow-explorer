import type { RfeQualityConfig } from "../configLoader.js";
import {
  defaultBrakemanStateRoot,
  defaultBundlerAuditStateRoot,
  defaultRuboCopStateRoot,
  parseBrakemanEnabled,
  parseBrakemanPath,
  parseBrakemanRequired,
  parseBrakemanTimeoutMs,
  parseBundlerAuditEnabled,
  parseBundlerAuditPath,
  parseBundlerAuditRequired,
  parseBundlerAuditTimeoutMs,
  parseRuboCopEnabled,
  parseRuboCopPath,
  parseRuboCopRequired,
  parseRuboCopTimeoutMs,
} from "../runtime.js";
import {
  DEFAULT_BRAKEMAN_EXECUTABLE,
  DEFAULT_BUNDLER_AUDIT_EXECUTABLE,
  DEFAULT_EXTERNAL_TIMEOUT_MS,
  DEFAULT_RUBOCOP_EXECUTABLE,
} from "./constants.js";

export interface ExternalProviderSettings {
  enabled: boolean;
  required: boolean;
  timeoutMs: number;
  executable: string;
  stateRoot: string;
  excludedPaths: string[];
}

export interface ExternalQualitySettings {
  rubocop: ExternalProviderSettings;
  brakeman: ExternalProviderSettings;
  bundlerAudit: ExternalProviderSettings;
}

export interface ExternalQualitySettingsOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
}

interface ProviderResolutionSpec {
  configRequired: boolean;
  configEnabled: boolean;
  configTimeoutMs: number;
  configExecutable: string;
  defaultExecutable: string;
  envRequired: string;
  envEnabled: string;
  envTimeoutMs: string;
  envPath: string;
  parseRequired: (raw: string | undefined) => boolean | undefined;
  parseEnabled: (raw: string | undefined) => boolean | undefined;
  parseTimeoutMs: (raw: string | undefined) => number | undefined;
  parsePath: (raw: string | undefined) => string | undefined;
  stateRoot: (env: NodeJS.ProcessEnv, home?: string) => string;
}

function normalizeTimeout(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_EXTERNAL_TIMEOUT_MS;
}

/**
 * Merge one provider's `.rfe.yml` options with its RFE_* environment overrides.
 * Required mode always implies enabled so a deployment cannot require a provider it never runs.
 */
function resolveProviderSettings(
  config: RfeQualityConfig,
  options: ExternalQualitySettingsOptions,
  spec: ProviderResolutionSpec,
): ExternalProviderSettings {
  const env = options.env ?? process.env;
  const required = spec.parseRequired(env[spec.envRequired]) ?? spec.configRequired ?? false;
  const enabledOverride = spec.parseEnabled(env[spec.envEnabled]);
  const enabled = required || (enabledOverride ?? spec.configEnabled ?? false);
  const timeoutMs = spec.parseTimeoutMs(env[spec.envTimeoutMs]) ?? normalizeTimeout(spec.configTimeoutMs);
  const executable = spec.parsePath(env[spec.envPath])
    ?? (spec.configExecutable.trim() || spec.defaultExecutable);
  return {
    enabled,
    required,
    timeoutMs,
    executable,
    stateRoot: spec.stateRoot(env, options.home),
    excludedPaths: config.excludedPaths,
  };
}

/** Merge `.rfe.yml` RuboCop options with RFE_RUBOCOP_* environment overrides. */
export function resolveRuboCopSettings(
  config: RfeQualityConfig,
  options: ExternalQualitySettingsOptions = {},
): ExternalProviderSettings {
  return resolveProviderSettings(config, options, {
    configRequired: config.rubocopRequired,
    configEnabled: config.rubocopEnabled,
    configTimeoutMs: config.rubocopTimeoutMs,
    configExecutable: config.rubocopPath,
    defaultExecutable: DEFAULT_RUBOCOP_EXECUTABLE,
    envRequired: "RFE_RUBOCOP_REQUIRED",
    envEnabled: "RFE_RUBOCOP_ENABLED",
    envTimeoutMs: "RFE_RUBOCOP_TIMEOUT_MS",
    envPath: "RFE_RUBOCOP_PATH",
    parseRequired: parseRuboCopRequired,
    parseEnabled: parseRuboCopEnabled,
    parseTimeoutMs: parseRuboCopTimeoutMs,
    parsePath: parseRuboCopPath,
    stateRoot: defaultRuboCopStateRoot,
  });
}

/** Merge `.rfe.yml` Brakeman options with RFE_BRAKEMAN_* environment overrides. */
export function resolveBrakemanSettings(
  config: RfeQualityConfig,
  options: ExternalQualitySettingsOptions = {},
): ExternalProviderSettings {
  return resolveProviderSettings(config, options, {
    configRequired: config.brakemanRequired,
    configEnabled: config.brakemanEnabled,
    configTimeoutMs: config.brakemanTimeoutMs,
    configExecutable: config.brakemanPath,
    defaultExecutable: DEFAULT_BRAKEMAN_EXECUTABLE,
    envRequired: "RFE_BRAKEMAN_REQUIRED",
    envEnabled: "RFE_BRAKEMAN_ENABLED",
    envTimeoutMs: "RFE_BRAKEMAN_TIMEOUT_MS",
    envPath: "RFE_BRAKEMAN_PATH",
    parseRequired: parseBrakemanRequired,
    parseEnabled: parseBrakemanEnabled,
    parseTimeoutMs: parseBrakemanTimeoutMs,
    parsePath: parseBrakemanPath,
    stateRoot: defaultBrakemanStateRoot,
  });
}

/** Merge `.rfe.yml` bundler-audit options with RFE_BUNDLER_AUDIT_* environment overrides. */
export function resolveBundlerAuditSettings(
  config: RfeQualityConfig,
  options: ExternalQualitySettingsOptions = {},
): ExternalProviderSettings {
  return resolveProviderSettings(config, options, {
    configRequired: config.bundlerAuditRequired,
    configEnabled: config.bundlerAuditEnabled,
    configTimeoutMs: config.bundlerAuditTimeoutMs,
    configExecutable: config.bundlerAuditPath,
    defaultExecutable: DEFAULT_BUNDLER_AUDIT_EXECUTABLE,
    envRequired: "RFE_BUNDLER_AUDIT_REQUIRED",
    envEnabled: "RFE_BUNDLER_AUDIT_ENABLED",
    envTimeoutMs: "RFE_BUNDLER_AUDIT_TIMEOUT_MS",
    envPath: "RFE_BUNDLER_AUDIT_PATH",
    parseRequired: parseBundlerAuditRequired,
    parseEnabled: parseBundlerAuditEnabled,
    parseTimeoutMs: parseBundlerAuditTimeoutMs,
    parsePath: parseBundlerAuditPath,
    stateRoot: defaultBundlerAuditStateRoot,
  });
}

/** Resolve all three optional external-quality providers from config and environment. */
export function resolveExternalQualitySettings(
  config: RfeQualityConfig,
  options: ExternalQualitySettingsOptions = {},
): ExternalQualitySettings {
  return {
    rubocop: resolveRuboCopSettings(config, options),
    brakeman: resolveBrakemanSettings(config, options),
    bundlerAudit: resolveBundlerAuditSettings(config, options),
  };
}
