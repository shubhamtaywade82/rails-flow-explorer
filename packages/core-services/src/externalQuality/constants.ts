export const DEFAULT_EXTERNAL_TIMEOUT_MS = 120_000;
export const MAX_EXTERNAL_REPORT_BYTES = 16 * 1024 * 1024;

export const DEFAULT_RUBOCOP_EXECUTABLE = "rubocop";
export const RUBOCOP_NOT_RUNNABLE = "rubocop is not runnable";
export const RUBOCOP_DID_NOT_COMPLETE = "rubocop analysis did not complete";
export const RUBOCOP_TIMED_OUT = "rubocop analysis timed out";
export const RUBOCOP_REPORT_MISSING = "rubocop did not write a JSON report";
export const RUBOCOP_OUTPUT_MALFORMED = "rubocop output is malformed";
export const RUBOCOP_STATE_ROOT_INSIDE_REPO = "rubocop state root must be outside the analyzed repository";
export const RUBOCOP_TARGET_OUTSIDE_REPO = "rubocop analysis target must stay inside the repository root";

export const DEFAULT_BRAKEMAN_EXECUTABLE = "brakeman";
export const BRAKEMAN_NOT_RUNNABLE = "brakeman is not runnable";
export const BRAKEMAN_DID_NOT_COMPLETE = "brakeman analysis did not complete";
export const BRAKEMAN_TIMED_OUT = "brakeman analysis timed out";
export const BRAKEMAN_REPORT_MISSING = "brakeman did not write a JSON report";
export const BRAKEMAN_OUTPUT_MALFORMED = "brakeman output is malformed";
export const BRAKEMAN_STATE_ROOT_INSIDE_REPO = "brakeman state root must be outside the analyzed repository";

export const DEFAULT_BUNDLER_AUDIT_EXECUTABLE = "bundler-audit";
export const BUNDLER_AUDIT_NOT_RUNNABLE = "bundler-audit is not runnable";
export const BUNDLER_AUDIT_DID_NOT_COMPLETE = "bundler-audit analysis did not complete";
export const BUNDLER_AUDIT_TIMED_OUT = "bundler-audit analysis timed out";
export const BUNDLER_AUDIT_REPORT_MISSING = "bundler-audit did not write a JSON report";
export const BUNDLER_AUDIT_OUTPUT_MALFORMED = "bundler-audit output is malformed";
export const BUNDLER_AUDIT_STATE_ROOT_INSIDE_REPO =
  "bundler-audit state root must be outside the analyzed repository";
