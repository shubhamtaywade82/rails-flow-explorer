export const DEFAULT_TESTS_TIMEOUT_MS = 300_000;
export const MIN_TESTS_TIMEOUT_MS = 1_000;
export const MAX_TESTS_TIMEOUT_MS = 600_000;

export const DEFAULT_TESTS_RUNNER = "auto";
export const DEFAULT_TESTS_EXECUTABLE = "";
export const DEFAULT_COVERAGE_PATH = "coverage/.resultset.json";
export const DEFAULT_COVERAGE_MIN_PERCENT = 80;
export const DEFAULT_ZEITWERK_EXECUTABLE = "bin/rails";
export const DEFAULT_ZEITWERK_TIMEOUT_MS = 120_000;

export const DEFAULT_PACKWERK_EXECUTABLE = "packwerk";
export const DEFAULT_PACKWERK_TIMEOUT_MS = 120_000;
export const MIN_PACKWERK_TIMEOUT_MS = 1_000;
export const MAX_PACKWERK_TIMEOUT_MS = 600_000;

export const PACKWERK_NOT_CONFIGURED = "Packwerk is not configured";
export const PACKWERK_NOT_RUNNABLE = "Packwerk is not runnable";
export const PACKWERK_TIMED_OUT = "Packwerk check timed out";
export const PACKWERK_DID_NOT_COMPLETE = "Packwerk check did not complete";
export const PACKWERK_OUTPUT_MALFORMED = "Packwerk output is malformed";

export const TESTS_NOT_RUNNABLE = "tests are not runnable";
export const TESTS_DID_NOT_COMPLETE = "tests did not complete";
export const TESTS_TIMED_OUT = "tests timed out";
export const TESTS_REPORT_MISSING = "tests did not write a JSON report";
export const TESTS_OUTPUT_MALFORMED = "tests output is malformed";

export const COVERAGE_NOT_FOUND = "coverage report was not found";
export const COVERAGE_OUTPUT_MALFORMED = "coverage report is malformed";
export const COVERAGE_PATH_OUTSIDE_REPO = "coverage report path must stay inside the repository";

export const ZEITWERK_NOT_RUNNABLE = "Zeitwerk check is not runnable";
export const ZEITWERK_DID_NOT_COMPLETE = "Zeitwerk check did not complete";
export const ZEITWERK_TIMED_OUT = "Zeitwerk check timed out";
export const ZEITWERK_STATE_ROOT_INSIDE_REPO = "Zeitwerk state root must be outside the analyzed repository";
