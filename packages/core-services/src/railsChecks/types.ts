export type RailsCheckName = "tests" | "coverage" | "zeitwerk" | "migrations" | "packwerk";

export type RailsCheckStatus = "ok" | "unavailable" | "failed" | "disabled";

export type RailsTestRunner = "rspec" | "minitest";

export interface RailsCheckFinding {
  check: RailsCheckName;
  rule: string;
  file: string;
  line?: number;
  message: string;
  severity: "error" | "warning";
  fingerprint: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface RailsCheckSummary {
  total: number;
  errors: number;
  warnings: number;
  details?: Record<string, string | number | boolean | null>;
}

export interface TestsCheckReport {
  check: "tests";
  status: RailsCheckStatus;
  reason?: string;
  runner?: RailsTestRunner;
  version?: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
  findings: RailsCheckFinding[];
  summary: RailsCheckSummary;
}

export interface CoverageCheckReport {
  check: "coverage";
  status: RailsCheckStatus;
  reason?: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
  findings: RailsCheckFinding[];
  summary: RailsCheckSummary;
}

export interface ZeitwerkCheckReport {
  check: "zeitwerk";
  status: RailsCheckStatus;
  reason?: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
  findings: RailsCheckFinding[];
  summary: RailsCheckSummary;
}

export interface MigrationsCheckReport {
  check: "migrations";
  status: "ok" | "disabled";
  reason?: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
  findings: RailsCheckFinding[];
  summary: RailsCheckSummary;
}

export interface PackwerkCheckReport {
  check: "packwerk";
  status: RailsCheckStatus;
  reason?: string;
  analyzedRevision: string;
  generatedAt: string;
  diagnostics: string[];
  findings: RailsCheckFinding[];
  summary: RailsCheckSummary;
}

export interface RailsChecksReport {
  tests: TestsCheckReport;
  coverage: CoverageCheckReport;
  zeitwerk: ZeitwerkCheckReport;
  migrations: MigrationsCheckReport;
  packwerk: PackwerkCheckReport;
}


