import { runBrakeman } from "./brakeman.js";
import { runBundlerAudit } from "./bundlerAudit.js";
import { runRuboCop } from "./rubocop.js";
import type { ExternalQualitySettings, ExternalProviderSettings } from "./settings.js";
import type { ExternalQualityReport, ExternalToolReport } from "./types.js";

export interface RunExternalQualityOptions {
  repoRoot: string;
  analyzedRevision: string;
  settings: ExternalQualitySettings;
  generatedAt?: string;
}

const TOOL_HINTS = {
  rubocop: {
    label: "RuboCop",
    configKey: "rubocop_enabled",
    envKey: "RFE_RUBOCOP_ENABLED",
  },
  brakeman: {
    label: "Brakeman",
    configKey: "brakeman_enabled",
    envKey: "RFE_BRAKEMAN_ENABLED",
  },
  "bundler-audit": {
    label: "bundler-audit",
    configKey: "bundler_audit_enabled",
    envKey: "RFE_BUNDLER_AUDIT_ENABLED",
  },
} as const;

/** Disabled-provider report shape used by the overview and the read-only report tool. */
export function disabledExternalToolReport(
  tool: ExternalToolReport["tool"],
  analyzedRevision: string,
  generatedAt = new Date().toISOString(),
): ExternalToolReport {
  const hint = TOOL_HINTS[tool];
  const howTo = tool === "rubocop"
    ? `set ${hint.envKey} to run it (quality.${hint.configKey} alone does not).`
    : `set quality.${hint.configKey} or ${hint.envKey} to run it.`;
  return {
    tool,
    status: "disabled",
    reason: `${hint.label} is not enabled; ${howTo}`,
    analyzedRevision,
    generatedAt,
    diagnostics: [],
    findings: [],
    summary: { total: 0, errors: 0, warnings: 0 },
  };
}

/**
 * Run all configured external-quality providers in parallel. Disabled providers are reported as
 * explicit `disabled` results and never spawn a process. Every child uses its own external scratch
 * state root and the caller never receives writes to the analyzed repository.
 */
export async function runExternalQuality(
  options: RunExternalQualityOptions,
): Promise<ExternalQualityReport> {
  const timestamp = options.generatedAt ?? new Date().toISOString();
  const base = {
    repoRoot: options.repoRoot,
    analyzedRevision: options.analyzedRevision,
    generatedAt: timestamp,
  };
  const invoke = (
    tool: ExternalToolReport["tool"],
    settings: ExternalProviderSettings,
    run: (input: typeof base & {
      stateRoot: string;
      executable: string;
      timeoutMs: number;
      excludedPaths: string[];
    }) => Promise<ExternalToolReport>,
  ): Promise<ExternalToolReport> => {
    if (settings.blockedReason) {
      const report = disabledExternalToolReport(tool, options.analyzedRevision, timestamp);
      return Promise.resolve({ ...report, status: "unavailable", reason: settings.blockedReason });
    }
    return settings.enabled
      ? run({
          ...base,
          stateRoot: settings.stateRoot,
          executable: settings.executable,
          timeoutMs: settings.timeoutMs,
          excludedPaths: settings.excludedPaths,
        })
      : Promise.resolve(disabledExternalToolReport(tool, options.analyzedRevision, timestamp));
  };

  const [rubocop, brakeman, bundlerAudit] = await Promise.all([
    invoke("rubocop", options.settings.rubocop, runRuboCop),
    invoke("brakeman", options.settings.brakeman, runBrakeman),
    invoke("bundler-audit", options.settings.bundlerAudit, runBundlerAudit),
  ]);
  return { rubocop, brakeman, bundlerAudit };
}
