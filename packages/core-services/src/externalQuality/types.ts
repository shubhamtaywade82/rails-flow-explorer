export type ExternalToolName = "rubocop" | "brakeman" | "bundler-audit";

export type ExternalToolStatus = "ok" | "unavailable" | "failed" | "disabled";

export interface ExternalFinding {
  tool: ExternalToolName;
  /** RFE rule id prefixed with the tool name, e.g. rubocop_style_frozen_string_literal_comment. */
  rule: string;
  /** Repository-relative POSIX path. */
  file: string;
  line?: number;
  message: string;
  severity: "error" | "warning";
  /** Line-independent finding identity reused by baselines and SARIF partial fingerprints. */
  fingerprint: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface ExternalToolSummary {
  total: number;
  errors: number;
  warnings: number;
  details?: Record<string, string | number | boolean | null>;
}

export interface ExternalToolReport {
  tool: ExternalToolName;
  status: ExternalToolStatus;
  reason?: string;
  version?: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
  findings: ExternalFinding[];
  summary: ExternalToolSummary;
}

export interface ExternalQualityReport {
  rubocop: ExternalToolReport;
  brakeman: ExternalToolReport;
  bundlerAudit: ExternalToolReport;
}

export interface ExternalNormalizeOptions {
  repoRoot: string;
  analyzedRevision: string;
  excludedPaths?: string[];
  generatedAt?: string;
  diagnostics?: string[];
}
